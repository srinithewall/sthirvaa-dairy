package com.dairy.service;

import com.dairy.model.Herd;
import com.dairy.model.HerdEvent;
import com.dairy.model.health.TreatmentCase;
import com.dairy.model.health.TreatmentDose;
import com.dairy.model.shed.VetMedicine;
import com.dairy.repo.HerdEventRepository;
import com.dairy.repo.HerdRepository;
import com.dairy.repo.health.TreatmentCaseRepository;
import com.dairy.repo.health.TreatmentDoseRepository;
import com.dairy.repo.shed.VetMedicineRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Treatment cases: open a case on a sick animal, add medicine courses, close it with the outcome.
 * Works out the milk hold (when her milk may be sold again) from the medicines' milk days, keeps
 * the animal's health flag in step, and writes a line on her timeline when a case opens and closes.
 */
@Service
public class TreatmentService {

    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    /** Timeline event type the Health tab already shows as "Treatment". */
    static final String TIMELINE_EVENT = "TREATMENT";
    static final String SICK = "SICK";
    static final String HEALTHY = "HEALTHY";
    /** Longest course + hold worth looking back over for a running milk hold. */
    static final int HOLD_LOOKBACK_DAYS = 120;

    public static final Map<String, String> PROBLEMS = new LinkedHashMap<>();
    static {
        PROBLEMS.put("MASTITIS", "Mastitis");
        PROBLEMS.put("FEVER", "Fever");
        PROBLEMS.put("OFF_FEED", "Off feed");
        PROBLEMS.put("BLOAT", "Bloat");
        PROBLEMS.put("DIARRHOEA", "Loose dung");
        PROBLEMS.put("DRY_DUNG", "Dry dung (pellets)");
        PROBLEMS.put("LAMENESS", "Lameness");
        PROBLEMS.put("WOUND", "Wound");
        PROBLEMS.put("CALVING", "Calving trouble");
        PROBLEMS.put("PLACENTA", "Retained placenta");
        PROBLEMS.put("MILK_FEVER", "Milk fever");
        PROBLEMS.put("SKIN", "Ticks / skin");
        PROBLEMS.put("OTHER", "Other");
    }

    private final TreatmentCaseRepository cases;
    private final TreatmentDoseRepository doses;
    private final HerdRepository herds;
    private final HerdEventRepository events;
    private final VetMedicineRepository medicines;

    public TreatmentService(TreatmentCaseRepository cases, TreatmentDoseRepository doses, HerdRepository herds,
                            HerdEventRepository events, VetMedicineRepository medicines) {
        this.cases = cases;
        this.doses = doses;
        this.herds = herds;
        this.events = events;
        this.medicines = medicines;
    }

    public static LocalDate today() {
        return LocalDate.now(ZONE);
    }

    public static String problemLabel(String key) {
        return PROBLEMS.getOrDefault(key, key == null ? "" : key);
    }

    /**
     * The name a case shows under: the problem, but for "Other" the farm's own words - the symptom
     * up to the first ':' or '.', e.g. "Mouth / Jaw problem".
     */
    public static String caseLabel(TreatmentCase c) {
        String s = c.getSymptoms();
        if (!"OTHER".equals(c.getProblem()) || s == null || s.isBlank()) return problemLabel(c.getProblem());
        String head = s.strip().split("[:.\\n]", 2)[0].strip();
        if (head.isEmpty()) return problemLabel(c.getProblem());
        return head.length() > 40 ? head.substring(0, 39).strip() + "…" : head;
    }

    /* ─── Reads ─── */

    public List<Map<String, Object>> list(String status) {
        List<TreatmentCase> list = status == null || status.isBlank() || "ALL".equalsIgnoreCase(status)
                ? cases.findAllByOrderByOpenedDateDescIdDesc()
                : cases.findByStatusOrderByOpenedDateDescIdDesc(status.toUpperCase());
        return describe(list);
    }

