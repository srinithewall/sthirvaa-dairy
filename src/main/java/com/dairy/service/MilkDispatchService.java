package com.dairy.service;

import com.dairy.model.Customer;
import com.dairy.model.Income;
import com.dairy.model.MilkDispatch;
import com.dairy.model.Sale;
import com.dairy.repo.CustomerRepository;
import com.dairy.repo.IncomeRepository;
import com.dairy.repo.MilkDispatchRepository;
import com.dairy.repo.SaleRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
public class MilkDispatchService {

    @Autowired private MilkDispatchRepository dispatchRepository;
    @Autowired private CustomerRepository customerRepository;
    @Autowired private IncomeRepository incomeRepository;
    @Autowired private MilkSalesReconciler salesReconciler;
    @Autowired private AmcsCollectionService amcsCollectionService;
    @Autowired private CustomerPricingService pricingService;
    @Autowired private com.dairy.repo.HerdRepository herdRepository;
    @Autowired private MilkProjectionService projectionService;

    /**
     * Milk fed to each calf (CALF dispatches) between two dates: total litres, days fed, average a day,
     * last feed, the litres for each day, and what that milk would have fetched at the farm's paid rate.
     */
    public List<Map<String, Object>> calfFeeding(LocalDate from, LocalDate to) {
        Map<Long, java.util.TreeMap<LocalDate, Double>> byCalf = new java.util.HashMap<>();
        for (MilkDispatch d : dispatchRepository.findByDateBetween(from, to)) {
            if (!"CALF".equalsIgnoreCase(d.getDispatchType()) || d.getHerdId() == null
                    || d.getQuantity() == null || d.getQuantity() <= 0) continue;
            byCalf.computeIfAbsent(d.getHerdId(), k -> new java.util.TreeMap<>()).merge(d.getDate(), d.getQuantity(), Double::sum);
        }
        double rate = projectionService.paidPricePerLitre();
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        byCalf.forEach((herdId, days) -> {
            double total = days.values().stream().mapToDouble(Double::doubleValue).sum();
            Map<String, Object> row = new java.util.LinkedHashMap<>();
            row.put("herdId", herdId);
            herdRepository.findById(herdId).ifPresent(h -> {
                row.put("animalName", h.getAnimalName());
                row.put("tagNumber", h.getTagNumber());
                row.put("imageUrl", h.getImageUrl());
                row.put("birthDate", h.getBirthDate());
            });
            row.put("totalLitres", Math.round(total * 10) / 10.0);
            row.put("daysFed", days.size());
            row.put("avgPerDay", Math.round(total / days.size() * 10) / 10.0);
            row.put("firstFed", days.firstKey());
            row.put("lastFed", days.lastKey());
            row.put("value", Math.round(total * rate));
            List<Map<String, Object>> daily = new java.util.ArrayList<>();
            days.forEach((date, litres) -> daily.add(Map.of("date", date, "litres", Math.round(litres * 10) / 10.0)));
            row.put("daily", daily);
            out.add(row);
        });
        out.sort((a, b) -> Double.compare((Double) b.get("totalLitres"), (Double) a.get("totalLitres")));
        return out;
    }

    public List<MilkDispatch> getByDate(LocalDate date) {
        return dispatchRepository.findByDate(date);
    }

    /**
     * Save a full dispatch session for a date+shift.
     * Old records for that date+shift are wiped first (to allow correction).
     * Then income is recalculated.
     *
     * Each entry in the list:
     * { date, shift, dispatchType, customerId (optional), herdId (CALF only), quantity, ratePerLitre }
     */
    @Transactional
    public List<MilkDispatch> saveSession(List<Map<String, Object>> entries) {
        if (entries.isEmpty()) return List.of();

        LocalDate date = LocalDate.parse(entries.get(0).get("date").toString());
        String shift = entries.get(0).get("shift").toString();

        // Delete old records for this date+shift (enables correction from scratch)
        if ("COMBINED".equalsIgnoreCase(shift)) {
            dispatchRepository.deleteByDate(date);
        } else {
            dispatchRepository.deleteByDateAndShift(date, shift);
        }

        // Save new dispatches
        for (Map<String, Object> e : entries) {
            Double qty = Double.parseDouble(e.get("quantity").toString());
            if (qty <= 0) continue;

            MilkDispatch d = new MilkDispatch();
            d.setDate(LocalDate.parse(e.get("date").toString()));
            d.setShift(e.get("shift").toString());
            d.setQuantity(qty);

            String type = e.getOrDefault("dispatchType", "CUSTOMER").toString();
            d.setDispatchType(type);

            Double rate = 0.0;
            if ("CUSTOMER".equals(type)) {
                Object custIdObj = e.get("customerId");
                if (custIdObj == null) {
                    throw new RuntimeException("customerId is required for CUSTOMER dispatch type");
                }
                Long customerId = Long.parseLong(custIdObj.toString());
                Customer customer = customerRepository.findById(customerId)
                        .orElseThrow(() -> new RuntimeException("Customer not found: " + customerId));
                d.setCustomer(customer);
                // The customer's own price for this volume, unless the rate was set by hand.
                CustomerPricingService.Quote quote = pricingService.quote(customerId, qty);
                Object rateObj = e.get("ratePerLitre");
                rate = rateObj == null || rateObj.toString().isBlank()
                    ? quote.rate() : Double.parseDouble(rateObj.toString());
                Object deliveryObj = e.get("deliveryRate");
                double delivery = deliveryObj == null || deliveryObj.toString().isBlank()
                    ? quote.deliveryRate() : Double.parseDouble(deliveryObj.toString());
                d.setDeliveryRate(Math.max(0, Math.min(delivery, rate)));
                Object spot = e.get("deliveryLocation");
                if (spot != null && !spot.toString().isBlank()) d.setDeliveryLocation(spot.toString().trim());
                Object buyer = e.get("buyerName");
                if (buyer != null && !buyer.toString().isBlank()) {
                    String name = buyer.toString().trim();
                    d.setBuyerName(name.length() > 80 ? name.substring(0, 80) : name);
                }
            }
            if ("CALF".equals(type)) {
                Object herdIdObj = e.get("herdId");
                if (herdIdObj == null) {
                    throw new RuntimeException("Pick the calf for each calf feeding row");
                }
                d.setHerdId(Long.parseLong(herdIdObj.toString()));
            }
            d.setRatePerLitre(rate);
            d.setTotalAmount(qty * rate);
            dispatchRepository.save(d);

        }

        // The society's line always carries its own recorded litres and rupees, not what was typed here
        amcsCollectionService.useSocietyFigures(date);

        // The Sales list: one milk sale per customer for the day, matching these dispatches
        salesReconciler.reconcile(date);

        // Recalculate daily income from all dispatches on this date
        Double totalRevenue = dispatchRepository.sumRevenueByDate(date);
        if (totalRevenue == null) totalRevenue = 0.0;

        // Upsert the income record for this date
        Optional<Income> existing = incomeRepository.findByCategoryAndDate("MILK_SALES", date);
        Income income = existing.orElse(new Income());
        income.setCategory("MILK_SALES");
        income.setDate(date);
        income.setAmount(totalRevenue);
        income.setDescription(String.format("Milk sales revenue for %s", date));
        incomeRepository.save(income);

        return dispatchRepository.findByDateAndShift(date, shift);
    }
}
