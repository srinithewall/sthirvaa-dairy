package com.dairy.repo.health;

import com.dairy.model.health.TreatmentPlanItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TreatmentPlanItemRepository extends JpaRepository<TreatmentPlanItem, Long> {
    List<TreatmentPlanItem> findAllByOrderByProblemAscSortOrderAscIdAsc();
    List<TreatmentPlanItem> findByProblem(String problem);
}
