package com.dairy.service.optimizer;

import com.dairy.model.FeedMaster;
import com.dairy.model.store.StoreItem;
import com.dairy.model.store.StoreUnit;
import com.dairy.repo.store.StoreItemRepository;
import com.dairy.repo.store.StorePurchaseRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Rs per kg (as fed) for each feed, worked out automatically so the optimizer never treats a
 * feed as free. In order: the Store item linked to the feed (latest purchase cost, else its
 * sale price), the feed's own price, then the standard reference price.
 */
@Service
public class FeedCostService {

    @Autowired private StoreItemRepository storeItemRepository;
    @Autowired private StorePurchaseRepository storePurchaseRepository;
    @Autowired private FeedReferenceValues referenceValues;

    /** Prices for one optimizer run: Store data is read once, then looked up per feed. */
    public class PriceBook {
        private final List<StoreItem> items = new ArrayList<>();
        private final Map<Long, BigDecimal> latestCost = new HashMap<>();

        private PriceBook() {
            for (StoreItem i : storeItemRepository.findAll()) {
                if (perKgDivisor(i) != null && i.getCategory() != null
                        && FEED_CATEGORIES.contains(i.getCategory().name())) items.add(i);
            }
            for (Object[] row : storePurchaseRepository.findItemUnitCostsNewestFirst()) {
                latestCost.putIfAbsent((Long) row[0], (BigDecimal) row[1]);
            }
        }

        public Double costPerKg(FeedMaster feed) {
            Double store = storePrice(feed);
            if (store != null) return store;
            if (feed.getCostPerKgAsFed() != null && feed.getCostPerKgAsFed() > 0) return feed.getCostPerKgAsFed();
            return referenceValues.referenceCost(feed.getFeedName(), feed.getCategory());
        }

        private Double storePrice(FeedMaster feed) {
            StoreItem item = match(feed);
            if (item == null) return null;
            BigDecimal price = latestCost.get(item.getId());
            if (price == null || price.signum() <= 0) price = item.getSalePrice();
            if (price == null || price.signum() <= 0) return null;
            return price.doubleValue() / perKgDivisor(item);
        }

        /** Explicit link first; otherwise a name match ("Milkgen 8000" ~ "Cargill Milkgen 8000"). */
        private StoreItem match(FeedMaster feed) {
            for (StoreItem i : items) {
                if (feed.getId().equals(i.getFeedMasterId())) return i;
            }
            String fn = norm(feed.getFeedName());
            if (fn.isEmpty()) return null;
            StoreItem best = null;
            for (StoreItem i : items) {
                if (i.getFeedMasterId() != null || !i.isActive()) continue;
                String in = norm(i.getName());
                if (in.isEmpty()) continue;
                // Whole-word containment, closest-length name wins. A Store name inside the feed
                // name needs 2+ words, so "Maize" doesn't price "Maize Silage" or "Hydroponic Maize".
                boolean storeInFeed = in.contains(" ") && (" " + fn + " ").contains(" " + in + " ");
                boolean feedInStore = (" " + in + " ").contains(" " + fn + " ");
                if (storeInFeed || feedInStore) {
                    if (best == null || Math.abs(norm(best.getName()).length() - fn.length())
                            > Math.abs(in.length() - fn.length())) best = i;
                }
            }
            return best;
        }
    }

    public PriceBook priceBook() { return new PriceBook(); }

    private static final java.util.Set<String> FEED_CATEGORIES = java.util.Set.of("FEED", "FODDER", "MINERAL", "SUPPLEMENT");

    /** kg in one Store unit, or null when the unit isn't sold by weight. */
    private static Double perKgDivisor(StoreItem i) {
        if (i.getUnit() == StoreUnit.KG) {
            return i.getUnitSize() != null && i.getUnitSize().signum() > 0 ? i.getUnitSize().doubleValue() : 1.0;
        }
        if (i.getUnit() == StoreUnit.BAG || i.getUnit() == StoreUnit.PACKET) {
            return i.getUnitSize() != null && i.getUnitSize().signum() > 0 ? i.getUnitSize().doubleValue() : null;
        }
        return null;
    }

    private static String norm(String s) {
        return s == null ? "" : s.toLowerCase().replaceAll("[^a-z0-9+]+", " ").trim();
    }
}
