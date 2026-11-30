package com.dairy.service.optimizer;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Daily nutrient targets for one animal from its own body weight, milk yield and days in milk,
 * replacing the flat placeholder table (12 kg DM / 1.8 kg CP / 7 kg TDN / 40 g Ca for every stage).
 *
 * Milking cows (factorial):
 *   DM intake  NRC 2001: (0.372 x milk + 0.0968 x BW^0.75) x (1 - e^(-0.192 x (weeks in milk + 3.67)))
 *              - milk taken as 4% fat-corrected; the last term is the low intake just after calving.
 *   Protein    Kearl / ICAR: 4.4 g CP per kg BW^0.75 for maintenance + 90 g per litre of milk,
 *              and at least 12-14% of DM intake depending on stage.
 *   TDN        35.5 g per kg BW^0.75 for maintenance + 330 g per litre of milk.
 *   Calcium    0.036 g per kg BW + 2.7 g per litre of milk (NRC 2001 at ~45% absorption).
 *
 * Dry cows, heifers and calves: intake as % of body weight; protein, TDN and calcium as % of DM.
 *
 * Returns null for a stage it doesn't know, so the caller can fall back to the table.
 */
public final class NutrientRequirements {

    private NutrientRequirements() {}

    /** Inputs actually used, so callers can log or show how a target was reached. */
    public static final class Basis {
        public final double weightKg;
        public final boolean weightAssumed;
        public final double milkL;
        public final boolean milkAssumed;

        Basis(double weightKg, boolean weightAssumed, double milkL, boolean milkAssumed) {
            this.weightKg = weightKg;
            this.weightAssumed = weightAssumed;
            this.milkL = milkL;
            this.milkAssumed = milkAssumed;
        }
    }

    /** Assumed yield for a milking cow with no milk records in the last 30 days. */
    static final double DEFAULT_MILK_L = 10;

    public static boolean isLactating(String stage) {
        return stage != null && (stage.contains("Lactation") || stage.equals("Fresh Cow"));
    }

    public static Basis basis(String stage, Double weightKg, Double milkL) {
        boolean wAssumed = weightKg == null || weightKg <= 0;
        double bw = wAssumed ? defaultWeight(stage) : weightKg;
        boolean lact = isLactating(stage);
        boolean mAssumed = lact && (milkL == null || milkL <= 0);
        double milk = !lact ? 0 : mAssumed ? DEFAULT_MILK_L : milkL;
        return new Basis(bw, wAssumed, milk, mAssumed);
    }

    /** Targets keyed DryMatter / CrudeProtein / TDN (kg) and Calcium (g), or null for an unknown stage. */
    public static Map<String, Double> compute(String stage, Basis b, Integer dim) {
        if (stage == null) return null;
        double bw = b.weightKg;
        double mbw = Math.pow(bw, 0.75);
        double dmi, cp, tdn, ca;

        if (isLactating(stage)) {
            double milk = b.milkL;
            double weeks = dim != null && dim >= 0 ? dim / 7.0 : 8;
            dmi = (0.372 * milk + 0.0968 * mbw) * (1 - Math.exp(-0.192 * (weeks + 3.67)));
            double minCpShare = stage.equals("Mid Lactation") ? 0.13 : stage.equals("Late Lactation") ? 0.12 : 0.14;
            cp = Math.max(0.0044 * mbw + 0.090 * milk, dmi * minCpShare);
            tdn = 0.0355 * mbw + 0.330 * milk;
            ca = 0.036 * bw + 2.7 * milk;
        } else {
            double dmiPct, cpPct, tdnPct, caPct;
            switch (stage) {
                case "Dry Cow":         dmiPct = 1.9;  cpPct = 12; tdnPct = 60; caPct = 0.45; break;
                case "Pregnant Heifer": dmiPct = 2.0;  cpPct = 13; tdnPct = 62; caPct = 0.50; break;
                case "1 Year Heifer":   dmiPct = growingDmiPct(bw); cpPct = 14; tdnPct = 65; caPct = 0.50; break;
                case "6 Month Calf":    dmiPct = growingDmiPct(bw); cpPct = 16; tdnPct = 70; caPct = 0.60; break;
                case "3 Month Calf":    dmiPct = growingDmiPct(bw); cpPct = 18; tdnPct = 72; caPct = 0.70; break;
                default: return null;
            }
            dmi = bw * dmiPct / 100;
            cp = dmi * cpPct / 100;
            tdn = dmi * tdnPct / 100;
            ca = dmi * caPct * 10; // % of DM -> grams
        }

        Map<String, Double> t = new LinkedHashMap<>();
        t.put("DryMatter", round(dmi, 1));
        t.put("CrudeProtein", round(cp, 2));
        t.put("TDN", round(tdn, 1));
        t.put("Calcium", (double) Math.round(ca));
        return t;
    }

    /** Growing stock eat a larger share of body weight when small: ~2.75% at 100 kg, 2% from 400 kg. */
    private static double growingDmiPct(double bw) {
        return Math.max(2.0, Math.min(2.8, 3.0 - 0.0025 * bw));
    }

    private static double defaultWeight(String stage) {
        switch (stage == null ? "" : stage) {
            case "3 Month Calf":    return 90;
            case "6 Month Calf":    return 160;
            case "1 Year Heifer":   return 280;
            case "Pregnant Heifer": return 400;
            default:                return 450;
        }
    }

    private static double round(double v, int places) {
        double f = Math.pow(10, places);
        return Math.round(v * f) / f;
    }
}
