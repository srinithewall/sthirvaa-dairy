package com.dairy.model.health;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class TreatmentDoseTest {

    private static TreatmentDose dose(LocalDate start, Integer days, Integer milkDays) {
        TreatmentDose d = new TreatmentDose();
        d.setStartDate(start);
        d.setDays(days);
        d.setMilkDays(milkDays);
        return d;
    }

    private static final LocalDate START = LocalDate.of(2026, 12, 1);

    @Test
    void holdRunsMilkDaysPastTheLastDose() {
        // 3-day course: doses on 1, 2, 3 Dec; 4 milk days -> discard through 7 Dec.
        TreatmentDose d = dose(START, 3, 4);
        assertEquals(LocalDate.of(2026, 12, 3), d.getLastDoseDate());
        assertEquals(LocalDate.of(2026, 12, 7), d.getMilkHoldUntil());
    }

    @Test
    void noHoldForZeroOrNotForMilking() {
        assertNull(dose(START, 3, 0).getMilkHoldUntil());
        assertNull(dose(START, 3, -1).getMilkHoldUntil());
        assertNull(dose(START, 3, null).getMilkHoldUntil());
    }

    @Test
    void missingDaysCountsAsOneDose() {
        assertEquals(START, dose(START, null, 2).getLastDoseDate());
        assertEquals(LocalDate.of(2026, 12, 3), dose(START, 0, 2).getMilkHoldUntil());
    }
}
