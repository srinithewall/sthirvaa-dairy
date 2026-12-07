package com.dairy.service.shed;

import com.dairy.model.Role;
import com.dairy.model.User;
import com.dairy.model.shed.ShedAlert;
import com.dairy.repo.UserRepository;
import com.dairy.repo.shed.ShedAlertRepository;
import com.dairy.service.PushNotificationService;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Shed alerts with repeat suppression: one open alert per dedup key. A push goes out when an alert
 * opens or gets more severe; an unacknowledged CRITICAL is pushed again after REPEAT_HOURS; a
 * notified alert sends one "back to normal" push when it clears. Pushes go to admin logins.
 * At most one shed push goes out per PUSH_GAP_HOURS across all alerts - a flapping internet line
 * or camera must not buzz phones all day. Every alert still shows on the Monitor screen.
 */
@Service
public class ShedAlertService {

    static final int REPEAT_HOURS = 24;
    static final int PUSH_GAP_HOURS = 24;
    private static final List<String> ORDER = List.of("CRITICAL", "WARNING", "INFO");

    private final ShedAlertRepository repo;
    private final UserRepository users;
    private final PushNotificationService push;

    public ShedAlertService(ShedAlertRepository repo, UserRepository users, PushNotificationService push) {
        this.repo = repo;
        this.users = users;
        this.push = push;
    }

    /** Opens the alert, or refreshes the open one with the same key. */
    @Transactional
    public ShedAlert raise(String type, String severity, String dedupKey, Long deviceId, Long cameraId, String message) {
        LocalDateTime now = ShedService.now();
        Optional<ShedAlert> open = repo.findFirstByDedupKeyAndResolvedAtIsNull(dedupKey);
        if (open.isPresent()) {
            ShedAlert a = open.get();
            boolean worse = rank(severity) < rank(a.getSeverity());
            a.setLastSeenAt(now);
            a.setRepeatCount(a.getRepeatCount() + 1);
            a.setMessage(message);
            if (worse) a.setSeverity(severity);
            boolean repeat = "CRITICAL".equals(a.getSeverity()) && a.getAcknowledgedAt() == null
                // Never pushed (held back by the daily limit) or last pushed a day ago: push when allowed.
                && (a.getNotifiedAt() == null || a.getNotifiedAt().isBefore(now.minusHours(REPEAT_HOURS)));
            if (worse || repeat) notify(a, now);
            return repo.save(a);
        }
        ShedAlert a = new ShedAlert();
        a.setType(type);
        a.setSeverity(severity);
        a.setDedupKey(dedupKey);
        a.setDeviceId(deviceId);
        a.setCameraId(cameraId);
        a.setMessage(message);
        a.setFirstSeenAt(now);
        a.setLastSeenAt(now);
        if (!"INFO".equals(severity)) notify(a, now);
        return repo.save(a);
    }

    @Transactional
    public void resolve(String dedupKey) {
        repo.findFirstByDedupKeyAndResolvedAtIsNull(dedupKey).ifPresent(a -> {
            LocalDateTime now = ShedService.now();
            a.setResolvedAt(now);
            if (a.getNotifiedAt() != null && pushAllowed(now)) {
                a.setNotifiedAt(now);
                send("Shed: back to normal", a.getMessage().replaceFirst("\\.$", "") + " - fixed.");
            }
            repo.save(a);
        });
    }

    @Transactional
    public void resolveForDevice(Long deviceId) {
        LocalDateTime now = ShedService.now();
        for (ShedAlert a : repo.findByResolvedAtIsNull()) {
            if (deviceId.equals(a.getDeviceId())) {
                a.setResolvedAt(now);
                repo.save(a);
            }
        }
    }

    @Transactional
    public Optional<ShedAlert> acknowledge(Long id, String by) {
        return repo.findById(id).map(a -> {
            a.setAcknowledgedAt(ShedService.now());
            a.setAcknowledgedBy(by);
            return repo.save(a);
        });
    }

    /** Open alerts, most severe first. */
    public List<ShedAlert> open() {
        List<ShedAlert> list = new ArrayList<>(repo.findByResolvedAtIsNull());
        list.sort(Comparator.comparingInt((ShedAlert a) -> rank(a.getSeverity()))
            .thenComparing(ShedAlert::getLastSeenAt, Comparator.reverseOrder()));
        return list;
    }

    /** Open alerts plus those closed in the last few days. */
    public List<ShedAlert> recent(int days) {
        return repo.findByResolvedAtIsNullOrResolvedAtAfterOrderByLastSeenAtDesc(
            ShedService.now().minusDays(days), PageRequest.of(0, 200));
    }

    private boolean pushAllowed(LocalDateTime now) {
        return !repo.existsByNotifiedAtAfter(now.minusHours(PUSH_GAP_HOURS));
    }

    private void notify(ShedAlert a, LocalDateTime now) {
        if (!pushAllowed(now)) return;
        a.setNotifiedAt(now);
        String title = "CRITICAL".equals(a.getSeverity()) ? "Shed: urgent" : "Shed: check needed";
        send(title, a.getMessage());
    }

    private void send(String title, String body) {
        for (User u : users.findByRoleIn(List.of(Role.ADMIN))) {
            if (u.getFcmToken() != null && !u.getFcmToken().isBlank()) {
                push.sendMobilePush(u.getFcmToken(), title, body, u.getUsername(), Map.of("route", "/shed"));
            }
        }
    }

    private static int rank(String severity) {
        int i = ORDER.indexOf(severity);
        return i < 0 ? ORDER.size() : i;
    }
}
