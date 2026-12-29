package com.dairy.service;

import com.dairy.model.Herd;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class HealthDueServiceTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 29);

    @Test
    void readsTheDoseBackFromTheSavedDetails() {
        assertEquals("2.5 bolus", HealthDueService.doseIn("Fenbendazole bolus 1.5 g · 2.5 bolus · 410 kg"));
        assertEquals("9 ml", HealthDueService.doseIn("Ivermectin 1% injection · 9 ml · 450 kg"));
        assertNull(HealthDueService.doseIn("Routine dose"));
    }

    @Test
    void sameDayDewormingShowsOnceWithTheDrugNamed() {
        var d = LocalDate.of(2026, 11, 1);
        var list = HealthDueService.onePerDay(java.util.List.of(
                new HealthDueService.HistoryEntry(d, null, null, "", "HERD_EVENT"),
                new HealthDueService.HistoryEntry(d, "Fenbendazole bolus 1.5 g", "2 bolus", "", "HERD_EVENT"),
                new HealthDueService.HistoryEntry(d.minusMonths(3), null, null, "", "HERD_EVENT")));
        assertEquals(2, list.size());
        assertEquals("Fenbendazole bolus 1.5 g", list.get(0).drug());
        assertEquals("Routine", list.get(1).drug());
    }

    @Test
    void pregnantCowStillGivingMilkCountsAsMilking() {
        Herd h = new Herd();
        h.setAnimalStatus("PREGNANT");
        h.setBirthDate(TODAY.minusYears(5));
        h.setAvgMilk30Days(9.0);
        h.setPregnancyDaysPregnant(120);
        h.setCalculatedWeight(0.0);
        DewormerAdvisor.Animal a = HealthDueService.toAnimal(h, null, TODAY);
        assertTrue(a.milking());
        assertEquals(120, a.pregnancyDays());
        assertNull(a.weightKg()); // 0 means not weighed
    }

    @Test
    void dryCowIsNotMilkingEvenWithOldMilkAverage() {
        Herd h = new Herd();
        h.setAnimalStatus("DRY");
        h.setAvgMilk30Days(3.0);
        assertFalse(HealthDueService.toAnimal(h, null, TODAY).milking());
    }
}