    public List<Map<String, Object>> forHerd(Long herdId) {
        return describe(cases.findByHerdIdOrderByOpenedDateDescIdDesc(herdId));
    }

    public Optional<Map<String, Object>> one(Long id) {
        return cases.findById(id).map(c -> describe(List.of(c)).get(0));
    }

    /** Animals whose milk must still be thrown away today, latest hold first. */
    public List<Map<String, Object>> withdrawals() {
        LocalDate today = today();
        Map<Long, LocalDate> until = new HashMap<>();
        Map<Long, Set<String>> meds = new HashMap<>();
        for (TreatmentDose d : doses.findByStartDateGreaterThanEqual(today.minusDays(HOLD_LOOKBACK_DAYS))) {
            LocalDate hold = d.getMilkHoldUntil();
            if (hold == null || hold.isBefore(today) || d.getStartDate().isAfter(today)) continue;
            until.merge(d.getHerdId(), hold, (a, b) -> a.isAfter(b) ? a : b);
            meds.computeIfAbsent(d.getHerdId(), k -> new LinkedHashSet<>()).add(d.getMedicineName());
        }
        if (until.isEmpty()) return List.of();
        Map<Long, Herd> byId = new HashMap<>();
        herds.findAllById(until.keySet()).forEach(h -> byId.put(h.getId(), h));
        List<Map<String, Object>> rows = new ArrayList<>();
        until.forEach((herdId, hold) -> {
            Herd h = byId.get(herdId);
            if (h == null) return;
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("herdId", herdId);
            r.put("tagNumber", h.getTagNumber());
            r.put("animalName", h.getAnimalName());
            r.put("imageUrl", h.getImageUrl());
            r.put("milkHoldUntil", hold);
            r.put("daysLeft", ChronoUnit.DAYS.between(today, hold) + 1);
            r.put("medicines", new ArrayList<>(meds.get(herdId)));
            rows.add(r);
        });
        rows.sort(Comparator.comparing(r -> (LocalDate) r.get("milkHoldUntil"), Comparator.reverseOrder()));
        return rows;
    }

    /** Open cases whose recheck day has come, for Animal Reminders. */
    public List<TreatmentCase> rechecksDue(LocalDate today) {
        return cases.findByStatusAndFollowUpDateLessThanEqual(TreatmentCase.OPEN, today);
    }

    /* ─── Writes ─── */

    @Transactional
    public TreatmentCase open(TreatmentCase body, String user) {
        Herd herd = herds.findById(body.getHerdId()).orElseThrow(() -> new IllegalArgumentException("Animal not found"));
        if (body.getProblem() == null || body.getProblem().isBlank()) throw new IllegalArgumentException("Pick the problem");
        body.setId(null);
        body.setProblem(body.getProblem().toUpperCase());
        body.setStatus(TreatmentCase.OPEN);
        body.setClosedDate(null);
        if (body.getOpenedDate() == null) body.setOpenedDate(today());
        body.setCreatedBy(user);
        TreatmentCase saved = cases.save(body);

        herd.setHealthStatus(SICK);
        herds.save(herd);
        timeline(saved.getHerdId(), saved.getOpenedDate(), problemLabel(saved.getProblem()) + " - treatment started",
                saved.getSymptoms());
        return saved;
    }

    /** Updates what was seen and who treated her; status changes go through close / reopen. */
    @Transactional
    public TreatmentCase update(Long id, TreatmentCase body) {
        TreatmentCase c = cases.findById(id).orElseThrow(() -> new NoSuchElementException("Case not found"));
        if (body.getProblem() != null && !body.getProblem().isBlank()) c.setProblem(body.getProblem().toUpperCase());
        c.setSymptoms(body.getSymptoms());
        if (body.getOpenedDate() != null) c.setOpenedDate(body.getOpenedDate());
        c.setTemperature(body.getTemperature());
        c.setHeartRate(body.getHeartRate());
        c.setBreathRate(body.getBreathRate());
        c.setRumen(body.getRumen());
        c.setAppetite(body.getAppetite());
        c.setVetName(body.getVetName());
        c.setVetFee(body.getVetFee() == null ? null : Math.max(0, body.getVetFee()));
        c.setFollowUpDate(body.getFollowUpDate());
        c.setNotes(body.getNotes());
        c.setPhotoUrl(body.getPhotoUrl());
        c.setWaitingVet(Boolean.TRUE.equals(body.getWaitingVet()));
        return cases.save(c);
    }

