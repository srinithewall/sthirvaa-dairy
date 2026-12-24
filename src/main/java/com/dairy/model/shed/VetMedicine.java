package com.dairy.model.shed;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/** A medicine the farm keeps on the shelf: dose for a ~400 kg cow, approx cost, milk hold. Shown on Monitor → Vet. */
@Entity
@Table(name = "vet_medicines")
@Getter
@Setter
public class VetMedicine {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String name;

    /** Example brands. */
    @Column(length = 160)
    private String example;

    /** Deworm, Vaccine, Udder, Fever & pain, Antibiotic, Supplement, Digestive, Calving, Wound & ticks. */
    @Column(nullable = false, length = 30)
    private String cat;

    /** Oral, Injection, Udder, Spray / skin, Bath. */
    @Column(length = 30)
    private String route;

    @Column(length = 160)
    private String dose;

    @Column(name = "when_to_give", length = 160)
    private String when;

    @Column(length = 40)
    private String pack;

    @Column(name = "pack_cost")
    private Integer packCost;

    @Column(name = "dose_cost")
    private Integer doseCost;

    /** Days the milk is thrown away after the last dose; -1 = not for milking cows. */
    @Column(name = "milk_days")
    private Integer milkDays;

    @Column(name = "vet_only")
    private Boolean vetOnly;

    @Column(columnDefinition = "TEXT")
    private String about;

    /** Where to buy it online; empty = the screen offers a shop search. */
    @Column(name = "buy_url", length = 500)
    private String buyUrl;

    /** Photo of the pack, shown beside the description. */
    @Column(name = "image_url", length = 500)
    private String imageUrl;

    @Column(name = "sort_order")
    private Integer sortOrder;

    @Column(name = "updated_by", length = 80)
    private String updatedBy;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
