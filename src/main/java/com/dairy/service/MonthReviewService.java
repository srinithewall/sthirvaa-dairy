package com.dairy.service;

import com.dairy.dto.HerdWeightOverviewRow;
import com.dairy.model.*;
import com.dairy.model.health.TreatmentCase;
import com.dairy.model.review.LegCheck;
import com.dairy.model.review.ReviewSignature;
import com.dairy.repo.*;
import com.dairy.repo.health.TreatmentCaseRepository;
import com.dairy.repo.review.LegCheckRepository;
import com.dairy.repo.review.ReviewSignatureRepository;
import com.dairy.service.bank.SettlementService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.*;
import java.util.stream.Collectors;

/**
 * The partners' monthly review, signed before the settlement: weekly chores missed, cows in the sick
 * bay, underweight milking cows, and a leg check on every milking cow. It falls due on the last two days
 * of the month; each partner is held on the review screen until they have signed it (up to the 5th of
 * the next month).
 */
@Service
public class MonthReviewService {

    /** Reviews start with this month; earlier months are never due. */
    static final String FIRST_MONTH = "2026-12";
    /** The review stays due into the next month up to this day. */
    static final int GRACE_DAYS = 5;

    private final List<String> partners;
    private final ReviewSignatureRepository signatures;
    private final LegCheckRepository legs;
    private final FarmActivityLogRepository logs;
    private final FarmActivityRepository activities;
    private final TreatmentCaseRepository cases;
    private final HerdRepository herds;
    private final MilkRecordRepository milk;
    private final HerdWeightService weights;
    private final HerdWeightRecordRepository weightRecords;
    private final UserRepository users;
    private final StaffRepository staff;
    private final SettlementService settlement;
    private PushNotificationService push;

