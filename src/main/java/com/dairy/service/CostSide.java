package com.dairy.service;

import com.dairy.model.Expense;
import com.dairy.model.Herd;
import com.dairy.model.HerdEvent;

import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

/**
 * What a bill is for, read the same way everywhere (Breakeven, the monthly settlement):
 *
 *   - Feed type: the one picked on the bill, or for older bills the one its text names
 *     (Cargill / Milkgen = concentrate, Busa / Pottu = bran, Ragi hay = dry fodder ...).
 *   - Side: HERD (milking and dry cows, shared with the partner) or YOUNG (calves and heifers that
 *     have not calved yet, the owner's investment). The side picked on the bill wins. Otherwise calf
 *     feed is YOUNG, fodder is always HERD (young stock eat the owner's own green fodder), a bill for
 *     one animal follows that animal on the bill date, and a bill whose text says calf / heifer is YOUNG.
 *
 * Nothing here writes to the ledger: older bills keep their rows as they are.
 */
public final class CostSide {

    public static final String HERD = "HERD";
    public static final String YOUNG = "YOUNG";
    public static final List<String> FEED_TYPES =
            List.of("CONCENTRATE", "DRY_FODDER", "GREEN_FODDER", "BRAN", "MINERAL", "CALF_FEED", "OTHER");
    public static final Set<String> FODDER = Set.of("DRY_FODDER", "GREEN_FODDER", "BRAN");
    public static final List<String> UNITS = List.of("KG", "BAG", "ROLL", "LOAD", "L", "NOS");

    private static final Set<String> YOUNG_STATUS = Set.of("CALF", "HEIFER");
    private static final Set<String> BATCH_TYPES = Set.of("CHICKEN", "DUCK", "FISH", "QUAIL");
    private static final Set<String> CALVING = Set.of("CALVING", "CALF_DELIVERED");
    private static final Pattern YOUNG_WORDS = Pattern.compile("\\b(calf|calves|heifers?)\\b");

    /** Feed type words, checked in this order (calf feed before the rest, so "calf grower" is calf feed). */
    private static final String[][] TYPE_WORDS = {
            {"CALF_FEED", "calf starter,calf grower,calf feed,calf pellet,milk replacer,starter"},
            {"MINERAL", "mineral,calcium,salt lick"},
            {"BRAN", "bran,busa,boosa,bhusa,pottu,thavudu,husk"},
            {"DRY_FODDER", "dry grass,dry fodder,hay,straw,ragi,paddy,kadab,roll"},
            {"GREEN_FODDER", "green,maize,mazie,corn,silage,napier,stick"},
            {"CONCENTRATE", "cargill,milkgen,pellet,concentrate,cattle feed,feeds,indi,cake,nutri"},
    };

    private CostSide() {}

    /** Tidies what a screen sent: unknown types and sides are dropped ("AUTO" = worked out). */
    public static void clean(Expense e) {
        String t = upper(e.getFeedType());
        e.setFeedType(FEED_TYPES.contains(t) ? t : null);
        String s = upper(e.getHerdSide());
        e.setHerdSide(HERD.equals(s) || YOUNG.equals(s) ? s : null);
        String u = upper(e.getUnit());
        e.setUnit(UNITS.contains(u) ? u : null);
        if (e.getQuantity() != null && e.getQuantity() <= 0) e.setQuantity(null);
        if (e.getQuantity() == null) e.setUnit(null);
    }

    /** The cost group of a category (FEED, VET, LABOUR, DEATHS ...), as the cost tracker groups it. */
    public static String group(String category) {
        return CostTrackerService.groupOf(category == null ? "" : category.trim());
    }

    /** The bill's feed type, or null when it is not a feed bill. */
    public static String feedType(Expense e) {
        String group = CostTrackerService.groupOf(e.getCategory() == null ? "" : e.getCategory().trim());
        if (!"FEED".equals(group)) return null;
        if (e.getFeedType() != null && FEED_TYPES.contains(e.getFeedType())) return e.getFeedType();
        return guessFeedType(text(e));
    }

    static String guessFeedType(String text) {
        String t = text == null ? "" : text.toLowerCase(Locale.ROOT);
        for (String[] g : TYPE_WORDS) {
            for (String w : g[1].split(",")) if (t.contains(w)) return g[0];
        }
        return "OTHER";
    }

    /** Is the animal a calf or heifer that has not calved yet, on this day? */
    public interface Youth {
        boolean youngOn(Long herdId, LocalDate day);
    }

