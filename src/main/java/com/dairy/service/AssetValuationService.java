package com.dairy.service;

import com.dairy.model.Asset;
import com.dairy.model.Breed;
import com.dairy.model.Herd;
import com.dairy.model.HerdEvent;
import com.dairy.repo.BreedRepository;
import com.dairy.repo.HerdEventRepository;
import com.dairy.repo.MilkRecordRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Suggested market value for each asset.
 *
 * Animals linked to a herd record (asset serial number = tag number) are priced from the animal:
 *   - calf / heifer (not yet calved): adult price x growth factor for its age. The adult price is the breed
 *     base price, or, when it was bought young, worked back from what was paid for it (so pedigree counts).
 *     A pregnant heifer climbs towards (and past) adult level as the pregnancy advances.
 *   - cow (calved): breed base price x lactation x milk yield x pregnancy x health, never below a cull floor.
 *     Milk yield is judged against what the breed gives at the same days in milk (lactation curve).
 * Equipment and vehicles lose 15% of purchase cost every 6 months, down to 25% of cost.
 * Other categories (land, buildings) have no rule and keep the value that was entered.
 *
 * The owner can override any asset by hand (Asset.marketValueManual); the suggestion is still
 * computed so the two can be compared.
 */
@Service
public class AssetValuationService {

    private static final double[] LACTATION_FACTOR = {1.0, 1.0, 1.05, 1.05, 1.0, 0.85, 0.7, 0.55, 0.45};
    private static final double ADULT_FLOOR = 0.30;
    private static final double SICK_FACTOR = 0.75;
    private static final double MAX_PREGNANCY_BONUS = 0.15;
    static final int GESTATION_COW = 283;
    static final int GESTATION_BUFFALO = 310;
    /** A pregnant heifer starts at this share of adult value and reaches ~100% by calving. */
    private static final double PREGNANT_HEIFER_START = 0.85;
    /** Unbred heifers stop growing in value here (reached 6 months after the 24-month mark). */
    private static final double HEIFER_CAP = 0.85;
    /** Without a stage, an unfreshened animal under this age is still treated as a heifer. */
    private static final int HEIFER_UNTIL_MONTHS = 30;
    /** Purchase-anchored adult price is kept within these multiples of the breed price. */
    private static final double ANCHOR_MIN = 0.5;
    private static final double ANCHOR_MAX = 2.0;
    private static final Set<String> ANIMAL_CATEGORIES = Set.of("COW", "CALF", "BUFFALO", "GOAT");

    // Wood's lactation curve y = t^b * e^(-c*t): peaks about b/c = 50 days after calving
    // Milk factor = 0.65 + 0.35 x (yield / expected yield): a cow at her breed's expected yield is 1.0,
    // one giving two thirds of it is 0.88, clamped to 0.75-1.25
    private static final double MILK_FACTOR_BASE = 0.65;
    private static final double MILK_FACTOR_SLOPE = 0.35;

    private static final double WOOD_B = 0.2;
    private static final double WOOD_C = 0.004;
    private static final int LACTATION_DAYS = 305;
    private static final double WOOD_MEAN = meanOverLactation();

    private static double meanOverLactation() {
        double sum = 0;
        for (int d = 1; d <= LACTATION_DAYS; d++) sum += Math.pow(d, WOOD_B) * Math.exp(-WOOD_C * d);
        return sum / LACTATION_DAYS;
    }

    private static final double EQUIPMENT_STEP = 0.15;
    private static final double EQUIPMENT_FLOOR = 0.25;
    private static final Set<String> EQUIPMENT_CATEGORIES = Set.of("EQUIPMENT", "VEHICLE");

    // Auto base price. The built-in breed prices are 2026 Karnataka prices, set against an average society
    // rate of ₹42 a litre (the society pays ₹40-48). Cattle prices follow the milk price,
    // so they are scaled by what the farm is paid now; with no milk sales they rise 6% a year instead.
    static final double REFERENCE_MILK_RATE = 42.0;
    static final int PRICE_YEAR = 2026;
    static final double YEARLY_RISE = 0.06;
    private static final double MARKET_MIN = 0.7;
    private static final double MARKET_MAX = 1.5;

