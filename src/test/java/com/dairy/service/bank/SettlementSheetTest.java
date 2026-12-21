package com.dairy.service.bank;

import com.dairy.model.Expense;
import com.dairy.model.bank.CarryForward;
import com.dairy.repo.*;
import com.dairy.repo.bank.CarryForwardRepository;
import com.dairy.repo.bank.MonthSettlementRepository;
import com.dairy.repo.bank.SalaryRuleRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/** A bill split by hand (Cargill #2947: ₹26,795 entered on 3 Dec) marked as carried in from November. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class SettlementSheetTest {

    @Mock private ExpenseRepository expenseRepository;
    @Mock private IncomeRepository incomeRepository;
    @Mock private HerdRepository herdRepository;
    @Mock private HerdEventRepository herdEventRepository;
    @Mock private StaffRepository staffRepository;
    @Mock private SalaryRuleRepository ruleRepository;
    @Mock private CarryForwardRepository carryRepository;
    @Mock private MonthSettlementRepository settlementRepository;

    private SettlementService service;
    private final List<CarryForward> carries = new ArrayList<>();

    private static Expense bill(long id, String date, double amount, String text) {
        Expense e = new Expense();
        e.setId(id);
        e.setCategory("Feed");
        e.setDescription(text);
        e.setAmount(amount);
        e.setDate(LocalDate.parse(date));
        return e;
    }

    @BeforeEach
    void setUp() {
        service = new SettlementService();
        for (String f : List.of("expenseRepository", "incomeRepository", "herdRepository", "herdEventRepository",
                "staffRepository", "ruleRepository", "carryRepository", "settlementRepository")) {
            ReflectionTestUtils.setField(service, f, ReflectionTestUtils.getField(this, f));
        }
        Expense split = bill(9L, "2026-12-03", 26795, "Payment for Cargill Feeds Refer Bill No:2947 Bill Split");
        Expense hay = bill(10L, "2026-12-16", 20650, "59 Rolls -Ragi Hays");
        when(expenseRepository.findByDateBetween(any(), any())).thenReturn(List.of(split, hay));
        when(expenseRepository.findById(9L)).thenReturn(Optional.of(split));
        when(incomeRepository.findByDateBetween(any(), any())).thenReturn(List.of());
        when(herdRepository.findAll()).thenReturn(List.of());
        when(herdEventRepository.findAll()).thenReturn(List.of());
        when(ruleRepository.findAll()).thenReturn(List.of());
        when(settlementRepository.findAllByOrderByMonthAsc()).thenReturn(List.of());
        when(settlementRepository.findByMonth(any())).thenReturn(Optional.empty());
        when(carryRepository.findByFromMonthOrToMonthOrderByIdAsc(any(), any())).thenAnswer(inv -> carries);
        when(carryRepository.save(any())).thenAnswer(inv -> {
            CarryForward c = inv.getArgument(0);
            if (c.getId() == null) { c.setId((long) carries.size() + 1); carries.add(c); }
            return c;
        });
        when(carryRepository.findById(any())).thenAnswer(inv -> carries.stream().filter(c -> c.getId().equals(inv.getArgument(0))).findFirst());
    }

    @Test
    void markedBillShowsAsCarriedInWithTheSameTotal() {
        Map<String, Object> before = service.sheet("2026-12");
        assertEquals(47445L, before.get("herdBills"));
        assertEquals(0L, before.get("carriedIn"));

        Map<String, Object> after = service.carriedIn("2026-12", Map.of("expenseId", 9, "fromMonth", "2026-11", "purpose", "Cargill bill 2947"));
        assertEquals(20650L, after.get("herdBills"));
        assertEquals(26795L, after.get("carriedIn"));
        assertEquals(before.get("profit"), after.get("profit"));
        List<Map<String, Object>> list = (List<Map<String, Object>>) after.get("carries");
        assertEquals("2026-11", list.get(0).get("fromMonth"));
        assertEquals(true, list.get(0).get("inLedger"));

        // November's sheet is not touched by it.
        when(expenseRepository.findByDateBetween(any(), any())).thenReturn(List.of());
        Map<String, Object> nov = service.sheet("2026-11");
        assertEquals(0L, nov.get("carriedOut"));
        assertTrue(((List<?>) nov.get("carries")).isEmpty());
    }

    @Test
    void onlyABillOfThisMonthFromAnEarlierMonth() {
        assertThrows(IllegalArgumentException.class,
                () -> service.carriedIn("2026-11", Map.of("expenseId", 9, "fromMonth", "2026-10")));
        assertThrows(IllegalArgumentException.class,
                () -> service.carriedIn("2026-12", Map.of("expenseId", 9, "fromMonth", "2026-12")));
    }

    @Test
    void cancellingNeedsAReasonKeepsTheRecordAndShowsTheEffectFirst() {
        // Carry 10,000 of the hay bill to January.
        when(expenseRepository.findById(10L)).thenReturn(Optional.of(bill(10L, "2026-12-16", 20650, "59 Rolls -Ragi Hays")));
        service.carry("2026-12", Map.of("expenseId", 10, "amount", 10000, "toMonth", "2027-01", "purpose", "hay for January"));
        assertEquals(10000L, service.sheet("2026-12").get("carriedOut"));

        List<Map<String, Object>> preview = service.cancelPreview(1L);
        assertEquals("2026-12", preview.get(0).get("month"));
        assertEquals(37445L, preview.get(0).get("lactationNow"));
        assertEquals(47445L, preview.get(0).get("lactationAfter"));
        assertEquals("2027-01", preview.get(1).get("month"));

        assertThrows(IllegalArgumentException.class, () -> service.cancelCarry("2026-12", 1L, " "));
        Map<String, Object> after = service.cancelCarry("2026-12", 1L, "entered twice");
        assertEquals(0L, after.get("carriedOut"));
        Map<String, Object> kept = ((List<Map<String, Object>>) after.get("carries")).get(0);
        assertEquals(true, kept.get("cancelled"));
        assertEquals("entered twice", kept.get("cancelReason"));
        assertThrows(IllegalArgumentException.class, () -> service.cancelCarry("2026-12", 1L, "again"));
    }
}
