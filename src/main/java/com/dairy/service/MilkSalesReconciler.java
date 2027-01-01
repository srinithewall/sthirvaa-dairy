package com.dairy.service;

import com.dairy.model.Customer;
import com.dairy.model.MilkDispatch;
import com.dairy.model.Sale;
import com.dairy.repo.MilkDispatchRepository;
import com.dairy.repo.SaleRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;

/**
 * Keeps the Sales list in step with milk dispatches: one milk sale per customer per day, carrying that
 * day's litres and amount. Dispatches are the record (they drive the dashboard's income); sales are
 * their copy for the Sales screen. Called after Distribute Milk is saved and after a society (AMCS)
 * sync, and once over the whole history to clear duplicates.
 *
 * A milk sale is one whose item starts with "Milk (" (what dispatch saving has always written). Sales
 * typed by hand under another name are never touched. A paid milk sale with no dispatch behind it that
 * day is kept and only counted; an unpaid one is removed, as saving a session always did.
 */
@Service
public class MilkSalesReconciler {

    static final String ITEM = "Milk (COMBINED)";
    /** Calf feeding, valued at the month's paid milk rate, is listed as a sale to this in-house customer. */
    static final String CALF_ITEM = "Calf milk";
    /** Calf milk is paid for when the calf is this many days old. */
    public static final int CALF_BILL_DAYS = 90;
    /** Milk a calf is fed in her first days (colostrum, or suckling) is not billed: billing starts on this day of age. */
    public static final int CALF_FREE_DAYS = 10;
    /** Calf feeding is billed from this date on (when billing calf milk started). */
    public static final LocalDate CALF_SALES_FROM = LocalDate.of(2026, 10, 1);
    public static final String CALF_CUSTOMER = "Calf Feeding";

    @Autowired private MilkDispatchRepository dispatchRepository;
    @Autowired private SaleRepository saleRepository;
    @Autowired private com.dairy.repo.CustomerRepository customerRepository;
    @Autowired(required = false) private com.dairy.repo.HerdRepository herdRepository;

    /** What reconciling did (or would do): counts and, for removals, which rows. */
    public static class Result {
        public int created, updated, removed, orphans;
        public long removedAmount, addedAmount;
        public final List<Map<String, Object>> removedRows = new ArrayList<>();

        void add(Result o) {
            created += o.created; updated += o.updated; removed += o.removed; orphans += o.orphans;
            removedAmount += o.removedAmount; addedAmount += o.addedAmount;
            removedRows.addAll(o.removedRows);
        }
    }

    @Transactional
    public Result reconcile(LocalDate date) {
        return reconcile(date, true, true);
    }