    @Autowired
    private HerdService herdService;

    @Autowired
    private HerdEventRepository eventRepository;

    @Autowired
    private BreedRepository breedRepository;

    @Autowired
    private MilkRecordRepository milkRecordRepository;

    @Autowired
    private MilkProjectionService projectionService;

    /** How far cattle prices have moved since the built-in prices: scale factor and a short reason. */
    record Market(double factor, String note) {}

    Market market(LocalDate today) {
        double rate = projectionService != null ? projectionService.paidPricePerLitre() : 0;
        if (rate > 0) {
            double f = clamp(rate / REFERENCE_MILK_RATE, MARKET_MIN, MARKET_MAX);
            return new Market(f, String.format("auto: milk ₹%.0f/L", rate));
        }
        int years = Math.max(0, today.getYear() - PRICE_YEAR);
        return new Market(Math.pow(1 + YEARLY_RISE, years), years > 0 ? "auto: +6%/yr since " + PRICE_YEAR : "auto");
    }

    /** Auto adult price for a breed (what an empty Breed prices box means), rounded to ₹500. */
    public double autoBasePrice(String breedName) {
        Market m = market(LocalDate.now());
        double[] d = defaultPrice(null, breedName);
        return roundTo(d[0] * m.factor(), 500);
    }

    public List<Asset> withValues(List<Asset> assets) {
        if (assets.isEmpty()) return assets;
        LocalDate today = LocalDate.now();

        Map<String, Herd> herdsByTag = new HashMap<>();
        for (Herd herd : herdService.getAllHerds()) {
            if (herd.getTagNumber() != null) herdsByTag.put(herd.getTagNumber().trim(), herd);
        }

        Map<Long, List<HerdEvent>> eventsByHerd = new HashMap<>();
        List<Long> linkedIds = new ArrayList<>();
        for (Asset asset : assets) {
            Herd herd = asset.getSerialNumber() != null ? herdsByTag.get(asset.getSerialNumber().trim()) : null;
            if (herd != null) linkedIds.add(herd.getId());
        }
        if (!linkedIds.isEmpty()) {
            for (HerdEvent e : eventRepository.findByHerdIdInOrderByEventDateDesc(linkedIds)) {
                eventsByHerd.computeIfAbsent(e.getHerdId(), k -> new ArrayList<>()).add(e);
            }
        }

        Map<String, Breed> breedsByName = new HashMap<>();
        for (Breed b : breedRepository.findAll()) {
            if (b.getName() != null) breedsByName.put(b.getName().trim().toLowerCase(), b);
        }

        Map<Long, LactationYield> lactationAvg = lactationAverages(linkedIds, herdsByTag.values(), eventsByHerd);
        Market market = market(today);

        for (Asset asset : assets) {
            Herd herd = asset.getSerialNumber() != null ? herdsByTag.get(asset.getSerialNumber().trim()) : null;
            if (herd != null && !isBatch(herd)) {
                valueAnimal(asset, herd, eventsByHerd.getOrDefault(herd.getId(), List.of()), breedsByName,
                        lactationAvg.get(herd.getId()), market, today);
            } else if (asset.getCategory() != null
                    && EQUIPMENT_CATEGORIES.contains(asset.getCategory().trim().toUpperCase())) {
                valueEquipment(asset, today);
            } else if (asset.getCategory() != null && ANIMAL_CATEGORIES.contains(asset.getCategory().trim().toUpperCase())) {
                asset.setValuationBasis("UNLINKED");
                asset.setValuationWarning(herd == null
                        ? "Not linked to a herd animal (serial number '" + (asset.getSerialNumber() == null ? "" : asset.getSerialNumber().trim())
                                + "' matches no tag), so the value that was entered is used."
                        : "Linked to a batch, which has no per-animal valuation, so the value that was entered is used.");
            } else {
                asset.setValuationBasis("NONE");
            }
        }
        return assets;
    }

    // ── Animals ────────────────────────────────────────────────────────────────

