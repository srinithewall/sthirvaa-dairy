package com.dairy.repo.shed;

import com.dairy.model.shed.ShedAlert;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ShedAlertRepository extends JpaRepository<ShedAlert, Long> {
    Optional<ShedAlert> findFirstByDedupKeyAndResolvedAtIsNull(String dedupKey);
    List<ShedAlert> findByResolvedAtIsNull();
    List<ShedAlert> findByResolvedAtIsNullOrResolvedAtAfterOrderByLastSeenAtDesc(LocalDateTime since, Pageable page);
}
