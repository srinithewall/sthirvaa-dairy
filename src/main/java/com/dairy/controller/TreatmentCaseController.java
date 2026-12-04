package com.dairy.controller;

import com.dairy.model.health.TreatmentCase;
import com.dairy.model.health.TreatmentDose;
import com.dairy.service.TreatmentService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.function.Supplier;

/**
 * Treatment cases for sick animals. Under /api/herds so the Herd Management permission covers it
 * (and milk screens, which may read herds, can read the milk holds).
 */
@RestController
@RequestMapping("/api/herds/treatments")
public class TreatmentCaseController {

    private final TreatmentService service;

    public TreatmentCaseController(TreatmentService service) {
        this.service = service;
    }

    /** ?status=OPEN (default) | RECOVERED | SOLD | DIED | ALL */
    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(defaultValue = "OPEN") String status) {
        return service.list(status);
    }

    @GetMapping("/problems")
    public Map<String, String> problems() {
        return TreatmentService.PROBLEMS;
    }

    @GetMapping("/withdrawals")
    public List<Map<String, Object>> withdrawals() {
        return service.withdrawals();
    }

    @GetMapping("/herd/{herdId}")
    public List<Map<String, Object>> forHerd(@PathVariable Long herdId) {
        return service.forHerd(herdId);
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> one(@PathVariable Long id) {
        return service.one(id).<ResponseEntity<?>>map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }

    @PostMapping
    public ResponseEntity<?> open(@RequestBody TreatmentCase body, Authentication auth) {
        return run(() -> service.one(service.open(body, auth == null ? null : auth.getName()).getId()).orElseThrow());
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable Long id, @RequestBody TreatmentCase body) {
        return run(() -> service.one(service.update(id, body).getId()).orElseThrow());
    }

    @PostMapping("/{id}/doses")
    public ResponseEntity<?> addDose(@PathVariable Long id, @RequestBody TreatmentDose body) {
        return run(() -> { service.addDose(id, body); return service.one(id).orElseThrow(); });
    }

    @DeleteMapping("/{id}/doses/{doseId}")
    public ResponseEntity<?> deleteDose(@PathVariable Long id, @PathVariable Long doseId) {
        return run(() -> { service.deleteDose(doseId); return service.one(id).orElseThrow(); });
    }

    public record CloseRequest(String outcome, LocalDate closedDate, String notes) { }

    @PostMapping("/{id}/close")
    public ResponseEntity<?> close(@PathVariable Long id, @RequestBody CloseRequest body) {
        return run(() -> service.one(service.close(id, body.outcome(), body.closedDate(), body.notes()).getId()).orElseThrow());
    }

    @PostMapping("/{id}/reopen")
    public ResponseEntity<?> reopen(@PathVariable Long id) {
        return run(() -> service.one(service.reopen(id).getId()).orElseThrow());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id) {
        return run(() -> { service.delete(id); return Map.of("deleted", id); });
    }

    private static ResponseEntity<?> run(Supplier<Object> work) {
        try {
            return ResponseEntity.ok(work.get());
        } catch (NoSuchElementException e) {
            return ResponseEntity.status(404).body(Map.of("message", e.getMessage() == null ? "Not found" : e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }
}