    /** A dry cow's yield: litres per milking day, and whether it came from an earlier lactation than the last. */
    record LactationYield(double avg, boolean earlier) {}

    /** Lactations looked back over for a dry cow, and the fewest milking days for one to count. */
    static final int RECENT_LACTATIONS = 3;
    static final int MIN_LACTATION_DAYS = 30;

    /**
     * For dry cows linked to an asset: average litres per milking day of each of her last few lactations,
     * keeping the best. A dry cow has no recent milk, so her lactations show how good a milker she is, and
     * one poor lactation (say, underfed) should not mark her down when she has done better before.
     */
    private Map<Long, LactationYield> lactationAverages(List<Long> linkedIds, Collection<Herd> herds,
                                                        Map<Long, List<HerdEvent>> eventsByHerd) {
        Map<Long, List<LocalDate>> calvings = new HashMap<>();
        for (Herd h : herds) {
            if (!linkedIds.contains(h.getId()) || !"DRY".equals(upper(h.getAnimalStatus()))) continue;
            List<LocalDate> dates = new ArrayList<>();
            for (HerdEvent e : eventsByHerd.getOrDefault(h.getId(), List.of())) {
                if ("CALF_DELIVERED".equalsIgnoreCase(e.getEventType()) && e.getEventDate() != null
                        && !dates.contains(e.getEventDate())) dates.add(e.getEventDate());
            }
            if (dates.isEmpty()) continue;
            dates.sort(Comparator.reverseOrder());
            calvings.put(h.getId(), new ArrayList<>(dates.subList(0, Math.min(RECENT_LACTATIONS, dates.size()))));
        }
        Map<Long, LactationYield> averages = new HashMap<>();
        if (calvings.isEmpty()) return averages;

        LocalDate earliest = calvings.values().stream().map(l -> l.get(l.size() - 1)).min(Comparator.naturalOrder()).get();
        // herd -> lactation index (0 = last) -> daily totals
        Map<Long, Map<Integer, List<Double>>> daily = new HashMap<>();
        for (Object[] row : milkRecordRepository.sumDailyByHerdIdsSince(calvings.keySet(), earliest)) {
            if (row[0] == null || row[1] == null || row[2] == null) continue;
            Long herdId = ((Number) row[0]).longValue();
            List<LocalDate> dates = calvings.get(herdId);
            if (dates == null) continue;
            LocalDate day = row[1] instanceof java.sql.Date d ? d.toLocalDate() : (LocalDate) row[1];
            for (int i = 0; i < dates.size(); i++) {
                if (!day.isBefore(dates.get(i))) {
                    daily.computeIfAbsent(herdId, k -> new HashMap<>())
                            .computeIfAbsent(i, k -> new ArrayList<>()).add(((Number) row[2]).doubleValue());
                    break;
                }
            }
        }
        daily.forEach((id, byLactation) -> {
            LactationYield best = null;
            for (Map.Entry<Integer, List<Double>> e : byLactation.entrySet()) {
                List<Double> litres = e.getValue();
                // The last lactation always counts; an earlier one only with enough records to be fair
                if (e.getKey() > 0 && litres.size() < MIN_LACTATION_DAYS) continue;
                double avg = litres.stream().mapToDouble(Double::doubleValue).average().orElse(0);
                if (best == null || avg > best.avg()) best = new LactationYield(avg, e.getKey() > 0);
            }
            if (best != null) averages.put(id, best);
        });
        return averages;
    }

    /** What the yield is worth, as a factor: a cow giving her breed's expected yield is 1.0. */
    private static double milkFactor(double litres, double expected) {
        return clamp(MILK_FACTOR_BASE + MILK_FACTOR_SLOPE * (litres / expected), 0.75, 1.25);
    }

