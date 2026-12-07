package com.dairy.repo.shed;

import com.dairy.model.shed.ShedDevice;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ShedDeviceRepository extends JpaRepository<ShedDevice, Long> {
    Optional<ShedDevice> findByTokenHashAndActiveTrue(String tokenHash);
    List<ShedDevice> findByActiveTrueOrderByIdAsc();
}
