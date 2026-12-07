package com.dairy.repo.shed;

import com.dairy.model.shed.ShedCamera;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ShedCameraRepository extends JpaRepository<ShedCamera, Long> {
    Optional<ShedCamera> findByDeviceIdAndCameraKey(Long deviceId, String cameraKey);
    List<ShedCamera> findByDeviceIdInOrderByIdAsc(Collection<Long> deviceIds);
}