    private void valueAnimal(Asset asset, Herd herd, List<HerdEvent> events,
                             Map<String, Breed> breeds, LactationYield lactationYield, Market market, LocalDate today) {
        Double lactationAvg = lactationYield != null ? lactationYield.avg() : null;
        String lactationLabel = lactationYield != null && lactationYield.earlier() ? "best recent lactation" : "this lactation";
        List<String> notes = new ArrayList<>();
        Breed breed = herd.getBreed() != null ? breeds.get(herd.getBreed().trim().toLowerCase()) : null;
        boolean manual = breed != null && breed.getBasePrice() != null && breed.getBasePrice() > 0;
        double[] price = basePrice(herd, breeds, market.factor());
        double breedBase = price[0];
        double normalYield = price[1];
        notes.add("Base " + (herd.getBreed() != null ? herd.getBreed() : typeLabel(herd)) + " " + rupees(breedBase)
                + (manual ? " (set by you)" : " (" + market.note() + ")"));

        String status = upper(herd.getAnimalStatus());
        Integer ageMonths = herd.getBirthDate() != null
                ? (int) ChronoUnit.MONTHS.between(herd.getBirthDate(), today) : null;
        int lactation = herd.getLactationNumber() != null ? herd.getLactationNumber() : 0;
        boolean milking = "LACTATING".equals(status) || "DRY".equals(status);
        boolean calf = "CALF".equals(status)
                || (ageMonths != null && ageMonths < 12 && lactation == 0 && !milking);
        // Not calved yet: calf, or heifer (unbred or pregnant for the first time)
        boolean young = calf || (!milking && lactation == 0
                && ("HEIFER".equals(status) || "PREGNANT".equals(status)
                    || (ageMonths != null && ageMonths < HEIFER_UNTIL_MONTHS)));

        // Pregnancy: confirmed after the last calving, or the status says so
        LocalDate lastCalving = latest(events, "CALF_DELIVERED", null);
        // A negative PD voids the AI and any PD recorded on or before it
        LocalDate lastNeg = latest(events, "PREGNANCY_NEGATIVE", lastCalving);
        LocalDate cycleStart = lastNeg != null ? lastNeg : lastCalving;
        LocalDate lastPd = latest(events, "PREGNANCY_CONFIRMED", cycleStart);
        boolean pregnant = !calf && (lastPd != null || ("PREGNANT".equals(status) && lastNeg == null));
        long pregDays = 0;
        double gestFrac = 0;
        boolean aiKnown = true;
        if (pregnant) {
            LocalDate lastAi = latest(events, "SEMEN_GIVEN", cycleStart);
            if (lastAi == null) lastAi = latest(events, "AI_DONE", cycleStart);
            int gestation = "BUFFALO".equals(upper(herd.getAnimalType())) ? GESTATION_BUFFALO : GESTATION_COW;
            aiKnown = lastAi != null;
            pregDays = aiKnown ? ChronoUnit.DAYS.between(lastAi, today) : 60;
            pregDays = Math.max(0, Math.min(pregDays, gestation));
            gestFrac = (double) pregDays / gestation;
        }
        String pregNote = pregDays + " days pregnant" + (aiKnown ? "" : " (AI date not recorded, assumed 60)");

        double base = breedBase;
        double value;

        if (young) {
            // Worked back from what was paid, so a good-pedigree calf is not priced as an average one
            Double anchored = purchaseAnchoredPrice(asset, herd, breedBase, notes);
            if (anchored != null) base = anchored;
            int m = ageMonths != null ? ageMonths : (calf ? 6 : 18);
            if (pregnant) {
                double f = (PREGNANT_HEIFER_START + (1 - PREGNANT_HEIFER_START) * gestFrac)
                        * (1 + MAX_PREGNANCY_BONUS * gestFrac);
                value = base * f;
                notes.add("Heifer, " + pregNote + pct(f));
            } else {
                double f = growthFactor(m);
                value = base * f;
                notes.add((calf ? "Calf, " : "Heifer, ") + m + " mo" + pct(f));
            }
        } else {
            double ageF = LACTATION_FACTOR[Math.min(lactation, LACTATION_FACTOR.length - 1)];
            value = base * ageF;
            notes.add((lactation > 0 ? "Lactation " + lactation : "Adult") + pct(ageF));

            // Milk yield, only while milking and once there are recent records. Compared with what a cow
            // of this breed gives at the same stage of lactation, not with her lactation-long average.
            Double avg = herd.getAvgMilk30Days();
            if ("LACTATING".equals(status) && avg != null && avg > 0 && normalYield > 0) {
                Integer dim = herd.getDim();
                double expected = dim != null ? normalYield * lactationShape(dim) : normalYield;
                double milkF = milkFactor(avg, expected);
                value *= milkF;
                notes.add((dim != null
                        ? String.format("Milk %.1f L vs %.1f L expected at %d days in milk", avg, expected, dim)
                        : String.format("Milk %.1f L vs %.0f L normal", avg, expected)) + pct(milkF));
            } else if ("DRY".equals(status) && lactationAvg != null && lactationAvg > 0 && normalYield > 0) {
                // Dry: judge her by her best recent whole lactation
                double milkF = milkFactor(lactationAvg, normalYield);
                value *= milkF;
                notes.add(String.format("Milk %.1f L/day %s vs %.0f L normal", lactationAvg, lactationLabel, normalYield) + pct(milkF));
            }

            if (pregnant) {
                double pregF = 1 + MAX_PREGNANCY_BONUS * gestFrac;
                value *= pregF;
                notes.add(pregNote + pct(pregF));
            } else if ("LACTATING".equals(status) && herd.getDim() != null && herd.getDim() > 150) {
                value *= 0.9;
                notes.add("Not pregnant at " + herd.getDim() + " DIM" + pct(0.9));
            }
        }

        // Health
        if ("SICK".equals(upper(herd.getHealthStatus()))) {
            value *= SICK_FACTOR;
            notes.add("Sick / observation" + pct(SICK_FACTOR));
        }

        if (!young && value < base * ADULT_FLOOR) {
            value = base * ADULT_FLOOR;
            notes.add("Held at cull value (" + Math.round(ADULT_FLOOR * 100) + "% of base)");
        }

        asset.setValuationBasis("ANIMAL");
        asset.setSuggestedValue(roundTo(value, 500));
        asset.setSuggestedLow(roundTo(value * 0.9, 500));
        asset.setSuggestedHigh(roundTo(value * 1.1, 500));
        asset.setValuationFactors(notes);
        asset.setValuationInputs(animalInputs(herd, ageMonths, lactation, pregnant, pregDays, base, lactationAvg, lactationLabel));
    }

