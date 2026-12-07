package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A weighed basin of feed: what was put in the manger (OFFERED) or what was left in it later
 * (LEFTOVER). Typed in by staff now; a load-cell scale can post the same thing later. This, not
 * the camera, is the source of truth for kilograms.
 */
@Entity
@Table(name = "shed_feed_weighings", indexes = @Index(name = "idx_feed_weigh_time", columnList = "weighed_at"))
@Getter
@Setter
public class FeedWeighing {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "weighed_at", nullable = false)
    private LocalDateTime weighedAt;

    /** MANUAL or SCALE */
    @Column(nullable = false, length = 10)
    private String source = "MANUAL";

    /** OFFERED or LEFTOVER */
    @Column(nullable = false, length = 10)
    private String kind;

    /** Feed master item, when picked from the list. */
    @Column(name = "feed_id")
    private Long feedId;

    @Column(name = "feed_name", nullable = false, length = 100)
    private String feedName;

    /** Stall slot in the shed, when fed per cow. */
    @Column(name = "stall_no")
    private Integer stallNo;

    /** Herd animal, when fed per cow. */
    @Column(name = "herd_id")
    private Long herdId;

    @Column(name = "gross_kg", nullable = false)
    private Double grossKg;

    /** Weight of the empty basin. */
    @Column(name = "tare_kg", nullable = false)
    private Double tareKg = 0.0;

    @Column(name = "net_kg", nullable = false)
    private Double netKg;

    @Column(length = 200)
    private String note;

    @Column(name = "device_id")
    private Long deviceId;

    @Column(name = "entered_by", length = 100)
    private String enteredBy;

    @Column(name = "created_at")
    private LocalDateTime createdAt;
}
