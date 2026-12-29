package com.dairy.repo.health;

import com.dairy.model.health.TreatmentDose;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

public interface TreatmentDoseRepository extends JpaRepository<TreatmentDose, Long> {
    List<TreatmentDose> findByCaseIdInOrderByStartDateAscIdAsc(Collection<Long> caseIds);
    /** Courses started on or after a day - enough history to find every milk hold still running. */
    List<TreatmentDose> findByStartDateGreaterThanEqual(LocalDate from);
    /** An animal's Sick Bay doses, newest first (Health Due history). */
    List<TreatmentDose> findByHerdIdOrderByStartDateDesc(Long herdId);
    List<TreatmentDose> findByHerdIdInOrderByStartDateDesc(Collection<Long> herdIds);
    @Transactional
    void deleteByCaseId(Long caseId);
}
