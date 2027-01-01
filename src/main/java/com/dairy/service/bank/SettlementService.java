package com.dairy.service.bank;

import com.dairy.model.Expense;
import com.dairy.model.Income;
import com.dairy.model.Staff;
import com.dairy.model.bank.CarryForward;
import com.dairy.model.bank.MonthSettlement;
import com.dairy.model.bank.SalaryRule;
import com.dairy.repo.*;
import com.dairy.repo.bank.CarryForwardRepository;
import com.dairy.repo.bank.MonthSettlementRepository;
import com.dairy.repo.bank.SalaryRuleRepository;
import com.dairy.repo.store.StorePurchaseRepository;
import com.dairy.repository.SettingRepository;
import com.dairy.model.Setting;
import com.dairy.model.store.StorePurchase;
import com.dairy.model.store.StorePurchaseLine;
import com.dairy.service.CostSide;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * The monthly settlement with the partner (see docs/Breakeven_Costs_Plan.md, "Decided design").
 *
 *   - The month's cattle bills split into two sides (CostSide): the milking herd (milking and dry
 *     cows, shared) and calves & heifers (the owner's). The partner's own salary is not a bill here.
 *   - Carry-forwards move part of a bill to a later month; the bill stays whole in the ledger.
 *   - Profit = milk money (cattle income booked in the app) - the herd's bills - carried out + carried in.
 *     The partner gets their share (50%); at least the minimum (the rule's audit salary, ₹20,000). A
 *     top-up to the minimum is carried forward and recovered from later months above it.
 *   - Settle locks the month with its figures, who settled it and when. Only the latest settled month
 *     can be reopened.
 */
@Service
public class SettlementService {

    @Autowired private ExpenseRepository expenseRepository;
    @Autowired private IncomeRepository incomeRepository;
    @Autowired private HerdRepository herdRepository;
    @Autowired private HerdEventRepository herdEventRepository;
    @Autowired private StaffRepository staffRepository;
    @Autowired private SalaryRuleRepository ruleRepository;
    @Autowired(required = false) private StorePurchaseRepository purchaseRepository;
    @Autowired(required = false) private SettingRepository settingRepository;
    @Autowired(required = false) private MilkDispatchRepository dispatchRepository;

    /** Settlement features an admin turns on or off under Settings, with their defaults. */
    public static final Map<String, Boolean> FEATURE_DEFAULTS;
    static {
        Map<String, Boolean> d = new LinkedHashMap<>();
        d.put("partnerShareLactation", true);  // partner share (and Pay) on the lactation side
        d.put("partnerShareHeifers", false);   // heifer & calf bills shared with the partner too
        d.put("carryForward", true);           // carry bills between months
        d.put("paySalary", true);              // Pay button for the partner's share
        d.put("monthlyMeeting", true);         // monthly meeting tick that locks the month
        d.put("monthlyReview", true);          // partners sign the monthly review before using the app
        FEATURE_DEFAULTS = Collections.unmodifiableMap(d);
    }
    private static final String FEATURE_KEY = "settlement.";

    public Map<String, Boolean> features() {
        Map<String, Boolean> out = new LinkedHashMap<>(FEATURE_DEFAULTS);
        if (settingRepository == null) return out;
        // All in one query: one by one they took most of two seconds on a remote database
        for (Setting st : settingRepository.findAllById(FEATURE_DEFAULTS.keySet().stream().map(k -> FEATURE_KEY + k).toList())) {
            out.put(st.getSettingKey().substring(FEATURE_KEY.length()), "true".equalsIgnoreCase(st.getSettingValue()));
        }
        return out;
    }

    /** Saves the switches given (unknown names are ignored). */
    @Transactional
    public Map<String, Boolean> saveFeatures(Map<String, Object> body) {
        for (String k : FEATURE_DEFAULTS.keySet()) {
            if (body == null || !body.containsKey(k)) continue;
            boolean on = Boolean.TRUE.equals(body.get(k)) || "true".equalsIgnoreCase(String.valueOf(body.get(k)));
            settingRepository.save(new Setting(FEATURE_KEY + k, String.valueOf(on), "Settlement feature switch"));
        }
        return features();
    }

    private boolean feature(String k) { return Boolean.TRUE.equals(features().get(k)); }

    private void carryOn() {
        if (!feature("carryForward")) throw new IllegalArgumentException("Carry forward is turned off in Settings");
    }
    @Autowired private CarryForwardRepository carryRepository;
    @Autowired private MonthSettlementRepository settlementRepository;

    /** The month's pay worked out. */
    record Pay(double profit, double share, double pay, double topUpAdded, double topUpRecovered) {}

    /**
     * The partner's pay is their share of the profit. The rule's minimum (e.g. Rs 20,000) is only the
     * recommended pay agreed between the partners: reached by carrying bills to the next month (the
     * settlement window's wand), never forced here, so no top-up is added or recovered.
     */
    static Pay pay(double milk, double herdBills, double carriedIn, double carriedOut,
                   double sharePercent, double minimum, double owedBefore) {
        double profit = Math.round(milk) - Math.round(herdBills - carriedOut + carriedIn);
        double share = Math.round(Math.max(0, profit) * sharePercent / 100.0);
        return new Pay(profit, share, share, 0, 0);
    }

    /**
     * A cattle bill of the month and where it goes: side HERD (lactation, shared), YOUNG (calves &
     * heifers, the owner's), PARTNER (the partner's own pay, out of the share) or OUT (unaccounted).
     */
    public record Bill(Expense expense, String group, String side) {}

    /** The month's cattle bills, each with its side. */
    public List<Bill> bills(YearMonth ym) {
        SalaryRule rule = partnerRule();
        return bills(ym, rule, partnerOf(rule));
    }

    private List<Bill> bills(YearMonth ym, SalaryRule rule, Staff partner) {
        CostSide.Youth youth = CostSide.youth(CostSide.animals(herdRepository.findAll(), herdEventRepository.findAll()));
        List<Bill> out = new ArrayList<>();
        for (Expense e : expenseRepository.findByDateBetween(ym.atDay(1), ym.atEndOfMonth())) {
            if (e.getAmount() == null || e.getDate() == null) continue;
            if ("POULTRY".equals(e.getSegment()) || "Poultry".equalsIgnoreCase(trim(e.getCategory()))) continue;
            String group = CostSide.group(e.getCategory());
            boolean isYoung = CostSide.YOUNG.equals(CostSide.side(e, youth)) && !"DEATHS".equals(group);
            String side = isYoung ? CostSide.YOUNG
                    : e.isUnaccounted() ? "OUT"                     // paid outside the shared books
                    : isPartnerPay(e, group, partner, rule) ? "PARTNER" : CostSide.HERD;
            out.add(new Bill(e, group, side));
        }
        out.sort(Comparator.comparing((Bill b) -> b.expense().getDate()).thenComparing(b -> b.expense().getId()));
        return out;
    }

    /** One read-only transaction for the whole sheet, so its queries share a connection. */
    @Transactional(readOnly = true)
    public Map<String, Object> sheet(String month) {
        return sheet(month, null);
    }

    /** The sheet, leaving out one carry-forward (to show what cancelling it would do). */
    private Map<String, Object> sheet(String month, Long without) {
        YearMonth ym = parse(month);
        SalaryRule rule = partnerRule();
        Staff partner = partnerOf(rule);
        List<Bill> bills = bills(ym, rule, partner);

        List<CarryForward> carryList = carryRepository.findByFromMonthOrToMonthOrderByIdAsc(month, month);
        // Counted: not cancelled (and not the one being previewed away).
        List<CarryForward> counted = carryList.stream()
                .filter(c -> !c.isCancelled() && (without == null || !without.equals(c.getId()))).toList();
        // Bills of this month marked as a part carried in from an earlier month.
        Set<Long> markedIn = new HashSet<>();
        for (CarryForward c : counted) {
            if (c.isAlreadyInLedger() && month.equals(c.getToMonth()) && c.getExpenseId() != null) markedIn.add(c.getExpenseId());
        }
        List<Map<String, Object>> herd = new ArrayList<>(), young = new ArrayList<>();
        Map<Long, String> sides = new LinkedHashMap<>();
        double herdBills = 0, youngBills = 0, markedInAmount = 0, partnerPaid = 0;
        List<Map<String, Object>> paidToPartner = new ArrayList<>();
        for (Bill b : bills) {
            Expense e = b.expense();
            sides.put(e.getId(), b.side());
            if ("PARTNER".equals(b.side())) {
                // The partner's own pay bills this month: what was actually paid against the share.
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", e.getId());
                m.put("date", e.getDate() == null ? null : e.getDate().toString());
                m.put("amount", Math.round(e.getAmount()));
                m.put("description", e.getDescription());
                paidToPartner.add(m);
                partnerPaid += e.getAmount();
                continue;
            }
            if (CostSide.YOUNG.equals(b.side())) { young.add(line(e, b.group())); youngBills += e.getAmount(); }
            else if (CostSide.HERD.equals(b.side())) {
                // A marked bill counts as carried in, not as one of the month's own bills (same total).
                if (markedIn.contains(e.getId())) { markedInAmount += e.getAmount(); continue; }
                herd.add(line(e, b.group()));
                herdBills += e.getAmount();
            }
        }
        double in = markedInAmount, out = 0;
        List<Map<String, Object>> carries = new ArrayList<>();
        for (CarryForward c : carryList) {
            boolean counts = counted.contains(c);
            if (c.isAlreadyInLedger()) {
                // Never part of the earlier month's bills: shown in the month it came to only.
                if (month.equals(c.getToMonth())) carries.add(carryView(c));
                continue;
            }
            if (counts && month.equals(c.getToMonth())) in += c.getAmount();
            if (counts && month.equals(c.getFromMonth())) out += c.getAmount();
            carries.add(carryView(c));
        }

        double milk = 0;
        List<Income> incomes = new ArrayList<>();
        for (Income i : incomeRepository.findByDateBetween(ym.atDay(1), ym.atEndOfMonth())) {
            if (i.getAmount() == null || "POULTRY".equals(i.getSegment()) || "Poultry".equals(i.getCategory())) continue;
            milk += i.getAmount();
            incomes.add(i);
        }

        List<MonthSettlement> settled = settlementRepository.findAllByOrderByMonthAsc();
        double owedBefore = 0;
        for (MonthSettlement s : settled) {
            if (s.getMonth().compareTo(month) < 0) owedBefore += nz(s.getTopUpAdded()) - nz(s.getTopUpRecovered());
        }
        double pct = rule != null && rule.getSharePercent() != null ? rule.getSharePercent() : 50;
        double minimum = rule != null && rule.getAuditAmount() != null ? rule.getAuditAmount() : 0;
        Map<String, Boolean> features = features();
        boolean heifersShared = Boolean.TRUE.equals(features.get("partnerShareHeifers"));
        Pay p = pay(milk, herdBills + (heifersShared ? youngBills : 0), in, out, pct, minimum, owedBefore);
        MonthSettlement lock = settled.stream().filter(s -> s.getMonth().equals(month)).findFirst().orElse(null);

        Map<String, Object> o = new LinkedHashMap<>();
        o.put("month", month);
        o.put("partner", partner == null ? null : partner.getName());
        o.put("sharePercent", pct);
        o.put("minimum", minimum);
        o.put("milk", Math.round(milk));
        o.put("revenue", revenue(ym, incomes));
        o.put("herd", herd);
        o.put("sides", sides);
        o.put("herdBills", Math.round(herdBills));
        o.put("carriedIn", Math.round(in));
        o.put("carriedOut", Math.round(out));
        o.put("profit", Math.round(p.profit()));
        o.put("share", Math.round(p.share()));
        o.put("topUpAdded", Math.round(p.topUpAdded()));
        o.put("topUpRecovered", Math.round(p.topUpRecovered()));
        o.put("pay", Math.round(p.pay()));
        o.put("owedBefore", Math.round(owedBefore));
        o.put("young", young);
        o.put("youngBills", Math.round(youngBills));
        o.put("carries", carries);
        o.put("partnerPaid", Math.round(partnerPaid));
        o.put("features", features);
        o.put("heifersShared", heifersShared);
        o.put("paidToPartner", paidToPartner);
        o.put("topUps", topUps(settled));
        // Recommended carry to next month: what leaves the profit that pays exactly the minimum.
        double target = pct > 0 ? minimum * 100 / pct : 0;
        double lactationCost = herdBills - out + in;
        double carryable = carryable(ym, carryList, bills).stream().mapToDouble(Carryable::left).sum();
        o.put("targetProfit", Math.round(target));
        o.put("carryable", Math.round(carryable));
        o.put("recommendCarry", Math.round(Math.max(0, Math.min(carryable, lactationCost - (milk - target)))));
        o.put("monthOver", !LocalDate.now().isBefore(ym.atEndOfMonth()));
        if (lock != null) {
            // Locked: the agreed figures, whatever has changed in the ledger since.
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("at", lock.getSettledAt().toString());
            st.put("by", lock.getSettledBy() == null ? "" : lock.getSettledBy());
            st.put("notes", lock.getNotes());
            o.put("settled", st);
            o.put("milk", Math.round(nz(lock.getMilk())));
            o.put("herdBills", Math.round(nz(lock.getHerdBills())));
            o.put("carriedIn", Math.round(nz(lock.getCarriedIn())));
            o.put("carriedOut", Math.round(nz(lock.getCarriedOut())));
            o.put("profit", Math.round(nz(lock.getProfit())));
            o.put("share", Math.round(nz(lock.getShare())));
            o.put("minimum", nz(lock.getMinimum()));
            o.put("sharePercent", nz(lock.getSharePercent()));
            o.put("topUpAdded", Math.round(nz(lock.getTopUpAdded())));
            o.put("topUpRecovered", Math.round(nz(lock.getTopUpRecovered())));
            o.put("pay", Math.round(nz(lock.getPay())));
            o.put("youngBills", Math.round(nz(lock.getYoung())));
        } else {
            o.put("settled", null);
        }
        o.put("canReopen", lock != null && settled.get(settled.size() - 1).getMonth().equals(month));
        return o;
    }

    /**
     * What the month's revenue is made of, largest first. Milk sales are booked as one income a day, so
     * they are split by who bought the milk; every other income is a line of its own. Milk income with
     * no delivery behind it stays as its own line, so the lines always add up to the revenue.
     */
    private List<Map<String, Object>> revenue(YearMonth ym, List<Income> incomes) {
        List<Map<String, Object>> out = new ArrayList<>();
        double milkSales = 0;
        for (Income i : incomes) {
            if ("MILK_SALES".equals(i.getCategory())) { milkSales += i.getAmount(); continue; }
            String text = trim(i.getDescription());
            out.add(revenueLine(text.isEmpty() ? trim(i.getCategory()) : text, i.getAmount(), null, i.getDate()));
        }
        double left = milkSales;
        if (milkSales != 0 && dispatchRepository != null) {
            for (Object[] r : dispatchRepository.sumSoldByCustomer(ym.atDay(1), ym.atEndOfMonth())) {
                double litres = r[1] == null ? 0 : ((Number) r[1]).doubleValue();
                double amount = r[2] == null ? 0 : ((Number) r[2]).doubleValue();
                if (amount == 0) continue;
                out.add(revenueLine(r[0] == null ? "Walk-in" : r[0].toString(), amount, litres, null));
                left -= amount;
            }
        }
        if (Math.abs(left) >= 1) out.add(revenueLine("Other milk sales", left, null, null));
        out.sort(Comparator.comparingLong((Map<String, Object> m) -> (Long) m.get("amount")).reversed());
        return out;
    }

    private static Map<String, Object> revenueLine(String label, double amount, Double litres, LocalDate date) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("amount", Math.round(amount));
        m.put("litres", litres == null ? null : Math.round(litres * 10) / 10.0);
        m.put("date", date == null ? null : date.toString());
        return m;
    }

    /** Body: expenseId, amount, toMonth (YYYY-MM, after this month), purpose. */
    @Transactional
    public Map<String, Object> carry(String month, Map<String, Object> body) {
        YearMonth from = parse(month);
        notSettled(month);
        carryOn();
        Long expenseId = body.get("expenseId") instanceof Number n ? n.longValue() : null;
        Expense bill = expenseId == null ? null : expenseRepository.findById(expenseId)
                .orElseThrow(() -> new NoSuchElementException("Bill " + expenseId + " not found"));
        double amount;
        try {
            amount = Math.round(Double.parseDouble(String.valueOf(body.get("amount"))));
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Enter the amount");
        }
        if (amount <= 0) throw new IllegalArgumentException("Enter the amount");
        if (bill != null && amount > bill.getAmount() + 0.5) throw new IllegalArgumentException("More than the bill");
        YearMonth to = parse(String.valueOf(body.get("toMonth")));
        if (!to.isAfter(from)) throw new IllegalArgumentException("Carry it to a later month");
        notSettled(to.toString());

        CarryForward c = new CarryForward();
        c.setExpenseId(expenseId);
        c.setSourceDate(bill == null ? null : bill.getDate());
        String purpose = body.get("purpose") == null ? "" : body.get("purpose").toString().trim();
        if (purpose.isEmpty() && bill != null) purpose = trim(bill.getDescription());
        c.setPurpose(purpose.length() > 300 ? purpose.substring(0, 300) : purpose);
        c.setAmount(amount);
        c.setFromMonth(month);
        c.setToMonth(to.toString());
        c.setCreatedAt(LocalDateTime.now());
        c.setCreatedBy(currentUser());
        carryRepository.save(c);
        return sheet(month);
    }

    /** A feed or fodder bill of the lactation side and how much of it can still be carried out. */
    record Carryable(Expense bill, double left) {}

    /** Feed and fodder bills of the lactation side, largest first, less what is already carried out. */
    private List<Carryable> carryable(YearMonth ym, List<CarryForward> carryList, List<Bill> bills) {
        Map<Long, Double> carried = new HashMap<>();
        for (CarryForward c : carryList) {
            if (c.isCancelled() || c.isAlreadyInLedger() || c.getExpenseId() == null || !ym.toString().equals(c.getFromMonth())) continue;
            carried.merge(c.getExpenseId(), c.getAmount(), Double::sum);
        }
        List<Carryable> out = new ArrayList<>();
        for (Bill b : bills) {
            if (!CostSide.HERD.equals(b.side()) || !("FEED".equals(b.group()) || "FODDER".equals(b.group()))) continue;
            double left = Math.round(b.expense().getAmount() - carried.getOrDefault(b.expense().getId(), 0.0));
            if (left > 0) out.add(new Carryable(b.expense(), left));
        }
        out.sort(Comparator.comparingDouble(Carryable::left).reversed());
        return out;
    }

    /**
     * Carries this amount to next month, taken from the month's largest feed and fodder bills first
     * (each part is a carry-forward with that bill's date and description). Body: amount.
     */
    @Transactional
    public Map<String, Object> carryAmount(String month, Map<String, Object> body) {
        YearMonth ym = parse(month);
        notSettled(month);
        carryOn();
        String next = ym.plusMonths(1).toString();
        notSettled(next);
        double amount;
        try {
            amount = Math.round(Double.parseDouble(String.valueOf(body.get("amount"))));
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Enter the amount");
        }
        if (amount <= 0) throw new IllegalArgumentException("Enter the amount");
        List<Carryable> bills = carryable(ym, carryRepository.findByFromMonthOrToMonthOrderByIdAsc(month, month), bills(ym));
        double total = bills.stream().mapToDouble(Carryable::left).sum();
        if (amount > total + 0.5) throw new IllegalArgumentException("More than the feed and fodder bills (" + Math.round(total) + ")");
        double left = amount;
        for (Carryable b : bills) {
            if (left <= 0) break;
            double part = Math.min(left, b.left());
            CarryForward c = new CarryForward();
            c.setExpenseId(b.bill().getId());
            c.setSourceDate(b.bill().getDate());
            String purpose = trim(b.bill().getDescription());
            c.setPurpose(purpose.length() > 300 ? purpose.substring(0, 300) : purpose);
            c.setAmount(part);
            c.setFromMonth(month);
            c.setToMonth(next);
            c.setCreatedAt(LocalDateTime.now());
            c.setCreatedBy(currentUser());
            carryRepository.save(c);
            left -= part;
        }
        return sheet(month);
    }

    /** Carries what is left of each chosen bill to next month, in one go. Body: expenseIds. */
    @Transactional
    public Map<String, Object> carryBills(String month, Map<String, Object> body) {
        YearMonth ym = parse(month);
        notSettled(month);
        carryOn();
        String next = ym.plusMonths(1).toString();
        notSettled(next);
        Set<Long> ids = new HashSet<>();
        if (body.get("expenseIds") instanceof Collection<?> list) {
            for (Object o : list) if (o instanceof Number n) ids.add(n.longValue());
        }
        if (ids.isEmpty()) throw new IllegalArgumentException("Choose the bills");
        List<CarryForward> carryList = carryRepository.findByFromMonthOrToMonthOrderByIdAsc(month, month);
        Map<Long, Double> carried = new HashMap<>();
        for (CarryForward c : carryList) {
            if (c.isCancelled() || c.isAlreadyInLedger() || c.getExpenseId() == null || !month.equals(c.getFromMonth())) continue;
            carried.merge(c.getExpenseId(), c.getAmount(), Double::sum);
        }
        int done = 0;
        for (Bill b : bills(ym)) {
            Expense e = b.expense();
            if (!ids.contains(e.getId()) || !CostSide.HERD.equals(b.side())) continue;
            double left = Math.round(e.getAmount() - carried.getOrDefault(e.getId(), 0.0));
            if (left <= 0) continue;
            CarryForward c = new CarryForward();
            c.setExpenseId(e.getId());
            c.setSourceDate(e.getDate());
            String purpose = trim(e.getDescription());
            if (purpose.isEmpty()) purpose = e.getCategory() == null ? "" : e.getCategory();
            c.setPurpose(purpose.length() > 300 ? purpose.substring(0, 300) : purpose);
            c.setAmount(left);
            c.setFromMonth(month);
            c.setToMonth(next);
            c.setCreatedAt(LocalDateTime.now());
            c.setCreatedBy(currentUser());
            carryRepository.save(c);
            done++;
        }
        if (done == 0) throw new IllegalArgumentException("Nothing left to carry on those bills");
        return sheet(month);
    }

    /**
     * Marks a bill of this month as the part of an earlier month's bill carried in (a bill split by hand).
     * Body: expenseId, fromMonth (YYYY-MM, before this month), purpose. No total changes.
     */
    @Transactional
    public Map<String, Object> carriedIn(String month, Map<String, Object> body) {
        YearMonth to = parse(month);
        notSettled(month);
        carryOn();
        Long expenseId = body.get("expenseId") instanceof Number n ? n.longValue() : null;
        if (expenseId == null) throw new IllegalArgumentException("Choose the bill");
        Expense bill = expenseRepository.findById(expenseId)
                .orElseThrow(() -> new NoSuchElementException("Bill " + expenseId + " not found"));
        if (bill.getDate() == null || !YearMonth.from(bill.getDate()).equals(to)) {
            throw new IllegalArgumentException("The bill is not in " + month);
        }
        YearMonth from = parse(String.valueOf(body.get("fromMonth")));
        if (!from.isBefore(to)) throw new IllegalArgumentException("Choose an earlier month");
        boolean marked = carryRepository.findByFromMonthOrToMonthOrderByIdAsc(month, month).stream()
                .anyMatch(c -> c.isAlreadyInLedger() && !c.isCancelled() && expenseId.equals(c.getExpenseId()));
        if (marked) throw new IllegalArgumentException("Already marked as carried in");

        CarryForward c = new CarryForward();
        c.setExpenseId(expenseId);
        c.setSourceDate(bill.getDate());
        String purpose = body.get("purpose") == null ? "" : body.get("purpose").toString().trim();
        if (purpose.isEmpty()) purpose = trim(bill.getDescription());
        c.setPurpose(purpose.length() > 300 ? purpose.substring(0, 300) : purpose);
        c.setAmount((double) Math.round(bill.getAmount()));
        c.setFromMonth(from.toString());
        c.setToMonth(month);
        c.setInLedger(true);
        c.setCreatedAt(LocalDateTime.now());
        c.setCreatedBy(currentUser());
        carryRepository.save(c);
        return sheet(month);
    }

    private static final java.util.regex.Pattern BILL_NO =
            java.util.regex.Pattern.compile("bill\\s*no\\.?\\s*[:#-]?\\s*(\\w+)", java.util.regex.Pattern.CASE_INSENSITIVE);

    static String billNoOf(String text) {
        if (text == null) return null;
        java.util.regex.Matcher m = BILL_NO.matcher(text);
        return m.find() ? m.group(1) : null;
    }

    /**
     * The original bill behind a carried-in line: the supplier's bill from the store (by its bill number in the
     * description) with its lines, every ledger payment that names that bill, and the balance left.
     */
    public Map<String, Object> billOf(Long carryId) {
        CarryForward c = carryRepository.findById(carryId).orElseThrow(() -> new NoSuchElementException("Not found"));
        Expense e = c.getExpenseId() == null ? null : expenseRepository.findById(c.getExpenseId()).orElse(null);
        String billNo = billNoOf(e == null ? c.getPurpose() : e.getDescription());
        if (billNo == null) billNo = billNoOf(c.getPurpose());
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("billNo", billNo);

        StorePurchase purchase = billNo == null || purchaseRepository == null ? null
                : purchaseRepository.findByBillNo(billNo).stream().findFirst().orElse(null);
        Double total = null;
        if (purchase != null) {
            total = purchase.getTotal() == null ? null : purchase.getTotal().doubleValue();
            o.put("supplier", purchase.getSupplier() == null ? null : purchase.getSupplier().getName());
            o.put("date", purchase.getPurchaseDate() == null ? null : purchase.getPurchaseDate().toString());
            List<Map<String, Object>> lines = new ArrayList<>();
            for (StorePurchaseLine l : purchase.getLines()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("item", l.getItem() == null ? null : l.getItem().getName());
                m.put("qty", l.getQty() == null ? null : l.getQty().doubleValue());
                m.put("unitCost", l.getUnitCost() == null ? null : Math.round(l.getUnitCost().doubleValue()));
                m.put("amount", l.getLineTotal() == null ? null : Math.round(l.getLineTotal().doubleValue()));
                lines.add(m);
            }
            o.put("lines", lines);
        }

        // Payments: ledger bills naming this bill number (or just this line's bill when there is none).
        List<Expense> paid = new ArrayList<>();
        if (billNo != null) {
            final String no = billNo;
            for (Expense x : expenseRepository.findByDescriptionContainingIgnoreCase(billNo)) {
                if (no.equalsIgnoreCase(billNoOf(x.getDescription()))) paid.add(x);
            }
        }
        if (paid.isEmpty() && e != null) paid.add(e);
        paid.sort(Comparator.comparing(Expense::getDate, Comparator.nullsLast(Comparator.naturalOrder())));
        List<Map<String, Object>> payments = new ArrayList<>();
        double paidTotal = 0;
        for (Expense x : paid) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", x.getId());
            m.put("date", x.getDate() == null ? null : x.getDate().toString());
            m.put("amount", Math.round(x.getAmount()));
            m.put("description", x.getDescription());
            m.put("thisLine", e != null && e.getId().equals(x.getId()));
            payments.add(m);
            paidTotal += x.getAmount();
        }
        o.put("payments", payments);
        o.put("paid", Math.round(paidTotal));
        o.put("total", total == null ? null : Math.round(total));
        o.put("balance", total == null ? null : Math.round(total - paidTotal));
        return o;
    }

    /** What cancelling a carry-forward would do to each month it touches: lactation costs and pay, now and after. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> cancelPreview(Long id) {
        CarryForward c = carryRepository.findById(id).orElseThrow(() -> new NoSuchElementException("Not found"));
        List<String> months = c.isAlreadyInLedger() || c.getFromMonth().equals(c.getToMonth())
                ? List.of(c.getToMonth()) : List.of(c.getFromMonth(), c.getToMonth());
        List<Map<String, Object>> out = new ArrayList<>();
        for (String m : months) {
            Map<String, Object> now = sheet(m), after = sheet(m, id);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", m);
            row.put("lactationNow", lactation(now));
            row.put("lactationAfter", lactation(after));
            row.put("payNow", Math.max(0L, ((Number) now.get("share")).longValue()));
            row.put("payAfter", Math.max(0L, ((Number) after.get("share")).longValue()));
            row.put("locked", now.get("settled") != null);
            out.add(row);
        }
        return out;
    }

    private static long lactation(Map<String, Object> s) {
        return ((Number) s.get("herdBills")).longValue() - ((Number) s.get("carriedOut")).longValue()
                + ((Number) s.get("carriedIn")).longValue();
    }

    /**
     * Cancels a carry-forward: admin only (the controller checks), with a reason, while the months it
     * touches are open. It stays on record, struck through; nothing is deleted.
     */
    @Transactional
    public Map<String, Object> cancelCarry(String month, Long id, String reason) {
        CarryForward c = carryRepository.findById(id).orElseThrow(() -> new NoSuchElementException("Not found"));
        if (c.isCancelled()) throw new IllegalArgumentException("Already cancelled");
        String why = reason == null ? "" : reason.trim();
        if (why.isEmpty()) throw new IllegalArgumentException("Give the reason");
        if (!c.isAlreadyInLedger()) notSettled(c.getFromMonth());
        notSettled(c.getToMonth());
        c.setCancelledAt(LocalDateTime.now());
        c.setCancelledBy(currentUser());
        c.setCancelReason(why.length() > 500 ? why.substring(0, 500) : why);
        carryRepository.save(c);
        return sheet(month);
    }

    @Transactional
    public Map<String, Object> settle(String month, String notes) {
        parse(month);
        notSettled(month);
        if (!feature("monthlyMeeting")) throw new IllegalArgumentException("The monthly meeting is turned off in Settings");
        Map<String, Object> s = sheet(month);
        SalaryRule rule = partnerRule();
        MonthSettlement m = new MonthSettlement();
        m.setMonth(month);
        m.setStaffId(rule == null ? null : rule.getStaffId());
        m.setMilk(num(s.get("milk")));
        m.setHerdBills(num(s.get("herdBills")));
        m.setCarriedIn(num(s.get("carriedIn")));
        m.setCarriedOut(num(s.get("carriedOut")));
        m.setProfit(num(s.get("profit")));
        m.setSharePercent(num(s.get("sharePercent")));
        m.setShare(num(s.get("share")));
        m.setMinimum(num(s.get("minimum")));
        m.setTopUpAdded(num(s.get("topUpAdded")));
        m.setTopUpRecovered(num(s.get("topUpRecovered")));
        m.setPay(num(s.get("pay")));
        m.setYoung(num(s.get("youngBills")));
        m.setSettledAt(LocalDateTime.now());
        m.setSettledBy(currentUser());
        String n = notes == null ? null : notes.trim();
        m.setNotes(n == null || n.isEmpty() ? null : n.length() > 2000 ? n.substring(0, 2000) : n);
        settlementRepository.save(m);
        return sheet(month);
    }

    /** Is the month locked by its monthly meeting? */
    public boolean isLocked(YearMonth ym) {
        return settlementRepository.findByMonth(ym.toString()).isPresent();
    }

    /** The pay a month carries: the agreed pay once settled, else the minimum (the partner's floor). */
    public double payFor(YearMonth ym) {
        MonthSettlement s = settlementRepository.findByMonth(ym.toString()).orElse(null);
        if (s != null) return nz(s.getPay());
        SalaryRule rule = partnerRule();
        return rule != null && rule.getAuditAmount() != null ? rule.getAuditAmount() : 0;
    }

    /** Carry-forwards into or out of a month. */
    public List<CarryForward> carries(YearMonth ym) {
        return carryRepository.findByFromMonthOrToMonthOrderByIdAsc(ym.toString(), ym.toString());
    }

    /** Only the latest settled month: later months' top-ups depend on it. */
    @Transactional
    public Map<String, Object> reopen(String month) {
        List<MonthSettlement> all = settlementRepository.findAllByOrderByMonthAsc();
        if (all.isEmpty() || !all.get(all.size() - 1).getMonth().equals(month)) {
            throw new IllegalArgumentException("Only the latest locked month can be unlocked");
        }
        settlementRepository.delete(all.get(all.size() - 1));
        return sheet(month);
    }

    /** The settled pay for a month, for the salary screens; null when the month is not settled. */
    public MonthSettlement settled(String month) {
        return settlementRepository.findByMonth(month).orElse(null);
    }

    // ---------------------------------------------------------------- helpers

    /** Each settled month's top-up, with what has been recovered of the top-ups so far (oldest first). */
    static List<Map<String, Object>> topUps(List<MonthSettlement> settled) {
        double recovered = 0;
        for (MonthSettlement s : settled) recovered += nz(s.getTopUpRecovered());
        List<Map<String, Object>> out = new ArrayList<>();
        for (MonthSettlement s : settled) {
            double added = nz(s.getTopUpAdded());
            if (added <= 0) continue;
            double back = Math.min(added, recovered);
            recovered -= back;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("month", s.getMonth());
            m.put("amount", Math.round(added));
            m.put("recovered", Math.round(back));
            out.add(m);
        }
        return out;
    }

    /** The profit-sharing partner: the first Dynamic salary rule. */
    private SalaryRule partnerRule() {
        return ruleRepository.findAll().stream().filter(r -> "DYNAMIC".equals(r.getType()))
                .min(Comparator.comparing(SalaryRule::getId)).orElse(null);
    }

    private Staff partnerOf(SalaryRule rule) {
        return rule == null ? null : staffRepository.findById(rule.getStaffId()).orElse(null);
    }

    /** The partner's own salary entry: paid out of the share, so not a bill against it. */
    static boolean isPartnerPay(Expense e, String group, Staff partner, SalaryRule rule) {
        if (partner == null || !"LABOUR".equals(group)) return false;
        String text = (trim(e.getDescription()) + " " + trim(e.getPaidBy())).toLowerCase(Locale.ROOT);
        String first = partner.getName() == null ? "" : partner.getName().trim().split("\\s+")[0].toLowerCase(Locale.ROOT);
        if (first.length() >= 3 && text.contains(first)) return true;
        return rule != null && rule.getBankName() != null && text.contains(rule.getBankName().toLowerCase(Locale.ROOT));
    }

    private static Map<String, Object> line(Expense e, String group) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.getId());
        m.put("date", e.getDate().toString());
        m.put("category", trim(e.getCategory()));
        m.put("description", e.getDescription());
        m.put("amount", Math.round(e.getAmount()));
        m.put("group", group);
        m.put("feedType", CostSide.feedType(e));
        m.put("herdId", e.getHerdId());
        return m;
    }

    private static Map<String, Object> carryView(CarryForward c) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.getId());
        m.put("expenseId", c.getExpenseId());
        m.put("sourceDate", c.getSourceDate() == null ? null : c.getSourceDate().toString());
        m.put("purpose", c.getPurpose());
        m.put("amount", Math.round(c.getAmount()));
        m.put("fromMonth", c.getFromMonth());
        m.put("toMonth", c.getToMonth());
        m.put("by", c.getCreatedBy());
        m.put("inLedger", c.isAlreadyInLedger());
        m.put("cancelled", c.isCancelled());
        if (c.isCancelled()) {
            m.put("cancelledAt", c.getCancelledAt().toString());
            m.put("cancelledBy", c.getCancelledBy());
            m.put("cancelReason", c.getCancelReason());
        }
        return m;
    }

    private void notSettled(String month) {
        if (settlementRepository.findByMonth(month).isPresent()) {
            throw new IllegalArgumentException(month + " is locked (monthly meeting held). An admin can unlock it.");
        }
    }

    private static YearMonth parse(String month) {
        try {
            return YearMonth.parse(month);
        } catch (DateTimeParseException | NullPointerException ex) {
            throw new IllegalArgumentException("Choose the month");
        }
    }

    private static double nz(Double d) { return d == null ? 0 : d; }
    private static Double num(Object o) { return o instanceof Number n ? n.doubleValue() : 0.0; }
    private static String trim(String s) { return s == null ? "" : s.trim(); }

    private static String currentUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth == null ? "system" : auth.getName();
    }
}
