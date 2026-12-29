package com.dairy.service;

import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Picks the dewormer and dose for one animal from her own data - no manual choice. Every rule
 * lives here so the Health Due screen and the vet's Deworming list always agree.
 *
 * Order of the rules:
 *  1. Stage. Calves under 90 days get piperazine only; 90-179 days piperazine or fenbendazole.
 *  2. Milk. A milking animal never gets ivermectin (not allowed in milk) and the milk hold is
 *     the drug's withdrawal days.
 *  3. Pregnancy. No albendazole in the first 45 days. Within 60 days of calving (over 220 days
 *     pregnant) only the benzimidazoles - fenbendazole first.
 *  4. Rotation. Prefer a drug of a different class from the last one used, so worms do not
 *     become resistant.
 *  5. Dose by weight - the weighed / taped weight, or a stage default when there is none.
 *
 * Drugs and doses match the Vet shelf (vet_medicines.json). Costs are whole rupees.
 */
@Service
public class DewormerAdvisor {

    /** Drug classes; rotating between them is what slows resistance. */
    public enum DrugClass { BENZIMIDAZOLE, MACROCYCLIC_LACTONE, IMIDAZOTHIAZOLE, PIPERAZINE }

    public enum Drug {
        // label, class, unit, kg per unit, rounding step, milk days (-1 = not for milking animals), ₹ per unit, keywords
        FENBENDAZOLE("Fenbendazole bolus 1.5 g", DrugClass.BENZIMIDAZOLE, "bolus", 200, 0.5, 3, 55,
                "fenbend", "panacur", "fentas"),
        ALBENDAZOLE("Albendazole bolus 3 g", DrugClass.BENZIMIDAZOLE, "bolus", 300, 0.5, 3, 45,
                "albend", "albomar", "bandy"),
        OXYCLOZANIDE_LEVAMISOLE("Oxyclozanide + Levamisole", DrugClass.IMIDAZOTHIAZOLE, "bolus", 150, 0.5, 5, 70,
                "oxyclo", "levami", "zanil", "distodin"),
        IVERMECTIN("Ivermectin 1% injection", DrugClass.MACROCYCLIC_LACTONE, "ml", 50, 0.5, -1, 22,
                "ivermec", "neomec", "ivomec", "doramec"),
        PIPERAZINE("Piperazine liquid", DrugClass.PIPERAZINE, "ml", 1, 5, 0, 0.36,
                "piperaz");

        public final String label;
        public final DrugClass drugClass;
        public final String unit;
        public final double kgPerUnit;
        public final double step;
        public final int milkDays;
        public final double rupeesPerUnit;
        private final String[] keywords;

        Drug(String label, DrugClass drugClass, String unit, double kgPerUnit, double step, int milkDays,
             double rupeesPerUnit, String... keywords) {
            this.label = label;
            this.drugClass = drugClass;
            this.unit = unit;
            this.kgPerUnit = kgPerUnit;
            this.step = step;
            this.milkDays = milkDays;
            this.rupeesPerUnit = rupeesPerUnit;
            this.keywords = keywords;
        }

        /** The drug named in free text (an event title, a dose's medicine name), or null. */
        public static Drug detect(String text) {
            if (text == null || text.isBlank()) return null;
            String t = text.toLowerCase(Locale.ROOT);
            for (Drug d : values()) {
                for (String k : d.keywords) if (t.contains(k)) return d;
            }
            return null;
        }
    }

    public enum Stage { CALF, HEIFER, ADULT }

    /** Calves under this age get piperazine only. */
    static final int YOUNG_CALF_DAYS = 90;
    /** Under this age an animal is a calf. */
    static final int CALF_DAYS = 180;
    /** Albendazole is avoided up to this many days pregnant. */
    static final int EARLY_PREGNANCY_DAYS = 45;
    /** Past this many days pregnant she calves within ~60 days: benzimidazoles only. */
    static final int LATE_PREGNANCY_DAYS = 220;

    /**
     * What the advisor needs to know about one animal. Any field may be null when unknown.
     *
     * @param ageDays        days since birth
     * @param animalStatus   CALF, HEIFER, PREGNANT, LACTATING, DRY
     * @param parity         calvings so far
     * @param milking        true while she is being milked
     * @param pregnancyDays  days pregnant, null when not pregnant
     * @param weightKg       weighed / taped weight; null or 0 when not known
     * @param lastDrug       the last dewormer she had, null if not known
     */
    public record Animal(Integer ageDays, String animalStatus, Integer parity, boolean milking,
                         Integer pregnancyDays, Double weightKg, Drug lastDrug) {}

    /** A drug left out, and why (a short code the screens turn into a chip). */
    public record Avoided(String drug, String label, String reason) {}

    /**
     * @param reasons short codes for what decided it: CALF, YOUNG_CALF, HEIFER, MILKING, PREG_EARLY,
     *                PREG_LATE, PREGNANT, ROTATED, NO_ROTATION, WEIGHT_ESTIMATED
     */
    public record Advice(String drug, String label, String drugClass, double amount, String unit, String doseText,
                         int weightKg, boolean weightEstimated, int milkDays, int cost, String stage,
                         String lastDrug, List<String> reasons, List<Avoided> avoided) {}

