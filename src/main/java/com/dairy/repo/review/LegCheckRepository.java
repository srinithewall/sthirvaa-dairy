package com.dairy.repo.review;

import com.dairy.model.review.LegCheck;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface LegCheckRepository extends JpaRepository<LegCheck, Long> {
    List<LegCheck> findByMonth(String month);
    Optional<LegCheck> findByMonthAndHerdId(String month, Long herdId);
}
