package com.dairy.model.bank;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * A settled month: the figures the partner's pay was agreed on, locked (see SettlementService).
 * The minimum-pay top-up is carried forward: topUpAdded when the share is under the minimum,
 * topUpRecovered from a later month's share above it.
 */
@Entity
@Table(name = "month_settlements")
@Getter
@Setter
public class MonthSettlement {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 7)
    private String month;

    @Column(name = "staff_id")
    private Long staffId;

    private Double milk;
    @Column(name = "herd_bills")
    private Double herdBills;
    @Column(name = "carried_in")
    private Double carriedIn;
    @Column(name = "carried_out")
    private Double carriedOut;
    private Double profit;
    @Column(name = "share_percent")
    private Double sharePercent;
    private Double share;
    private Double minimum;
    @Column(name = "top_up_added")
    private Double topUpAdded;
    @Column(name = "top_up_recovered")
    private Double topUpRecovered;
    private Double pay;
    private Double young;

    @Column(name = "settled_at")
    private LocalDateTime settledAt;

    @Column(name = "settled_by")
    private String settledBy;

    /** The monthly meeting's notes. */
    @Column(length = 2000)
    private String notes;
}
