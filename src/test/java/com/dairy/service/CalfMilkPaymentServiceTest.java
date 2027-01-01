package com.dairy.service;

import com.dairy.model.Income;
import com.dairy.model.Sale;
import com.dairy.repo.IncomeRepository;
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
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class CalfMilkPaymentServiceTest {

    @Mock private SaleRepository saleRepository;
    @Mock private IncomeRepository incomeRepository;
    @InjectMocks private CalfMilkPaymentService service;

    private static final LocalDate TODAY = LocalDate.of(2027, 1, 5);

    private static Sale bill(long id, long herd, String date, double amount) {
        Sale s = new Sale();
        s.setId(id);
        s.setHerdId(herd);
        s.setItemName("Calf milk");
        s.setDate(LocalDate.parse(date));
        s.setTotalAmount(amount);
        s.setBuyerName("Kutty");
        s.setPaymentStatus("PENDING");
        return s;
    }

    @Test
    void markingPaidBooksCalfMilkIncomeToday() {
        Sale dec22 = bill(1, 47, "2026-12-22", 12478);
        Sale dec23 = bill(2, 47, "2026-12-23", 161);
        Sale other = bill(3, 48, "2026-12-22", 500);
        when(saleRepository.findByItemNameOrderByIdAsc("Calf milk")).thenReturn(List.of(dec22, dec23, other));
        when(incomeRepository.findByCategoryAndDate("CALF_MILK", TODAY)).thenReturn(Optional.empty());

        int changed = service.setPaid(47L, "2026-12", true, TODAY);

        assertThat(changed).isEqualTo(2);
        assertThat(dec22.getPaymentStatus()).isEqualTo("PAID");
        assertThat(dec22.getPaidOn()).isEqualTo(TODAY);
        assertThat(other.getPaymentStatus()).isEqualTo("PENDING");
        ArgumentCaptor<Income> income = ArgumentCaptor.forClass(Income.class);
        verify(incomeRepository).save(income.capture());
        assertThat(income.getValue().getCategory()).isEqualTo("CALF_MILK");
        assertThat(income.getValue().getDate()).isEqualTo(TODAY);
        assertThat(income.getValue().getAmount()).isEqualTo(12639.0);
    }

    @Test
    void markingPendingAgainTakesTheIncomeBackOut() {
        Sale dec22 = bill(1, 47, "2026-12-22", 12478);
        dec22.setPaymentStatus("PAID");
        dec22.setPaidOn(TODAY);
        Income booked = new Income();
        booked.setCategory("CALF_MILK");
        booked.setDate(TODAY);
        booked.setAmount(12478.0);
        when(saleRepository.findByItemNameOrderByIdAsc("Calf milk")).thenReturn(List.of(dec22));
        when(incomeRepository.findByCategoryAndDate("CALF_MILK", TODAY)).thenReturn(Optional.of(booked));

        service.setPaid(47L, "2026-12", false, TODAY);

        assertThat(dec22.getPaymentStatus()).isEqualTo("PENDING");
        assertThat(dec22.getPaidOn()).isNull();
        verify(incomeRepository).delete(booked);
        verify(incomeRepository, never()).save(any());
    }
}
