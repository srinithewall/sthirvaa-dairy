package com.dairy.service;

import com.dairy.model.Expense;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class CostSideTest {

    private static Expense bill(String category, String text, double amount, LocalDate date) {
        Expense e = new Expense();
        e.setCategory(category);
        e.setDescription(text);
        e.setAmount(amount);
        e.setDate(date);
        return e;
    }

    private static final LocalDate DEC = LocalDate.of(2026, 12, 10);

    @Test
    void feedTypeFromTheFarmsOwnBills() {
        assertEquals("CONCENTRATE", CostSide.guessFeedType("Payment for Cargill Feeds Refer Bill No:2947"));
        assertEquals("CONCENTRATE", CostSide.guessFeedType("Milkgen5000 1520rs 1 bag"));
        assertEquals("CALF_FEED", CostSide.guessFeedType("Calf Grower[1889*2] Refer Bill No:2947"));
        assertEquals("CALF_FEED", CostSide.guessFeedType("calf starter"));
        assertEquals("BRAN", CostSide.guessFeedType("Wheet Bran 2Bags 45kg*2"));
        assertEquals("BRAN", CostSide.guessFeedType("25 Bags boosa in sunil agro"));
        assertEquals("BRAN", CostSide.guessFeedType("pottu"));
        assertEquals("DRY_FODDER", CostSide.guessFeedType("59 Rolls -Ragi Hays"));
        assertEquals("DRY_FODDER", CostSide.guessFeedType("Dry grass  advance"));
        assertEquals("GREEN_FODDER", CostSide.guessFeedType("Green Fodder- 1rs Per stick. 1,400rs per load"));
        assertEquals("OTHER", CostSide.guessFeedType("Fram setup makanahalli"));
    }

    @Test
    void pickedTypeWinsAndOnlyFeedBillsHaveOne() {
        Expense e = bill("Feed", "59 Rolls -Ragi Hays", 20650, DEC);
        e.setFeedType("BRAN");
        assertEquals("BRAN", CostSide.feedType(e));
        assertNull(CostSide.feedType(bill("Doctor Fee", "grass", 500, DEC)));
        assertEquals("MINERAL", CostSide.feedType(bill("Mineral mix", "", 900, DEC)));
    }

    @Test
    void sides() {
        Map<Long, CostSide.Animal> herd = new HashMap<>();
        herd.put(48L, new CostSide.Animal(48L, "Bindu", "HEIFER", true, null, null, null, 0));
        // Calved on 1 Dec: a heifer before, a milking cow after.
        herd.put(30L, new CostSide.Animal(30L, "Ganga", "LACTATING", true, null, null, LocalDate.of(2026, 12, 1), 0));
        herd.put(31L, new CostSide.Animal(31L, "Radha", "DRY", true, null, null, null, 3));
        CostSide.Youth youth = CostSide.youth(herd);

        assertEquals(CostSide.YOUNG, CostSide.side(bill("Feed", "Calf Grower", 3760, DEC), youth));
        assertEquals(CostSide.HERD, CostSide.side(bill("Feed", "Cargill Feed", 46840, DEC), youth));
        // Fodder is always the milking herd's: young stock eat the owner's own green fodder.
        assertEquals(CostSide.HERD, CostSide.side(bill("Feed", "Green fodder for calf", 1400, DEC), youth));
        assertEquals(CostSide.YOUNG, CostSide.side(bill("Medical expenses", "Medicine for calf", 300, DEC), youth));

        Expense vet = bill("Doctor Fee", "visit", 500, LocalDate.of(2026, 11, 20));
        vet.setHerdId(30L);
        assertEquals(CostSide.YOUNG, CostSide.side(vet, youth));  // before she calved
        vet.setDate(DEC);
        assertEquals(CostSide.HERD, CostSide.side(vet, youth));   // after
        vet.setHerdId(31L);
        assertEquals(CostSide.HERD, CostSide.side(vet, youth));   // a dry cow is the milking herd's

        Expense picked = bill("Feed", "Calf Grower", 3760, DEC);
        picked.setHerdSide("HERD");
        assertEquals(CostSide.HERD, CostSide.side(picked, youth));
    }

    @Test
    void raisingCostSplitsSharedBillsBetweenTheYoungStockThatDay() {
        Map<Long, CostSide.Animal> herd = new LinkedHashMap<>();
        herd.put(48L, new CostSide.Animal(48L, "Bindu", "HEIFER", true, null, null, null, 0));
        herd.put(49L, new CostSide.Animal(49L, "Indu", "HEIFER", true, LocalDate.of(2026, 11, 15), null, null, 0));
        Expense shared = bill("Feed", "Calf Grower", 3000, LocalDate.of(2026, 11, 7)); // before Indu came
        Expense later = bill("Feed", "Calf Grower", 1000, DEC);
        Expense own = bill("Doctor Fee", "", 500, DEC);
        own.setHerdId(49L);
        Map<Long, Double> cost = CostSide.raisingCost(List.of(shared, later, own), herd);
        assertEquals(3500, cost.get(48L), 0.01);
        assertEquals(1000, cost.get(49L), 0.01);
    }

    @Test
    void cleanDropsUnknownValues() {
        Expense e = bill("Feed", "", 100, DEC);
        e.setFeedType("dry_fodder");
        e.setHerdSide("AUTO");
        e.setUnit("roll");
        e.setQuantity(0.0);
        CostSide.clean(e);
        assertEquals("DRY_FODDER", e.getFeedType());
        assertNull(e.getHerdSide());
        assertNull(e.getQuantity());
        assertNull(e.getUnit());
    }
}
