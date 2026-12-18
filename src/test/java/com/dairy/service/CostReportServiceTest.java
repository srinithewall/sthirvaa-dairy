package com.dairy.service;

import com.dairy.service.CostReportService.Line;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

@SuppressWarnings("unchecked")
class CostReportServiceTest {

    private static final YearMonth DEC = YearMonth.of(2026, 12);

    private static Map<LocalDate, Double> milkEveryDay(double rupees, int days) {
        Map<LocalDate, Double> m = new HashMap<>();
        for (int d = 1; d <= days; d++) m.put(DEC.atDay(d), rupees);
        return m;
    }

    @Test
    void crossesOnTheDayMilkGetsAheadForGood() {
        // 2,500 a day of milk; a 46,840 feed bill on the 1st; pay 31,000 spread (1,000 a day).
        List<Line> lines = List.of(new Line(DEC.atDay(1), "Feed", 46840));
        Map<String, Object> r = CostReportService.compute(DEC, LocalDate.of(2027, 1, 5), milkEveryDay(2500, 31), lines, 31000, null);
        // Day n: milk 2,500n vs cost 46,840 + 1,000n -> ahead from day 32? 1,500n >= 46,840 -> n = 31.2: never.
        assertNull(r.get("crossedOn"));
        Map<String, Object> t = (Map<String, Object>) r.get("totals");
        assertEquals(77500L, t.get("milk"));
        assertEquals(77840L, t.get("cost"));

        r = CostReportService.compute(DEC, LocalDate.of(2027, 1, 5), milkEveryDay(3000, 31), lines, 31000, null);
        // 2,000n >= 46,840 from n = 24 (47,999.. cost 70,840 vs milk 72,000).
        assertEquals("2026-12-24", r.get("crossedOn"));
    }

    @Test
    void monthInProgressStopsToday() {
        Map<String, Object> r = CostReportService.compute(DEC, LocalDate.of(2026, 12, 19), milkEveryDay(2500, 31), List.of(), 31000, null);
        assertEquals(19, ((List<?>) r.get("days")).size());
        assertEquals(19000L, ((Map<String, Long>) r.get("heads")).get("Salary"));
        assertEquals("2026-12-01", r.get("crossedOn"));
    }

    @Test
    void carriedOutBillsComeOffTheirHead() {
        List<Line> lines = List.of(new Line(DEC.atDay(3), "Feed", 26795), new Line(DEC.atDay(3), "Feed", -10000),
                new Line(DEC.atDay(16), "Fodder", 20650));
        Map<String, Object> r = CostReportService.compute(DEC, LocalDate.of(2027, 1, 1), Map.of(), lines, 0, 20);
        Map<String, Long> heads = (Map<String, Long>) r.get("heads");
        assertEquals(16795L, heads.get("Feed"));
        assertEquals(20650L, heads.get("Fodder"));
    }

    @Test
    void heads() {
        assertEquals("Fodder", CostReportService.head("FEED", "DRY_FODDER"));
        assertEquals("Feed", CostReportService.head("FEED", "CONCENTRATE"));
        assertEquals("Salary", CostReportService.head("LABOUR", null));
        assertNull(CostReportService.head("INFRA", null));
    }
}
