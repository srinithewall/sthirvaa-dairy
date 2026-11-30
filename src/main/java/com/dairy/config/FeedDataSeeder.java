package com.dairy.config;

import com.dairy.model.AnimalRequirement;
import com.dairy.model.FeedKnowledge;
import com.dairy.model.FeedMaster;
import com.dairy.model.FeedNutrition;
import com.dairy.repository.AnimalRequirementRepository;
import com.dairy.repository.FeedMasterRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import com.dairy.service.FeedService;

import java.io.InputStream;
import java.util.List;
import java.util.Map;

@Component
public class FeedDataSeeder implements CommandLineRunner {

    @Autowired
    private FeedMasterRepository feedMasterRepository;

    @Autowired
    private AnimalRequirementRepository animalRequirementRepository;

    @Autowired
    private FeedService feedService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private com.dairy.repository.FeedNutritionRepository feedNutritionRepository;

    @Autowired
    private com.dairy.service.optimizer.FeedReferenceValues feedReferenceValues;

    @Override
    public void run(String... args) throws Exception {
        seedFeeds();
        seedCargillFeeds();
        capMineralFeeds();
        replaceStandInNutrition();
        dropAnimalStageUniqueConstraint();
        seedAnimalRequirements();
    }

    /** Drop the legacy unique index on animal_stage so we can have breed-specific rows per stage. */
    private void dropAnimalStageUniqueConstraint() {
        try {
            // Find and drop all unique indexes on animal_stage (Hibernate-generated name varies)
            List<Map<String, Object>> indexes = jdbcTemplate.queryForList(
                "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS " +
                "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'animal_requirements' " +
                "AND COLUMN_NAME = 'animal_stage' AND NON_UNIQUE = 0 AND INDEX_NAME != 'PRIMARY'");
            for (Map<String, Object> idx : indexes) {
                String indexName = (String) idx.get("INDEX_NAME");
                jdbcTemplate.execute("ALTER TABLE animal_requirements DROP INDEX " + indexName);
                System.out.println("Dropped unique index: " + indexName);
            }
        } catch (Exception e) {
            System.out.println("No unique index to drop on animal_stage (safe to ignore): " + e.getMessage());
        }
    }

