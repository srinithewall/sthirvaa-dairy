package com.dairy.service;

import com.dairy.model.HerdEvent;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class HerdCoverTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 30);

    private static HerdEvent ev(String type, LocalDate d, String title) {
        return new HerdEvent(1L, d, type, title, null);
    }

    @Test
    void colourByNextDate() {
        assertEquals(HerdCover.State.DONE, HerdCover.state(TODAY.minusDays(40), TODAY.plusDays(50), TODAY));
        assertEquals(HerdCover.State.SOON, HerdCover.state(TODAY.minusDays(80), TODAY.plusDays(10), TODAY));
        assertEquals(HerdCover.State.SOON, HerdCover.state(TODAY.minusDays(90), TODAY, TODAY));
        assertEquals(HerdCover.State.OVERDUE, HerdCover.state(TODAY.minusDays(100), TODAY.minusDays(1), TODAY));
        assertEquals(HerdCover.State.OVERDUE, HerdCover.state(null, null, TODAY));
    }

    @Test
    void vaccinationNextFromOpenReminderElseInterval() {
        var withReminder = HerdCover.vaccination(List.of(
                ev("VACCINATION_DONE", LocalDate.of(2026, 11, 1), "FMD Vaccination Done"),
                ev("VACCINATION_DUE", LocalDate.of(2027, 4, 30), "Vaccination Scheduled")));
        assertEquals(LocalDate.of(2027, 4, 30), withReminder.next());
        assertEquals("FMD", withReminder.name());

        var noReminder = HerdCover.vaccination(List.of(ev("VACCINATION_DONE", LocalDate.of(2026, 6, 1), "Routine Vaccination Done")));
        assertEquals(LocalDate.of(2026, 6, 1).plusDays(180), noReminder.next());
        assertEquals("Routine", noReminder.name());
    }

    @Test
    void neverVaccinatedIsOverdue() {
        var none = HerdCover.vaccination(List.of());
        assertNull(none.next());
        assertEquals(HerdCover.State.OVERDUE, HerdCover.state(none.last(), none.next(), TODAY));
    }
}