    /**
     * Daily yield at this stage of lactation as a multiple of the lactation-long average (the breed's
     * "normal yield"): about 0.7 at calving, a peak of 1.26 around day 50, 1.05 at 150, 0.82 at 235 and
     * 0.65 at 305. Wood's lactation curve, scaled so it averages 1.0 over a 305-day lactation.
     */
    static double lactationShape(int dim) {
        return wood(Math.max(1, Math.min(dim, LACTATION_DAYS))) / WOOD_MEAN;
    }

    /** Same curve, but carried on past day 305 for cows milked beyond a normal lactation. */
    static double lactationShapeUncapped(int dim) {
        return wood(Math.max(1, dim)) / WOOD_MEAN;
    }

    private static double wood(int day) {
        return Math.pow(day, WOOD_B) * Math.exp(-WOOD_C * day);
    }

    /**
     * Share of an adult's value for an animal that has not calved: 0.15 at birth, 0.45 at 12 months,
     * 0.69 at 24 months, then up to 0.85 at 30 months, where it stays until she is bred.
     */
    static double growthFactor(int months) {
        int m = Math.max(0, months);
        if (m <= 12) return Math.min(0.45, 0.15 + m * 0.025);
        if (m <= 24) return 0.45 + (m - 12) * 0.02;
        return Math.min(HEIFER_CAP, 0.69 + (m - 24) * (HEIFER_CAP - 0.69) / 6);
    }

