package com.dairy.controller;

import com.dairy.service.MonthReviewService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** The partners' monthly review: summary, leg checks and sign-off (see MonthReviewService). */
@RestController
@RequestMapping("/api/review")
public class MonthReviewController {

    private final MonthReviewService service;

    public MonthReviewController(MonthReviewService service) {
        this.service = service;
    }

    /** Whether this login must sign a review before using the app. */
    @GetMapping("/due")
    public Map<String, Object> due(Authentication auth) {
        return service.due(auth == null ? null : auth.getName());
    }

    /** Sends the review reminder to the caller's own phone now, to check the push. */
    @PostMapping("/reminders/test")
    public ResponseEntity<Map<String, Object>> testPush(Authentication auth) {
        Map<String, Object> r = service.testPush(auth == null ? null : auth.getName());
        return Boolean.TRUE.equals(r.get("sent")) ? ResponseEntity.ok(r) : ResponseEntity.badRequest().body(r);
    }

    /** Who has signed this month's review (light; for the Ledger button). */
    @GetMapping("/{month}/status")
    public Map<String, Object> status(@PathVariable String month) {
        return service.status(month);
    }

    @GetMapping("/{month}")
    public Map<String, Object> summary(@PathVariable String month, Authentication auth) {
        return service.summary(month, auth.getName());
    }

    /** Body: {"weak": true | false | null}. */
    @PutMapping("/{month}/legs/{herdId}")
    public Map<String, Object> legs(@PathVariable String month, @PathVariable Long herdId,
                                    @RequestBody Map<String, Object> body, Authentication auth) {
        Object w = body == null ? null : body.get("weak");
        service.markLegs(month, herdId, w == null ? null : Boolean.TRUE.equals(w) || "true".equals(String.valueOf(w)), auth.getName());
        return service.summary(month, auth.getName());
    }

    @PostMapping("/{month}/sign")
    public ResponseEntity<?> sign(@PathVariable String month, Authentication auth) {
        try {
            return ResponseEntity.ok(service.sign(month, auth.getName()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }
}
