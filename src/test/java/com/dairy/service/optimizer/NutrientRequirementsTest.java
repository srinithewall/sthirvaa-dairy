package com.dairy.service.optimizer;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class NutrientRequirementsTest {

    private Map<String, Double> calc(String stage, Double kg, Double milk, Integer dim) {
        return NutrientRequirements.compute(stage, NutrientRequirements.basis(stage, kg, milk), dim);
    }

    @Test
    void peakCow_530kg_19_5L() {
        Map<String, Double> t = calc("Peak Lactation", 530.0, 19.5, 60);
        assertThat(t.get("DryMatter")).isCloseTo(16.3, within(0.3));   // ~3.1% of body weight
        assertThat(t.get("CrudeProtein")).isCloseTo(2.28, within(0.1));
        assertThat(t.get("TDN")).isCloseTo(10.4, within(0.2));
        assertThat(t.get("Calcium")).isEqualTo(72.0);
    }

    @Test
    void moreMilk_needsMoreOfEverything() {
        Map<String, Double> low = calc("Mid Lactation", 450.0, 8.0, 150);
        Map<String, Double> high = calc("Mid Lactation", 450.0, 20.0, 150);
        for (String k : low.keySet()) assertThat(high.get(k)).isGreaterThan(low.get(k));
    }

    @Test
    void freshCow_eatsLessThanAtPeak() {
        double fresh = calc("Fresh Cow", 500.0, 18.0, 5).get("DryMatter");
        double peak = calc("Peak Lactation", 500.0, 18.0, 60).get("DryMatter");
        assertThat(fresh).isLessThan(peak * 0.75);
    }

    @Test
    void milkingCowWithoutRecords_assumes10L() {
        NutrientRequirements.Basis b = NutrientRequirements.basis("Peak Lactation", 450.0, null);
        assertThat(b.milkL).isEqualTo(10.0);
        assertThat(b.milkAssumed).isTrue();
    }

    @Test
    void youngStock_scaleWithWeight_andAreFarBelowACow() {
        Map<String, Double> calf = calc("3 Month Calf", 100.0, null, null);
        assertThat(calf.get("DryMatter")).isCloseTo(2.8, within(0.1));
        assertThat(calf.get("CrudeProtein")).isCloseTo(0.5, within(0.05)); // 18% of DM
        Map<String, Double> heifer = calc("1 Year Heifer", 280.0, null, null);
        assertThat(heifer.get("DryMatter")).isCloseTo(6.4, within(0.2));
        assertThat(heifer.get("CrudeProtein")).isCloseTo(0.9, within(0.05));
    }

    @Test
    void dryCow_percentOfWeight() {
        Map<String, Double> t = calc("Dry Cow", 500.0, 12.0, null); // milk ignored when dry
        assertThat(t.get("DryMatter")).isEqualTo(9.5);
        assertThat(t.get("CrudeProtein")).isEqualTo(1.14);
        assertThat(t.get("Calcium")).isEqualTo(43.0);
    }

    @Test
    void unknownStage_returnsNull() {
        assertThat(calc("Bull", 600.0, null, null)).isNull();
    }
}