    public Advice recommend(Animal a) {
        Stage stage = stageOf(a);
        List<String> reasons = new ArrayList<>();
        Map<Drug, String> avoided = new LinkedHashMap<>();
        List<Drug> candidates = new ArrayList<>();

        if (stage == Stage.CALF) {
            boolean young = a.ageDays() != null && a.ageDays() < YOUNG_CALF_DAYS
                    || a.ageDays() == null && a.weightKg() != null && a.weightKg() > 0 && a.weightKg() < 80;
            reasons.add(young ? "YOUNG_CALF" : "CALF");
            candidates.add(Drug.PIPERAZINE);
            if (!young) candidates.add(Drug.FENBENDAZOLE);
            for (Drug d : Drug.values()) if (!candidates.contains(d)) avoided.put(d, young ? "YOUNG_CALF" : "CALF");
        } else {
            if (stage == Stage.HEIFER) reasons.add("HEIFER");
            // Preference order: ivermectin also clears ticks and mites, fenbendazole is the safest
            // benzimidazole in pregnancy, then the fluke drug, then albendazole.
            candidates.addAll(List.of(Drug.IVERMECTIN, Drug.FENBENDAZOLE, Drug.ALBENDAZOLE, Drug.OXYCLOZANIDE_LEVAMISOLE));
            avoided.put(Drug.PIPERAZINE, "CALF_ONLY");
            candidates.remove(Drug.PIPERAZINE);

            if (a.milking()) {
                reasons.add("MILKING");
                drop(candidates, avoided, Drug.IVERMECTIN, "MILKING");
                // Shortest milk hold first for a milking cow.
                candidates.sort((x, y) -> Integer.compare(x.milkDays, y.milkDays));
            }
            Integer preg = a.pregnancyDays();
            if (preg != null && preg >= 0) {
                if (preg <= EARLY_PREGNANCY_DAYS) {
                    reasons.add("PREG_EARLY");
                    drop(candidates, avoided, Drug.ALBENDAZOLE, "PREG_EARLY");
                } else if (preg > LATE_PREGNANCY_DAYS) {
                    reasons.add("PREG_LATE");
                    drop(candidates, avoided, Drug.IVERMECTIN, "PREG_LATE");
                    drop(candidates, avoided, Drug.OXYCLOZANIDE_LEVAMISOLE, "PREG_LATE");
                } else {
                    reasons.add("PREGNANT");
                }
            }
        }

        // Rotation: skip the class she had last time, as long as something else is still allowed.
        if (a.lastDrug() != null) {
            List<Drug> other = candidates.stream().filter(d -> d.drugClass != a.lastDrug().drugClass).toList();
            if (!other.isEmpty() && other.size() < candidates.size()) {
                for (Drug d : candidates) if (!other.contains(d)) avoided.putIfAbsent(d, "SAME_CLASS");
                candidates = new ArrayList<>(other);
                reasons.add("ROTATED");
            } else if (other.isEmpty()) {
                reasons.add("NO_ROTATION");
            }
        }

        Drug pick = candidates.get(0);
        avoided.remove(pick);

        double weight = a.weightKg() != null && a.weightKg() > 0 ? a.weightKg() : defaultWeight(stage, a.ageDays());
        boolean estimated = a.weightKg() == null || a.weightKg() <= 0;
        if (estimated) reasons.add("WEIGHT_ESTIMATED");

        double amount = dose(pick, weight);
        int milkDays = a.milking() ? Math.max(0, pick.milkDays) : 0;
        int cost = (int) Math.round(amount * pick.rupeesPerUnit);

        List<Avoided> out = new ArrayList<>();
        avoided.forEach((d, why) -> out.add(new Avoided(d.name(), d.label, why)));
        return new Advice(pick.name(), pick.label, pick.drugClass.name(), amount, pick.unit,
                doseText(amount, pick.unit), (int) Math.round(weight), estimated, milkDays, cost, stage.name(),
                a.lastDrug() != null ? a.lastDrug().name() : null, reasons, out);
    }

    private static void drop(List<Drug> candidates, Map<Drug, String> avoided, Drug d, String why) {
        if (candidates.remove(d)) avoided.put(d, why);
    }

    static Stage stageOf(Animal a) {
        String status = a.animalStatus() == null ? "" : a.animalStatus().trim().toUpperCase(Locale.ROOT);
        if (a.ageDays() != null) {
            // Under six months, or still marked a calf in her first year.
            if (a.ageDays() < CALF_DAYS || ("CALF".equals(status) && a.ageDays() < 365)) return Stage.CALF;
        } else if ("CALF".equals(status)) {
            return Stage.CALF;
        }
        boolean calved = a.parity() != null && a.parity() > 0;
        if (!calved && !a.milking() && ("HEIFER".equals(status) || "CALF".equals(status)
                || (a.ageDays() != null && a.ageDays() < 900 && !"DRY".equals(status) && !"LACTATING".equals(status)))) {
            return Stage.HEIFER;
        }
        return Stage.ADULT;
    }

    /** A rough weight when the animal has never been weighed or taped. */
    static double defaultWeight(Stage stage, Integer ageDays) {
        return switch (stage) {
            case CALF -> ageDays == null ? 60 : Math.min(150, 30 + ageDays * 0.6);
            case HEIFER -> 250;
            case ADULT -> 350;
        };
    }

    /** Units for the weight, rounded up to the drug's step (half a bolus, half a ml, 5 ml). */
    static double dose(Drug d, double weightKg) {
        double raw = weightKg / d.kgPerUnit;
        double steps = Math.ceil(raw / d.step - 1e-9);
        return Math.max(d.step, steps * d.step);
    }

    static String doseText(double amount, String unit) {
        String n = amount == Math.rint(amount) ? String.valueOf((long) amount) : String.valueOf(amount);
        return n + " " + unit;
    }
}
