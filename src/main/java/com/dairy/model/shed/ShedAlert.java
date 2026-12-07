package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A shed problem that needs a person: agent offline, camera not sending photos, and later the
 * feeding checks. One open row per dedup key; repeats bump the count instead of making new alerts.
 */
@Entity
@Table(name = "shed_alerts", indexes = @Index(name = "idx_shed_alert_key", columnList = "dedup_key,resolved_at"))
@Getter
@Setter
public class ShedAlert {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** AGENT_OFFLINE, CAMERA_OFFLINE, CAMERA_ERROR, PHOTO_QUALITY */
    @Column(nullable = false, length = 30)
    private String type;

    /** INFO, WARNING, CRITICAL */
    @Column(nullable = false, length = 10)
    private String severity;

    @Column(name = "dedup_key", nullable = false, length = 80)
    private String dedupKey;

    @Column(name = "device_id")
    private Long deviceId;

    @Column(name = "camera_id")
    private Long cameraId;

    @Column(nullable = false, length = 300)
    private String message;

    @Column(name = "first_seen_at", nullable = false)
    private LocalDateTime firstSeenAt;

    @Column(name = "last_seen_at", nullable = false)
    private LocalDateTime lastSeenAt;

    @Column(name = "repeat_count", nullable = false)
    private Integer repeatCount = 1;

    @Column(name = "notified_at")
    private LocalDateTime notifiedAt;

    @Column(name = "acknowledged_at")
    private LocalDateTime acknowledgedAt;

    @Column(name = "acknowledged_by", length = 100)
    private String acknowledgedBy;

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;
}
