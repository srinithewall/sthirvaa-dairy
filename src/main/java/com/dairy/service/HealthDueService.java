package com.dairy.service;

import com.dairy.dto.AnimalReminderRow;
import com.dairy.dto.DewormingRoundRow;
import com.dairy.model.Herd;
import com.dairy.model.HerdEvent;
import com.dairy.model.health.TreatmentCase;
import com.dairy.model.health.TreatmentDose;
import com.dairy.model.shed.VetMedicine;
import com.dairy.repo.HerdEventRepository;
import com.dairy.repo.health.TreatmentCaseRepository;
import com.dairy.repo.health.TreatmentDoseRepository;
import com.dairy.repo.shed.VetMedicineRepository;
import com.dairy.service.DewormerAdvisor.Advice;
import com.dairy.service.DewormerAdvisor.Drug;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Health Due: one animal's history of a treatment type, the dewormer advice worked out from her own
 * data, and the vet's list of dewormings due with a one-tap "dose given".
 *
 * Doses are saved as the same DEWORMED herd event the deworming round writes, so the schedule, the
 * reminders and the live site all see them without any change.
 */
@Service
public class HealthDueService {

    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

    /** Reminder type -> the event types that record the work done. */
    static final Map<String, Set<String>> DONE_EVENTS = Map.of(
            "DEWORMING_DUE", Set.of(DewormingSchedule.DONE_EVENT, DewormingSchedule.RECORDED_EVENT),
            "VACCINATION_DUE", Set.of("VACCINATION_DONE"),
            "PREGNANCY_CHECK_DUE", Set.of("PREGNANCY_CONFIRMED", "PREGNANCY_NEGATIVE"),
            "AI_DUE", Set.of("SEMEN_GIVEN", "AI_DONE"));

    /** Shelf group whose Sick Bay doses also count as that treatment. */
    static final Map<String, String> SHELF_GROUP = Map.of("DEWORMING_DUE", "Deworm", "VACCINATION_DUE", "Vaccine");

