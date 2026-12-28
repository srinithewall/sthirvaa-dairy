package com.dairy.service;

import com.dairy.model.*;
import com.dairy.repo.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * The Breakeven plan: where the cattle business stands and what each next goal takes.
 *
 *   - Months: cash, exactly as the ledger has it (cattle only, unaccounted left out): milk earned (milk
 *     sent to customers) against what was paid out. Feed, salary, vet and transport are running costs;
 *     building, equipment, deaths and animal purchases are one-offs, listed apart.
 *   - A normal month: what running the farm costs when nothing is bought in bulk. Salary is the last
 *     month's, vet and transport the 90-day average, fodder the 90-day average of the fodder bills
 *     (dry fodder, green fodder, bran; see CostSide). Concentrate comes from the ration plan on the
 *     screen, which prices every cow's daily feed; the 90-day average of all feed bills is sent too.
 *     Only the milking herd's bills count; calves and heifers (the owner's) are a line of their own.
 *   - The herd: every active cow's milk over the last 30 days, the median price paid for a cow, and the
 *     money put in so far (cattle bought + every expense except deaths - milk earned).
 *   - Pace: litres a day sold, month by month, as a straight-line trend (litres a day gained a month).
 *   - Milestones: the farm's saved goals, or a starting set built from its own numbers.
 */
@Service
public class BreakevenService {

    static final List<String> RUNNING = List.of("FEED", "LABOUR", "VET", "TRANSPORT");
    private static final Set<String> BATCH_TYPES = Set.of("CHICKEN", "DUCK", "FISH", "QUAIL");
    private static final Set<String> CATTLE_ASSETS = Set.of("cow", "calf", "heifer", "buffalo", "bull");

    @Autowired private ExpenseRepository expenseRepository;
    @Autowired private MilkDispatchRepository dispatchRepository;
    @Autowired private MilkRecordRepository milkRecordRepository;
    @Autowired private HerdRepository herdRepository;
    @Autowired private AssetRepository assetRepository;
    @Autowired private FarmMilestoneRepository milestoneRepository;
    @Autowired private CustomerRepository customerRepository;
    @Autowired private HerdEventRepository herdEventRepository;

    /** Plain inputs, so the arithmetic can be tested without a database. */
    /** A cattle bill: its cost group, feed type (feed bills only) and side (CostSide.HERD or YOUNG). */
    record Cost(LocalDate date, String group, double amount, String feedType, String side) {
        Cost(LocalDate date, String group, double amount) { this(date, group, amount, null, CostSide.HERD); }
        /** A herd-side bill whose feed type is read from its text. */
        Cost(LocalDate date, String group, double amount, String text) {
            this(date, group, amount, "FEED".equals(group) ? CostSide.guessFeedType(text) : null, CostSide.HERD);
        }
        boolean herd() { return CostSide.HERD.equals(side); }
    }
    record Sold(LocalDate date, double litres, double amount) {}
    record Milked(Long herdId, LocalDate date, double litres) {}
    record Animal(Long id, String name, String stage) {}

