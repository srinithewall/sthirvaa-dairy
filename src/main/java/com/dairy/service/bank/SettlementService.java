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
import com.dairy.service.CostSide;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
    @Autowired private CarryForwardRepository carryRepository;
    @Autowired private MonthSettlementRepository settlementRepository;

    /** The month's pay worked out. */
    record Pay(double profit, double share, double pay, double topUpAdded, double topUpRecovered) {}

    /**
     * Share of the profit, never under the minimum: a top-up is owed back, and is recovered from a
     * month whose share is above the minimum (as much as that month has over it).
     */
    static Pay pay(double milk, double herdBills, double carriedIn, double carriedOut,
                   double sharePercent, double minimum, double owedBefore) {
        double profit = Math.round(milk) - Math.round(herdBills - carriedOut + carriedIn);
        double share = Math.round(Math.max(0, profit) * sharePercent / 100.0);
        if (share < minimum) return new Pay(profit, share, minimum, minimum - share, 0);
        double recovered = Math.min(share - minimum, Math.max(0, owedBefore));
        return new Pay(profit, share, share - recovered, 0, recovered);
    }

    public Map<String, Object> sheet(String month) {
        YearMonth ym = parse(month);
        SalaryRule rule = partnerRule();
        Staff partner = rule == null ? null : staffRepository.findById(rule.getStaffId()).orElse(null);

        Map<Long, CostSide.Animal> animals = CostSide.animals(herdRepository.findAll(), herdEventRepository.findAll());
        CostSide.Youth youth = CostSide.youth(animals);
        List<Map<String, Object>> herd = new ArrayList<>(), young = new ArrayList<>();
        double herdBills = 0, youngBills = 0;
        for (Expense e : expenseRepository.findByDateBetween(ym.atDay(1), ym.atEndOfMonth())) {
            if (e.getAmount() == null || e.getDate() == null) continue;
            if ("POULTRY".equals(e.getSegment()) || "Poultry".equalsIgnoreCase(trim(e.getCategory()))) continue;
            String group = CostSide.group(e.getCategory());
            String side = CostSide.side(e, youth);
            boolean isYoung = CostSide.YOUNG.equals(side) && !"DEATHS".equals(group);
            if (e.isUnaccounted() && !isYoung) continue;          // paid outside the shared books
            if (!isYoung && isPartnerPay(e, group, partner, rule)) continue;
            Map<String, Object> line = line(e, group);
            if (isYoung) { young.add(line); youngBills += e.getAmount(); }
            else { herd.add(line); herdBills += e.getAmount(); }
        }
        Comparator<Map<String, Object>> byDate = Comparator.comparing(m -> m.get("date").toString());
        herd.sort(byDate);
        young.sort(byDate);

        double in = 0, out = 0;
        List<Map<String, Object>> carries = new ArrayList<>();
        for (CarryForward c : carryRepository.findByFromMonthOrToMonthOrderByIdAsc(month, month)) {
            if (month.equals(c.getToMonth())) in += c.getAmount();
            if (month.equals(c.getFromMonth())) out += c.getAmount();
            carries.add(carryView(c));
        }

        double milk = 0;
        for (Income i : incomeRepository.findByDateBetween(ym.atDay(1), ym.atEndOfMonth())) {
            if (i.getAmount() == null || "POULTRY".equals(i.getSegment()) || "Poultry".equals(i.getCategory())) continue;
            milk += i.getAmount();
        }

        List<MonthSettlement> settled = settlementRepository.findAllByOrderByMonthAsc();
        double owedBefore = 0;
        for (MonthSettlement s : settled) {
            if (s.getMonth().compareTo(month) < 0) owedBefore += nz(s.getTopUpAdded()) - nz(s.getTopUpRecovered());
        }
        double pct = rule != null && rule.getSharePercent() != null ? rule.getSharePercent() : 50;
        double minimum = rule != null && rule.getAuditAmount() != null ? rule.getAuditAmount() : 0;
        Pay p = pay(milk, herdBills, in, out, pct, minimum, owedBefore);
        MonthSettlement lock = settled.stream().filter(s -> s.getMonth().equals(month)).findFirst().orElse(null);

        Map<String, Object> o = new LinkedHashMap<>();
        o.put("month", month);
        o.put("partner", partner == null ? null : partner.getName());
        o.put("sharePercent", pct);
        o.put("minimum", minimum);
        o.put("milk", Math.round(milk));
        o.put("herd", herd);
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
        o.put("topUps", topUps(settled));
        if (lock != null) {
            // Locked: the agreed figures, whatever has changed in the ledger since.
            o.put("settled", Map.of("at", lock.getSettledAt().toString(), "by", lock.getSettledBy() == null ? "" : lock.getSettledBy()));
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

    /** Body: expenseId, amount, toMonth (YYYY-MM, after this month), purpose. */
    @Transactional
    public Map<String, Object> carry(String month, Map<String, Object> body) {
        YearMonth from = parse(month);
        notSettled(month);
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

    @Transactional
    public Map<String, Object> deleteCarry(String month, Long id) {
        CarryForward c = carryRepository.findById(id).orElseThrow(() -> new NoSuchElementException("Not found"));
        notSettled(c.getFromMonth());
        notSettled(c.getToMonth());
        carryRepository.delete(c);
        return sheet(month);
    }

    @Transactional
    public Map<String, Object> settle(String month) {
        parse(month);
        notSettled(month);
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
        settlementRepository.save(m);
        return sheet(month);
    }

    /** Only the latest settled month: later months' top-ups depend on it. */
    @Transactional
    public Map<String, Object> reopen(String month) {
        List<MonthSettlement> all = settlementRepository.findAllByOrderByMonthAsc();
        if (all.isEmpty() || !all.get(all.size() - 1).getMonth().equals(month)) {
            throw new IllegalArgumentException("Only the latest settled month can be reopened");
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
        return m;
    }

    private void notSettled(String month) {
        if (settlementRepository.findByMonth(month).isPresent()) {
            throw new IllegalArgumentException(month + " is settled. Reopen it first.");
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
