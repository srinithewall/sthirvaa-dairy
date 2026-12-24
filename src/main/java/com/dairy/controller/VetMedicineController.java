package com.dairy.controller;

import com.dairy.model.User;
import com.dairy.model.shed.VetMedicine;
import com.dairy.repo.UserRepository;
import com.dairy.repo.shed.VetMedicineRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Monitor → Vet: the farm's medicine shelf. Everyone with shed access reads it; only the super admin (user 1, or srinivas) edits it. */
@RestController
@RequestMapping("/api/shed/medicines")
public class VetMedicineController {

    private static final long SUPER_ADMIN_ID = 1L;
    private static final String SUPER_ADMIN_USERNAME = "srinivas";

    private final VetMedicineRepository repo;
    private final UserRepository users;
    private final ObjectMapper mapper;

    public VetMedicineController(VetMedicineRepository repo, UserRepository users, ObjectMapper mapper) {
        this.repo = repo;
        this.users = users;
        this.mapper = mapper;
    }

    @GetMapping
    @Transactional
    public Map<String, Object> list(Authentication auth) throws Exception {
        if (repo.count() == 0) seed(); else fillPhotos();
        return Map.of("canEdit", isSuperAdmin(auth), "items", repo.findAllByOrderBySortOrderAscIdAsc());
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody VetMedicine body, Authentication auth) {
        if (!isSuperAdmin(auth)) return forbidden();
        body.setId(null);
        if (body.getSortOrder() == null) {
            body.setSortOrder(repo.findAll().stream().mapToInt(m -> m.getSortOrder() == null ? 0 : m.getSortOrder()).max().orElse(0) + 1);
        }
        return save(body, auth);
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable Long id, @RequestBody VetMedicine body, Authentication auth) {
        if (!isSuperAdmin(auth)) return forbidden();
        VetMedicine m = repo.findById(id).orElse(null);
        if (m == null) return ResponseEntity.notFound().build();
        body.setId(id);
        if (body.getSortOrder() == null) body.setSortOrder(m.getSortOrder());
        return save(body, auth);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable Long id, Authentication auth) {
        if (!isSuperAdmin(auth)) return forbidden();
        if (!repo.existsById(id)) return ResponseEntity.notFound().build();
        repo.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    private ResponseEntity<?> save(VetMedicine m, Authentication auth) {
        if (m.getName() == null || m.getName().isBlank() || m.getCat() == null || m.getCat().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("message", "Name and group are needed"));
        }
        m.setName(m.getName().trim());
        if (m.getMilkDays() == null) m.setMilkDays(0);
        if (m.getVetOnly() == null) m.setVetOnly(false);
        m.setUpdatedBy(auth.getName());
        m.setUpdatedAt(LocalDateTime.now());
        return ResponseEntity.ok(repo.save(m));
    }

    private boolean isSuperAdmin(Authentication auth) {
        if (auth == null) return false;
        String name = auth.getName();
        User u = users.findByUsername(name).or(() -> users.findByEmail(name)).orElse(null);
        return u != null && ((u.getId() != null && u.getId() == SUPER_ADMIN_ID) || SUPER_ADMIN_USERNAME.equalsIgnoreCase(u.getUsername()));
    }

    private static ResponseEntity<?> forbidden() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("message", "Only the super admin can change the medicine list"));
    }

    /** First open: fill the shelf with the starter list. */
    private void seed() throws Exception {
        List<VetMedicine> list = starterList();
        list.forEach(m -> { m.setId(null); m.setUpdatedBy("seed"); m.setUpdatedAt(LocalDateTime.now()); });
        repo.saveAll(list);
    }

    /** Medicines with no photo yet (null; "" means removed on purpose) take the starter list's photo of the same name. */
    private void fillPhotos() throws Exception {
        List<VetMedicine> missing = repo.findAll().stream().filter(m -> m.getImageUrl() == null).toList();
        if (missing.isEmpty()) return;
        Map<String, String> photos = new HashMap<>();
        for (VetMedicine s : starterList()) {
            if (s.getImageUrl() != null && !s.getImageUrl().isBlank()) photos.put(s.getName().trim().toLowerCase(), s.getImageUrl());
        }
        List<VetMedicine> changed = new ArrayList<>();
        for (VetMedicine m : missing) {
            String url = m.getName() == null ? null : photos.get(m.getName().trim().toLowerCase());
            if (url != null) { m.setImageUrl(url); changed.add(m); }
        }
        if (!changed.isEmpty()) repo.saveAll(changed);
    }

    private List<VetMedicine> starterList() throws Exception {
        try (InputStream in = new ClassPathResource("vet_medicines.json").getInputStream()) {
            return mapper.readValue(in, new TypeReference<>() { });
        }
    }
}
