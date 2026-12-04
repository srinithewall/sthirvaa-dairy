package com.dairy.repo.health;

import com.dairy.model.health.TreatmentCase;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;

public interface TreatmentCaseRepository extends JpaRepository<TreatmentCase, Long> {
    List<TreatmentCase> findByStatusOrderByOpenedDateDescIdDesc(String status);
    List<TreatmentCase> findAllByOrderByOpenedDateDescIdDesc();
    List<TreatmentCase> findByHerdIdOrderByOpenedDateDescIdDesc(Long herdId);
    /** Open cases whose recheck date has come - they show on Animal Reminders. */
    List<TreatmentCase> findByStatusAndFollowUpDateLessThanEqual(String status, LocalDate date);
    long countByHerdIdAndStatus(Long herdId, String status);
}
