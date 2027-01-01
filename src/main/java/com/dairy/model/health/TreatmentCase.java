package com.dairy.model.health;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * One illness of one animal, from the day it was noticed until she recovers (or is sold / dies).
 * Holds what was seen (problem, vitals) and who treated her; the medicines given are TreatmentDose rows.
 */
@Entity
@Table(name = "treatment_cases", indexes = {
        @Index(name = "idx_treatment_cases_herd", columnList = "herd_id"),
        @Index(name = "idx_treatment_cases_status", columnList = "status")})
@Getter
@Setter
public class TreatmentCase {

    public static final String OPEN = "OPEN";
    public static final String RECOVERED = "RECOVERED";
    public static final String SOLD = "SOLD";
    public static final String DIED = "DIED";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "herd_id", nullable = false)
    private Long herdId;

    /** MASTITIS, FEVER, OFF_FEED, BLOAT, DIARRHOEA, DRY_DUNG, LAMENESS, WOUND, CALVING, PLACENTA, MILK_FEVER, SKIN, OTHER. */
    @Column(nullable = false, length = 30)
    private String problem;

    /** What was seen, in the farm's own words. */
    @Column(columnDefinition = "TEXT")
    private String symptoms;

    @Column(name = "opened_date", nullable = false)
    private LocalDate openedDate;

    /** OPEN, RECOVERED, SOLD, DIED. */
    @Column(nullable = false, length = 12)
    private String status = OPEN;

    @Column(name = "closed_date")
    private LocalDate closedDate;

    /** Body temperature in °F. */
    private Double temperature;

    @Column(name = "heart_rate")
    private Integer heartRate;

    @Column(name = "breath_rate")
    private Integer breathRate;

    /** NORMAL, SLOW, NONE - rumen movements. */
    @Column(length = 10)
    private String rumen;

    /** NORMAL, LOW, NONE. */
    @Column(length = 10)
    private String appetite;

    @Column(name = "vet_name", length = 100)
    private String vetName;

    /** Vet's visit fee, whole rupees. */
    @Column(name = "vet_fee")
    private Integer vetFee;

    /** Recheck date; an open case shows on Animal Reminders once this day comes. */
    @Column(name = "follow_up_date")
    private LocalDate followUpDate;

    @Column(columnDefinition = "TEXT")
    private String notes;

    /** Photo of what was seen (lump, wound, udder ...). */
    @Column(name = "photo_url", length = 500)
    private String photoUrl;

    /** True while the case waits for the technician / vet to come and look. */
    @Column(name = "waiting_vet")
    private Boolean waitingVet;

    @Column(name = "created_by", length = 100)
    private String createdBy;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = createdAt;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
