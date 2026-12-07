package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A photo from a shed camera. Brightness and sharpness are measured on the farm so a dark or
 * blurred frame is labelled as such and never read as "no cows" or "empty manger".
 */
@Entity
@Table(name = "shed_snapshots", indexes = {
    @Index(name = "idx_shed_snap_cam_time", columnList = "camera_id,taken_at"),
    @Index(name = "idx_shed_snap_time", columnList = "taken_at")
})
@Getter
@Setter
public class ShedSnapshot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "camera_id", nullable = false)
    private Long cameraId;

    @Column(name = "taken_at", nullable = false)
    private LocalDateTime takenAt;

    @Column(name = "image_url", nullable = false, length = 300)
    private String imageUrl;

    /** R2 object key, kept so old photos can be deleted. */
    @Column(name = "object_key", length = 200)
    private String objectKey;

    /** SCHEDULED (every few minutes), BURST (around feed times), MANUAL ("Take photo now"). */
    @Column(length = 12)
    private String kind;

    private Integer width;
    private Integer height;

    @Column(name = "size_bytes")
    private Integer sizeBytes;

    /** Mean brightness 0-255. */
    private Double brightness;

    /** Variance of the Laplacian; low means blurred or a dirty lens. */
    private Double sharpness;

    /** OK, DARK, BLURRED - the agent's verdict on whether the photo can be trusted. */
    @Column(length = 10)
    private String quality;

    /** Cows the detection model found in this photo; null until counted. */
    @Column(name = "cow_count")
    private Integer cowCount;

    /** The detected boxes as JSON (fractions of the photo), for drawing on the Stats screen. */
    @Column(columnDefinition = "TEXT")
    private String detections;

    @Column(name = "counted_at")
    private java.time.LocalDateTime countedAt;

    /** Which model counted it, so counts from different models are never mixed up. */
    @Column(name = "count_model", length = 30)
    private String countModel;

    /** How long counting took, in milliseconds. */
    @Column(name = "count_ms")
    private Integer countMs;

    /** Store room camera: feed bags seen in this photo; null when not counted (dark, person in the way). */
    @Column(name = "bag_count")
    private Integer bagCount;

    /** Store room camera: why the photo wasn't counted (DARK, BLURRED, PERSON), else null. */
    @Column(name = "bag_skip", length = 10)
    private String bagSkip;
}
