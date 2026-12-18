package com.dairy.service.bank;

import com.dairy.model.Expense;
import com.dairy.model.Staff;
import com.dairy.model.bank.MonthSettlement;
import com.dairy.model.bank.SalaryRule;
import com.dairy.service.bank.SettlementService.Pay;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class SettlementServiceTest {

    @Test
    void shareAboveTheMinimumIsPaid() {
        // Milk 1,20,000; herd bills 70,000; 10,000 carried out to next month.
        Pay p = SettlementService.pay(120000, 70000, 0, 10000, 50, 20000, 0);
        assertEquals(60000, p.profit());
        assertEquals(30000, p.pay());
        assertEquals(0, p.topUpAdded());
    }

    @Test
    void minimumTopUpIsCarriedForwardAndRecoveredLater() {
        // Profit 24,000: half is 12,000, paid 20,000, 8,000 owed back.
        Pay low = SettlementService.pay(75000, 51000, 0, 0, 50, 20000, 0);
        assertEquals(12000, low.share());
        assertEquals(20000, low.pay());
        assertEquals(8000, low.topUpAdded());
        // Next month half is 25,000: 5,000 over the minimum goes back.
        Pay next = SettlementService.pay(100000, 50000, 0, 0, 50, 20000, 8000);
        assertEquals(5000, next.topUpRecovered());
        assertEquals(20000, next.pay());
        // And the rest the month after.
        Pay after = SettlementService.pay(120000, 50000, 0, 0, 50, 20000, 3000);
        assertEquals(3000, after.topUpRecovered());
        assertEquals(32000, after.pay());
    }

    @Test
    void carriedInCountsAgainstTheMonth() {
        Pay p = SettlementService.pay(100000, 40000, 26795, 0, 50, 0, 0);
        assertEquals(33205, p.profit());
    }

    @Test
    void topUpListShowsWhatIsRecovered() {
        MonthSettlement nov = settled("2026-11", 8000, 0), dec = settled("2026-12", 4000, 0), jan = settled("2027-01", 0, 10000);
        List<Map<String, Object>> list = SettlementService.topUps(List.of(nov, dec, jan));
        assertEquals(8000L, list.get(0).get("recovered"));
        assertEquals(2000L, list.get(1).get("recovered"));
    }

    @Test
    void partnersOwnSalaryIsNotABill() {
        Staff lokesh = new Staff();
        lokesh.setName("Lokesh HG");
        SalaryRule rule = new SalaryRule();
        Expense pay = new Expense();
        pay.setDescription("Lokesh Salary");
        assertTrue(SettlementService.isPartnerPay(pay, "LABOUR", lokesh, rule));
        Expense loading = new Expense();
        loading.setDescription("Green Fodder Loading- Kalahalli");
        assertFalse(SettlementService.isPartnerPay(loading, "LABOUR", lokesh, rule));
        assertFalse(SettlementService.isPartnerPay(pay, "FEED", lokesh, rule));
    }

    private static MonthSettlement settled(String month, double added, double recovered) {
        MonthSettlement s = new MonthSettlement();
        s.setMonth(month);
        s.setTopUpAdded(added);
        s.setTopUpRecovered(recovered);
        return s;
    }
}
