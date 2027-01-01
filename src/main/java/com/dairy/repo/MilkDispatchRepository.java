package com.dairy.repo;

import com.dairy.model.MilkDispatch;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.time.LocalDate;
import java.util.List;

public interface MilkDispatchRepository extends JpaRepository<MilkDispatch, Long> {
    List<MilkDispatch> findByDate(LocalDate date);
    List<MilkDispatch> findByDateAndShift(LocalDate date, String shift);
    List<MilkDispatch> findByDateBetween(LocalDate start, LocalDate end);
    List<MilkDispatch> findByDispatchTypeAndHerdId(String dispatchType, Long herdId);
    boolean existsByCustomer_Id(Long customerId);
    List<MilkDispatch> findByCustomer_IdAndDispatchTypeAndDateBetweenOrderByDateAscShiftDesc(Long customerId, String dispatchType, LocalDate start, LocalDate end);
    void deleteByDateAndShift(LocalDate date, String shift);
    void deleteByDate(LocalDate date);

    @Query("SELECT SUM(d.totalAmount) FROM MilkDispatch d WHERE d.date = :date AND d.dispatchType = 'CUSTOMER'")
    Double sumRevenueByDate(@Param("date") LocalDate date);

    /** Milk sold between two days per customer, in one query: [customer name, litres, amount]. */
    @Query("SELECT c.name, SUM(d.quantity), SUM(d.totalAmount) FROM MilkDispatch d LEFT JOIN d.customer c"
        + " WHERE d.dispatchType = 'CUSTOMER' AND d.date BETWEEN :start AND :end GROUP BY c.name")
    List<Object[]> sumSoldByCustomer(@Param("start") LocalDate start, @Param("end") LocalDate end);

    @Query("SELECT SUM(d.quantity) FROM MilkDispatch d WHERE d.date = :date")
    Double sumQuantityByDate(@Param("date") LocalDate date);

    /** Litres per date and dispatch type (CUSTOMER, CALF, OWN_USE, WASTE) in one query: [date, type, litres]. */
    @Query("SELECT d.date, d.dispatchType, SUM(d.quantity) FROM MilkDispatch d GROUP BY d.date, d.dispatchType")
    List<Object[]> sumQuantityByDateAndType();
}
