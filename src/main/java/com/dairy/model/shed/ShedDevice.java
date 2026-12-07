package com.dairy.model.shed;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A computer at the farm (old laptop, mini PC, Raspberry Pi) running the shed agent. It reads the
 * cameras on the farm LAN and sends photos here. Camera addresses and passwords stay on the device;
 * only the device token is shared with the server, and only its SHA-256 is stored.
 */
@Entity
@Table(name = "shed_devices")
@Getter
@Setter
public class ShedDevice {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 80)
    private String name;

    @JsonIgnore
    @Column(name = "token_hash", nullable = false, length = 64, unique = true)
    private String tokenHash;

    @Column(name = "last_seen_at")
    private LocalDateTime lastSeenAt;

    @Column(name = "last_ip", length = 64)
    private String lastIp;

    @Column(name = "agent_version", length = 20)
    private String agentVersion;

    /** Set by "Take photo now"; the agent picks it up on its next heartbeat and clears it. */
    @Column(name = "capture_requested_at")
    private LocalDateTime captureRequestedAt;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(nullable = false)
    private Boolean active = true;
}
