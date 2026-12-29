package com.dairy.service;

import com.dairy.service.DewormerAdvisor.Advice;
import com.dairy.service.DewormerAdvisor.Animal;
import com.dairy.service.DewormerAdvisor.Drug;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class DewormerAdvisorTest {

    private final DewormerAdvisor advisor = new DewormerAdvisor();

    private static Animal cow(boolean milking, Integer pregDays, Double kg, Drug last) {
        return new Animal(5 * 365, milking ? "LACTATING" : "DRY", 3, milking, pregDays, kg, last);
    }

    private static boolean avoided(Advice a, Drug d, String why) {
        return a.avoided().stream().anyMatch(x -> x.drug().equals(d.name()) && x.reason().equals(why));
    }

    @Test
    void youngCalfGetsPiperazineByWeight() {
        Advice a = advisor.recommend(new Animal(40, "CALF", 0, false, null, 52.0, null));
        assertEquals("PIPERAZINE", a.drug());
        assertEquals(55, a.amount()); // 10 ml per 10 kg, rounded up to 5 ml
        assertEquals("CALF", a.stage());
        assertTrue(a.reasons().contains("YOUNG_CALF"));
        assertEquals(0, a.milkDays());
    }

    @Test
    void olderCalfRotatesOffPiperazine() {
        Advice a = advisor.recommend(new Animal(120, "CALF", 0, false, null, 110.0, Drug.PIPERAZINE));
        assertEquals("FENBENDAZOLE", a.drug());
        assertEquals(1.0, a.amount()); // 110 / 200 = 0.55 -> 1 bolus
        assertTrue(a.reasons().contains("ROTATED"));
    }

    @Test
    void animalStillMarkedCalfInHerFirstYearStaysOnCalfDrugs() {
        Advice a = advisor.recommend(new Animal(265, "CALF", 0, false, null, 89.0, null));
        assertEquals("CALF", a.stage());
        assertEquals("PIPERAZINE", a.drug());
        assertEquals(90.0, a.amount());
    }

    @Test
    void milkingCowNeverGetsIvermectinAndCarriesMilkHold() {
        Advice a = advisor.recommend(cow(true, null, 410.0, null));
        assertEquals("FENBENDAZOLE", a.drug());
        assertEquals(2.5, a.amount()); // 410 / 200 = 2.05 -> 2.5 bolus
        assertEquals(3, a.milkDays());
        assertTrue(avoided(a, Drug.IVERMECTIN, "MILKING"));
        assertEquals(138, a.cost()); // 2.5 x ₹55, whole rupees
    }

    @Test
    void milkingCowLastGivenBenzimidazoleRotatesToLevamisole() {
        Advice a = advisor.recommend(cow(true, null, 400.0, Drug.ALBENDAZOLE));
        assertEquals("OXYCLOZANIDE_LEVAMISOLE", a.drug());
        assertEquals(3.0, a.amount()); // 400 / 150 = 2.67 -> 3
        assertEquals(5, a.milkDays());
        assertTrue(a.reasons().contains("ROTATED"));
        assertTrue(avoided(a, Drug.FENBENDAZOLE, "SAME_CLASS"));
    }

    @Test
    void earlyPregnancyAvoidsAlbendazole() {
        Advice a = advisor.recommend(cow(true, 30, 380.0, Drug.OXYCLOZANIDE_LEVAMISOLE));
        assertEquals("FENBENDAZOLE", a.drug());
        assertTrue(avoided(a, Drug.ALBENDAZOLE, "PREG_EARLY"));
        assertTrue(a.reasons().contains("PREG_EARLY"));
    }

    @Test
    void earlyPregnancyNeverAlbendazoleEvenWhenRotatingFromFenbendazole() {
        Advice a = advisor.recommend(cow(true, 20, 380.0, Drug.FENBENDAZOLE));
        assertNotEquals("ALBENDAZOLE", a.drug());
        assertEquals("OXYCLOZANIDE_LEVAMISOLE", a.drug());
    }

    @Test
    void dryCowMidPregnancyGetsIvermectin() {
        Advice a = advisor.recommend(cow(false, 150, 450.0, null));
        assertEquals("IVERMECTIN", a.drug());
        assertEquals(9.0, a.amount()); // 1 ml per 50 kg
        assertEquals(0, a.milkDays());
    }

    @Test
    void closeToCalvingOnlyFenbendazoleEvenIfLastWasBenzimidazole() {
        Advice a = advisor.recommend(cow(false, 250, 450.0, Drug.FENBENDAZOLE));
        assertEquals("FENBENDAZOLE", a.drug());
        assertTrue(a.reasons().contains("PREG_LATE"));
        assertTrue(a.reasons().contains("NO_ROTATION"));
        assertTrue(avoided(a, Drug.IVERMECTIN, "PREG_LATE"));
    }

    @Test
    void dryCowRotatesAwayFromIvermectin() {
        Advice a = advisor.recommend(cow(false, null, 420.0, Drug.IVERMECTIN));
        assertEquals("FENBENDAZOLE", a.drug());
        assertTrue(avoided(a, Drug.IVERMECTIN, "SAME_CLASS"));
    }

    @Test
    void heiferWithoutWeightUsesStageDefault() {
        Advice a = advisor.recommend(new Animal(400, "HEIFER", 0, false, null, null, null));
        assertEquals("HEIFER", a.stage());
        assertEquals("IVERMECTIN", a.drug());
        assertEquals(250, a.weightKg());
        assertTrue(a.weightEstimated());
        assertEquals(5.0, a.amount());
    }

    @Test
    void detectsDrugFromFreeText() {
        assertEquals(Drug.FENBENDAZOLE, Drug.detect("Deworming Done (Fenbendazole)"));
        assertEquals(Drug.IVERMECTIN, Drug.detect("Neomec 10 ml"));
        assertEquals(Drug.ALBENDAZOLE, Drug.detect("Albomar bolus"));
        assertNull(Drug.detect("Deworming Done (Routine)"));
    }
}
