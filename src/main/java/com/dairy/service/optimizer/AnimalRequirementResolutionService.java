package com.dairy.service.optimizer;

import com.dairy.dto.optimizer.RequirementProfileDTO;
import com.dairy.exception.AnimalNotFoundException;
import com.dairy.exception.RequirementNotFoundException;
import com.dairy.model.AnimalRequirement;
import com.dairy.model.Herd;
import com.dairy.repository.AnimalRequirementRepository;
import com.dairy.service.HerdService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Resolves the nutrient targets for a given animal: load the real Herd record,
 * derive its stage (AnimalStageResolver), then match it against the existing
 * AnimalRequirement table. Does not invent or adjust any requirement values -
 * see FeedDataSeeder for the (still placeholder) seeded numbers.
 */
@Service
public class AnimalRequirementResolutionService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(AnimalRequirementResolutionService.class);

    @Autowired
    private HerdService herdService;

    @Autowired
    private AnimalStageResolver stageResolver;

    @Autowired
    private AnimalRequirementRepository animalRequirementRepository;

    public RequirementProfileDTO resolve(Long animalId, String stageOverride) {
        Herd herd = herdService.getHerdById(animalId)
                .orElseThrow(() -> new AnimalNotFoundException(animalId));
        return resolve(herd, stageOverride);
    }

    public RequirementProfileDTO resolve(Herd herd, String stageOverride) {
        String stage;
        boolean overridden = false;

        if (stageOverride != null && !stageOverride.isBlank()
                && animalRequirementRepository.findByAnimalStage(stageOverride).isPresent()) {
            stage = stageOverride;
            overridden = true;
        } else {
            stage = stageResolver.resolveStage(herd);
        }

        List<AnimalRequirement> matches = animalRequirementRepository.findMatching(
                stage, herd.getBreed(), herd.getCalculatedWeight(), herd.getAvgMilk30Days());

        AnimalRequirement requirement = matches.stream()
                .max(Comparator.comparingInt(this::specificity))
                .orElseGet(() -> animalRequirementRepository.findByAnimalStage(stage)
                        .orElseThrow(() -> new RequirementNotFoundException(
                                "No AnimalRequirement is seeded for resolved stage '" + stage + "'")));

        RequirementProfileDTO profile = new RequirementProfileDTO();
        profile.setResolvedStage(stage);
        profile.setStageOverridden(overridden);
        profile.setRequirement(requirement);
        Map<String, Double> targets = toTargets(requirement);
        Double ca = lactationCalciumG(stage, herd);
        if (ca != null && (targets.get("Calcium") == null || ca > targets.get("Calcium"))) {
            targets.put("Calcium", ca);
        }
        profile.setTargets(targets);
        return profile;
    }

    /** Assumed weight when an animal has no girth or weighing on record. */
    private static final double DEFAULT_COW_WEIGHT_KG = 450;

    /**
     * Daily dietary calcium (g) for a milking cow from her own weight and 30-day milk average.
     * Factorial approximation of NRC 2001 at ~45% absorption: about 0.036 g per kg body weight
     * for maintenance plus 2.7 g per litre of milk. A 450 kg cow giving 15 L needs ~57 g, a
     * 600 kg cow giving 25 L ~89 g (0.6-0.7% of dry matter). The seeded table gives every
     * stage a flat 40 g, which under-feeds milking cows; this raises it, never lowers it.
     * Null for non-lactating stages.
     */
    private Double lactationCalciumG(String stage, Herd herd) {
        if (stage == null || !(stage.contains("Lactation") || stage.equals("Fresh Cow"))) return null;
        double bw = herd.getCalculatedWeight() != null && herd.getCalculatedWeight() > 0
                ? herd.getCalculatedWeight() : DEFAULT_COW_WEIGHT_KG;
        double milk = herd.getAvgMilk30Days() != null && herd.getAvgMilk30Days() > 0 ? herd.getAvgMilk30Days() : 0;
        double ca = Math.round(0.036 * bw + 2.7 * milk);
        log.info("Calcium target for animal {} ({}): stage={}, weight={} kg{}, milk30d={} L -> {} g",
                herd.getId(), herd.getAnimalName(), stage, bw,
                herd.getCalculatedWeight() == null || herd.getCalculatedWeight() <= 0 ? " (default)" : "", milk, ca);
        return ca;
    }

    /** More non-null qualifying columns = a more specific match. See repository Javadoc for today's limitation. */
    private int specificity(AnimalRequirement r) {
        int score = 0;
        if (r.getBreed() != null) score++;
        if (r.getBodyWeightMin() != null || r.getBodyWeightMax() != null) score++;
        if (r.getMilkYieldMin() != null || r.getMilkYieldMax() != null) score++;
        return score;
    }

    private Map<String, Double> toTargets(AnimalRequirement r) {
        Map<String, Double> targets = new LinkedHashMap<>();
        targets.put("DryMatter", r.getDryMatterIntake());
        targets.put("CrudeProtein", r.getCrudeProteinReq());
        targets.put("TDN", r.getTdnReq());
        targets.put("Calcium", r.getCalciumReq());
        return targets;
    }
}
