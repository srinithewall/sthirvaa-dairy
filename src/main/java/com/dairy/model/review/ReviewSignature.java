package com.dairy.model.review;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

/** A partner's sign-off on one month's review (Bhavya, Srinivas, Lokesh). */
@Entity
@Table(name = "review_signatures", uniqueConstraints = @UniqueConstraint(columnNames = {"month", "partner"}))
@Getter
@Setter
public class ReviewSignature {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** YYYY-MM. */
    @Column(nullable = false, length = 7)
    private String month;

    /** The partner's name as listed in review.partners. */
    @Column(nullable = false, length = 60)
    private String partner;

    /** The login that signed. */
    @Column(length = 120)
    private String username;

    @Column(name = "signed_at")
    private LocalDateTime signedAt;
}
