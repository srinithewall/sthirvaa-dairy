package com.dairy.service.optimizer;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Standard nutrient values and typical market prices per feed (feed_reference_values.json).
 * Nutrients replace the stand-in values the catalogue was first filled with; prices are the
 * last resort when the Store has never priced a feed, so no feed looks free to the optimizer.
 */
@Component
public class FeedReferenceValues {

    private final Map<String, JsonNode> feeds = new HashMap<>();
    private final Map<String, Double> categoryCost = new HashMap<>();

    public FeedReferenceValues() {
        try (InputStream is = new ClassPathResource("feed_reference_values.json").getInputStream()) {
            JsonNode root = new ObjectMapper().readTree(is);
            root.path("feeds").fields().forEachRemaining(e -> feeds.put(key(e.getKey()), e.getValue()));
            root.path("categoryCostPerKg").fields()
                    .forEachRemaining(e -> categoryCost.put(key(e.getKey()), e.getValue().asDouble()));
        } catch (Exception e) {
            throw new IllegalStateException("Cannot read feed_reference_values.json", e);
        }
    }

    private static String key(String s) { return s == null ? "" : s.trim().toLowerCase(); }

    /** Reference values for a feed by name, or null. Fields: dryMatterPct, crudeProteinPct, tdnPct, calciumPct, phosphorusPct, costPerKg. */
    public JsonNode forFeed(String feedName) { return feeds.get(key(feedName)); }

    /** Typical Rs/kg as fed: the feed's own reference price, else its category's, else null. */
    public Double referenceCost(String feedName, String category) {
        JsonNode f = forFeed(feedName);
        if (f != null && f.hasNonNull("costPerKg")) return f.get("costPerKg").asDouble();
        return categoryCost.get(key(category));
    }
}
