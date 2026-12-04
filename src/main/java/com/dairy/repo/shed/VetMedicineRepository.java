package com.dairy.repo.shed;

import com.dairy.model.shed.VetMedicine;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface VetMedicineRepository extends JpaRepository<VetMedicine, Long> {
    List<VetMedicine> findAllByOrderBySortOrderAscIdAsc();
}
