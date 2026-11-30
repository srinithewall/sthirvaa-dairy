package com.dairy.model;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "herd_events")
public class HerdEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "herd_id", nullable = false)
    private Long herdId;

    @Column(name = "event_date", nullable = false)
    private LocalDate eventDate;

    @Column(name = "event_type", nullable = false)
    private String eventType; // SEMEN_GIVEN, PREGNANCY_CONFIRMED, PREGNANCY_NEGATIVE, AI_DUE, CALF_DELIVERED, DRY_PERIOD_STARTED, LACTATION_STARTED, VACCINATION_DUE, DEWORMING_DUE, PREGNANCY_CHECK_DUE

    @Column(nullable = false)
    private String title;

    @Column(length = 1000)
    private String details;

    /** Count for poultry events: birds died (BIRD_DEATH) or eggs collected (EGGS_COLLECTED). */
    private Integer quantity;

    /** Body Condition Score of a BCS_SCORED reading, 1-5; quarter points between 2 and 3. */
    @Column(columnDefinition = "DECIMAL(3,2)")
    private Double score;

    public Double getScore() { return score; }
    public void setScore(Double score) { this.score = score; }

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
    }

    public HerdEvent() {}

    public HerdEvent(Long herdId, LocalDate eventDate, String eventType, String title, String details) {
        this.herdId = herdId;
        this.eventDate = eventDate;
        this.eventType = eventType;
        this.title = title;
        this.details = details;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getHerdId() {
        return herdId;
    }

    public void setHerdId(Long herdId) {
        this.herdId = herdId;
    }

    public LocalDate getEventDate() {
        return eventDate;
    }

    public void setEventDate(LocalDate eventDate) {
        this.eventDate = eventDate;
    }

    public String getEventType() {
        return eventType;
    }

    public void setEventType(String eventType) {
        this.eventType = eventType;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getDetails() {
        return details;
    }

    public void setDetails(String details) {
        this.details = details;
    }

    public Integer getQuantity() {
        return quantity;
    }

    public void setQuantity(Integer quantity) {
        this.quantity = quantity;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}
