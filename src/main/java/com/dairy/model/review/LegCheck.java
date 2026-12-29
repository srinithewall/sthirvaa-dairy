package com.dairy.model.review;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/** One milking cow's leg check for the month's review: OK or weak. */
@Entity
@Table(name = "review_leg_checks", uniqueConstraints = @UniqueConstraint(columnNames = {"month", "herd_id"}))
@Getter
@Setter
public class LegCheck {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** YYYY-MM. */
    @Column(nullable = false, length = 7)
    private String month;

    @Column(name = "herd_id", nullable = false)
    private Long herdId;

    @Column(nullable = false)
    private Boolean weak;

    @Column(name = "checked_by", length = 120)
    private String checkedBy;

    @Column(name = "checked_at")
    private LocalDateTime checkedAt;
}
