package com.dairy.controller;

import com.dairy.dto.AnimalReminderRow;
import com.dairy.service.AnimalReminderService;
import com.dairy.service.DewormerAdvisor;
import com.dairy.service.HealthDueService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

/**
 * Health Due (was "Animal health reminders"): reminders that have fallen due, one animal's history
 * of a treatment, the automatic dewormer advice, and the vet's deworming list.
 */
@RestController
@RequestMapping("/api/herds/reminders")
public class AnimalReminderController {

    @Autowired
    private AnimalReminderService reminderService;

    @Autowired
    private HealthDueService healthDue;

    @GetMapping("/due")
    public List<AnimalReminderRow> getDue() {
        return reminderService.getDue();
    }

    /** ?herdId=12&type=DEWORMING_DUE - every past deworming (or vaccination, PD, AI, treatment). */
    @GetMapping("/history")
    public List<HealthDueService.HistoryEntry> history(@RequestParam Long herdId,
                                                       @RequestParam(defaultValue = "DEWORMING_DUE") String type) {
        return healthDue.history(herdId, type);
    }

    /** The dewormer and dose for one animal, from her own data. */
    @GetMapping("/dewormer")
    public ResponseEntity<DewormerAdvisor.Advice> dewormer(@RequestParam Long herdId) {
        return healthDue.advise(herdId).map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }

    /** Monitor → Vet → Deworming: due within a week (and done today), each with its advice. */
    @GetMapping("/deworming/vet")
    public List<HealthDueService.VetRow> vetDue() {
        return healthDue.vetDue();
    }

    /** Sick bay: every animal's deworming and vaccination as done / soon / overdue. */
    @GetMapping("/cover")
    public List<HealthDueService.CoverRow> cover() {
        return healthDue.cover();
    }

    public record DoseBody(Long herdId, String drug, Double amount, LocalDate date) {}

    /** The vet records the dose given; saved as the usual DEWORMED event. */
    @PostMapping("/deworming/dose")
    public ResponseEntity<?> recordDose(@RequestBody DoseBody body, Authentication auth) {
        if (body == null || body.herdId() == null) return ResponseEntity.badRequest().body(Map.of("message", "Animal is needed"));
        try {
            return ResponseEntity.ok(healthDue.recordDose(body.herdId(), body.drug(), body.amount(), body.date(),
                    auth != null ? auth.getName() : null));
        } catch (NoSuchElementException e) {
            return ResponseEntity.notFound().build();
        } catch (IllegalStateException | IllegalArgumentException e) {
            return ResponseEntity.status(409).body(Map.of("message", e.getMessage()));
        }
    }
}
