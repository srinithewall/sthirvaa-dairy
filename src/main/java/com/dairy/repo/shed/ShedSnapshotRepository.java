package com.dairy.repo.shed;

import com.dairy.model.shed.ShedSnapshot;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ShedSnapshotRepository extends JpaRepository<ShedSnapshot, Long> {
    Optional<ShedSnapshot> findFirstByCameraIdOrderByTakenAtDesc(Long cameraId);
    Optional<ShedSnapshot> findFirstByCameraIdAndQualityOrderByTakenAtDesc(Long cameraId, String quality);
    List<ShedSnapshot> findByCameraIdAndTakenAtBetweenOrderByTakenAtAsc(Long cameraId, LocalDateTime from, LocalDateTime to);
    long countByCameraIdAndTakenAtBetween(Long cameraId, LocalDateTime from, LocalDateTime to);
    long countByCameraIdAndTakenAtBetweenAndQuality(Long cameraId, LocalDateTime from, LocalDateTime to, String quality);
    List<ShedSnapshot> findByTakenAtBefore(LocalDateTime before, Pageable page);
}