    /**
     * Every day from `from` to `to`. With apply false nothing is saved: a preview. Calf milk sales are
     * only made from `calvesFrom` on (null = never), so a clean-up need not add them to older months.
     */
    @Transactional
    public Result reconcileRange(LocalDate from, LocalDate to, boolean apply, LocalDate calvesFrom) {
        Result total = new Result();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) total.add(reconcile(d, apply, false));
        if (calvesFrom != null) {
            removeDailyCalfSales(apply, total);
            Set<Long> calves = new LinkedHashSet<>();
            for (MilkDispatch d : dispatchRepository.findByDateBetween(calvesFrom, to)) {
                if ("CALF".equals(d.getDispatchType()) && d.getHerdId() != null) calves.add(d.getHerdId());
            }
            for (Long c : calves) reconcileCalf(c, apply, total, calvesFrom);
        }
        return total;
    }

    Result reconcile(LocalDate date, boolean apply) {
        return reconcile(date, apply, true);
    }

    Result reconcile(LocalDate date, boolean apply, boolean calves) {
        Result r = new Result();
        if (calves) {
            Set<Long> fed = new LinkedHashSet<>();
            for (MilkDispatch d : dispatchRepository.findByDate(date)) {
                if ("CALF".equals(d.getDispatchType()) && d.getHerdId() != null) fed.add(d.getHerdId());
            }
            for (Long c : fed) reconcileCalf(c, apply, r, CALF_SALES_FROM);
        }

        // That day's customer dispatches, per customer
        Map<Long, double[]> sold = new LinkedHashMap<>();          // qty, amount
        Map<Long, MilkDispatch> anyDispatch = new HashMap<>();
        Map<Long, LinkedHashSet<String>> buyers = new HashMap<>();
        for (MilkDispatch d : dispatchRepository.findByDate(date)) {
            if (!"CUSTOMER".equals(d.getDispatchType()) || d.getCustomer() == null
                    || d.getQuantity() == null || d.getQuantity() <= 0) continue;
            Long c = d.getCustomer().getId();
            double[] t = sold.computeIfAbsent(c, k -> new double[2]);
            t[0] += d.getQuantity();
            t[1] += d.getTotalAmount() != null ? d.getTotalAmount() : 0;
            anyDispatch.putIfAbsent(c, d);
            if (d.getBuyerName() != null && !d.getBuyerName().isBlank())
                buyers.computeIfAbsent(c, k -> new LinkedHashSet<>()).add(d.getBuyerName().trim());
        }

        // That day's milk sales, per customer, oldest first
        Map<Long, List<Sale>> sales = new HashMap<>();
        for (Sale s : saleRepository.findByDateBetween(date, date)) {
            if (s.getCustomer() == null || s.getItemName() == null || !s.getItemName().startsWith("Milk (")) continue;
            sales.computeIfAbsent(s.getCustomer().getId(), k -> new ArrayList<>()).add(s);
        }
        sales.values().forEach(l -> l.sort(Comparator.comparing(Sale::getId)));

        Set<Long> customers = new LinkedHashSet<>(sold.keySet());
        customers.addAll(sales.keySet());
        for (Long c : customers) {
            List<Sale> mine = sales.getOrDefault(c, List.of());
            double[] t = sold.get(c);
            if (t == null) {
                // No delivery to this customer that day: an unpaid milk sale went with its delivery;
                // a paid one is kept, since money was received against it.
                for (Sale s : mine) {
                    if ("PAID".equalsIgnoreCase(s.getPaymentStatus())) { r.orphans++; continue; }
                    r.removed++;
                    r.removedAmount += Math.round(s.getTotalAmount() != null ? s.getTotalAmount() : 0);
                    r.removedRows.add(row(s, date));
                    if (apply) saleRepository.delete(s);
                }
                continue;
            }

            boolean paid = mine.stream().anyMatch(s -> "PAID".equalsIgnoreCase(s.getPaymentStatus()));
            Sale keep = mine.isEmpty() ? new Sale() : mine.get(0);
            if (mine.isEmpty()) { r.created++; r.addedAmount += Math.round(t[1]); }
            else if (changed(keep, t)) r.updated++;

            for (Sale extra : mine.subList(Math.min(1, mine.size()), mine.size())) {
                r.removed++;
                r.removedAmount += Math.round(extra.getTotalAmount() != null ? extra.getTotalAmount() : 0);
                r.removedRows.add(row(extra, date));
            }

            if (!apply) continue;
            keep.setDate(date);
            keep.setItemName(ITEM);
            keep.setCustomer(anyDispatch.get(c).getCustomer());
            keep.setQuantity(Math.round(t[0] * 100) / 100.0);
            keep.setTotalAmount(t[1]);
            keep.setPrice(t[0] > 0 ? Math.round(t[1] / t[0] * 100) / 100.0 : 0);
            Set<String> names = buyers.get(c);
            String joined = names == null ? null : String.join(", ", names);
            keep.setBuyerName(joined == null ? null : joined.length() > 80 ? joined.substring(0, 80) : joined);
            if (paid) keep.setPaymentStatus("PAID");
            else if (keep.getPaymentStatus() == null) keep.setPaymentStatus("PENDING");
            saleRepository.save(keep);
            if (mine.size() > 1) saleRepository.deleteAll(mine.subList(1, mine.size()));
        }
        return r;
    }

    /**
     * Calf milk is billed when the calf is 90 days old: everything she was fed up to her 90th day is one
     * "Calf milk" sale dated that day; milk fed after it is billed on the day it was fed. Each litre is
     * valued at the average rate the farm was paid in the month it was fed. Her first 10 days are free. One sale per calf per bill
     * date, with the calf's name; never marked paid by itself. Feeding before `from` is left out.
     */
    void reconcileCalf(Long herdId, boolean apply, Result r, LocalDate from) {
        com.dairy.model.Herd calf = herdRepository != null ? herdRepository.findById(herdId).orElse(null) : null;
        LocalDate billDay = calf != null && calf.getBirthDate() != null ? calf.getBirthDate().plusDays(CALF_BILL_DAYS) : null;
        LocalDate firstBilled = calf != null && calf.getBirthDate() != null ? calf.getBirthDate().plusDays(CALF_FREE_DAYS) : null;
        String name = calf == null ? "#" + herdId
                : calf.getAnimalName() != null && !calf.getAnimalName().isBlank() ? calf.getAnimalName().trim() : calf.getTagNumber();

        Map<String, Double> rates = new HashMap<>();
        TreeMap<LocalDate, double[]> bills = new TreeMap<>();   // bill date -> litres, amount
        for (MilkDispatch d : dispatchRepository.findByDispatchTypeAndHerdId("CALF", herdId)) {
            if (d.getQuantity() == null || d.getQuantity() <= 0 || d.getDate() == null) continue;
            if (from != null && d.getDate().isBefore(from)) continue;
            if (firstBilled != null && d.getDate().isBefore(firstBilled)) continue;
            LocalDate bill = billDay == null || d.getDate().isAfter(billDay) ? d.getDate() : billDay;
            double rate = rates.computeIfAbsent(d.getDate().toString().substring(0, 7), k -> monthRate(d.getDate()));
            double[] t = bills.computeIfAbsent(bill, k -> new double[2]);
            t[0] += d.getQuantity();
            t[1] += d.getQuantity() * rate;
        }

        Map<LocalDate, List<Sale>> existing = new HashMap<>();
        for (Sale s : saleRepository.findByItemNameOrderByIdAsc(CALF_ITEM)) {
            if (herdId.equals(s.getHerdId())) existing.computeIfAbsent(s.getDate(), k -> new ArrayList<>()).add(s);
        }

        Customer calfCustomer = null;
        for (Map.Entry<LocalDate, double[]> e : bills.entrySet()) {
            List<Sale> mine = existing.getOrDefault(e.getKey(), List.of());
            double litres = e.getValue()[0], amount = Math.round(e.getValue()[1]);
            Sale keep = mine.isEmpty() ? new Sale() : mine.get(0);
            if (mine.isEmpty()) { r.created++; r.addedAmount += (long) amount; }
            for (Sale extra : mine.subList(Math.min(1, mine.size()), mine.size())) { r.removed++; r.removedRows.add(row(extra, e.getKey())); }
            if (!apply) continue;
            if (calfCustomer == null) calfCustomer = calfCustomer();
            keep.setDate(e.getKey());
            keep.setItemName(CALF_ITEM);
            keep.setCustomer(calfCustomer);
            keep.setHerdId(herdId);
            keep.setQuantity(Math.round(litres * 100) / 100.0);
            keep.setTotalAmount(amount);
            keep.setPrice(litres > 0 ? Math.round(amount / litres * 100) / 100.0 : 0);
            keep.setBuyerName(name != null && name.length() > 80 ? name.substring(0, 80) : name);
            if (keep.getPaymentStatus() == null) keep.setPaymentStatus("PENDING");
            saleRepository.save(keep);
            if (mine.size() > 1) saleRepository.deleteAll(mine.subList(1, mine.size()));
        }
        // Bills that no longer have feeding behind them go, unless paid
        existing.forEach((date, list) -> {
            if (bills.containsKey(date)) return;
            for (Sale s : list) {
                if ("PAID".equalsIgnoreCase(s.getPaymentStatus())) { r.orphans++; continue; }
                r.removed++;
                r.removedRows.add(row(s, date));
                if (apply) saleRepository.delete(s);
            }
        });
    }

    /** Calf milk sales made before calves were billed one by one (no calf on them, one per day): removed. */
    void removeDailyCalfSales(boolean apply, Result r) {
        for (Sale s : saleRepository.findByItemNameOrderByIdAsc(CALF_ITEM)) {
            if (s.getHerdId() != null || "PAID".equalsIgnoreCase(s.getPaymentStatus())) continue;
            r.removed++;
            r.removedRows.add(row(s, s.getDate()));
            if (apply) saleRepository.delete(s);
        }
    }

    private Customer calfCustomer() {
        return customerRepository.findFirstByNameIgnoreCase(CALF_CUSTOMER).orElseGet(() -> {
            Customer c = new Customer();
            c.setName(CALF_CUSTOMER);
            c.setPhone("-");
            c.setDefaultRate(0.0);
            return customerRepository.save(c);
        });
    }

    /** Average paid per litre across customer dispatches in the date's month; 0 when nothing was sold. */
    public double monthRate(LocalDate date) {
        LocalDate from = date.withDayOfMonth(1), to = date.withDayOfMonth(date.lengthOfMonth());
        double amount = 0, litres = 0;
        for (MilkDispatch d : dispatchRepository.findByDateBetween(from, to)) {
            if (!"CUSTOMER".equals(d.getDispatchType()) || d.getQuantity() == null || d.getQuantity() <= 0
                    || d.getTotalAmount() == null || d.getTotalAmount() <= 0) continue;
            amount += d.getTotalAmount();
            litres += d.getQuantity();
        }
        return litres > 0 ? amount / litres : 0;
    }

    private static Map<String, Object> row(Sale s, LocalDate date) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", s.getId());
        row.put("date", date);
        row.put("customer", s.getCustomer().getName());
        row.put("litres", s.getQuantity());
        row.put("amount", s.getTotalAmount() != null ? Math.round(s.getTotalAmount()) : 0);
        row.put("status", s.getPaymentStatus());
        return row;
    }

    private static boolean changed(Sale s, double[] t) {
        return s.getQuantity() == null || Math.abs(s.getQuantity() - t[0]) > 0.01
                || s.getTotalAmount() == null || Math.abs(s.getTotalAmount() - t[1]) > 0.5
                || !ITEM.equals(s.getItemName());
    }
}