    public Map<String, Object> report(int monthsBack) {
        LocalDate today = LocalDate.now();
        LocalDate from = YearMonth.from(today).minusMonths(Math.max(1, monthsBack) - 1L).atDay(1);

        Set<Long> batchIds = new HashSet<>();
        List<Animal> animals = new ArrayList<>();
        Map<Long, String> names = new HashMap<>();
        for (Herd h : herdRepository.findAll()) {
            String type = h.getAnimalType() == null ? "" : h.getAnimalType().toUpperCase();
            if (BATCH_TYPES.contains(type)) { batchIds.add(h.getId()); continue; }
            names.put(h.getId(), name(h));
            if (!"ACTIVE".equalsIgnoreCase(h.getStatus())) continue;
            String st = h.getAnimalStatus() == null ? "" : h.getAnimalStatus().toUpperCase();
            animals.add(new Animal(h.getId(), name(h), st.equals("CALF") || st.equals("HEIFER") ? st : "COW"));
        }

        // All time: the money put in so far needs every expense and every litre sold.
        List<Herd> allHerds = herdRepository.findAll();
        Map<Long, CostSide.Animal> cattle = CostSide.animals(allHerds, herdEventRepository.findAll());
        CostSide.Youth youth = CostSide.youth(cattle);
        List<Cost> costs = new ArrayList<>();
        List<Expense> youngBills = new ArrayList<>();
        for (Expense x : expenseRepository.findAll()) {
            if (x.getAmount() == null || x.getDate() == null) continue;
            String category = x.getCategory() == null ? "" : x.getCategory().trim();
            boolean poultry = "POULTRY".equalsIgnoreCase(x.getSegment()) || "poultry".equalsIgnoreCase(category)
                    || (x.getHerdId() != null && batchIds.contains(x.getHerdId()));
            if (poultry) continue;
            String group = CostTrackerService.groupOf(category);
            String side = CostSide.side(x, youth);
            // Unaccounted bills stay out, except the owner's young-stock bills (kept out of the
            // partner's share that way before there was a side to pick).
            if (x.isUnaccounted() && !(CostSide.YOUNG.equals(side) && !"DEATHS".equals(group))) continue;
            costs.add(new Cost(x.getDate(), group, x.getAmount(), CostSide.feedType(x), side));
            if (CostSide.YOUNG.equals(side) && !"DEATHS".equals(group)) youngBills.add(x);
        }
        List<Sold> sold = new ArrayList<>();
        for (MilkDispatch d : dispatchRepository.findAll()) {
            if (!"CUSTOMER".equalsIgnoreCase(d.getDispatchType()) || d.getQuantity() == null || d.getDate() == null) continue;
            sold.add(new Sold(d.getDate(), d.getQuantity(), d.getTotalAmount() == null ? 0 : d.getTotalAmount()));
        }
        List<Milked> milked = new ArrayList<>();
        for (MilkRecord r : milkRecordRepository.findByDateBetween(today.minusDays(29), today)) {
            if (r.getHerd() != null && r.getQuantity() != null) milked.add(new Milked(r.getHerd().getId(), r.getDate(), r.getQuantity()));
        }
        List<Double> cowPrices = new ArrayList<>();
        double cattleBought = 0;
        for (Asset a : assetRepository.findAll()) {
            String cat = a.getCategory() == null ? "" : a.getCategory().trim().toLowerCase();
            if (!CATTLE_ASSETS.contains(cat) || a.getValue() == null || a.getValue() <= 0) continue;
            cattleBought += a.getValue();
            if (cat.equals("cow")) cowPrices.add(a.getValue());
        }

        Map<String, Object> out = compute(today, from, costs, sold, milked, animals, names, cowPrices, cattleBought);
        // Selling direct: the best rate a customer is set up at, when it beats what milk earns now.
        double direct = 0;
        for (Customer c : customerRepository.findAll()) {
            if (c.getDefaultRate() != null) direct = Math.max(direct, c.getDefaultRate());
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> now = (Map<String, Object>) out.get("now");
        now.put("directPrice", direct > (Double) now.get("price") ? direct : null);
        out.put("young", young(cattle, CostSide.raisingCost(youngBills, cattle), today));
        out.put("milestones", milestones(out));
        return out;
    }

    /** The calves and heifers on the farm now, and what each has cost to raise so far. */
    static List<Map<String, Object>> young(Map<Long, CostSide.Animal> cattle, Map<Long, Double> cost, LocalDate today) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (CostSide.Animal a : cattle.values()) {
            if (!a.active() || !a.youngOn(today)) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("herdId", a.id());
            m.put("name", a.name());
            m.put("stage", a.status());
            m.put("cost", cost.getOrDefault(a.id(), 0.0));
            out.add(m);
        }
        out.sort(Comparator.comparingDouble((Map<String, Object> m) -> (Double) m.get("cost")).reversed());
        return out;
    }

