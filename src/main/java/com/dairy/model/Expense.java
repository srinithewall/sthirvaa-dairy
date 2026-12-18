package com.dairy.model;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "expenses")
public class Expense {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String category;

    @Column(nullable = false)
    private Double amount;

    private String description;

    @Column(nullable = false)
    private LocalDate date;

    @Column(name = "herd_id")
    private Long herdId;

    @Column(name = "paid_by")
    private String paidBy;

    @Column(nullable = false, columnDefinition = "boolean default false")
    private boolean settled = false;

    /**
     * Paid outside the farm's books (e.g. calf feed the MD pays himself): it stays in the ledger,
     * but the salary calculation does not take it off the profit staff share in.
     */
    @Column(nullable = false, columnDefinition = "boolean default false")
    private boolean unaccounted = false;

    /** Bills and receipts kept with this expense (read only; see ExpenseAttachment). */
    @org.hibernate.annotations.Formula("(select count(*) from expense_attachments a where a.expense_id = id)")
    private Integer attachmentCount;

    public Integer getAttachmentCount() { return attachmentCount == null ? 0 : attachmentCount; }

    @Column(name = "settled_at")
    private LocalDateTime settledAt;

    @Column(name = "settled_by")
    private String settledBy;

    // Audit Fields
    /** CATTLE or POULTRY (poultry and fish); blank is treated as cattle. */
    @Column(length = 10)
    private String segment;

    public String getSegment() { return segment; }
    public void setSegment(String segment) { this.segment = segment; }

    /**
     * For feed bills: CONCENTRATE, DRY_FODDER, GREEN_FODDER, BRAN, MINERAL, CALF_FEED or OTHER.
     * Blank on older bills: read from the bill's text instead (see CostSide).
     */
    @Column(name = "feed_type", length = 20)
    private String feedType;

    /** How much was bought, in `unit` (KG, BAG, ROLL, LOAD, L or NOS). */
    private Double quantity;

    @Column(length = 10)
    private String unit;

    /** HERD (milking and dry cows, shared) or YOUNG (calves and heifers, the owner's). Blank: worked out. */
    @Column(name = "herd_side", length = 10)
    private String herdSide;

    public String getFeedType() { return feedType; }
    public void setFeedType(String feedType) { this.feedType = feedType; }
    public Double getQuantity() { return quantity; }
    public void setQuantity(Double quantity) { this.quantity = quantity; }
    public String getUnit() { return unit; }
    public void setUnit(String unit) { this.unit = unit; }
    public String getHerdSide() { return herdSide; }
    public void setHerdSide(String herdSide) { this.herdSide = herdSide; }

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Column(name = "created_by")
    private String createdBy;

    @Column(name = "updated_by")
    private String updatedBy;

    public Expense() {}

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    // Getters and Setters
    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public Double getAmount() { return amount; }
    public void setAmount(Double amount) { this.amount = amount; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public LocalDate getDate() { return date; }
    public void setDate(LocalDate date) { this.date = date; }

    public Long getHerdId() { return herdId; }
    public void setHerdId(Long herdId) { this.herdId = herdId; }

    public String getPaidBy() { return paidBy; }
    public void setPaidBy(String paidBy) { this.paidBy = paidBy; }

    public boolean isSettled() { return settled; }
    public void setSettled(boolean settled) { this.settled = settled; }

    public boolean isUnaccounted() { return unaccounted; }
    public void setUnaccounted(boolean unaccounted) { this.unaccounted = unaccounted; }

    public LocalDateTime getSettledAt() { return settledAt; }
    public void setSettledAt(LocalDateTime settledAt) { this.settledAt = settledAt; }

    public String getSettledBy() { return settledBy; }
    public void setSettledBy(String settledBy) { this.settledBy = settledBy; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }

    public String getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(String updatedBy) { this.updatedBy = updatedBy; }
}
