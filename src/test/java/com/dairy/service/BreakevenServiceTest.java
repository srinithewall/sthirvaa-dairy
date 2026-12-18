package com.dairy.service;

import com.dairy.service.BreakevenService.*;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

@SuppressWarnings("unchecked")
class BreakevenServiceTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 18);
    private static final LocalDate FROM = LocalDate.of(2026, 9, 1);

    private static Map<String, Object> month(Map<String, Object> r, String m) {
        return ((List<Map<String, Object>>) r.get("months")).stream().filter(x -> m.equals(x.get("month"))).findFirst().orElseThrow();
    }

    private static List<Sold> soldEveryDay(LocalDate from, LocalDate to, double litres, double rate) {
        List<Sold> out = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) out.add(new Sold(d, litres, litres * rate));
        return out;
    }

    private static Map<String, Object> run(List<Cost> costs, List<Sold> sold) {
        return BreakevenService.compute(TODAY, FROM, costs, sold, List.of(), List.of(), Map.of(), List.of(), 0);
    }

    @Test
    void monthIsCashAsTheLedgerHasIt() {
        // December so far: a bulk feed bill and vet are paid; a shed repair is a one-off.
        List<Cost> costs = List.of(
                new Cost(LocalDate.of(2026, 12, 15), "FEED", 46840),
                new Cost(LocalDate.of(2026, 12, 5), "VET", 1100),
                new Cost(LocalDate.of(2026, 12, 6), "INFRA", 9000));
        Map<String, Object> dec = month(run(costs, soldEveryDay(FROM, TODAY, 60, 40)), "2026-12");

        assertEquals(LocalDate.of(2026, 12, 1), dec.get("from"));
        assertEquals(TODAY, dec.get("to"));
        assertTrue((boolean) dec.get("partial"));
        assertEquals(43200, (double) dec.get("revenue"), 0.01); // 18 days x 60 L x 40
        assertEquals(47940, (double) dec.get("running"), 0.01);
        assertEquals(9000, (double) dec.get("oneOff"), 0.01);
        assertEquals(-4740, (double) dec.get("profit"), 0.01);
    }

    @Test
    void normalMonthFromRecentBills() {
        List<Cost> costs = List.of(
                new Cost(LocalDate.of(2026, 11, 30), "LABOUR", 20000),
                new Cost(LocalDate.of(2026, 12, 1), "FEED", 46840, "feed cargill feed"),          // concentrate
                new Cost(LocalDate.of(2026, 12, 10), "FEED", 2900, "feed wheet bran 2bags"),
                new Cost(LocalDate.of(2026, 12, 16), "FEED", 20650, "feed dry grass 3 loads"),    // a bulk fodder buy counts too
                new Cost(LocalDate.of(2026, 10, 10), "VET", 3000),
                new Cost(LocalDate.of(2026, 9, 1), "VET", 9000));     // over 90 days ago
        Map<String, Object> normal = (Map<String, Object>) run(costs, soldEveryDay(FROM, TODAY, 60, 40)).get("normal");

        assertEquals(20000, (double) normal.get("salary"), 0.01);
        assertEquals(7850, (double) normal.get("fodder"), 0.01); // (2,900 + 20,650) / 3
        assertEquals(1000, (double) normal.get("vet"), 0.01);
        assertEquals(23463.33, (double) normal.get("feedBills"), 0.01);
    }

    @Test
    void paceIsLitresGainedPerMonth() {
        // Sep 50, Oct 55, Nov 60, Dec 65 L a day: +5 L a day each month.
        List<Sold> sold = new ArrayList<>();
        sold.addAll(soldEveryDay(LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 30), 50, 40));
        sold.addAll(soldEveryDay(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31), 55, 40));
        sold.addAll(soldEveryDay(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30), 60, 40));
        sold.addAll(soldEveryDay(LocalDate.of(2026, 12, 1), TODAY, 65, 40));
        Map<String, Object> now = (Map<String, Object>) run(List.of(), sold).get("now");

        assertEquals(5, (double) now.get("trendPerMonth"), 0.01);
        assertEquals(40, (double) now.get("price"), 0.01);
    }

    @Test
    void calvesAndHeifersAreALineOfTheirOwn() {
        List<Cost> costs = List.of(
                new Cost(LocalDate.of(2026, 12, 1), "FEED", 6000, "CALF_FEED", CostSide.YOUNG),
                new Cost(LocalDate.of(2026, 12, 2), "VET", 900, null, CostSide.YOUNG),
                new Cost(LocalDate.of(2026, 12, 3), "FEED", 30000, "CONCENTRATE", CostSide.HERD));
        Map<String, Object> r = run(costs, soldEveryDay(FROM, TODAY, 60, 40));
        Map<String, Object> normal = (Map<String, Object>) r.get("normal");
        assertEquals(2300, (double) normal.get("young"), 0.01);      // (6,000 + 900) / 3
        assertEquals(10000, (double) normal.get("feedBills"), 0.01); // the herd's only
        assertEquals(0, (double) normal.get("vet"), 0.01);
        Map<String, Object> dec = month(r, "2026-12");
        assertEquals(30000, (double) dec.get("running"), 0.01);
        assertEquals(6900, (double) dec.get("young"), 0.01);
    }

    @Test
    void milkADayWaitsForTodaysMilk() {
        // 60 L every day up to yesterday; today's milk isn't entered yet.
        Map<String, Object> now = (Map<String, Object>) run(List.of(), soldEveryDay(FROM, TODAY.minusDays(1), 60, 40)).get("now");
        assertEquals(60, (double) now.get("litresPerDay"), 0.01);
        // Once today is in, the 30 days end today.
        now = (Map<String, Object>) run(List.of(), soldEveryDay(FROM, TODAY, 60, 40)).get("now");
        assertEquals(60, (double) now.get("litresPerDay"), 0.01);
    }

    @Test
    void herdAndMoneyPutIn() {
        List<Milked> milked = new ArrayList<>();
        for (LocalDate d = TODAY.minusDays(9); !d.isAfter(TODAY); d = d.plusDays(1)) milked.add(new Milked(1L, d, 20));
        milked.add(new Milked(2L, TODAY.minusDays(20), 6)); // dried off 3 weeks ago
        List<Animal> animals = List.of(new Animal(1L, "Lakshmi", "COW"), new Animal(2L, "Radha", "COW"), new Animal(3L, "Kutty", "CALF"));
        List<Cost> costs = List.of(new Cost(LocalDate.of(2026, 9, 30), "DEATHS", 150000), new Cost(LocalDate.of(2026, 10, 1), "INFRA", 100000));
        Map<String, Object> r = BreakevenService.compute(TODAY, FROM, costs, soldEveryDay(FROM, TODAY, 10, 40),
                milked, animals, Map.of(), List.of(64000.0, 76500.0, 130000.0), 270500);
        List<Map<String, Object>> herd = (List<Map<String, Object>>) r.get("herd");
        Map<String, Object> money = (Map<String, Object>) r.get("money");

        assertEquals("Lakshmi", herd.get(0).get("name"));
        assertEquals(20, (double) herd.get(0).get("litresPerDay"), 0.01);
        assertEquals(true, herd.get(0).get("milking"));
        assertEquals(false, herd.get(1).get("milking"));
        assertEquals(76500, (double) money.get("cowPrice"), 0.01);
        // 270,500 cattle + 100,000 shed (deaths left out: the cow is already in cattle bought) - 109 days x 400 earned.
        assertEquals(270500 + 100000 - 43600, (double) money.get("putIn"), 0.01);
    }

    @Test
    void defaultsComeFromTheFarmsNumbers() {
        List<Map<String, Object>> m = BreakevenService.defaults(20400, 822000);
        assertEquals(0.0, m.get(0).get("target"));
        assertEquals(15000.0, m.get(1).get("target"));
        assertEquals(15000.0 + 14000.0, m.get(4).get("target")); // 8.22 lakh over 60 months, rounded up
        assertEquals("LITRES", m.get(3).get("kind"));
    }
}
