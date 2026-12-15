package com.dairy.controller;

import com.dairy.model.Herd;
import com.dairy.repo.HerdRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * Feeds the public farm page at the site root. Open to anyone, so it hands out
 * only a name, a photo and a group ("cow", or "young" for calves and heifers) per animal -
 * current and past (sold/disposed) cattle alike. No counts, breeds, tags, ages, status,
 * milk or health data.
 */
@RestController
@RequestMapping("/api/public")
public class PublicShowcaseController {

    private static final Set<String> CATTLE = Set.of("COW", "BUFFALO", "HEIFER", "CALF", "BULL");
    private static final Set<String> YOUNG = Set.of("CALF", "HEIFER");

    private static boolean young(Herd h) {
        return YOUNG.contains(Optional.ofNullable(h.getAnimalStatus()).orElse("").toUpperCase())
                || YOUNG.contains(h.getAnimalType().toUpperCase());
    }

    @Autowired private HerdRepository herdRepository;

    @GetMapping("/showcase")
    public ResponseEntity<Map<String, Object>> showcase() {
        List<Map<String, Object>> animals = herdRepository.findAll().stream()
                .filter(h -> h.getAnimalType() != null && CATTLE.contains(h.getAnimalType().toUpperCase()))
                .filter(h -> h.getImageUrl() != null && !h.getImageUrl().isBlank())
                // Current herd first, then past animals; alphabetical within each.
                .sorted(Comparator
                        .comparing((Herd h) -> !"ACTIVE".equalsIgnoreCase(h.getStatus()))
                        .thenComparing(h -> Optional.ofNullable(h.getAnimalName()).orElse("~").trim().toLowerCase()))
                .map(h -> {
                    Map<String, Object> a = new LinkedHashMap<>();
                    a.put("id", h.getId());
                    a.put("name", h.getAnimalName() == null ? null : h.getAnimalName().trim());
                    a.put("imageUrl", h.getImageUrl());
                    a.put("group", young(h) ? "young" : "cow");
                    return a;
                })
                .collect(Collectors.toList());

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(10, TimeUnit.MINUTES).cachePublic())
                .body(Map.of("animals", animals));
    }
}