    private void seedFeeds() {
        if (feedMasterRepository.count() == 0) {
            try {
                ObjectMapper mapper = new ObjectMapper();
                InputStream is = new ClassPathResource("feed_seed_data.json").getInputStream();
                List<Map<String, Object>> feeds = mapper.readValue(is, new TypeReference<List<Map<String, Object>>>() {});
                
                // Add missing essential feeds if not present
                boolean hasMaizePowder = feeds.stream().anyMatch(f -> "Maize Powder".equals(f.get("feedName")));
                if (!hasMaizePowder) {
                    feeds.add(Map.of("feedName", "Maize Powder", "category", "Concentrate", "costRating", "Medium", "palatabilityRating", 5));
                }
                
                for (Map<String, Object> feedData : feeds) {
                    FeedMaster feed = new FeedMaster();
                    feed.setFeedName((String) feedData.get("feedName"));
                    feed.setCategory((String) feedData.get("category"));
                    feed.setReferenceSource((String) feedData.get("referenceSource"));
                    if (feedData.get("palatabilityRating") != null) {
                        feed.setPalatabilityRating(Integer.parseInt(feedData.get("palatabilityRating").toString()));
                    }
                    feed.setRemarks((String) feedData.get("remarks"));
                    
                    // Add dummy translations and cost
                    feed.setKannadaName(feed.getFeedName() + " (ಕನ್ನಡ)");
                    feed.setTamilName(feed.getFeedName() + " (தமிழ்)");
                    feed.setCostRating("Medium");
                    
                    if (feedData.get("minDailyQtyKg") != null) {
                        feed.setMinDailyQtyKg(Double.parseDouble(feedData.get("minDailyQtyKg").toString()));
                    }
                    if (feedData.get("maxDailyQtyKg") != null) {
                        feed.setMaxDailyQtyKg(Double.parseDouble(feedData.get("maxDailyQtyKg").toString()));
                    }
                    
                    // Force minimum inclusions for our balanced ration
                    String fn = feed.getFeedName();
                    if ("Wheat Straw".equalsIgnoreCase(fn) || "Paddy Straw".equalsIgnoreCase(fn)) {
                        feed.setMinDailyQtyKg(1.5); // Minimum 1.5kg dry fodder
                    } else if ("Mineral Mixture".equalsIgnoreCase(fn)) {
                        feed.setMinDailyQtyKg(0.1); // Minimum 100g
                    } else if ("Salt".equalsIgnoreCase(fn)) {
                        feed.setMinDailyQtyKg(0.03); // Minimum 30g
                    } else if ("Maize Powder".equalsIgnoreCase(fn) || "Wheat Bran".equalsIgnoreCase(fn) || "Soybean Meal".equalsIgnoreCase(fn)) {
                        feed.setMinDailyQtyKg(0.5); // Minimum 500g of concentrates
                    }

                    FeedMaster savedFeed = feedService.saveFeed(feed);
                    
                    FeedNutrition nutrition = new FeedNutrition();
                    nutrition.setFeedMaster(savedFeed);
                    
                    // Override with specific verified data for our balanced ration ingredients
                    fn = feed.getFeedName();
                    if ("Hybrid Napier".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(20.0); nutrition.setCrudeProteinPct(8.0); nutrition.setTdnPct(55.0); nutrition.setCalciumPct(0.40);
                    } else if ("Lucerne".equalsIgnoreCase(fn) || "Cowpea".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(20.0); nutrition.setCrudeProteinPct(19.0); nutrition.setTdnPct(60.0); nutrition.setCalciumPct(1.40);
                    } else if ("Wheat Straw".equalsIgnoreCase(fn) || "Paddy Straw".equalsIgnoreCase(fn) || "Rice Straw".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(90.0); nutrition.setCrudeProteinPct(3.5); nutrition.setTdnPct(42.0); nutrition.setCalciumPct(0.30);
                    } else if ("Maize Powder".equalsIgnoreCase(fn) || "Fodder Maize".equalsIgnoreCase(fn)) {
                        // Assuming Fodder Maize is green, but Maize Powder is grain. Let's make a new entry or just catch all maize
                        nutrition.setDryMatterPct(88.0); nutrition.setCrudeProteinPct(9.5); nutrition.setTdnPct(82.0); nutrition.setCalciumPct(0.05);
                    } else if ("Wheat Bran".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(88.0); nutrition.setCrudeProteinPct(15.0); nutrition.setTdnPct(67.0); nutrition.setCalciumPct(0.12);
                    } else if ("Soybean Meal".equalsIgnoreCase(fn) || "Groundnut Cake".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(90.0); nutrition.setCrudeProteinPct(46.0); nutrition.setTdnPct(77.0); nutrition.setCalciumPct(0.30);
                    } else if ("Mineral Mixture".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(97.0); nutrition.setCrudeProteinPct(0.0); nutrition.setTdnPct(0.0); nutrition.setCalciumPct(22.0);
                    } else if ("Salt".equalsIgnoreCase(fn)) {
                        nutrition.setDryMatterPct(100.0); nutrition.setCrudeProteinPct(0.0); nutrition.setTdnPct(0.0); nutrition.setCalciumPct(0.0);
                    } else {
                        // Fallback logic
                        if ("Grass".equalsIgnoreCase(feed.getCategory())) {
                            nutrition.setCrudeProteinPct(8.0); nutrition.setTdnPct(55.0); nutrition.setCalciumPct(0.4); nutrition.setDryMatterPct(20.0);
                            nutrition.setPrimaryNutrient("Fiber"); nutrition.setNutritionRating("High");
                        } else if ("Legume".equalsIgnoreCase(feed.getCategory())) {
                            nutrition.setCrudeProteinPct(18.0); nutrition.setTdnPct(60.0); nutrition.setCalciumPct(1.2); nutrition.setDryMatterPct(20.0);
                            nutrition.setPrimaryNutrient("Protein+Minerals"); nutrition.setNutritionRating("Very High");
                        } else if ("Dry".equalsIgnoreCase(feed.getCategory())) {
                            nutrition.setCrudeProteinPct(4.0); nutrition.setTdnPct(40.0); nutrition.setCalciumPct(0.3); nutrition.setDryMatterPct(90.0);
                            nutrition.setPrimaryNutrient("Fiber"); nutrition.setNutritionRating("Low");
                        } else {
                            nutrition.setCrudeProteinPct(10.0); nutrition.setTdnPct(65.0); nutrition.setCalciumPct(0.5); nutrition.setDryMatterPct(90.0);
                            nutrition.setPrimaryNutrient("Energy"); nutrition.setNutritionRating("Medium");
                        }
                    }
                    
                    feedService.saveNutrition(nutrition);
                    
                    FeedKnowledge knowledge = new FeedKnowledge();
                    knowledge.setFeedMaster(savedFeed);
                    knowledge.setDescription("Generated knowledge base for " + feed.getFeedName());
                    feedService.saveKnowledge(knowledge);
                }
                System.out.println("Seeded " + feeds.size() + " feed ingredients from JSON.");
            } catch (Exception e) {
                System.err.println("Failed to seed feed data: " + e.getMessage());
            }
        }
    }

