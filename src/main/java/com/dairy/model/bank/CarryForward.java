package com.dairy.model.bank;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * Part of a bill moved to a later month at the monthly settlement (e.g. a bulk Cargill bill eaten
 * over two months). The bill stays whole in the ledger; this says which month the amount is charged in.
 */
@Entity
@Table(name = "carry_forwards")
@Getter
@Setter
public class CarryForward {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The bill it came from. */
    @Column(name = "expense_id")
    private Long expenseId;

    /** The date the bill was paid. */
    @Column(name = "source_date")
    private LocalDate sourceDate;

    @Column(length = 300)
    private String purpose;

    @Column(nullable = false)
    private Double amount;

    /** YYYY-MM the amount is taken out of. */
    @Column(name = "from_month", nullable = false, length = 7)
    private String fromMonth;

    /** YYYY-MM the amount is charged in. */
    @Column(name = "to_month", nullable = false, length = 7)
    private String toMonth;

    /**
     * True when the amount is already a bill dated in toMonth (a bill split by hand before carry-forwards
     * existed): it is shown as carried in, but neither month's total changes.
     */
    @Column(name = "in_ledger")
    private Boolean inLedger;

    public boolean isAlreadyInLedger() { return Boolean.TRUE.equals(inLedger); }

    /** Cancelled by an admin, with the reason: kept for the record, no longer counted. Never deleted. */
    @Column(name = "cancelled_at")
    private LocalDateTime cancelledAt;

    @Column(name = "cancelled_by")
    private String cancelledBy;

    @Column(name = "cancel_reason", length = 500)
    private String cancelReason;

    public boolean isCancelled() { return cancelledAt != null; }

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "created_by")
    private String createdBy;
}
