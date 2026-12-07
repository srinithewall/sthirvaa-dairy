package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * One camera as the agent reports it. Created the first time the agent mentions a camera key, so a
 * phone used for testing and the real PoE camera later need no setup on the server.
 */
@Entity
@Table(name = "shed_cameras", uniqueConstraints = @UniqueConstraint(columnNames = {"device_id", "camera_key"}))
@Getter
@Setter
public class ShedCamera {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "device_id", nullable = false)
    private Long deviceId;

    /** The agent's id for the camera, e.g. "cam1". */
    @Column(name = "camera_key", nullable = false, length = 40)
    private String cameraKey;

    @Column(nullable = false, length = 80)
    private String name;

    /** phone, ip, webcam - as the agent describes the source. */
    @Column(length = 20)
    private String kind;

    /** OK or ERROR (the agent could not read it). Silence is judged from lastSnapshotAt. */
    @Column(length = 12)
    private String status;

    @Column(name = "last_error", length = 300)
    private String lastError;

    @Column(name = "last_snapshot_at")
    private LocalDateTime lastSnapshotAt;

    @Column(name = "last_status_at")
    private LocalDateTime lastStatusAt;

    /** First time the agent mentioned this camera; photo coverage is counted from here. */
    @Column(name = "created_at")
    private LocalDateTime createdAt;

    /** SHED (cows) or STORE (store room: feed bags counted every hour). Null = SHED. */
    @Column(length = 10)
    private String role;

    /** Store room: the bag count last confirmed (seen on two photos in a row). */
    @Column(name = "bag_count")
    private Integer bagCount;

    @Column(name = "bag_count_at")
    private LocalDateTime bagCountAt;

    /** A different count seen once, waiting for the next photo to confirm it. */
    @Column(name = "bag_pending")
    private Integer bagPending;

    @Column(name = "bag_pending_snapshot_id")
    private Long bagPendingSnapshotId;

    public boolean isStore() {
        return "STORE".equalsIgnoreCase(role);
    }
}
