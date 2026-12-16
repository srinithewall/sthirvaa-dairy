package com.dairy.controller;

import com.dairy.service.FarmClimateService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/** The farm location (settings table) and its monthly climate, for the breeding calendar. */
@RestController
@RequestMapping("/api/farm/climate")
public class FarmClimateController {

    private final FarmClimateService climate;

    public FarmClimateController(FarmClimateService climate) {
        this.climate = climate;
    }

    @GetMapping
    public ResponseEntity<?> get() {
        try {
            return ResponseEntity.ok(climate.climate());
        } catch (RuntimeException e) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("location", climate.location());
            body.put("error", String.valueOf(e.getMessage()));
            return ResponseEntity.status(503).body(body);
        }
    }
}
