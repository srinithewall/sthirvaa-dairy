package com.dairy.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class MonthReviewServiceTest {

    @Test
    void dueOnTheLastTwoDaysAndUpToTheFifth() {
        assertNull(MonthReviewService.dueMonth(LocalDate.of(2026, 12, 29)));
        assertEquals("2026-12", MonthReviewService.dueMonth(LocalDate.of(2026, 12, 30)));
        assertEquals("2026-12", MonthReviewService.dueMonth(LocalDate.of(2026, 12, 31)));
        assertEquals("2026-12", MonthReviewService.dueMonth(LocalDate.of(2027, 1, 5)));
        assertNull(MonthReviewService.dueMonth(LocalDate.of(2027, 1, 6)));
        assertEquals("2027-02", MonthReviewService.dueMonth(LocalDate.of(2027, 2, 27)));
        assertEquals("2027-02", MonthReviewService.dueMonth(LocalDate.of(2027, 2, 28)));
    }

    @Test
    void neverDueBeforeTheFirstReviewMonth() {
        assertNull(MonthReviewService.dueMonth(LocalDate.of(2026, 12, 3)));
        assertNull(MonthReviewService.dueMonth(LocalDate.of(2026, 11, 30)));
    }

    @Test
    void sundaysWhoseWeekIsOver() {
        LocalDate dec1 = LocalDate.of(2026, 12, 1), dec31 = LocalDate.of(2026, 12, 31);
        // December 2026: Sundays 6, 13, 20, 27. On the 27th itself that week is still running.
        assertEquals(java.util.List.of(LocalDate.of(2026, 12, 6), LocalDate.of(2026, 12, 13), LocalDate.of(2026, 12, 20)),
                MonthReviewService.sundays(dec1, LocalDate.of(2026, 12, 27), LocalDate.of(2026, 12, 27)));
        assertEquals(4, MonthReviewService.sundays(dec1, dec31, LocalDate.of(2027, 1, 2)).size());
    }
}
