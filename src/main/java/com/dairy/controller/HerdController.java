package com.dairy.controller;

import com.dairy.model.Herd;
import com.dairy.service.HerdService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/api/herds")
public class HerdController {
    @Autowired
    private HerdService herdService;

    @GetMapping
    public ResponseEntity<?> getAllHerds() {
        List<com.dairy.model.Herd> herds = herdService.getAllHerds();
        
        // Use null-safe grouping for animal types
        java.util.Map<String, Long> animalCounts = herds.stream()
                .filter(h -> h.getAnimalType() != null)
                .collect(java.util.stream.Collectors.groupingBy(
                    com.dairy.model.Herd::getAnimalType, 
                    java.util.stream.Collectors.counting()
                ));
        
        java.util.Map<String, Object> counts = new java.util.HashMap<>(animalCounts);
        
        // Add Specific Counts (Lactation and Calf using unified status)
        counts.put("Lactation", herds.stream().filter(h -> "LACTATING".equalsIgnoreCase(h.getAnimalStatus())).count());
        counts.put("Calf", herds.stream().filter(h -> "CALF".equalsIgnoreCase(h.getAnimalStatus())).count());
        
        java.util.Map<String, Object> response = new java.util.HashMap<>();
        response.put("herds", herds);
        response.put("counts", counts);
        response.put("total", (long) herds.size());
        
        return ResponseEntity.ok(response);
    }

    @GetMapping("/{id}")
    public ResponseEntity<Herd> getHerdById(@PathVariable Long id) {
        return herdService.getHerdById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/status/{status}")
    public List<Herd> getByStatus(@PathVariable String status) {
        return herdService.getAllHerds().stream()
                .filter(h -> status.equalsIgnoreCase(h.getAnimalStatus()))
                .collect(java.util.stream.Collectors.toList());
    }

    @GetMapping("/type/{animalType}")
    public List<Herd> getHerdsByType(@PathVariable String animalType) {
        return herdService.getHerdsByAnimalType(animalType);
    }

    @PostMapping
    @PreAuthorize("@ss.can('HERDS')")
    public Herd createHerd(@RequestBody Herd herd) {
        return herdService.saveHerd(herd);
    }

    @PutMapping("/{id}")
    @PreAuthorize("@ss.can('HERDS')")
    public ResponseEntity<Herd> updateHerd(@PathVariable Long id, @RequestBody Herd herd) {
        return herdService.getHerdById(id)
                .map(existing -> {
                    herd.setId(id);
                    if (herd.getDisposedDate() == null) herd.setDisposedDate(existing.getDisposedDate());
                    // The edit form doesn't carry BCS; keep the score set from the table
                    if (herd.getBcs() == null) {
                        herd.setBcs(existing.getBcs());
                        herd.setBcsDate(existing.getBcsDate());
                    }
                    // The edit form doesn't carry the base minimum weight; it is set from the weight report.
                    if (herd.getBaseMinWeightKg() == null) {
                        herd.setBaseMinWeightKg(existing.getBaseMinWeightKg());
                        herd.setBaseMinWeightDate(existing.getBaseMinWeightDate());
                        herd.setBaseMinWeightManual(existing.getBaseMinWeightManual());
                    }
                    // Nor the milk potential set from the Efficiency report.
                    if (herd.getMilkPotentialSet() == null) herd.setMilkPotentialSet(existing.getMilkPotentialSet());
                    // Forms that don't carry the earlier-lactation count (poultry, older screens) keep it.
                    if (herd.getPreviousLactations() == null) herd.setPreviousLactations(existing.getPreviousLactations());
                    return ResponseEntity.ok(herdService.saveHerd(herd));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    /** Records today's Body Condition Score (1, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 5) in the animal's history; null removes today's score. */
    @PatchMapping("/{id}/bcs")
    @PreAuthorize("@ss.can('HERDS')")
    public ResponseEntity<?> updateBcs(@PathVariable Long id, @RequestBody java.util.Map<String, Double> body) {
        Double bcs = body.get("bcs");
        if (bcs != null && !HerdService.isValidBcs(bcs)) return ResponseEntity.badRequest().body("BCS must be 1, 2, 2.25, 2.5, 2.75, 3, 3.5, 4 or 5");
        return herdService.scoreBcs(id, bcs)
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @Autowired
    private com.dairy.repo.HerdRepository herdRepository;

    /**
     * Sets a grown cow's base minimum healthy weight by hand ({"kg": 470}); {"kg": null} clears it so
     * the app suggests one again from her next weighing and BCS.
     */
    @PatchMapping("/{id}/base-weight")
    @PreAuthorize("@ss.can('HERDS')")
    public ResponseEntity<?> updateBaseWeight(@PathVariable Long id, @RequestBody java.util.Map<String, Double> body) {
        Double kg = body.get("kg");
        if (kg != null && (kg < 30 || kg > 1500)) return ResponseEntity.badRequest().body("Base minimum must be between 30 and 1500 kg");
        if (!herdRepository.existsById(id)) return ResponseEntity.notFound().build();
        if (kg == null) herdRepository.setBaseMinWeight(id, null, null, null);
        else herdRepository.setBaseMinWeight(id, (double) Math.round(kg), java.time.LocalDate.now(), true);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@ss.can('HERDS')")
    public ResponseEntity<Void> deleteHerd(@PathVariable Long id) {
        herdService.deleteHerd(id);
        return ResponseEntity.noContent().build();
    }
}
