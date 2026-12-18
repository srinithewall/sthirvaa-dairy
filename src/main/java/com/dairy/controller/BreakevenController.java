package com.dairy.controller;

import com.dairy.service.BreakevenService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** The Breakeven plan: months in cash, a normal month, the herd, and the farm's milestones (see BreakevenService). */
@RestController
@RequestMapping("/api/reports/breakeven")
public class BreakevenController {
    @Autowired
    private BreakevenService breakevenService;

    @GetMapping
    public Map<String, Object> get(@RequestParam(defaultValue = "12") int months) {
        return breakevenService.report(Math.min(36, Math.max(1, months)));
    }

    /** Replaces the milestones: [{name, kind: PROFIT|LITRES, target, note, legal}]. */
    @PutMapping("/milestones")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public ResponseEntity<?> saveMilestones(@RequestBody List<Map<String, Object>> milestones) {
        if (milestones.size() > 20) return ResponseEntity.badRequest().body("At most 20 milestones");
        breakevenService.saveMilestones(milestones);
        return ResponseEntity.ok().build();
    }
}
