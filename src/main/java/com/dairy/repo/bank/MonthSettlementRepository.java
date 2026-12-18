package com.dairy.repo.bank;

import com.dairy.model.bank.MonthSettlement;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MonthSettlementRepository extends JpaRepository<MonthSettlement, Long> {
    Optional<MonthSettlement> findByMonth(String month);
    List<MonthSettlement> findAllByOrderByMonthAsc();
}