    /**
     * Cargill Milkgen compound cattle feeds bought for the herd. Added by name when missing,
     * so this also runs against an already-seeded catalogue. Nutrients are from the bag
     * guarantees (CP min, fibre max, moisture max 11%); TDN is the typical value for
     * BIS Type I compound feed of that protein grade. Cost is the bag price / 50 kg.
     */
    private void seedCargillFeeds() {
        // name, CP %, TDN %, Ca %, cost per kg, remarks
        Object[][] cargill = {
            {"Cargill Milkgen 5000+", 20.0, 68.0, 0.8, 30.4, "For cows up to ~15 L/day. CP 20% min, fat 2.5% min, fibre 12% max."},
            {"Cargill Milkgen 8000",  22.0, 70.0, 0.9, 34.0, "For cows ~15-25 L/day. CP 22% min, fat 2.5% min, fibre 10% max."},
            {"Cargill Milkgen 10000", 24.0, 72.0, 1.0, 40.0, "For cows over 25 L/day. CP 24% min, fat 4% min, fibre 10% max."},
        };
        try {
            List<String> existing = feedMasterRepository.findAll().stream()
                .map(f -> f.getFeedName() == null ? "" : f.getFeedName().trim().toLowerCase())
                .toList();
            for (Object[] c : cargill) {
                String name = (String) c[0];
                if (existing.contains(name.toLowerCase())) continue;

                FeedMaster feed = new FeedMaster();
                feed.setFeedName(name);
                feed.setCategory("Concentrate");
                feed.setFeedType("Compound Feed");
                feed.setReferenceSource("Cargill Milkgen bag label");
                feed.setRemarks((String) c[5]);
                feed.setCostRating("High");
                feed.setPalatabilityRating(5);
                feed.setCostPerKgAsFed((Double) c[4]);
                feed.setMaxDailyQtyKg(8.0);
                FeedMaster saved = feedService.saveFeed(feed);

                FeedNutrition n = new FeedNutrition();
                n.setFeedMaster(saved);
                n.setDryMatterPct(89.0);
                n.setMoisturePct(11.0);
                n.setCrudeProteinPct((Double) c[1]);
                n.setTdnPct((Double) c[2]);
                n.setCalciumPct((Double) c[3]);
                n.setPhosphorusPct(0.5);
                n.setPrimaryNutrient("Protein+Energy");
                n.setNutritionRating("Very High");
                n.setReferenceSource("Cargill Milkgen bag label");
                feedService.saveNutrition(n);

                FeedKnowledge k = new FeedKnowledge();
                k.setFeedMaster(saved);
                k.setDescription(name + " - Cargill compound cattle feed (pellets).");
                feedService.saveKnowledge(k);
                System.out.println("Seeded feed: " + name);
            }
        } catch (Exception e) {
            System.err.println("Failed to seed Cargill feeds: " + e.getMessage());
        }
    }

    /**
     * Daily limits for salt and mineral mixture where none is set. Without them the optimizer
     * treats free, 100%-dry-matter salt as filler and suggests kilos of it.
     */
    private void capMineralFeeds() {
        Map<String, Double> caps = Map.of("salt", 0.05, "mineral mixture", 0.15);
        try {
            for (FeedMaster f : feedMasterRepository.findAll()) {
                if (f.getFeedName() == null || f.getMaxDailyQtyKg() != null) continue;
                Double cap = caps.get(f.getFeedName().trim().toLowerCase());
                if (cap == null) continue;
                f.setMaxDailyQtyKg(cap);
                feedMasterRepository.save(f);
                System.out.println("Capped " + f.getFeedName() + " at " + cap + " kg/day");
            }
        } catch (Exception e) {
            System.err.println("Failed to cap mineral feeds: " + e.getMessage());
        }
    }