    @Transactional
    public TreatmentDose addDose(Long caseId, TreatmentDose body) {
        TreatmentCase c = cases.findById(caseId).orElseThrow(() -> new NoSuchElementException("Case not found"));
        VetMedicine med = body.getMedicineId() == null ? null : medicines.findById(body.getMedicineId()).orElse(null);
        body.setId(null);
        body.setCaseId(caseId);
        body.setHerdId(c.getHerdId());
        if (med != null) {
            body.setMedicineName(med.getName());
            if (isBlank(body.getRoute())) body.setRoute(med.getRoute());
            if (isBlank(body.getDose())) body.setDose(med.getDose());
            // The shelf decides the milk hold, so nobody has to remember it.
            body.setMilkDays(med.getMilkDays() == null ? 0 : med.getMilkDays());
        } else {
            body.setMedicineId(null);
            if (body.getMilkDays() == null) body.setMilkDays(0);
        }
        if (isBlank(body.getMedicineName())) throw new IllegalArgumentException("Pick a medicine");
        if (body.getTimesPerDay() == null || body.getTimesPerDay() < 1) body.setTimesPerDay(1);
        if (body.getDays() == null || body.getDays() < 1) body.setDays(1);
        if (body.getStartDate() == null) body.setStartDate(today());
        if (body.getCost() == null) {
            int each = med != null && med.getDoseCost() != null ? med.getDoseCost() : 0;
            body.setCost(each * body.getTimesPerDay() * body.getDays());
        }
        body.setCost(Math.max(0, body.getCost()));
        return doses.save(body);
    }

    @Transactional
    public void deleteDose(Long doseId) {
        doses.deleteById(doseId);
    }

    /** Ends the case: RECOVERED, SOLD or DIED. Recovered with no other open case = healthy again. */
    @Transactional
    public TreatmentCase close(Long id, String outcome, LocalDate closedDate, String notes) {
        TreatmentCase c = cases.findById(id).orElseThrow(() -> new NoSuchElementException("Case not found"));
        String o = outcome == null ? TreatmentCase.RECOVERED : outcome.toUpperCase();
        if (!Set.of(TreatmentCase.RECOVERED, TreatmentCase.SOLD, TreatmentCase.DIED).contains(o)) {
            throw new IllegalArgumentException("Outcome must be RECOVERED, SOLD or DIED");
        }
        c.setStatus(o);
        c.setClosedDate(closedDate == null ? today() : closedDate);
        c.setFollowUpDate(null);
        if (!isBlank(notes)) c.setNotes(isBlank(c.getNotes()) ? notes : c.getNotes() + "\n" + notes);
        TreatmentCase saved = cases.save(c);

        if (TreatmentCase.RECOVERED.equals(o) && cases.countByHerdIdAndStatus(c.getHerdId(), TreatmentCase.OPEN) == 0) {
            herds.findById(c.getHerdId()).ifPresent(h -> { h.setHealthStatus(HEALTHY); herds.save(h); });
        }
        String word = switch (o) { case TreatmentCase.SOLD -> "sold"; case TreatmentCase.DIED -> "died"; default -> "recovered"; };
        timeline(c.getHerdId(), c.getClosedDate(), problemLabel(c.getProblem()) + " - " + word, notes);
        return saved;
    }