    private static final Pattern DOSE = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*(bolus|boluses|ml|tab|tablets?)\\b",
            Pattern.CASE_INSENSITIVE);

    private final HerdEventRepository events;
    private final TreatmentDoseRepository doses;
    private final TreatmentCaseRepository cases;
    private final VetMedicineRepository medicines;
    private final HerdService herdService;
    private final DewormingService dewormingService;
    private final DewormerAdvisor advisor;
    private final AnimalReminderService reminders;

    public HealthDueService(HerdEventRepository events, TreatmentDoseRepository doses, TreatmentCaseRepository cases,
                            VetMedicineRepository medicines, HerdService herdService, DewormingService dewormingService,
                            DewormerAdvisor advisor, AnimalReminderService reminders) {
        this.reminders = reminders;
        this.events = events;
        this.doses = doses;
        this.cases = cases;
        this.medicines = medicines;
        this.herdService = herdService;
        this.dewormingService = dewormingService;
        this.advisor = advisor;
    }

    /** One past treatment: when, what drug / result, how much, and where it was recorded. */
    public record HistoryEntry(LocalDate date, String drug, String dose, String note, String source) {}

    /* ─── History ─── */

    public List<HistoryEntry> history(Long herdId, String type) {
        String t = type == null ? "DEWORMING_DUE" : type.trim().toUpperCase(Locale.ROOT);
        if (AnimalReminderService.TREATMENT_RECHECK.equals(t)) return treatmentHistory(herdId);

        List<HistoryEntry> out = new ArrayList<>();
        Set<String> done = DONE_EVENTS.getOrDefault(t, Set.of());
        for (HerdEvent e : events.findByHerdIdOrderByEventDateDesc(herdId)) {
            if (e.getEventType() == null || !done.contains(e.getEventType().toUpperCase(Locale.ROOT))) continue;
            out.add(fromEvent(t, e));
        }

        String group = SHELF_GROUP.get(t);
        if (group != null) {
            Map<Long, String> groupById = new HashMap<>();
            for (VetMedicine m : medicines.findAll()) groupById.put(m.getId(), m.getCat());
            for (TreatmentDose d : doses.findByHerdIdOrderByStartDateDesc(herdId)) {
                boolean match = group.equals(groupById.get(d.getMedicineId()))
                        || ("Deworm".equals(group) && Drug.detect(d.getMedicineName()) != null);
                if (!match) continue;
                Drug drug = Drug.detect(d.getMedicineName());
                out.add(new HistoryEntry(d.getStartDate(), drug != null ? drug.label : d.getMedicineName(),
                        d.getDose(), d.getRoute(), "SICK_BAY"));
            }
        }
        out.sort(Comparator.comparing(HistoryEntry::date, Comparator.nullsLast(Comparator.reverseOrder())));
        return "DEWORMING_DUE".equals(t) ? onePerDay(out) : out;
    }

    /**
     * One deworming per day: the round and the animal page can both record the same dose. Keeps the
     * entry that names the drug or dose, and calls an unnamed one "Routine".
     */
    static List<HistoryEntry> onePerDay(List<HistoryEntry> sorted) {
        Map<LocalDate, HistoryEntry> byDay = new LinkedHashMap<>();
        List<HistoryEntry> undated = new ArrayList<>();
        for (HistoryEntry h : sorted) {
            if (h.date() == null) { undated.add(h); continue; }
            byDay.merge(h.date(), h, (a, b) -> score(b) > score(a) ? b : a);
        }
        List<HistoryEntry> out = new ArrayList<>();
        for (HistoryEntry h : byDay.values()) {
            out.add(h.drug() == null ? new HistoryEntry(h.date(), "Routine", h.dose(), h.note(), h.source()) : h);
        }
        out.addAll(undated);
        return out;
    }

    private static int score(HistoryEntry h) {
        return (h.drug() != null ? 2 : 0) + (h.dose() != null ? 1 : 0);
    }

    private static HistoryEntry fromEvent(String type, HerdEvent e) {
        String text = join(e.getTitle(), e.getDetails());
        return switch (type) {
            case "DEWORMING_DUE" -> {
                Drug drug = Drug.detect(text);
                yield new HistoryEntry(e.getEventDate(), drug != null ? drug.label : null, doseIn(e.getDetails()),
                        e.getDetails(), "HERD_EVENT");
            }
            case "PREGNANCY_CHECK_DUE" -> new HistoryEntry(e.getEventDate(),
                    "PREGNANCY_CONFIRMED".equalsIgnoreCase(e.getEventType()) ? "Positive" : "Negative",
                    null, e.getDetails(), "HERD_EVENT");
            default -> new HistoryEntry(e.getEventDate(), blankToNull(e.getTitle()), doseIn(e.getDetails()),
                    e.getDetails(), "HERD_EVENT");
        };
    }

    private List<HistoryEntry> treatmentHistory(Long herdId) {
        List<TreatmentCase> list = cases.findByHerdIdOrderByOpenedDateDescIdDesc(herdId);
        Map<Long, List<String>> medsByCase = new HashMap<>();
        if (!list.isEmpty()) {
            for (TreatmentDose d : doses.findByCaseIdInOrderByStartDateAscIdAsc(list.stream().map(TreatmentCase::getId).toList())) {
                medsByCase.computeIfAbsent(d.getCaseId(), k -> new ArrayList<>()).add(d.getMedicineName());
            }
        }
        List<HistoryEntry> out = new ArrayList<>();
        for (TreatmentCase c : list) {
            out.add(new HistoryEntry(c.getOpenedDate(), TreatmentService.caseLabel(c),
                    String.join(", ", medsByCase.getOrDefault(c.getId(), List.of())), c.getStatus(), "SICK_BAY"));
        }
        return out;
    }

    static String doseIn(String text) {
        if (text == null) return null;
        Matcher m = DOSE.matcher(text);
        return m.find() ? m.group(1) + " " + m.group(2).toLowerCase(Locale.ROOT) : null;
    }

    private static String join(String a, String b) {
        return (a == null ? "" : a) + " " + (b == null ? "" : b);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    /* ─── Dewormer advice ─── */

    /**
     * The last dewormer each animal had, newest first across herd events and Sick Bay doses. Three
     * queries for the whole list - the database is remote, so no per-animal round trips.
     */
    Map<Long, Drug> lastDrugs(Collection<Long> herdIds) {
        Map<Long, LocalDate> when = new HashMap<>();
        Map<Long, Drug> out = new HashMap<>();
        if (herdIds.isEmpty()) return out;
        for (HerdEvent e : events.findByHerdIdInOrderByEventDateDesc(herdIds)) {
            if (!DewormingSchedule.isDone(e) || e.getEventDate() == null || out.containsKey(e.getHerdId())) continue;
            Drug d = Drug.detect(join(e.getTitle(), e.getDetails()));
            if (d != null) { out.put(e.getHerdId(), d); when.put(e.getHerdId(), e.getEventDate()); }
        }
        Map<Long, String> groupById = new HashMap<>();
        for (VetMedicine m : medicines.findAll()) groupById.put(m.getId(), m.getCat());
        for (TreatmentDose d : doses.findByHerdIdInOrderByStartDateDesc(herdIds)) {
            Drug drug = Drug.detect(d.getMedicineName());
            if (drug == null || d.getStartDate() == null) continue;
            LocalDate seen = when.get(d.getHerdId());
            if (seen == null || d.getStartDate().isAfter(seen)) { out.put(d.getHerdId(), drug); when.put(d.getHerdId(), d.getStartDate()); }
        }
        return out;
    }

    public Map<Long, Advice> advise(Collection<Long> herdIds) {
        Map<Long, Advice> out = new LinkedHashMap<>();
        Map<Long, Drug> last = lastDrugs(herdIds);
        LocalDate today = LocalDate.now(ZONE);
        for (Herd h : herdService.getHerdsByIds(herdIds)) {
            out.put(h.getId(), advisor.recommend(toAnimal(h, last.get(h.getId()), today)));
        }
        return out;
    }

    public Optional<Advice> advise(Long herdId) {
        return Optional.ofNullable(advise(List.of(herdId)).get(herdId));
    }

    /** An enriched herd (see HerdService) turned into what the advisor reads. */
    static DewormerAdvisor.Animal toAnimal(Herd h, Drug last, LocalDate today) {
        Integer age = h.getBirthDate() == null ? null : (int) ChronoUnit.DAYS.between(h.getBirthDate(), today);
        String status = h.getAnimalStatus() == null ? "" : h.getAnimalStatus().trim().toUpperCase(Locale.ROOT);
        boolean milking = "LACTATING".equals(status)
                || (!"DRY".equals(status) && h.getAvgMilk30Days() != null && h.getAvgMilk30Days() > 0.5);
        Double kg = h.getCalculatedWeight() != null && h.getCalculatedWeight() > 0 ? h.getCalculatedWeight() : null;
        return new DewormerAdvisor.Animal(age, h.getAnimalStatus(), h.getLactationNumber(), milking,
                h.getPregnancyDaysPregnant(), kg, last);
    }

    /* ─── Vet list ─── */

    /** One deworming due (or done today) with the drug to give. */
    public record VetRow(DewormingRoundRow animal, Advice advice) {}

    /**
     * Animals due a deworming now or within the next week by the schedule, plus any with an open
     * deworming reminder, plus any dewormed today - most overdue first.
     */
    public List<VetRow> vetDue() {
        Map<Long, AnimalReminderRow> reminded = new HashMap<>();
        for (AnimalReminderRow r : reminders.getDue()) {
            if ("DEWORMING_DUE".equals(r.eventType())) reminded.merge(r.herdId(), r, (a, b) -> a.daysOverdue() >= b.daysOverdue() ? a : b);
        }
        List<DewormingRoundRow> rows = new ArrayList<>();
        for (DewormingRoundRow r : dewormingService.getRound()) {
            AnimalReminderRow rem = reminded.get(r.herdId());
            if (rem != null && !r.dewormedInRound() && rem.daysOverdue() > r.daysOverdue()) {
                // The reminder is later than the schedule thinks: show it as due from the reminder date.
                r = new DewormingRoundRow(r.herdId(), r.tagNumber(), r.animalName(), r.animalType(), r.breed(),
                        r.animalStatus(), r.imageUrl(), r.age(), r.lastDewormedDate(), rem.dueDate(), r.dose(),
                        rem.daysOverdue(), true, false);
            }
            if (r.dewormedInRound() || r.daysOverdue() >= -7) rows.add(r);
        }
        if (rows.isEmpty()) return List.of();
        rows.sort(Comparator.comparing(DewormingRoundRow::dewormedInRound).thenComparing(DewormingRoundRow::nextDueDate));
        Map<Long, Advice> advice = advise(rows.stream().map(DewormingRoundRow::herdId).toList());
        List<VetRow> out = new ArrayList<>();
        for (DewormingRoundRow r : rows) out.add(new VetRow(r, advice.get(r.herdId())));
        return out;
    }

    /** The vet's dose, saved as a DEWORMED event: "Fenbendazole bolus 1.5 g · 2.5 bolus · 410 kg". */
    public HerdEvent recordDose(Long herdId, String drugKey, Double amount, LocalDate date, String by) {
        LocalDate today = LocalDate.now(ZONE);
        LocalDate on = date == null || date.isAfter(today) ? today : date;
        Advice advice = advise(herdId).orElseThrow(() -> new NoSuchElementException("Animal not found"));
        Drug drug = drugKey == null ? Drug.valueOf(advice.drug()) : Drug.valueOf(drugKey.trim().toUpperCase(Locale.ROOT));
        double qty = amount != null && amount > 0 ? amount
                : drug.name().equals(advice.drug()) ? advice.amount() : DewormerAdvisor.dose(drug, advice.weightKg());

        boolean dup = events.findByHerdIdOrderByEventDateDesc(herdId).stream()
                .anyMatch(e -> DewormingSchedule.isDone(e) && on.equals(e.getEventDate()));
        if (dup) throw new IllegalStateException("Already dewormed on " + on);

        String details = drug.label + " · " + DewormerAdvisor.doseText(qty, drug.unit) + " · " + advice.weightKg() + " kg";
        int milkDays = advice.reasons().contains("MILKING") ? Math.max(0, drug.milkDays) : 0;
        if (milkDays > 0) details += " · milk hold " + milkDays + " d";
        if (by != null && !by.isBlank()) details += " (by " + by + ")";
        return events.save(new HerdEvent(herdId, on, DewormingSchedule.DONE_EVENT, "Deworming done", details));
    }

    /* ─── Herd cover: done / soon / overdue per animal ─── */

    /** One routine for one animal: last dose, next due, tile colour, and for vaccines the name. */
    public record Cover(LocalDate last, LocalDate next, String state, String name) {}

    public record CoverRow(Long herdId, String tagNumber, String animalName, String imageUrl, String animalStatus,
                           Cover deworming, Cover vaccination) {}

    /** Every active cow / buffalo / goat with its deworming and vaccination state, worst first. */
    public List<CoverRow> cover() {
        LocalDate today = LocalDate.now(ZONE);
        List<DewormingRoundRow> round = dewormingService.getRound();
        if (round.isEmpty()) return List.of();
        Map<Long, List<HerdEvent>> byHerd = new HashMap<>();
        for (HerdEvent e : events.findByHerdIdInOrderByEventDateDesc(round.stream().map(DewormingRoundRow::herdId).toList())) {
            byHerd.computeIfAbsent(e.getHerdId(), k -> new ArrayList<>()).add(e);
        }
        List<CoverRow> out = new ArrayList<>();
        for (DewormingRoundRow r : round) {
            // Never dewormed past the calf table: the schedule says "today", but it is a miss.
            LocalDate dNext = r.lastDewormedDate() == null && r.dose() == 0 ? null : r.nextDueDate();
            Cover dew = new Cover(r.lastDewormedDate(), r.nextDueDate(),
                    HerdCover.state(r.lastDewormedDate(), dNext, today).name(), null);
            HerdCover.Vaccination v = HerdCover.vaccination(byHerd.getOrDefault(r.herdId(), List.of()));
            Cover vac = new Cover(v.last(), v.next(), HerdCover.state(v.last(), v.next(), today).name(), v.name());
            out.add(new CoverRow(r.herdId(), r.tagNumber(), r.animalName(), r.imageUrl(), r.animalStatus(), dew, vac));
        }
        out.sort(Comparator.comparingInt((CoverRow c) -> -(rank(c.deworming()) + rank(c.vaccination())))
                .thenComparing(c -> c.animalName() == null ? "" : c.animalName().trim()));
        return out;
    }

    private static int rank(Cover c) {
        return switch (c.state()) { case "OVERDUE" -> 2; case "SOON" -> 1; default -> 0; };
    }
}
