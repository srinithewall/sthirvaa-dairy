package com.dairy.service.bank;

import com.dairy.model.Expense;
import com.dairy.model.Income;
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

    @Test
    void recommendsTheCarryThatPaysTheMinimumAndTakesTheLargestBillsFirst() {
        // Lactation 47,445, milk 0, minimum 0 (no rule): the recommendation is all of it, capped by the bills.
        Map<String, Object> sheet = service.sheet("2026-12");
        assertEquals(47445L, sheet.get("carryable"));
        assertEquals(47445L, sheet.get("recommendCarry"));

        Map<String, Object> after = service.carryAmount("2026-12", Map.of("amount", 30000));
        assertEquals(30000L, after.get("carriedOut"));
        assertEquals(2, carries.size());
        assertEquals(9L, carries.get(0).getExpenseId());          // Cargill 26,795 first (largest)
        assertEquals(26795.0, carries.get(0).getAmount());
        assertEquals(10L, carries.get(1).getExpenseId());         // then 3,205 of the hay
        assertEquals(3205.0, carries.get(1).getAmount());
        assertEquals("2027-01", carries.get(1).getToMonth());
        assertEquals(17445L, after.get("carryable"));
        assertThrows(IllegalArgumentException.class, () -> service.carryAmount("2026-12", Map.of("amount", 20000)));
    }

    @Test
    void ticksCarryWhatIsLeftOfEachBillToNextMonth() {
        when(expenseRepository.findById(10L)).thenReturn(Optional.of(bill(10L, "2026-12-16", 20650, "59 Rolls -Ragi Hays")));
        service.carry("2026-12", Map.of("expenseId", 10, "amount", 650, "toMonth", "2027-01"));
        Map<String, Object> after = service.carryBills("2026-12", Map.of("expenseIds", List.of(9, 10)));
        assertEquals(47445L, after.get("carriedOut"));
        assertEquals(26795.0, carries.get(1).getAmount());
        assertEquals(20000.0, carries.get(2).getAmount());
        assertEquals("2027-01", carries.get(2).getToMonth());
        assertThrows(IllegalArgumentException.class, () -> service.carryBills("2026-12", Map.of("expenseIds", List.of(9))));
    }

    private static Income income(String category, String date, double amount, String text) {
        Income i = new Income();
        i.setCategory(category);
        i.setDate(LocalDate.parse(date));
        i.setAmount(amount);
        i.setDescription(text);
        return i;
    }

    @Test
    void revenueIsSplitByBuyerAndAddsUp() {
        MilkDispatchRepository dispatches = org.mockito.Mockito.mock(MilkDispatchRepository.class);
        ReflectionTestUtils.setField(service, "dispatchRepository", dispatches);
        when(dispatches.sumSoldByCustomer(any(), any())).thenReturn(List.of(
                new Object[]{"Direct Selling", 18.4, 736.0}, new Object[]{"BAMUL", 1868.7, 75491.0}));
        when(incomeRepository.findByDateBetween(any(), any())).thenReturn(List.of(
                income("MILK_SALES", "2026-12-01", 40000, "Milk sales revenue"),
                income("MILK_SALES", "2026-12-02", 36727, "Milk sales revenue"),   // 500 more than the deliveries
                income("Bonus", "2026-12-05", 2000, "Bonus")));
        Map<String, Object> sheet = service.sheet("2026-12");
        List<Map<String, Object>> lines = (List<Map<String, Object>>) sheet.get("revenue");
        assertEquals(List.of("BAMUL", "Bonus", "Direct Selling", "Other milk sales"), lines.stream().map(l -> l.get("label")).toList());
        assertEquals(1868.7, lines.get(0).get("litres"));
        assertEquals(sheet.get("milk"), lines.stream().mapToLong(l -> (Long) l.get("amount")).sum());
    }

    @Test
    void featureSwitchesAreReadTogether() {
        com.dairy.repository.SettingRepository settings = org.mockito.Mockito.mock(com.dairy.repository.SettingRepository.class);
        ReflectionTestUtils.setField(service, "settingRepository", settings);
        when(settings.findAllById(any())).thenReturn(List.of(new com.dairy.model.Setting("settlement.carryForward", "false", "")));
        assertEquals(false, service.features().get("carryForward"));
        assertEquals(true, service.features().get("paySalary"));
    }

    @Test
    void readsTheBillNumberFromTheDescription() {
        assertEquals("2947", SettlementService.billNoOf("Payment for Cargill Feeds Refer Bill No:2947 under Shop Stock In"));
        assertEquals("2947", SettlementService.billNoOf("Cargill bill no 2947 split"));
        assertNull(SettlementService.billNoOf("Cargill Feed"));
    }

    @Test
    void aCarriedInBillCarriedOnToJanuaryCanBeCancelled() {
        service.carriedIn("2026-12", Map.of("expenseId", 9, "fromMonth", "2026-11"));
        Map<String, Object> after = service.carryBills("2026-12", Map.of("expenseIds", List.of(9, 10)));
        assertEquals(47445L, after.get("carriedOut"));
        long onward = carries.stream().filter(c -> "2027-01".equals(c.getToMonth()) && c.getExpenseId() == 9L).findFirst().get().getId();
        List<Map<String, Object>> preview = service.cancelPreview(onward);
        assertEquals(2, preview.size());
        Map<String, Object> undone = service.cancelCarry("2026-12", onward, "by mistake");
        assertEquals(20650L, undone.get("carriedOut"));
    }
}
