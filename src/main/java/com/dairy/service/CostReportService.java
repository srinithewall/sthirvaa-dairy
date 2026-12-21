package com.dairy.service;

import com.dairy.model.*;
import com.dairy.model.bank.CarryForward;
import com.dairy.repo.*;
import com.dairy.service.bank.SettlementService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * The Efficiency "Cost" tab for one month (the milking herd only; calves and heifers are the owner's):
 *
 *   - Breakeven crosser: milk money (milk sent to customers) and running cost added up day by day,
 *     and the day milk money got ahead of cost for good.
 *   - Running cost = the herd's Feed, Fodder, Salary, Vet and Transport bills on the day they were
 *     paid, plus bills carried in (on the 1st), less bills carried out. The partner's pay is spread
 *     evenly over the month (the agreed pay once the month is settled, else the minimum) instead of
 *     the day it is paid.
 *   - Cost movement: each head against last month up to the same day.
 *   - Each cow's litres this month and the month's milk price; the screen prices her feed from the
 *     ration plan.
 */
@Service
public class CostReportService {

    static final List<String> HEADS = List.of("Feed", "Fodder", "Salary", "Vet", "Transport");

    @Autowired private SettlementService settlementService;
    @Autowired private MilkDispatchRepository dispatchRepository;
    @Autowired private MilkRecordRepository milkRecordRepository;
    @Autowired private HerdRepository herdRepository;
    @Autowired private ExpenseRepository expenseRepository;

    /** A running cost on a day, under one head. */
    record Line(LocalDate date, String head, double amount) {}

    /** The head a herd bill counts under, or null when it is not a running cost (building, deaths ...). */
    static String head(String group, String feedType) {
        return switch (group) {
            case "FEED" -> feedType != null && CostSide.FODDER.contains(feedType) ? "Fodder" : "Feed";
            case "LABOUR" -> "Salary";
            case "VET" -> "Vet";
            case "TRANSPORT" -> "Transport";
            default -> null;
        };
    }

    public Map<String, Object> report(String month, LocalDate today) {
        YearMonth ym = YearMonth.parse(month);
        YearMonth last = ym.minusMonths(1);
        Map<String, Object> now = month(ym, today, null);
        // Last month up to the same day, so a month in progress is compared fairly.
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> days = (List<Map<String, Object>>) now.get("days");
        Integer sameDay = YearMonth.from(today).equals(ym) && !days.isEmpty() ? days.size() : null;
        Map<String, Object> before = month(last, today, sameDay);
        now.put("lastMonth", last.toString());
        now.put("lastHeads", before.get("heads"));
        now.put("lastTotals", before.get("totals"));
        now.put("cows", cows(ym, today));
        return now;
    }

    private Map<String, Object> month(YearMonth ym, LocalDate today, Integer upToDay) {
        Map<LocalDate, Double> milk = new HashMap<>();
        double litresSold = 0, money = 0;
        for (MilkDispatch d : dispatchRepository.findByDateBetween(ym.atDay(1), ym.atEndOfMonth())) {
            if (!"CUSTOMER".equalsIgnoreCase(d.getDispatchType()) || d.getDate() == null) continue;
            double amt = d.getTotalAmount() == null ? 0 : d.getTotalAmount();
            milk.merge(d.getDate(), amt, Double::sum);
            litresSold += d.getQuantity() == null ? 0 : d.getQuantity();
            money += amt;
        }
        List<Line> lines = new ArrayList<>();
        Map<Long, String> headOfBill = new HashMap<>();
        for (SettlementService.Bill b : settlementService.bills(ym)) {
            if (!CostSide.HERD.equals(b.side())) continue;
            String h = head(b.group(), CostSide.feedType(b.expense()));
            headOfBill.put(b.expense().getId(), h);
            if (h != null) lines.add(new Line(b.expense().getDate(), h, b.expense().getAmount()));
        }
        for (CarryForward c : settlementService.carries(ym)) {
            if (c.isAlreadyInLedger() || c.isCancelled()) continue; // counted on its own date / cancelled
            String h = c.getExpenseId() == null ? "Feed" : headOfBill.computeIfAbsent(c.getExpenseId(), id ->
                    expenseRepository.findById(id).map(e -> head(CostSide.group(e.getCategory()), CostSide.feedType(e))).orElse("Feed"));
            if (h == null) continue;
            if (ym.toString().equals(c.getToMonth())) lines.add(new Line(ym.atDay(1), h, c.getAmount()));
            if (ym.toString().equals(c.getFromMonth())) {
                LocalDate from = c.getSourceDate() != null && YearMonth.from(c.getSourceDate()).equals(ym) ? c.getSourceDate() : ym.atDay(1);
                lines.add(new Line(from, h, -c.getAmount()));
            }
        }
        Map<String, Object> out = compute(ym, today, milk, lines, settlementService.payFor(ym), upToDay);
        out.put("price", litresSold > 0 ? money / litresSold : 0);
        out.put("locked", settlementService.isLocked(ym));
        return out;
    }

    /** The arithmetic, apart from the database. */
    static Map<String, Object> compute(YearMonth ym, LocalDate today, Map<LocalDate, Double> milkByDay,
                                       List<Line> lines, double pay, Integer upToDay) {
        int len = ym.lengthOfMonth();
        int end = ym.isAfter(YearMonth.from(today)) ? 0
                : ym.equals(YearMonth.from(today)) ? today.getDayOfMonth() : len;
        if (upToDay != null) end = Math.min(end, upToDay);
        Map<String, Double> heads = new LinkedHashMap<>();
        for (String h : HEADS) heads.put(h, 0.0);
        List<Map<String, Object>> days = new ArrayList<>();
        double milk = 0, cost = 0;
        Integer lastBelow = null;
        for (int d = 1; d <= end; d++) {
            LocalDate day = ym.atDay(d);
            milk += milkByDay.getOrDefault(day, 0.0);
            double today_ = pay / len;
            heads.merge("Salary", pay / len, Double::sum);
            for (Line l : lines) {
                if (l.date().equals(day)) {
                    today_ += l.amount();
                    heads.merge(l.head(), l.amount(), Double::sum);
                }
            }
            cost += today_;
            if (milk < cost) lastBelow = d;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("day", d);
            row.put("milk", Math.round(milk));
            row.put("cost", Math.round(cost));
            days.add(row);
        }
        Integer crossed = end == 0 || milk < cost ? null : lastBelow == null ? 1 : lastBelow + 1;
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("milk", Math.round(milk));
        totals.put("cost", Math.round(cost));
        totals.put("left", Math.round(milk) - Math.round(cost));
        Map<String, Long> rounded = new LinkedHashMap<>();
        heads.forEach((k, v) -> rounded.put(k, Math.round(v)));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", ym.toString());
        out.put("daysInMonth", len);
        out.put("days", days);
        out.put("crossedOn", crossed == null ? null : ym.atDay(crossed).toString());
        out.put("totals", totals);
        out.put("heads", rounded);
        return out;
    }

    /** Each cow milked this month: her litres and the days she was milked. */
    private List<Map<String, Object>> cows(YearMonth ym, LocalDate today) {
        LocalDate end = ym.equals(YearMonth.from(today)) ? today : ym.atEndOfMonth();
        Map<Long, Double> litres = new HashMap<>();
        Map<Long, Set<LocalDate>> days = new HashMap<>();
        for (MilkRecord r : milkRecordRepository.findByDateBetween(ym.atDay(1), end)) {
            if (r.getHerd() == null || r.getQuantity() == null) continue;
            litres.merge(r.getHerd().getId(), r.getQuantity(), Double::sum);
            days.computeIfAbsent(r.getHerd().getId(), k -> new HashSet<>()).add(r.getDate());
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Herd h : herdRepository.findAllById(litres.keySet())) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("herdId", h.getId());
            m.put("name", h.getAnimalName() != null && !h.getAnimalName().isBlank() ? h.getAnimalName().trim() : h.getTagNumber());
            m.put("litres", litres.get(h.getId()));
            m.put("days", days.get(h.getId()).size());
            out.add(m);
        }
        out.sort(Comparator.comparingDouble((Map<String, Object> m) -> (Double) m.get("litres")).reversed());
        return out;
    }
}
