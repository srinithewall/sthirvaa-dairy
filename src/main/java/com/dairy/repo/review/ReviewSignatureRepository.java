package com.dairy.repo.review;

import com.dairy.model.review.ReviewSignature;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ReviewSignatureRepository extends JpaRepository<ReviewSignature, Long> {
    List<ReviewSignature> findByMonth(String month);
    Optional<ReviewSignature> findByMonthAndPartner(String month, String partner);
}
