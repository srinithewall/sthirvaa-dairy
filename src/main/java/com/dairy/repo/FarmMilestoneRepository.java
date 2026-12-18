package com.dairy.repo;

import com.dairy.model.FarmMilestone;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface FarmMilestoneRepository extends JpaRepository<FarmMilestone, Long> {
    List<FarmMilestone> findAllByOrderBySortOrderAscIdAsc();
}
