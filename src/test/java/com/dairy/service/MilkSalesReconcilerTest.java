package com.dairy.service;

import com.dairy.model.Customer;
import com.dairy.model.MilkDispatch;
import com.dairy.model.Sale;
import com.dairy.repo.MilkDispatchRepository;
import com.dairy.repo.SaleRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class MilkSalesReconcilerTest {

    @Mock private MilkDispatchRepository dispatchRepository;
    @Mock private SaleRepository saleRepository;
    @Mock private com.dairy.repo.CustomerRepository customerRepository;
    @Mock private com.dairy.repo.HerdRepository herdRepository;
    @InjectMocks private MilkSalesReconciler reconciler;

    private static final LocalDate DAY = LocalDate.of(2026, 12, 20);

    private static Customer customer(long id, String name) {
        Customer c = new Customer();
        c.setId(id);
        c.setName(name);
        return c;
    }

    private static MilkDispatch dispatch(Customer c, String shift, double litres, double amount, String buyer) {
        MilkDispatch d = new MilkDispatch();
        d.setDate(DAY);
        d.setShift(shift);
        d.setDispatchType("CUSTOMER");
        d.setCustomer(c);
        d.setQuantity(litres);
        d.setTotalAmount(amount);
        d.setBuyerName(buyer);
        return d;
    }

    private static Sale sale(long id, Customer c, String item, double litres, double amount, String status) {
        Sale s = new Sale();
        s.setId(id);
        s.setCustomer(c);
        s.setDate(DAY);
        s.setItemName(item);
        s.setQuantity(litres);
        s.setTotalAmount(amount);
        s.setPaymentStatus(status);
        return s;
    }

    private void given(List<MilkDispatch> dispatches, List<Sale> sales) {
        when(dispatchRepository.findByDate(DAY)).thenReturn(dispatches);
        when(saleRepository.findByDateBetween(DAY, DAY)).thenReturn(new ArrayList<>(sales));
    }

    @Test
    void societyShiftsWithNoSaleGetOneSaleForTheDay() {
        Customer bamul = customer(1, "BAMUL");
        given(List.of(dispatch(bamul, "MORNING", 16, 650, null), dispatch(bamul, "EVENING", 14, 570, null)), List.of());

        MilkSalesReconciler.Result r = reconciler.reconcile(DAY, true);

        ArgumentCaptor<Sale> saved = ArgumentCaptor.forClass(Sale.class);
        verify(saleRepository).save(saved.capture());
        Sale s = saved.getValue();
        assertThat(s.getQuantity()).isEqualTo(30.0);
        assertThat(s.getTotalAmount()).isEqualTo(1220.0);
        assertThat(s.getItemName()).isEqualTo("Milk (COMBINED)");
        assertThat(s.getPaymentStatus()).isEqualTo("PENDING");
        assertThat(r.created).isEqualTo(1);
        assertThat(r.addedAmount).isEqualTo(1220);
    }

    @Test
    void duplicatesCollapseToTheOldestAndKeepPaid() {
        Customer bamul = customer(1, "BAMUL");
        Sale first = sale(10, bamul, "Milk (COMBINED)", 30, 1220, "PENDING");
        Sale dup1 = sale(11, bamul, "Milk (COMBINED)", 30, 1220, "PAID");
        Sale dup2 = sale(12, bamul, "Milk (MORNING)", 16, 650, "PAID");
        given(List.of(dispatch(bamul, "COMBINED", 30, 1220, null)), List.of(dup2, first, dup1));

        MilkSalesReconciler.Result r = reconciler.reconcile(DAY, true);

        verify(saleRepository).save(first);
        assertThat(first.getPaymentStatus()).isEqualTo("PAID");
        verify(saleRepository).deleteAll(List.of(dup1, dup2));
        assertThat(r.removed).isEqualTo(2);
        assertThat(r.removedAmount).isEqualTo(1870);
        assertThat(r.removedRows).extracting(m -> m.get("id")).containsExactly(11L, 12L);
    }

    @Test
    void previewSavesNothing() {
        Customer bamul = customer(1, "BAMUL");
        given(List.of(dispatch(bamul, "COMBINED", 30, 1220, null)),
                List.of(sale(10, bamul, "Milk (COMBINED)", 30, 1220, "PAID"), sale(11, bamul, "Milk (COMBINED)", 30, 1220, "PAID")));

        MilkSalesReconciler.Result r = reconciler.reconcile(DAY, false);

        assertThat(r.removed).isEqualTo(1);
        verify(saleRepository, never()).save(any());
        verify(saleRepository, never()).deleteAll(any());
        verify(saleRepository, never()).delete(any());
    }

    @Test
    void unpaidSaleLeavesWithItsDeliveryButPaidStays() {
        Customer gone = customer(9, "Old customer");
        Sale pending = sale(20, gone, "Milk (COMBINED)", 5, 250, "PENDING");
        Sale paid = sale(21, customer(8, "Paid one"), "Milk (COMBINED)", 5, 250, "PAID");
        given(List.of(), List.of(pending, paid));

        MilkSalesReconciler.Result r = reconciler.reconcile(DAY, true);

        verify(saleRepository).delete(pending);
        verify(saleRepository, never()).delete(paid);
        assertThat(r.orphans).isEqualTo(1);
    }

    @Test
    void handTypedSalesAreNeverTouched() {
        Customer walkIn = customer(3, "Direct Selling");
        given(List.of(), List.of(sale(30, walkIn, "Animal Sale - Whitey", 1, 1000, "PENDING"), sale(31, walkIn, "Milk", 2, 100, "PENDING")));

        reconciler.reconcile(DAY, true);

        verify(saleRepository, never()).delete(any());
        verify(saleRepository, never()).save(any());
    }

    @Test
    void buyerNamesOfTheDayAreJoined() {
        Customer walkIn = customer(3, "Direct Selling");
        given(List.of(dispatch(walkIn, "COMBINED", 2, 100, "Ramesh"), dispatch(walkIn, "COMBINED", 1, 50, "Suma")), List.of());

        reconciler.reconcile(DAY, true);

        ArgumentCaptor<Sale> saved = ArgumentCaptor.forClass(Sale.class);
        verify(saleRepository).save(saved.capture());
        assertThat(saved.getValue().getBuyerName()).isEqualTo("Ramesh, Suma");
        assertThat(saved.getValue().getPrice()).isEqualTo(50.0);
    }

    private static MilkDispatch calfFeed(LocalDate date, double litres) {
        MilkDispatch d = new MilkDispatch();
        d.setDate(date);
        d.setDispatchType("CALF");
        d.setHerdId(7L);
        d.setQuantity(litres);
        return d;
    }

    @Test
    void calfMilkIsBilledOnHerNinetiethDayThenDaily() {
        // Kutty born 23 Sep: 90th day is 22 Dec
        com.dairy.model.Herd kutty = new com.dairy.model.Herd();
        kutty.setAnimalName("Kutty");
        kutty.setBirthDate(LocalDate.of(2026, 9, 23));
        when(herdRepository.findById(7L)).thenReturn(java.util.Optional.of(kutty));
        when(dispatchRepository.findByDispatchTypeAndHerdId("CALF", 7L)).thenReturn(List.of(
                calfFeed(LocalDate.of(2026, 11, 10), 5),     // Nov, rate 40
                calfFeed(LocalDate.of(2026, 12, 20), 4),     // Dec, rate 44
                calfFeed(LocalDate.of(2026, 12, 24), 3)));   // after day 90: own bill
        Customer bamul = customer(1, "BAMUL");
        when(dispatchRepository.findByDateBetween(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30)))
                .thenReturn(List.of(dispatch(bamul, "COMBINED", 100, 4000, null)));
        when(dispatchRepository.findByDateBetween(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)))
                .thenReturn(List.of(dispatch(bamul, "COMBINED", 100, 4400, null)));
        when(saleRepository.findByItemNameOrderByIdAsc("Calf milk")).thenReturn(List.of());
        Customer calfFeeding = customer(50, "Calf Feeding");
        when(customerRepository.findFirstByNameIgnoreCase("Calf Feeding")).thenReturn(java.util.Optional.of(calfFeeding));

        MilkSalesReconciler.Result r = new MilkSalesReconciler.Result();
        reconciler.reconcileCalf(7L, true, r, LocalDate.of(2026, 10, 1));

        ArgumentCaptor<Sale> saved = ArgumentCaptor.forClass(Sale.class);
        verify(saleRepository, times(2)).save(saved.capture());
        Sale bill = saved.getAllValues().get(0);
        assertThat(bill.getDate()).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(bill.getQuantity()).isEqualTo(9.0);
        assertThat(bill.getTotalAmount()).isEqualTo(376.0);           // 5 x 40 + 4 x 44
        assertThat(bill.getBuyerName()).isEqualTo("Kutty");
        assertThat(bill.getHerdId()).isEqualTo(7L);
        assertThat(bill.getPaymentStatus()).isEqualTo("PENDING");
        Sale after = saved.getAllValues().get(1);
        assertThat(after.getDate()).isEqualTo(LocalDate.of(2026, 12, 24));
        assertThat(after.getTotalAmount()).isEqualTo(132.0);
    }

    @Test
    void oldDailyCalfSalesWithoutACalfAreRemoved() {
        Sale old = sale(40, customer(50, "Calf Feeding"), "Calf milk", 4, 160, "PENDING");
        Sale billed = sale(41, customer(50, "Calf Feeding"), "Calf milk", 9, 376, "PENDING");
        billed.setHerdId(7L);
        when(saleRepository.findByItemNameOrderByIdAsc("Calf milk")).thenReturn(List.of(old, billed));

        MilkSalesReconciler.Result r = new MilkSalesReconciler.Result();
        reconciler.removeDailyCalfSales(true, r);

        verify(saleRepository).delete(old);
        verify(saleRepository, never()).delete(billed);
    }

    @Test
    void firstTenDaysOfACalfAreNotBilled() {
        com.dairy.model.Herd calf = new com.dairy.model.Herd();
        calf.setAnimalName("Gowri");
        calf.setBirthDate(LocalDate.of(2026, 11, 1));
        when(herdRepository.findById(7L)).thenReturn(java.util.Optional.of(calf));
        when(dispatchRepository.findByDispatchTypeAndHerdId("CALF", 7L)).thenReturn(List.of(
                calfFeed(LocalDate.of(2026, 11, 5), 2),      // day 4: free
                calfFeed(LocalDate.of(2026, 11, 10), 2),     // day 9: free
                calfFeed(LocalDate.of(2026, 11, 11), 3)));   // day 10: billed
        when(dispatchRepository.findByDateBetween(any(), any()))
                .thenReturn(List.of(dispatch(customer(1, "BAMUL"), "COMBINED", 100, 4000, null)));
        when(saleRepository.findByItemNameOrderByIdAsc("Calf milk")).thenReturn(List.of());
        when(customerRepository.findFirstByNameIgnoreCase("Calf Feeding")).thenReturn(java.util.Optional.of(customer(50, "Calf Feeding")));

        reconciler.reconcileCalf(7L, true, new MilkSalesReconciler.Result(), LocalDate.of(2026, 10, 1));

        ArgumentCaptor<Sale> saved = ArgumentCaptor.forClass(Sale.class);
        verify(saleRepository).save(saved.capture());
        assertThat(saved.getValue().getQuantity()).isEqualTo(3.0);
        assertThat(saved.getValue().getTotalAmount()).isEqualTo(120.0);
        assertThat(saved.getValue().getDate()).isEqualTo(LocalDate.of(2027, 1, 30));   // 90th day
    }
}