    /** Puts a closed case back to open (closed by mistake). */
    @Transactional
    public TreatmentCase reopen(Long id) {
        TreatmentCase c = cases.findById(id).orElseThrow(() -> new NoSuchElementException("Case not found"));
        c.setStatus(TreatmentCase.OPEN);
        c.setClosedDate(null);
        herds.findById(c.getHerdId()).ifPresent(h -> { h.setHealthStatus(SICK); herds.save(h); });
        return cases.save(c);
    }

    @Transactional
    public void delete(Long id) {
        TreatmentCase c = cases.findById(id).orElseThrow(() -> new NoSuchElementException("Case not found"));
        doses.deleteByCaseId(id);
        cases.delete(c);
        if (cases.countByHerdIdAndStatus(c.getHerdId(), TreatmentCase.OPEN) == 0) {
            herds.findById(c.getHerdId()).ifPresent(h -> {
                if (SICK.equalsIgnoreCase(h.getHealthStatus())) { h.setHealthStatus(HEALTHY); herds.save(h); }
            });
        }
    }

    /* ─── Helpers ─── */

    private List<Map<String, Object>> describe(List<TreatmentCase> list) {
        if (list.isEmpty()) return List.of();
        LocalDate today = today();
        Map<Long, List<TreatmentDose>> dosesByCase = new HashMap<>();
        for (TreatmentDose d : doses.findByCaseIdInOrderByStartDateAscIdAsc(list.stream().map(TreatmentCase::getId).toList())) {
            dosesByCase.computeIfAbsent(d.getCaseId(), k -> new ArrayList<>()).add(d);
        }
        Map<Long, Herd> byId = new HashMap<>();
        herds.findAllById(list.stream().map(TreatmentCase::getHerdId).distinct().toList()).forEach(h -> byId.put(h.getId(), h));

        List<Map<String, Object>> out = new ArrayList<>();
        for (TreatmentCase c : list) {
            List<TreatmentDose> ds = dosesByCase.getOrDefault(c.getId(), List.of());
            int medCost = ds.stream().mapToInt(d -> d.getCost() == null ? 0 : d.getCost()).sum();
            int vetFee = c.getVetFee() == null ? 0 : c.getVetFee();
            LocalDate hold = ds.stream().map(TreatmentDose::getMilkHoldUntil).filter(Objects::nonNull)
                    .max(Comparator.naturalOrder()).orElse(null);
            boolean notForMilking = ds.stream().anyMatch(d -> d.getMilkDays() != null && d.getMilkDays() < 0);
            LocalDate end = c.getClosedDate() != null ? c.getClosedDate() : today;
            Herd h = byId.get(c.getHerdId());

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("case", c);
            m.put("problemLabel", caseLabel(c));
            m.put("dayNumber", ChronoUnit.DAYS.between(c.getOpenedDate(), end) + 1);
            m.put("doses", ds);
            m.put("medicineCost", medCost);
            m.put("totalCost", medCost + vetFee);
            m.put("milkHoldUntil", hold);
            m.put("milkHoldActive", hold != null && !hold.isBefore(today));
            m.put("notForMilking", notForMilking);
            if (h != null) {
                m.put("tagNumber", h.getTagNumber());
                m.put("animalName", h.getAnimalName());
                m.put("imageUrl", h.getImageUrl());
                m.put("animalStatus", h.getAnimalStatus());
            }
            out.add(m);
        }
        return out;
    }

    private void timeline(Long herdId, LocalDate date, String title, String details) {
        HerdEvent e = new HerdEvent();
        e.setHerdId(herdId);
        e.setEventDate(date == null ? today() : date);
        e.setEventType(TIMELINE_EVENT);
        e.setTitle(title.length() > 250 ? title.substring(0, 250) : title);
        if (!isBlank(details)) e.setDetails(details.length() > 1000 ? details.substring(0, 1000) : details);
        events.save(e);
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }
}
