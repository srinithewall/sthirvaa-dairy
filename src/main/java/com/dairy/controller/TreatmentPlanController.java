package com.dairy.controller;

import com.dairy.model.User;
import com.dairy.model.health.TreatmentPlanItem;
import com.dairy.repo.UserRepository;
import com.dairy.repo.health.TreatmentPlanItemRepository;
import com.dairy.service.TreatmentService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.io.InputStream;
import java.util.*;

/**
 * The treatment-plan table (Monitor → Vet → Plans): per sick-bay problem, the home remedies, the
 * vet-shelf medicines and when to call the vet. Everyone reads it; only the super admin edits it.
 */
@RestController
@RequestMapping("/api/herds/treatment-plans")
public class TreatmentPlanController {

    private static final long SUPER_ADMIN_ID = 1L;
    private static final String SUPER_ADMIN_USERNAME = "srinivas";
    private static final Set<String> KINDS = Set.of(TreatmentPlanItem.HOME, TreatmentPlanItem.MEDICINE, TreatmentPlanItem.VET_IF);

    private static final String ADDED_LATER = "DRY_DUNG";

    private final TreatmentPlanItemRepository repo;
    private final UserRepository users;
    private final ObjectMapper mapper;

    public TreatmentPlanController(TreatmentPlanItemRepository repo, UserRepository users, ObjectMapper mapper) {
        this.repo = repo;
        this.users = users;
        this.mapper = mapper;
    }

    @GetMapping
    public Map<String, Object> list(Authentication auth) throws Exception {
        seedIfEmpty();
        return Map.of("canEdit", isSuperAdmin(auth), "items", repo.findAllByOrderByProblemAscSortOrderAscIdAsc());
    }

    /** Replaces one problem's lines with the ones sent, in that order. */
    @PutMapping("/{problem}")
    @Transactional
    public ResponseEntity<?> save(@PathVariable String problem, @RequestBody List<TreatmentPlanItem> items, Authentication auth) {
        if (!isSuperAdmin(auth)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("message", "Only the super admin can change the treatment plans"));
        }
        String key = problem.trim().toUpperCase(Locale.ROOT);
        if (!TreatmentService.PROBLEMS.containsKey(key)) return ResponseEntity.badRequest().body(Map.of("message", "Unknown problem"));
        repo.deleteAll(repo.findByProblem(key));
        int order = 0;
        List<TreatmentPlanItem> saved = new ArrayList<>();
        for (TreatmentPlanItem it : items == null ? List.<TreatmentPlanItem>of() : items) {
            if (it.getName() == null || it.getName().isBlank() || it.getKind() == null || !KINDS.contains(it.getKind())) continue;
            it.setId(null);
            it.setProblem(key);
            it.setName(it.getName().trim());
            it.setHow(it.getHow() == null || it.getHow().isBlank() ? null : it.getHow().trim());
            if (TreatmentPlanItem.VET_IF.equals(it.getKind())) {
                it.setTimesPerDay(null);
                it.setDays(null);
            } else {
                it.setTimesPerDay(Math.max(1, it.getTimesPerDay() == null ? 1 : it.getTimesPerDay()));
                it.setDays(Math.max(1, it.getDays() == null ? 1 : it.getDays()));
            }
            it.setSortOrder(++order);
            saved.add(it);
        }
        return ResponseEntity.ok(repo.saveAll(saved));
    }

    /**
     * First open fills the table once: screens that ask at the same moment wait here instead of each seeding.
     * A problem added after that (ADDED_LATER) gets its starting plan when it has none; the rest stay as edited.
     */
    private synchronized void seedIfEmpty() throws Exception {
        boolean empty = repo.count() == 0;
        if (!empty && !repo.findByProblem(ADDED_LATER).isEmpty()) return;
        try (InputStream in = new ClassPathResource("treatment_plans.json").getInputStream()) {
            List<TreatmentPlanItem> list = mapper.readValue(in, new TypeReference<>() { });
            if (!empty) list.removeIf(i -> !ADDED_LATER.equals(i.getProblem()));
            list.forEach(i -> i.setId(null));
            repo.saveAll(list);
        }
    }

    private boolean isSuperAdmin(Authentication auth) {
        if (auth == null) return false;
        String name = auth.getName();
        User u = users.findByUsername(name).or(() -> users.findByEmail(name)).orElse(null);
        return u != null && ((u.getId() != null && u.getId() == SUPER_ADMIN_ID) || SUPER_ADMIN_USERNAME.equalsIgnoreCase(u.getUsername()));
    }
}
