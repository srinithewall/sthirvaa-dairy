package com.dairy.repo.bank;

import com.dairy.model.bank.CarryForward;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CarryForwardRepository extends JpaRepository<CarryForward, Long> {
    List<CarryForward> findByFromMonthOrToMonthOrderByIdAsc(String fromMonth, String toMonth);
}
