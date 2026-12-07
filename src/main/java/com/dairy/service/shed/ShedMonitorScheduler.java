package com.dairy.service.shed;

import com.dairy.model.shed.ShedCamera;
import com.dairy.model.shed.ShedDevice;
import com.dairy.model.shed.ShedSnapshot;
import com.dairy.repo.shed.ShedCameraRepository;
import com.dairy.repo.shed.ShedDeviceRepository;
import com.dairy.repo.shed.ShedSnapshotRepository;
import com.dairy.repository.SettingRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Watches the shed from the server side, where a dead farm laptop or a lost internet line shows up
 * as silence: no heartbeat means the device (or the farm's internet/power) is down; a device that
 * is up but gets no photos from a camera means that camera is down. Also deletes old photos.
 */
@Component
// Off on a local backend (SCHEDULER_ENABLED=false): it shares the production database, so only the
// live server raises offline alerts and deletes old photos.
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(
    name = "app.scheduler.enabled", havingValue = "true", matchIfMissing = true)
public class ShedMonitorScheduler {

    private static final Logger log = LoggerFactory.getLogger(ShedMonitorScheduler.class);
    /** No heartbeat for this long: warning. */
    static final int OFFLINE_WARN_MINUTES = 5;
    /** No heartbeat for this long: critical. */
    static final int OFFLINE_CRITICAL_MINUTES = 30;

    private final ShedDeviceRepository devices;
    private final ShedCameraRepository cameras;
    private final ShedSnapshotRepository snapshots;
    private final ShedAlertService alerts;
    private final ShedService shed;
    private final SettingRepository settings;
    private final S3Client s3;

    @Value("${r2.bucket}")
    private String bucket;

    public ShedMonitorScheduler(ShedDeviceRepository devices, ShedCameraRepository cameras, ShedSnapshotRepository snapshots,
                                ShedAlertService alerts, ShedService shed, SettingRepository settings, S3Client s3) {
        this.devices = devices;
        this.cameras = cameras;
        this.snapshots = snapshots;
        this.alerts = alerts;
        this.shed = shed;
        this.settings = settings;
        this.s3 = s3;
    }

    @Scheduled(cron = "30 * * * * ?", zone = "Asia/Kolkata")
    public void checkHealth() {
        try {
            List<ShedDevice> active = devices.findByActiveTrueOrderByIdAsc();
            if (active.isEmpty()) return;
            LocalDateTime now = ShedService.now();
            int silent = ShedService.cameraSilentMinutes(shed.snapshotMinutes());
            Map<Long, List<ShedCamera>> camsByDevice = cameras.findByDeviceIdInOrderByIdAsc(
                active.stream().map(ShedDevice::getId).toList()).stream().collect(Collectors.groupingBy(ShedCamera::getDeviceId));

            for (ShedDevice d : active) {
                // A device that never connected is still being set up; nothing to alert about.
                if (d.getLastSeenAt() == null) continue;
                long quiet = Duration.between(d.getLastSeenAt(), now).toMinutes();
                if (quiet >= OFFLINE_WARN_MINUTES) {
                    String sev = quiet >= OFFLINE_CRITICAL_MINUTES ? "CRITICAL" : "WARNING";
                    alerts.raise("AGENT_OFFLINE", sev, "AGENT_OFFLINE:" + d.getId(), d.getId(), null,
                        d.getName() + " is not reachable since " + d.getLastSeenAt().toLocalTime().withNano(0)
                            + ". Check power and internet at the farm.");
                    // Cameras behind a silent device are unknown, not offline - don't add noise.
                    continue;
                }
                for (ShedCamera c : camsByDevice.getOrDefault(d.getId(), List.of())) {
                    LocalDateTime last = c.getLastSnapshotAt() != null ? c.getLastSnapshotAt() : c.getCreatedAt();
                    // A store room camera takes a photo once an hour, so it is quiet for longer.
                    int quietLimit = c.isStore() ? ShedService.cameraSilentMinutes(ShedService.STORE_MINUTES) : silent;
                    if (last == null || Duration.between(last, now).toMinutes() < quietLimit) continue;
                    String why = "ERROR".equals(c.getStatus()) && c.getLastError() != null ? " (" + c.getLastError() + ")" : "";
                    alerts.raise("CAMERA_OFFLINE", "WARNING", "CAMERA_OFFLINE:" + c.getId(), d.getId(), c.getId(),
                        c.getName() + " has sent no photo since " + (c.getLastSnapshotAt() == null ? "it was added"
                            : c.getLastSnapshotAt().toLocalTime().withNano(0)) + why + ".");
                }
            }
        } catch (Exception e) {
            log.error("Shed health check failed", e);
        }
    }

    /** Deletes photos older than shed_retention_days (default 30) from R2 and the database. */
    @Scheduled(cron = "0 40 2 * * ?", zone = "Asia/Kolkata")
    public void deleteOldPhotos() {
        int days = settings.findById("shed_retention_days").map(s -> {
            try { return Integer.parseInt(s.getSettingValue().trim()); } catch (Exception e) { return 30; }
        }).orElse(30);
        if (days <= 0) return;
        LocalDateTime cutoff = ShedService.now().minusDays(days);
        int deleted = 0;
        while (true) {
            List<ShedSnapshot> batch = snapshots.findByTakenAtBefore(cutoff, PageRequest.of(0, 200));
            if (batch.isEmpty()) break;
            for (ShedSnapshot s : batch) {
                try {
                    if (s.getObjectKey() != null) {
                        s3.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(s.getObjectKey()).build());
                    }
                } catch (Exception e) {
                    log.warn("Could not delete shed photo {} from R2: {}", s.getObjectKey(), e.getMessage());
                }
            }
            snapshots.deleteAll(batch);
            deleted += batch.size();
        }
        if (deleted > 0) log.info("Deleted {} shed photos older than {} days", deleted, days);
    }
}
