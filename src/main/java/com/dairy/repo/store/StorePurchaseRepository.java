package com.dairy.repo.store;

import com.dairy.model.store.StorePurchase;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDate;
import java.util.List;

public interface StorePurchaseRepository extends JpaRepository<StorePurchase, Long> {
    List<StorePurchase> findByPurchaseDateBetweenOrderByPurchaseDateDescIdDesc(LocalDate from, LocalDate to);

    List<StorePurchase> findByBillNo(String billNo);

    /** [itemId, unitCost] for every purchase line, newest purchase first (feed optimizer pricing). */
    @Query("SELECT l.item.id, l.unitCost FROM StorePurchaseLine l ORDER BY l.purchase.purchaseDate DESC, l.id DESC")
    List<Object[]> findItemUnitCostsNewestFirst();
}