    /**
     * What an adult of this animal's quality would cost, worked back from the purchase price using the
     * growth factor at the age it was bought. Only used when it was bought at up to 24 months, and kept
     * within 50%-200% of the breed price so a mis-keyed cost cannot swing the value wildly.
     */
    private Double purchaseAnchoredPrice(Asset asset, Herd herd, double breedBase, List<String> notes) {
        Double cost = asset.getValue();
        LocalDate bought = asset.getPurchaseDate();
        LocalDate born = herd.getBirthDate();
        if (cost == null || cost <= 0 || bought == null || born == null || bought.isBefore(born)) return null;
        long ageAtPurchase = ChronoUnit.MONTHS.between(born, bought);
        if (ageAtPurchase > 24) return null;
        double implied = cost / growthFactor((int) ageAtPurchase);
        double adult = clamp(implied, breedBase * ANCHOR_MIN, breedBase * ANCHOR_MAX);
        notes.add("Adult price " + rupees(adult) + " from purchase " + rupees(cost) + " at " + ageAtPurchase + " mo"
                + (adult != implied ? " (limited to " + Math.round(adult / breedBase * 100) + "% of breed price)" : ""));
        return adult;
    }

    private Map<String, String> animalInputs(Herd herd, Integer ageMonths, int lactation,
                                             boolean pregnant, long pregDays, double adultPrice, Double lactationAvg,
                                             String lactationLabel) {
        Map<String, String> in = new LinkedHashMap<>();
        String name = herd.getAnimalName() != null && !herd.getAnimalName().isBlank() ? herd.getAnimalName() + " " : "";
        in.put("Animal", name + "(" + herd.getTagNumber() + ")");
        in.put("Breed", herd.getBreed() != null ? herd.getBreed() : typeLabel(herd));
        in.put("Status", herd.getAnimalStatus() != null ? herd.getAnimalStatus() : "Not set");
        in.put("Age", ageMonths != null
                ? ageMonths + " mo" + (ageMonths >= 12 ? " (" + ageMonths / 12 + " yr " + ageMonths % 12 + " mo)" : "")
                : "Birth date not recorded");
        in.put("Lactation", lactation > 0 ? String.valueOf(lactation) : "Not calved yet");
        in.put("Milk, 30-day avg", herd.getAvgMilk30Days() != null && herd.getAvgMilk30Days() > 0
                ? String.format("%.1f L/day", herd.getAvgMilk30Days()) : "No records");
        if (herd.getDim() != null && "LACTATING".equals(upper(herd.getAnimalStatus()))) {
            in.put("Days in milk", String.valueOf(herd.getDim()));
        }
        if (lactationAvg != null && lactationAvg > 0) {
            in.put("Milk, " + lactationLabel, String.format("%.1f L/day avg", lactationAvg));
        }
        in.put("Pregnancy", pregnant ? pregDays + " days" : "Not pregnant");
        in.put("Health", herd.getHealthStatus() != null ? herd.getHealthStatus() : "Not set");
        in.put("Adult price used", rupees(adultPrice));
        return in;
    }

    /** [base price, normal daily yield] from the breed list, else the built-in estimate moved with the market. */
    private double[] basePrice(Herd herd, Map<String, Breed> breeds, double marketFactor) {
        Breed breed = herd.getBreed() != null ? breeds.get(herd.getBreed().trim().toLowerCase()) : null;
        double[] fallback = defaultPrice(herd);
        double base = breed != null && breed.getBasePrice() != null && breed.getBasePrice() > 0
                ? breed.getBasePrice() : roundTo(fallback[0] * marketFactor, 500);
        double yield = breed != null && breed.getNormalYield() != null && breed.getNormalYield() > 0 ? breed.getNormalYield() : fallback[1];
        return new double[]{base, yield};
    }

    /** Rough Karnataka market estimates (2026); set real ones per breed on the inventory page. */
    static double[] defaultPrice(Herd herd) {
        return defaultPrice(herd.getAnimalType(), herd.getBreed());
    }