    /** The farm's day (the server runs on UTC; the 30th starts at midnight in India). */
    static LocalDate today() {
        return LocalDate.now(ChoreReminderService.ZONE);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setPush(PushNotificationService push) {
        this.push = push;
    }

    public MonthReviewService(@Value("${review.partners:Lokesh,Bhavya,Srinivas}") String partnerList,
                              ReviewSignatureRepository signatures, LegCheckRepository legs,
                              FarmActivityLogRepository logs, FarmActivityRepository activities,
                              TreatmentCaseRepository cases, HerdRepository herds, MilkRecordRepository milk,
                              HerdWeightService weights, HerdWeightRecordRepository weightRecords, UserRepository users, StaffRepository staff,
                              SettlementService settlement) {
        this.partners = Arrays.stream(partnerList.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        this.signatures = signatures;
        this.legs = legs;
        this.logs = logs;
        this.activities = activities;
        this.cases = cases;
        this.herds = herds;
        this.milk = milk;
        this.weights = weights;
        this.weightRecords = weightRecords;
        this.users = users;
        this.staff = staff;
        this.settlement = settlement;
    }

    /** The month under review on this day: the last two days of a month, and its first {@link #GRACE_DAYS} after. */
    static String dueMonth(LocalDate today) {
        YearMonth ym = YearMonth.from(today);
        String m = null;
        if (today.getDayOfMonth() >= ym.lengthOfMonth() - 1) m = ym.toString();
        else if (today.getDayOfMonth() <= GRACE_DAYS) m = ym.minusMonths(1).toString();
        return m != null && m.compareTo(FIRST_MONTH) >= 0 ? m : null;
    }

    /**
     * Pushes "acknowledge the monthly review" to every partner who hasn't yet, while a review is due
     * (from the second-last day of the month until they sign, up to the {@link #GRACE_DAYS}th).
     * Returns how many devices were sent to.
     */
    public int remindUnsigned(LocalDate day) {
        if (push == null || !on()) return 0;
        String month = dueMonth(day);
        if (month == null) return 0;
        Set<String> signed = signatures.findByMonth(month).stream().map(ReviewSignature::getPartner).collect(Collectors.toSet());
        List<User> to = reviewRecipients(users.findAll(), u -> partnerOf(u.getUsername()), signed);
        for (User u : to) sendReviewPush(u, month, signed.size());
        return to.size();
    }

    private void sendReviewPush(User u, String month, int signedCount) {
        String label = YearMonth.parse(month).getMonth().getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH) + " " + month.substring(0, 4);
        String body = "Please review and acknowledge it before settlement · " + signedCount + "/" + partners.size() + " signed";
        push.sendMobilePush(u.getFcmToken(), "Monthly review · " + label, body, u.getUsername(),
                Map.of("type", "REVIEW", "route", "/review?month=" + month));
    }

    /** Sends the review reminder to the caller's own device now, whatever the day - to check the push on a phone. */
    public Map<String, Object> testPush(String login) {
        Map<String, Object> out = new LinkedHashMap<>();
        User u = login == null ? null : users.findByUsername(login).or(() -> users.findByEmail(login)).orElse(null);
        String month = Optional.ofNullable(dueMonth(today())).orElse(YearMonth.from(today()).toString());
        out.put("month", month);
        if (u == null) { out.put("sent", false); out.put("reason", "Could not identify the signed-in user."); return out; }
        if (u.getFcmToken() == null || u.getFcmToken().isBlank()) {
            out.put("sent", false); out.put("reason", "No phone registered for this login. Open the app on the phone and sign in first."); return out;
        }
        if (push == null || !push.isPushConfigured()) {
            out.put("sent", false); out.put("reason", "This server cannot send pushes (no Firebase key). Expected on a local backend; try it on the live site."); return out;
        }
        sendReviewPush(u, month, signatures.findByMonth(month).size());
        out.put("sent", true);
        return out;
    }

    /** Partners' devices still to sign: users with a push token whose partner hasn't signed, one push per device. */
    static List<User> reviewRecipients(List<User> all, java.util.function.Function<User, String> partnerOf, Set<String> signed) {
        Set<String> tokens = new HashSet<>();
        List<User> out = new ArrayList<>();
        for (User u : all) {
            String token = u.getFcmToken();
            if (token == null || token.isBlank() || u.getRole() == Role.CUSTOMER) continue;
            String p = partnerOf.apply(u);
            if (p == null || signed.contains(p) || !tokens.add(token)) continue;
            out.add(u);
        }
        return out;
    }

    /** The partner this login belongs to (by username, e-mail or staff name), or null. */
    String partnerOf(String login) {
        if (login == null) return null;
        User u = users.findByUsername(login).or(() -> users.findByEmail(login)).orElse(null);
        List<String> names = new ArrayList<>();
        names.add(login);
        if (u != null) {
            if (u.getUsername() != null) names.add(u.getUsername());
            if (u.getEmail() != null) names.add(u.getEmail().split("@")[0]);
            if (u.getStaffId() != null) staff.findById(u.getStaffId()).map(Staff::getName).ifPresent(names::add);
        }
        for (String p : partners) {
            String key = p.toLowerCase(Locale.ROOT);
            for (String n : names) {
                if (n != null && n.trim().toLowerCase(Locale.ROOT).startsWith(key)) return p;
            }
        }
        return null;
    }

    private boolean on() {
        return !Boolean.FALSE.equals(settlement.features().get("monthlyReview"));
    }

    /** What the app needs at each screen: is this login held on the review? */
    public Map<String, Object> due(String login) {
        String month = on() ? dueMonth(today()) : null;
        String partner = partnerOf(login);
        boolean signed = month != null && partner != null && signatures.findByMonthAndPartner(month, partner).isPresent();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", month);
        out.put("partner", partner);
        out.put("mustSign", month != null && partner != null && !signed);
        return out;
    }

    /** Sign-off only, for the Ledger's review button: {month, signed, of, allSigned, partners:[{partner, signed}]}. */
    public Map<String, Object> status(String month) {
        Set<String> done = signatures.findByMonth(month).stream().map(ReviewSignature::getPartner).collect(Collectors.toSet());
        List<Map<String, Object>> rows = new ArrayList<>();
        for (String p : partners) rows.add(Map.of("partner", p, "signed", done.contains(p)));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", month);
        out.put("signed", partners.stream().filter(done::contains).count());
        out.put("of", partners.size());
        out.put("allSigned", done.containsAll(partners));
        out.put("partners", rows);
        return out;
    }

    /** The review sheet for a month. */
    public Map<String, Object> summary(String month, String login) {
        YearMonth ym = YearMonth.parse(month);
        LocalDate today = today();
        LocalDate start = ym.atDay(1);
        LocalDate end = ym.atEndOfMonth().isBefore(today) ? ym.atEndOfMonth() : today;

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", month);
        List<Map<String, Object>> cows = milkingCows(month, end);
        Set<Long> milkingIds = cows.stream().map(c -> (Long) c.get("herdId")).collect(Collectors.toSet());
        out.put("weekly", weeklyMissed(start, end, today, milkingIds));
        out.put("sick", sickBay());

        out.put("cows", cows);
        out.put("milking", cows.size());
        out.put("underweight", cows.stream().filter(c -> Boolean.TRUE.equals(c.get("underweight"))).count());
        out.put("legsChecked", cows.stream().filter(c -> c.get("legs") != null).count());
        out.put("weakLegs", cows.stream().filter(c -> "WEAK".equals(c.get("legs"))).count());

        Map<String, ReviewSignature> signed = signatures.findByMonth(month).stream()
                .collect(Collectors.toMap(ReviewSignature::getPartner, s -> s, (a, b) -> a));
        List<Map<String, Object>> sig = new ArrayList<>();
        for (String p : partners) {
            ReviewSignature s = signed.get(p);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("partner", p);
            row.put("signedAt", s == null ? null : s.getSignedAt());
            sig.add(row);
        }
        out.put("signatures", sig);
        String me = partnerOf(login);
        out.put("me", me);
        out.put("signedByMe", me != null && signed.containsKey(me));
        out.put("allSigned", signed.keySet().containsAll(partners));
        return out;
    }

    /**
     * Reminders untouched this month (before today): each weekly chore's missed dates, and each Sunday whose
     * week (Monday to that Sunday) went by without every milking cow being weighed.
     */
    private Map<String, Object> weeklyMissed(LocalDate start, LocalDate end, LocalDate today, Set<Long> milkingIds) {
        Map<Long, FarmActivity> weekly = activities.findAll().stream()
                .filter(a -> a.getFrequency() == ActivityFrequency.WEEKLY)
                // The weight routine is judged by the Sunday weighing check below, from the weights themselves.
                .filter(a -> !SystemRoutineInitializer.HERD_WEIGHT_KEY.equals(a.getSystemKey()))
                .collect(Collectors.toMap(FarmActivity::getId, a -> a));
        Map<String, TreeSet<LocalDate>> byTitle = new TreeMap<>();
        if (!weekly.isEmpty()) {
            for (FarmActivityLog l : logs.findByDueDateBetween(start, end)) {
                if (!weekly.containsKey(l.getActivityId()) || !l.getDueDate().isBefore(today)) continue;
                if (l.getStatus() != ActivityStatus.PENDING && l.getStatus() != ActivityStatus.OVERDUE) continue;
                byTitle.computeIfAbsent(weekly.get(l.getActivityId()).getTitle(), k -> new TreeSet<>()).add(l.getDueDate());
            }
        }
        long total = 0;
        List<Map<String, Object>> chores = new ArrayList<>();
        for (Map.Entry<String, TreeSet<LocalDate>> e : byTitle.entrySet()) {
            chores.add(Map.of("title", e.getKey(), "dates", e.getValue().stream().map(LocalDate::toString).toList()));
            total += e.getValue().size();
        }
        chores.sort(Comparator.comparingInt(c -> -((List<?>) c.get("dates")).size()));

        List<Map<String, Object>> weights = new ArrayList<>();
        if (!milkingIds.isEmpty()) {
            List<HerdWeightRecord> recs = weightRecords.findByHerdIdIn(milkingIds);
            for (LocalDate sun : sundays(start, end, today)) {
                LocalDate mon = sun.minusDays(6);
                long weighed = recs.stream()
                        .filter(w -> w.getRecordDate() != null && !w.getRecordDate().isBefore(mon) && !w.getRecordDate().isAfter(sun))
                        .map(HerdWeightRecord::getHerdId).distinct().count();
                if (weighed < milkingIds.size()) {
                    weights.add(Map.of("sunday", sun.toString(), "weighed", weighed, "of", milkingIds.size()));
                    total++;
                }
            }
        }
        return Map.of("missed", total, "chores", chores, "weights", weights);
    }

    /** The month's Sundays up to {@code end} whose week is over (before today). */
    static List<LocalDate> sundays(LocalDate start, LocalDate end, LocalDate today) {
        List<LocalDate> out = new ArrayList<>();
        LocalDate d = start.with(java.time.temporal.TemporalAdjusters.nextOrSame(java.time.DayOfWeek.SUNDAY));
        for (; !d.isAfter(end) && d.isBefore(today); d = d.plusWeeks(1)) out.add(d);
        return out;
    }

    /** Open sick-bay cases with the cow's name and what is wrong. */
    private List<Map<String, Object>> sickBay() {
        List<TreatmentCase> open = cases.findByStatusOrderByOpenedDateDescIdDesc(TreatmentCase.OPEN);
        Map<Long, Herd> byId = herds.findAllById(open.stream().map(TreatmentCase::getHerdId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Herd::getId, h -> h));
        List<Map<String, Object>> out = new ArrayList<>();
        for (TreatmentCase c : open) {
            Herd h = byId.get(c.getHerdId());
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("herdId", c.getHerdId());
            row.put("name", h == null ? "#" + c.getHerdId() : name(h));
            row.put("imageUrl", h == null ? null : h.getImageUrl());
            row.put("problem", c.getProblem());
            row.put("label", com.dairy.service.TreatmentService.caseLabel(c));
            row.put("symptoms", c.getSymptoms());
            row.put("notes", c.getNotes());
            row.put("openedDate", c.getOpenedDate());
            out.add(row);
        }
        return out;
    }

    /** Active cows milked in the week to {@code end}, with weight status and this month's leg check. */
    private List<Map<String, Object>> milkingCows(String month, LocalDate end) {
        Set<Long> milked = new HashSet<>();
        for (MilkRecord r : milk.findByDateBetween(end.minusDays(6), end)) {
            if (r.getHerd() != null && r.getQuantity() != null && r.getQuantity() > 0) milked.add(r.getHerd().getId());
        }
        Map<Long, HerdWeightOverviewRow> weight = new HashMap<>();
        for (HerdWeightOverviewRow w : weights.getOverview()) weight.put(w.getHerdId(), w);
        Map<Long, LegCheck> checks = legs.findByMonth(month).stream()
                .collect(Collectors.toMap(LegCheck::getHerdId, c -> c, (a, b) -> a));

        List<Map<String, Object>> out = new ArrayList<>();
        for (Herd h : herds.findAllById(milked)) {
            if (h.getStatus() != null && !"ACTIVE".equalsIgnoreCase(h.getStatus())) continue;
            HerdWeightOverviewRow w = weight.get(h.getId());
            Double kg = w == null ? null : w.getCurrentWeightKg();
            Double target = w == null ? null : w.getTargetWeightKg();
            Double bcs = w == null ? null : w.getBcs();
            // Same rule as the health heart: below her healthy minimum with a BCS under 3.
            boolean under = bcs != null && bcs < 3 && kg != null && target != null && kg < target;
            LegCheck lc = checks.get(h.getId());
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("herdId", h.getId());
            row.put("name", name(h));
            row.put("imageUrl", h.getImageUrl());
            row.put("weightKg", kg == null ? null : Math.round(kg));
            row.put("targetKg", target == null ? null : Math.round(target));
            row.put("bcs", bcs);
            row.put("underweight", under);
            row.put("legs", lc == null ? null : (Boolean.TRUE.equals(lc.getWeak()) ? "WEAK" : "OK"));
            out.add(row);
        }
        out.sort(Comparator.comparing(r -> String.valueOf(r.get("name")), String.CASE_INSENSITIVE_ORDER));
        return out;
    }

    private static String name(Herd h) {
        return h.getAnimalName() != null && !h.getAnimalName().isBlank() ? h.getAnimalName() : h.getTagNumber();
    }

    /** Marks a cow's legs OK or weak for the month; null clears the check. */
    @Transactional
    public void markLegs(String month, Long herdId, Boolean weak, String login) {
        YearMonth.parse(month);
        LegCheck c = legs.findByMonthAndHerdId(month, herdId).orElse(null);
        if (weak == null) {
            if (c != null) legs.delete(c);
            return;
        }
        if (c == null) {
            c = new LegCheck();
            c.setMonth(month);
            c.setHerdId(herdId);
        }
        c.setWeak(weak);
        c.setCheckedBy(login);
        c.setCheckedAt(LocalDateTime.now());
        legs.save(c);
    }

    /** The signed-in partner signs the month's review. Every milking cow's legs must be checked first. */
    @Transactional
    public Map<String, Object> sign(String month, String login) {
        String partner = partnerOf(login);
        if (partner == null) throw new IllegalArgumentException("Only " + String.join(", ", partners) + " sign the review");
        Map<String, Object> sheet = summary(month, login);
        if (((Number) sheet.get("legsChecked")).longValue() < ((Number) sheet.get("milking")).longValue()) {
            throw new IllegalArgumentException("Check the legs of every milking cow first");
        }
        if (signatures.findByMonthAndPartner(month, partner).isEmpty()) {
            ReviewSignature s = new ReviewSignature();
            s.setMonth(month);
            s.setPartner(partner);
            s.setUsername(login);
            s.setSignedAt(LocalDateTime.now());
            signatures.save(s);
        }
        return summary(month, login);
    }
}