    /**
     * Most of the catalogue was filled with one of three stand-in nutrient sets (DM/CP/TDN/Ca
     * 25/10/60/0.3, 25/12/55/0.5, 25/20/65/1.2). Swap those for standard values from
     * feed_reference_values.json. Rows that no longer match a stand-in set were edited by
     * hand and are left alone, so this is safe to run on every start.
     */
    private void replaceStandInNutrition() {
        double[][] standIns = {{25, 10, 60, 0.3}, {25, 12, 55, 0.5}, {25, 20, 65, 1.2}};
        int fixed = 0;
        try {
            for (FeedNutrition n : feedNutritionRepository.findAllWithFeedMaster()) {
                if (n.getFeedMaster() == null) continue;
                boolean standIn = false;
                for (double[] si : standIns) {
                    if (eq(n.getDryMatterPct(), si[0]) && eq(n.getCrudeProteinPct(), si[1])
                            && eq(n.getTdnPct(), si[2]) && eq(n.getCalciumPct(), si[3])) standIn = true;
                }
                if (!standIn) continue;
                com.fasterxml.jackson.databind.JsonNode ref = feedReferenceValues.forFeed(n.getFeedMaster().getFeedName());
                if (ref == null) continue;
                n.setDryMatterPct(ref.get("dryMatterPct").asDouble());
                n.setMoisturePct(100 - ref.get("dryMatterPct").asDouble());
                n.setCrudeProteinPct(ref.get("crudeProteinPct").asDouble());
                n.setTdnPct(ref.get("tdnPct").asDouble());
                n.setCalciumPct(ref.get("calciumPct").asDouble());
                n.setPhosphorusPct(ref.get("phosphorusPct").asDouble());
                n.setReferenceSource("Standard values (ICAR / Feedipedia typical)");
                feedNutritionRepository.save(n);
                fixed++;
            }
            if (fixed > 0) System.out.println("Replaced stand-in nutrition on " + fixed + " feeds");
        } catch (Exception e) {
            System.err.println("Failed to replace stand-in nutrition: " + e.getMessage());
        }
    }

    private static boolean eq(Double v, double x) { return v != null && Math.abs(v - x) < 1e-6; }

    private void seedAnimalRequirements() {
        animalRequirementRepository.deleteAll();
        if (animalRequirementRepository.count() == 0) {
            String[] stages = {"3 Month Calf", "6 Month Calf", "1 Year Heifer", "Pregnant Heifer", 
                               "Dry Cow", "Fresh Cow", "Early Lactation", "Peak Lactation", 
                               "Mid Lactation", "Late Lactation"};
            
            for (String stage : stages) {
                // Generic requirement
                AnimalRequirement req = new AnimalRequirement();
                req.setAnimalStage(stage);
                req.setDryMatterIntake(12.0); // feasible DM
                req.setCrudeProteinReq(1.8);  // 15% CP
                req.setTdnReq(7.0);           // 58% TDN
                req.setCalciumReq(40.0);
                animalRequirementRepository.save(req);

                // Specific requirement for Holstein Friesian
                AnimalRequirement hfReq = new AnimalRequirement();
                hfReq.setAnimalStage(stage);
                hfReq.setBreed("Holstein Friesian");
                hfReq.setBodyWeightMin(200.0);
                hfReq.setBodyWeightMax(600.0);
                
                // Set requirements according to Claude's targets for underconditioned HF
                if (stage.contains("Lactation") || stage.contains("Cow")) {
                    hfReq.setDryMatterIntake(9.0);   // ~8.3-9.2 kg
                    hfReq.setCrudeProteinReq(1.10);  // ~1.10 kg (1100g)
                    hfReq.setTdnReq(6.0);            // ~5.9-6.3 kg
                    hfReq.setCalciumReq(73.0);       // ~73 g
                } else if (stage.contains("Calf")) {
                    hfReq.setDryMatterIntake(3.0);
                    hfReq.setCrudeProteinReq(0.40);
                    hfReq.setTdnReq(2.0);
                    hfReq.setCalciumReq(20.0);
                } else {
                    // Heifers
                    hfReq.setDryMatterIntake(6.0);
                    hfReq.setCrudeProteinReq(0.70);
                    hfReq.setTdnReq(4.0);
                    hfReq.setCalciumReq(40.0);
                }
                
                animalRequirementRepository.save(hfReq);
            }
            System.out.println("Seeded animal requirements (including breed-specific ones).");
        }
    }
}
