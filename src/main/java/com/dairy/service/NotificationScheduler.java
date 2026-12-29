package com.dairy.service;

import com.dairy.model.Setting;
import com.dairy.repository.SettingRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Optional;

/**
 * Off when SCHEDULER_ENABLED=false. A local backend shares the production database, so its
 * jobs would generate chores and send reminders alongside the server's.
 */
@Component
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(
        name = "app.scheduler.enabled", havingValue = "true", matchIfMissing = true)
public class NotificationScheduler {

    private static final Logger logger = LoggerFactory.getLogger(NotificationScheduler.class);

    private static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

    @Autowired
    private SettingRepository settingRepository;

    @Autowired
    private PushNotificationService pushNotificationService;

    @Autowired
    private FarmActivityService farmActivityService;

    @Autowired
    private ChoreReminderService choreReminderService;

    @Autowired
    private MonthReviewService monthReviewService;

    // Check every minute at second 0
    @Scheduled(cron = "0 * * * * ?")
    public void runScheduler() {
        Optional<Setting> reminderTimeSetting = settingRepository.findById("milk_production_reminder_time");
        if (reminderTimeSetting.isEmpty() || reminderTimeSetting.get().getSettingValue() == null) {
            return;
        }

        String targetTimeStr = reminderTimeSetting.get().getSettingValue().trim();
        String currentTimeStr = LocalTime.now(ZONE).format(DateTimeFormatter.ofPattern("HH:mm"));

        if (currentTimeStr.equals(targetTimeStr)) {
            logger.info("Scheduler matched reminder time ({}). Triggering check...", targetTimeStr);
            pushNotificationService.checkAndSendProductionReminder();
            pushNotificationService.checkAndSendEventReminders();
        }
    }

    /** Materialises the day's chores just after midnight IST and ages out anything left open. */
    @Scheduled(cron = "0 5 0 * * ?", zone = "Asia/Kolkata")
    public void generateDailyChores() {
        LocalDate today = LocalDate.now(ZONE);
        try {
            int created = farmActivityService.generateLogsForDate(today);
            int overdue = farmActivityService.markOverdue(today);
            logger.info("Daily chore generation for {}: {} created, {} marked overdue.", today, created, overdue);
        } catch (Exception ex) {
            logger.error("Daily chore generation failed for " + today, ex);
        }
    }

    /**
     * Drives the staff reminder cadence. Runs every 15 minutes; the per-chore interval and the
     * daily cap decide whether anything is actually sent.
     */
    /**
     * Monthly review: 8 am, 1 pm and 6 pm, a push to each partner who hasn't acknowledged it yet
     * (last two days of the month, until they sign).
     */
    @Scheduled(cron = "0 0 8,13,18 * * ?", zone = "Asia/Kolkata")
    public void remindMonthlyReview() {
        try {
            int sent = monthReviewService.remindUnsigned(MonthReviewService.today());
            if (sent > 0) logger.info("Monthly review reminder sent to {} device(s).", sent);
        } catch (Exception ex) {
            logger.error("Monthly review reminder failed", ex);
        }
    }

    @Scheduled(cron = "0 0/15 * * * ?", zone = "Asia/Kolkata")
    public void sweepChoreReminders() {
        try {
            choreReminderService.sweep();
        } catch (Exception ex) {
            logger.error("Chore reminder sweep failed", ex);
        }
    }
}