    static double[] defaultPrice(String animalType, String breedName) {
        String type = upper(animalType);
        String b = breedName != null ? breedName.toLowerCase() : "";
        if ("GOAT".equals(type)) return new double[]{12000, 1.5};
        if ("BUFFALO".equals(type) || b.contains("murrah")) return new double[]{95000, 10};
        if (b.contains("gir")) return new double[]{85000, 10};
        if (b.contains("sahiwal")) return new double[]{80000, 9};
        if (b.contains("sindhi") || b.contains("tharparkar")) return new double[]{70000, 8};
        // Graded crosses ("Holstein 75%") sit between a plain cross and a pure animal, by blood level.
        // Normal yield is the average over a whole lactation, not the peak.
        if (b.contains("holstein") || b.contains("hf")) {
            if (b.contains("85")) return new double[]{120000, 14.5};
            if (b.contains("75")) return new double[]{100000, 13.5};
            if (b.contains("65")) return new double[]{90000, 12};
            if (b.contains("50")) return new double[]{80000, 11};
            return b.contains("cross") ? new double[]{80000, 12} : new double[]{150000, 15};
        }
        if (b.contains("jersey")) {
            if (b.contains("85")) return new double[]{68000, 11.5};
            if (b.contains("75")) return new double[]{65000, 10.5};
            if (b.contains("50")) return new double[]{60000, 9};
            return b.contains("cross") ? new double[]{60000, 10} : new double[]{70000, 12};
        }
        return new double[]{60000, 9};
    }

    private static boolean isBatch(Herd herd) {
        String t = upper(herd.getAnimalType());
        return "CHICKEN".equals(t) || "DUCK".equals(t) || "FISH".equals(t) || "QUAIL".equals(t);
    }

    private static LocalDate latest(List<HerdEvent> events, String type, LocalDate after) {
        LocalDate best = null;
        for (HerdEvent e : events) {
            if (!type.equalsIgnoreCase(e.getEventType()) || e.getEventDate() == null) continue;
            if (after != null && !e.getEventDate().isAfter(after)) continue;
            if (best == null || e.getEventDate().isAfter(best)) best = e.getEventDate();
        }
        return best;
    }

    // ── Equipment ──────────────────────────────────────────────────────────────

    private void valueEquipment(Asset asset, LocalDate today) {
        asset.setValuationBasis("EQUIPMENT");
        Double cost = asset.getValue();
        if (cost == null || cost <= 0 || asset.getPurchaseDate() == null) {
            asset.setValuationFactors(List.of("Needs a purchase cost and date"));
            return;
        }
        long months = Math.max(0, ChronoUnit.MONTHS.between(asset.getPurchaseDate(), today));
        long steps = months / 6;
        double factor = Math.max(EQUIPMENT_FLOOR, 1 - EQUIPMENT_STEP * steps);
        double v = Math.round(cost * factor);
        asset.setSuggestedValue(v);
        asset.setSuggestedLow(v);
        asset.setSuggestedHigh(v);
        List<String> notes = new ArrayList<>();
        notes.add("Purchase cost " + rupees(cost));
        if (steps == 0) notes.add("Under 6 months old, no reduction");
        else notes.add(steps + " x 6 months at -15%" + (factor == EQUIPMENT_FLOOR ? " (held at 25% of cost)" : "") + pct(factor));
        asset.setValuationFactors(notes);
    }

    // ── Helpers ────────────────────────────────────────────────────────────────

    private static String upper(String s) { return s == null ? "" : s.trim().toUpperCase(); }

    private static String typeLabel(Herd herd) {
        String t = upper(herd.getAnimalType());
        return t.isEmpty() ? "animal" : t.charAt(0) + t.substring(1).toLowerCase();
    }

    private static double clamp(double v, double lo, double hi) { return Math.max(lo, Math.min(hi, v)); }

    private static double roundTo(double v, double step) { return Math.round(v / step) * step; }

    private static String pct(double factor) {
        long p = Math.round((factor - 1) * 100);
        return p == 0 ? "" : " · " + (p > 0 ? "+" : "") + p + "%";
    }

    private static String rupees(double v) {
        // Indian digit grouping (1,01,000): Java's en-IN formatter groups by threes
        String digits = String.valueOf(Math.round(v));
        if (digits.length() <= 3) return "₹" + digits;
        String head = digits.substring(0, digits.length() - 3).replaceAll("(\\d)(?=(\\d{2})+$)", "$1,");
        return "₹" + head + "," + digits.substring(digits.length() - 3);
    }
}
