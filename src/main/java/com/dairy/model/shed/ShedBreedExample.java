package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A cow in a shed photo that staff named the breed of. Its picture fingerprint (embedding) is kept
 * so later photos of the same animals are matched against it. Also the training set for a
 * proper breed model once there are enough.
 */
@Entity
@Table(name = "shed_breed_examples")
@Getter
@Setter
public class ShedBreedExample {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "snapshot_id", nullable = false)
    private Long snapshotId;

    /** Index of the box in the photo's detections. */
    @Column(name = "box_index", nullable = false)
    private Integer boxIndex;

    /** The box as JSON (fractions of the photo). */
    @Column(columnDefinition = "TEXT")
    private String box;

    @Column(nullable = false, length = 20)
    private String breed;

    /** Which model made the embedding; examples from another model are not compared. */
    @Column(name = "embed_model", length = 30)
    private String embedModel;

    /** Embedding as base64 of little-endian floats. */
    @Column(columnDefinition = "TEXT")
    private String embedding;

    @Column(name = "created_by", length = 80)
    private String createdBy;

    @Column(name = "created_at")
    private LocalDateTime createdAt;
}
