package com.dairy.repo.shed;

import com.dairy.model.shed.StoreBagChange;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StoreBagChangeRepository extends JpaRepository<StoreBagChange, Long> {
    List<StoreBagChange> findByCameraIdOrderByChangedAtDesc(Long cameraId, Pageable page);
}
