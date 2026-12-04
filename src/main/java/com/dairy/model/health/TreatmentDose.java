package com.dairy.model.health;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * A medicine course given in a treatment case: what, how, how many days. The milk-hold days are
 * copied from the medicine shelf when it is added, so later shelf edits don't rewrite history.
 */
@Entity
@Table(name = "treatment_doses", indexes = {
        @Index(name = "idx_treatment_doses_case", columnList = "case_id"),
        @Index(name = "idx_treatment_doses_herd", columnList = "herd_id")})
@Getter
@Setter
public class TreatmentDose {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "case_id", nullable = false)
    private Long caseId;

    @Column(name = "herd_id", nullable = false)
    private Long herdId;

    /** The shelf medicine (vet_medicines.id); null for something not on the shelf. */
    @Column(name = "medicine_id")
    private Long medicineId;

    @Column(name = "medicine_name", nullable = false, length = 120)
    private String medicineName;

    @Column(length = 30)
    private String route;

    @Column(length = 160)
    private String dose;

    @Column(name = "times_per_day")
    private Integer timesPerDay;

    /** Days of the course; the last dose is on startDate + days - 1. */
    private Integer days;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    /** Days milk is thrown away after the last dose; -1 = not for milking cows. */
    @Column(name = "milk_days")
    private Integer milkDays;

    /** Whole course cost, whole rupees. */
    private Integer cost;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @PrePersist
    void onCreate() {
        createdAt = LocalDateTime.now();
    }

    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    public LocalDate getLastDoseDate() {
        if (startDate == null) return null;
        int d = days == null || days < 1 ? 1 : days;
        return startDate.plusDays(d - 1L);
    }

    /** Last day the milk must be thrown away; null when this medicine has no milk hold. */
    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    public LocalDate getMilkHoldUntil() {
        LocalDate last = getLastDoseDate();
        if (last == null || milkDays == null || milkDays <= 0) return null;
        return last.plusDays(milkDays);
    }
}