    /** The side a bill is on. */
    public static String side(Expense e, Youth youth) {
        if (HERD.equals(e.getHerdSide()) || YOUNG.equals(e.getHerdSide())) return e.getHerdSide();
        String type = feedType(e);
        if ("CALF_FEED".equals(type)) return YOUNG;
        if (type != null && FODDER.contains(type)) return HERD;
        if (e.getHerdId() != null && e.getDate() != null) return youth.youngOn(e.getHerdId(), e.getDate()) ? YOUNG : HERD;
        return YOUNG_WORDS.matcher(text(e)).find() ? YOUNG : HERD;
    }

    private static String text(Expense e) {
        return ((e.getCategory() == null ? "" : e.getCategory()) + " " + (e.getDescription() == null ? "" : e.getDescription()))
                .toLowerCase(Locale.ROOT);
    }

    private static String upper(String s) {
        return s == null ? null : s.trim().toUpperCase(Locale.ROOT);
    }

    // ---------------------------------------------------------------- the herd's young stock

    /** One cattle animal, as far as raising cost goes. */
    public record Animal(Long id, String name, String status, boolean active, LocalDate since, LocalDate until,
                         LocalDate firstCalving, int earlierLactations) {

        /** A calf or heifer on that day: on the farm, not calved yet and bought or born without lactations. */
        public boolean youngOn(LocalDate d) {
            if (since != null && d.isBefore(since)) return false;
            if (until != null && d.isAfter(until)) return false;
            if (earlierLactations > 0) return false;
            if (firstCalving != null) return d.isBefore(firstCalving);
            return YOUNG_STATUS.contains(status);
        }
    }

    /** Cattle (not poultry batches) with their first calving recorded in the app. */
    public static Map<Long, Animal> animals(List<Herd> herds, List<HerdEvent> events) {
        Map<Long, LocalDate> calved = new HashMap<>();
        for (HerdEvent ev : events) {
            if (ev.getHerdId() == null || ev.getEventDate() == null || ev.getEventType() == null) continue;
            if (!CALVING.contains(ev.getEventType().toUpperCase(Locale.ROOT))) continue;
            calved.merge(ev.getHerdId(), ev.getEventDate(), (a, b) -> a.isBefore(b) ? a : b);
        }
        Map<Long, Animal> out = new LinkedHashMap<>();
        for (Herd h : herds) {
            String type = h.getAnimalType() == null ? "" : h.getAnimalType().toUpperCase(Locale.ROOT);
            if (BATCH_TYPES.contains(type)) continue;
            String name = h.getAnimalName() != null && !h.getAnimalName().isBlank() ? h.getAnimalName().trim() : h.getTagNumber();
            LocalDate since = h.getProcuredDate() != null ? h.getProcuredDate() : h.getBirthDate();
            boolean active = "ACTIVE".equalsIgnoreCase(h.getStatus());
            out.put(h.getId(), new Animal(h.getId(), name,
                    h.getAnimalStatus() == null ? "" : h.getAnimalStatus().toUpperCase(Locale.ROOT),
                    active, since, active ? null : h.getDisposedDate(), calved.get(h.getId()),
                    h.getPreviousLactations() == null ? 0 : h.getPreviousLactations()));
        }
        return out;
    }

    public static Youth youth(Map<Long, Animal> animals) {
        return (id, d) -> {
            Animal a = animals.get(id);
            return a != null && a.youngOn(d);
        };
    }

    /**
     * Raising cost to `today` for each animal that was ever young in the bills' time: its own bills,
     * plus an equal share of the young-stock bills not for one animal (split between the calves and
     * heifers on the farm that day).
     */
    public static Map<Long, Double> raisingCost(List<Expense> youngBills, Map<Long, Animal> animals) {
        Map<Long, Double> out = new LinkedHashMap<>();
        for (Expense e : youngBills) {
            if (e.getAmount() == null || e.getDate() == null) continue;
            if (e.getHerdId() != null && animals.containsKey(e.getHerdId())) {
                out.merge(e.getHerdId(), e.getAmount(), Double::sum);
                continue;
            }
            List<Long> young = animals.values().stream().filter(a -> a.youngOn(e.getDate())).map(Animal::id).toList();
            for (Long id : young) out.merge(id, e.getAmount() / young.size(), Double::sum);
        }
        return out;
    }
}
