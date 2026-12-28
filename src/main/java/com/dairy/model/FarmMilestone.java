package com.dairy.model;

import jakarta.persistence.*;

/**
 * A goal on the Breakeven plan: a monthly profit to reach (PROFIT, in rupees) or milk to sell a day
 * (LITRES). The note says what it unlocks; legal is the paperwork that comes with it.
 */
@Entity
@Table(name = "farm_milestones")
public class FarmMilestone {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Integer sortOrder;

    @Column(nullable = false)
    private String name;

    /** PROFIT or LITRES. */
    @Column(nullable = false, length = 16)
    private String kind;

    private Double target;

    @Column(length = 1000)
    private String note;

    @Column(length = 1000)
    private String legal;

    /** The date the farm aims to reach it by (optional). */
    private java.time.LocalDate targetDate;

    /** Ticked by the owner once reached. */
    private Boolean achieved;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Integer getSortOrder() { return sortOrder; }
    public void setSortOrder(Integer sortOrder) { this.sortOrder = sortOrder; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public Double getTarget() { return target; }
    public void setTarget(Double target) { this.target = target; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public String getLegal() { return legal; }
    public void setLegal(String legal) { this.legal = legal; }
    public java.time.LocalDate getTargetDate() { return targetDate; }
    public void setTargetDate(java.time.LocalDate targetDate) { this.targetDate = targetDate; }
    public Boolean getAchieved() { return achieved; }
    public void setAchieved(Boolean achieved) { this.achieved = achieved; }
}
