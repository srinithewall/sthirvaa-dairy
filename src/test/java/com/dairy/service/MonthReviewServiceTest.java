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

    @Test
    void reviewReminderGoesToUnsignedPartnersOncePerDevice() {
        com.dairy.model.User lokesh = user("lokesh", "t1", com.dairy.model.Role.ADMIN);
        com.dairy.model.User lokeshAgain = user("lokesh.k", "t1", com.dairy.model.Role.ADMIN);
        com.dairy.model.User bhavya = user("bhavya", "t2", com.dairy.model.Role.ADMIN);
        com.dairy.model.User srinivas = user("srinivas", "t3", com.dairy.model.Role.ADMIN);
        com.dairy.model.User noApp = user("bhavya2", null, com.dairy.model.Role.ADMIN);
        com.dairy.model.User worker = user("ravi", "t4", com.dairy.model.Role.STAFF);
        java.util.function.Function<com.dairy.model.User, String> partner = u -> {
            String n = u.getUsername();
            return n.startsWith("lokesh") ? "Lokesh" : n.startsWith("bhavya") ? "Bhavya" : n.startsWith("srinivas") ? "Srinivas" : null;
        };
        var to = MonthReviewService.reviewRecipients(
                java.util.List.of(lokesh, lokeshAgain, bhavya, srinivas, noApp, worker), partner, java.util.Set.of("Srinivas"));
        assertEquals(java.util.List.of(lokesh, bhavya), to);
    }

    private static com.dairy.model.User user(String name, String token, com.dairy.model.Role role) {
        com.dairy.model.User u = new com.dairy.model.User();
        u.setUsername(name);
        u.setFcmToken(token);
        u.setRole(role);
        return u;
    }
}
