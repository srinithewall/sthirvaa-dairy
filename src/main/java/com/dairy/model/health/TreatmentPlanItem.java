package com.dairy.model.health;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

/**
 * One line of the treatment-plan table: for a sick-bay problem, a home remedy, a vet-shelf medicine
 * (by the shelf's name; its dose comes from the shelf) or a sign to call the vet.
 */
@Entity
@Table(name = "treatment_plan_items", indexes = @Index(name = "idx_plan_problem", columnList = "problem"))
@Getter
@Setter
public class TreatmentPlanItem {
    public static final String HOME = "HOME", MEDICINE = "MEDICINE", VET_IF = "VET_IF";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Problem key, as on the case (DIARRHOEA, MASTITIS, ...). */
    @Column(nullable = false, length = 30)
    private String problem;

    /** HOME, MEDICINE or VET_IF. */
    @Column(nullable = false, length = 10)
    private String kind;

    @Column(nullable = false, length = 160)
    private String name;

    /** How to give a home remedy, or an extra note on a medicine. */
    @Column(length = 300)
    private String how;

    @Column(name = "times_per_day")
    private Integer timesPerDay;

    private Integer days;

    @Column(name = "sort_order")
    private Integer sortOrder;
}