    static Map<String, Object> compute(LocalDate today, LocalDate from, List<Cost> costs, List<Sold> sold,
                                       List<Milked> milked, List<Animal> animals, Map<Long, String> names,
                                       List<Double> cowPrices, double cattleBought) {
        YearMonth current = YearMonth.from(today);
        YearMonth start = sold.stream().map(s -> YearMonth.from(s.date())).min(Comparator.naturalOrder()).orElse(current);
        if (start.isBefore(YearMonth.from(from))) start = YearMonth.from(from);

        List<Map<String, Object>> months = new ArrayList<>();
        for (YearMonth m = start; !m.isAfter(current); m = m.plusMonths(1)) {
            LocalDate mFrom = m.atDay(1);
            LocalDate mTo = m.equals(current) ? today : m.atEndOfMonth();
            Map<String, Double> paid = new LinkedHashMap<>();
            for (String g : RUNNING) paid.put(g, 0.0);
            double oneOff = 0, young = 0;
            for (Cost c : costs) {
                if (c.date().isBefore(mFrom) || c.date().isAfter(mTo)) continue;
                if (!c.herd()) young += c.amount();
                else if (RUNNING.contains(c.group())) paid.merge(c.group(), c.amount(), Double::sum);
                else oneOff += c.amount();
            }
            double litres = 0, revenue = 0;
            for (Sold s : sold) {
                if (s.date().isBefore(mFrom) || s.date().isAfter(mTo)) continue;
                litres += s.litres();
                revenue += s.amount();
            }
            double running = paid.values().stream().mapToDouble(Double::doubleValue).sum();
            int days = mTo.getDayOfMonth();
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", m.toString());
            row.put("from", mFrom);
            row.put("to", mTo);
            row.put("partial", m.equals(current) && !today.equals(m.atEndOfMonth()));
            row.put("days", days);
            row.put("litresSold", litres);
            row.put("litresPerDay", litres / days);
            row.put("revenue", revenue);
            row.put("price", litres > 0 ? revenue / litres : 0);
            row.put("paid", paid);
            row.put("running", running);
            row.put("oneOff", oneOff);
            row.put("young", young);
            row.put("profit", revenue - running);
            months.add(row);
        }

        // A normal month.
        LocalDate d90 = today.minusDays(89);
        double vet90 = 0, fodder90 = 0, feed90 = 0, young90 = 0;
        for (Cost c : costs) {
            if (c.date().isBefore(d90) || c.date().isAfter(today)) continue;
            if (!c.herd()) {
                if (!c.group().equals("DEATHS")) young90 += c.amount();
                continue;
            }
            if (c.group().equals("VET") || c.group().equals("TRANSPORT")) vet90 += c.amount();
            if (c.group().equals("FEED")) {
                feed90 += c.amount();
                if (c.feedType() != null && CostSide.FODDER.contains(c.feedType())) fodder90 += c.amount();
            }
        }
        // Salary is paid at the month end: the latest complete month that has any.
        double salary = 0;
        for (int i = 1; i <= 3 && salary == 0; i++) {
            YearMonth m = current.minusMonths(i);
            for (Cost c : costs) {
                if (c.herd() && c.group().equals("LABOUR") && YearMonth.from(c.date()).equals(m)) salary += c.amount();
            }
        }
        Map<String, Object> normal = new LinkedHashMap<>();
        normal.put("salary", salary);
        normal.put("vet", vet90 / 3);
        normal.put("fodder", fodder90 / 3);
        normal.put("feedBills", feed90 / 3);
        normal.put("young", young90 / 3);

        // Selling now: the last 30 days, ending yesterday until today's milk is in.
        LocalDate end = sold.stream().anyMatch(s -> s.date().equals(today)) ? today : today.minusDays(1);
        LocalDate d30 = end.minusDays(29);
        double l30 = 0, r30 = 0;
        for (Sold s : sold) {
            if (s.date().isBefore(d30) || s.date().isAfter(end)) continue;
            l30 += s.litres();
            r30 += s.amount();
        }
        Map<String, Object> now = new LinkedHashMap<>();
        now.put("litresPerDay", l30 / 30);
        now.put("price", l30 > 0 ? r30 / l30 : 0);
        now.put("trendPerMonth", trend(months));

        // The herd: each active animal's milk over the last 30 days.
        Map<Long, Double> litresBy = new HashMap<>();
        Map<Long, Set<LocalDate>> daysBy = new HashMap<>();
        Set<Long> lastWeek = new HashSet<>();
        for (Milked r : milked) {
            litresBy.merge(r.herdId(), r.litres(), Double::sum);
            daysBy.computeIfAbsent(r.herdId(), k -> new HashSet<>()).add(r.date());
            if (!r.date().isBefore(today.minusDays(6))) lastWeek.add(r.herdId());
        }
        List<Map<String, Object>> herd = new ArrayList<>();
        Set<Long> listed = new HashSet<>();
        for (Animal a : animals) {
            listed.add(a.id());
            herd.add(cow(a.id(), a.name(), a.stage(), litresBy, daysBy, lastWeek));
        }
        // Milked this month but no longer active (sold, died): still part of the litres.
        for (Long id : litresBy.keySet()) {
            if (!listed.contains(id)) herd.add(cow(id, names.getOrDefault(id, "#" + id), "GONE", litresBy, daysBy, lastWeek));
        }
        herd.sort(Comparator.comparingDouble((Map<String, Object> c) -> (Double) c.get("litresPerDay")).reversed());

        double earnedAll = sold.stream().mapToDouble(Sold::amount).sum();
        double spentAll = costs.stream().filter(c -> !c.group().equals("DEATHS")).mapToDouble(Cost::amount).sum();
        List<Double> prices = new ArrayList<>(cowPrices);
        Collections.sort(prices);
        Map<String, Object> money = new LinkedHashMap<>();
        money.put("cattleBought", cattleBought);
        money.put("spent", spentAll);
        money.put("earned", earnedAll);
        money.put("putIn", Math.max(0, cattleBought + spentAll - earnedAll));
        money.put("cowPrice", prices.isEmpty() ? null : prices.get(prices.size() / 2));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("today", today);
        out.put("months", months);
        out.put("normal", normal);
        out.put("now", now);
        out.put("herd", herd);
        out.put("money", money);
        return out;
    }

