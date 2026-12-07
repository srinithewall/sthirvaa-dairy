package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * One change in the store room's feed-bag count, with the photos before and after. The first
 * count a camera ever makes is kept too (fromCount null), so the history starts from a known stock.
 */
@Entity
@Table(name = "store_bag_changes", indexes = @Index(name = "idx_store_bag_cam_time", columnList = "camera_id,changed_at"))
@Getter
@Setter
public class StoreBagChange {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "camera_id", nullable = false)
    private Long cameraId;

    /** When the new count was first seen (the photo that showed it). */
    @Column(name = "changed_at", nullable = false)
    private LocalDateTime changedAt;

    /** When the next photo confirmed it. */
    @Column(name = "confirmed_at")
    private LocalDateTime confirmedAt;

    @Column(name = "from_count")
    private Integer fromCount;

    @Column(name = "to_count", nullable = false)
    private Integer toCount;

    /** toCount - fromCount: negative = bags taken out, positive = bags brought in. */
    private Integer delta;

    @Column(name = "snapshot_id")
    private Long snapshotId;

    @Column(name = "image_url", length = 300)
    private String imageUrl;

    @Column(name = "before_image_url", length = 300)
    private String beforeImageUrl;
}
