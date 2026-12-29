package com.dairy.service;

import com.dairy.model.HerdEvent;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;

/**
 * Done / soon / overdue for one animal and one routine (deworming, vaccination) - the colour of
 * its tile on the Sick bay screen.
 *
 *  DONE    - next dose more than SOON_DAYS away (green tick)
 *  SOON    - next dose today or within SOON_DAYS (amber)
 *  OVERDUE - next dose date has passed, or never given (red)
 */
public final class HerdCover {

    public enum State { DONE, SOON, OVERDUE }

    /** Days before the next dose that a tile turns amber. */
    public static final int SOON_DAYS = 14;

    /** Days between vaccinations when no reminder says otherwise (the animal page's default). */
    public static final int VACCINATION_INTERVAL_DAYS = 180;

    private HerdCover() {}

    /** @param next null means never given / unknown, which counts as overdue */
    public static State state(LocalDate last, LocalDate next, LocalDate today) {
        if (next == null) return State.OVERDUE;
        if (next.isBefore(today)) return State.OVERDUE;
        if (!next.isAfter(today.plusDays(SOON_DAYS))) return State.SOON;
        return State.DONE;
    }

    public record Vaccination(LocalDate last, LocalDate next, String name) {}

    /**
     * Last vaccination and when the next is due: the earliest open VACCINATION_DUE reminder, else
     * the last dose plus the interval. Never vaccinated -> next is null (overdue).
     */
    public static Vaccination vaccination(List<HerdEvent> events) {
        HerdEvent lastDone = null;
        for (HerdEvent e : events) {
            if (e.getEventDate() == null || !"VACCINATION_DONE".equalsIgnoreCase(e.getEventType())) continue;
            if (lastDone == null || e.getEventDate().isAfter(lastDone.getEventDate())) lastDone = e;
        }
        LocalDate next = null;
        for (HerdEvent e : events) {
            if (e.getEventDate() == null || !"VACCINATION_DUE".equalsIgnoreCase(e.getEventType())) continue;
            if (AnimalReminderService.isHandled(e, events)) continue;
            if (next == null || e.getEventDate().isBefore(next)) next = e.getEventDate();
        }
        LocalDate last = lastDone == null ? null : lastDone.getEventDate();
        if (next == null && last != null) next = last.plusDays(VACCINATION_INTERVAL_DAYS);
        return new Vaccination(last, next, lastDone == null ? null : vaccineName(lastDone.getTitle()));
    }

    /** "FMD Vaccination Done" -> "FMD"; "Routine Vaccination Done" -> "Routine". */
    static String vaccineName(String title) {
        if (title == null) return null;
        String t = title.replaceAll("(?i)vaccination|vaccine|done|\\(|\\)", " ").replaceAll("\\s+", " ").trim();
        return t.isEmpty() ? null : t.substring(0, 1).toUpperCase(Locale.ROOT) + t.substring(1);
    }

    public static long daysBetween(LocalDate from, LocalDate to) {
        return from == null || to == null ? 0 : ChronoUnit.DAYS.between(from, to);
    }
}