    private static Map<String, Object> cow(Long id, String name, String stage, Map<Long, Double> litresBy,
                                           Map<Long, Set<LocalDate>> daysBy, Set<Long> lastWeek) {
        Map<String, Object> c = new LinkedHashMap<>();
        Set<LocalDate> d = daysBy.get(id);
        c.put("herdId", id);
        c.put("name", name);
        c.put("stage", stage);
        c.put("milking", lastWeek.contains(id));
        c.put("litresPerDay", d == null ? 0.0 : litresBy.get(id) / d.size());
        return c;
    }

    /**
     * Litres a day gained per month: a straight line through the last four months' litres a day sold
     * (the month in progress counts). Null with under two months.
     */
    static Double trend(List<Map<String, Object>> months) {
        List<Map<String, Object>> last = months.subList(Math.max(0, months.size() - 4), months.size());
        int n = last.size();
        if (n < 2) return null;
        double sx = 0, sy = 0, sxy = 0, sxx = 0;
        for (int i = 0; i < n; i++) {
            double y = (Double) last.get(i).get("litresPerDay");
            sx += i; sy += y; sxy += i * y; sxx += (double) i * i;
        }
        return (n * sxy - sx * sy) / (n * sxx - sx * sx);
    }

    // ---------------------------------------------------------------- milestones

    public List<Map<String, Object>> milestones(Map<String, Object> report) {
        List<FarmMilestone> saved = milestoneRepository.findAllByOrderBySortOrderAscIdAsc();
        if (!saved.isEmpty()) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (FarmMilestone m : saved) {
                Map<String, Object> o = milestone(m.getName(), m.getKind(), m.getTarget(), m.getNote(), m.getLegal());
                o.put("targetDate", m.getTargetDate() == null ? null : m.getTargetDate().toString());
                o.put("achieved", Boolean.TRUE.equals(m.getAchieved()));
                out.add(o);
            }
            return out;
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> normal = (Map<String, Object>) report.get("normal");
        @SuppressWarnings("unchecked")
        Map<String, Object> money = (Map<String, Object>) report.get("money");
        return defaults((Double) normal.get("salary"), (Double) money.get("putIn"));
    }

    /** The starting set, from the farm's own numbers. Saved as soon as one is edited. */
    static List<Map<String, Object>> defaults(double salary, double putIn) {
        double payback = Math.ceil(putIn / 60 / 1000.0) * 1000.0;
        return List.of(
                milestone("Breakeven", "PROFIT", 0.0, "Milk pays all monthly costs", null),
                milestone("Hire a helper", "PROFIT", 15000.0, "Helper ₹15,000 a month",
                        "Selling direct: milk lab certificate + FSSAI registration"),
                milestone("₹20,000 profit", "PROFIT", 35000.0, "After the helper's pay", null),
                milestone("100 L a day", "LITRES", 100.0, "Buy cows that have just calved", null),
                milestone("Investment back in 5 years", "PROFIT", 15000.0 + payback, "After the helper's pay", null),
                milestone("Processing unit", "LITRES", 300.0, "Curd, paneer, ghee · ₹10-15 lakh",
                        "FSSAI State licence · GST · KSPCB consent · trade licence"));
    }

    private static Map<String, Object> milestone(String name, String kind, Double target, String note, String legal) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("kind", kind);
        m.put("target", target);
        m.put("note", note);
        m.put("legal", legal);
        m.put("targetDate", null);
        m.put("achieved", false);
        return m;
    }

    /** Replaces the plan's milestones with this list, in this order. */
    @Transactional
    public void saveMilestones(List<Map<String, Object>> list) {
        milestoneRepository.deleteAllInBatch();
        int i = 0;
        for (Map<String, Object> in : list) {
            FarmMilestone m = new FarmMilestone();
            m.setSortOrder(i++);
            m.setName(String.valueOf(in.getOrDefault("name", "Milestone")).trim());
            m.setKind("LITRES".equals(in.get("kind")) ? "LITRES" : "PROFIT");
            m.setTarget(in.get("target") instanceof Number n ? n.doubleValue() : 0.0);
            m.setNote(text(in.get("note")));
            m.setLegal(text(in.get("legal")));
            m.setTargetDate(date(in.get("targetDate")));
            m.setAchieved(Boolean.TRUE.equals(in.get("achieved")));
            milestoneRepository.save(m);
        }
    }

    private static java.time.LocalDate date(Object o) {
        if (o == null || o.toString().isBlank()) return null;
        try { return java.time.LocalDate.parse(o.toString().trim().substring(0, Math.min(10, o.toString().trim().length()))); }
        catch (Exception e) { return null; }
    }

    private static String text(Object o) {
        if (o == null) return null;
        String s = o.toString().trim();
        return s.isEmpty() ? null : s.length() > 1000 ? s.substring(0, 1000) : s;
    }

    private static String name(Herd h) {
        String n = h.getAnimalName();
        return n != null && !n.isBlank() ? n.trim() : h.getTagNumber();
    }
}
