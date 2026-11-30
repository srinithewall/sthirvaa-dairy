package com.dairy.model;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import com.fasterxml.jackson.annotation.JsonFormat;

@Entity
@Table(name = "herds")
public class Herd {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "tag_number", nullable = false, unique = true)
    private String tagNumber;

    @Column(name = "animal_type", nullable = false)
    private String animalType; // COW, BUFFALO, etc.

    @Column(name = "animal_name")
    private String animalName; // Lakshmi, Gowri, etc.

    private String breed;
    
    @Column(name = "milk_type")
    private String milkType;

    @Column(name = "birth_date")
    @JsonFormat(pattern = "yyyy-MM-dd")
    private LocalDate birthDate;

    @Column(name = "birth_time")
    @JsonFormat(pattern = "HH:mm")
    private java.time.LocalTime birthTime;

    @Column(name = "disposed_date")
    @JsonFormat(pattern = "yyyy-MM-dd")
    private LocalDate disposedDate;

    @Column(name = "procured_date")
    @JsonFormat(pattern = "yyyy-MM-dd")
    private LocalDate procuredDate;

    @Column(name = "animal_status")
    private String animalStatus; // CALF, HEIFER, PREGNANT, LACTATING, DRY

    @Column(name = "health_status")
    private String healthStatus;

    private String source;

    @Column(name = "image_url")
    private String imageUrl;

    private String age;

    @Column(name = "heart_girth")
    private Double heartGirth;

    @Column(name = "mother_name")
    private String motherName;

    @Column(name = "father_semen")
    private String fatherSemen;

    @Column(nullable = false)
    private String status = "ACTIVE";

    // Poultry batches (CHICKEN, DUCK) are one record per batch rather than per bird.
    @Column(name = "bird_count")
    private Integer birdCount;

    @Column(name = "cost_per_bird")
    private Double costPerBird;

    /** EGGS, MEAT or BOTH - poultry only. */
    private String purpose;

    @Column(length = 500)
    private String notes;
    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public Integer getBirdCount() { return birdCount; }
    public void setBirdCount(Integer birdCount) { this.birdCount = birdCount; }
    public Double getCostPerBird() { return costPerBird; }
    public void setCostPerBird(Double costPerBird) { this.costPerBird = costPerBird; }
    public String getPurpose() { return purpose; }
    public void setPurpose(String purpose) { this.purpose = purpose; }

    /** Body Condition Score, 1 (very thin) to 5 (very fat), quarter points between 2 and 3; 3 is ideal. Set by eye from the herds table. */
    @Column(columnDefinition = "DECIMAL(3,2)")
    private Double bcs;

    @Column(name = "bcs_date")
    private LocalDate bcsDate;

    public Double getBcs() { return bcs; }
    public void setBcs(Double bcs) { this.bcs = bcs; }
    public LocalDate getBcsDate() { return bcsDate; }
    public void setBcsDate(LocalDate bcsDate) { this.bcsDate = bcsDate; }

    /**
     * A grown cow's base minimum healthy weight: what she should weigh at BCS 3 when open. Fixed by
     * her frame, so it does not move with her BCS; pregnancy is added on top week by week. The app
     * suggests it once from a weighing and her BCS; after that only a person changes it.
     */
    @Column(name = "base_min_weight_kg")
    private Double baseMinWeightKg;

    @Column(name = "base_min_weight_date")
    private LocalDate baseMinWeightDate;

    /** true = entered by hand; false = the app's one-time suggestion. */
    @Column(name = "base_min_weight_manual")
    private Boolean baseMinWeightManual;

    public Double getBaseMinWeightKg() { return baseMinWeightKg; }
    public void setBaseMinWeightKg(Double baseMinWeightKg) { this.baseMinWeightKg = baseMinWeightKg; }
    public LocalDate getBaseMinWeightDate() { return baseMinWeightDate; }
    public void setBaseMinWeightDate(LocalDate baseMinWeightDate) { this.baseMinWeightDate = baseMinWeightDate; }
    /**
     * Her milk potential (litres a day, averaged over a lactation) set by hand from the farm's own
     * judgement of her genetics; null = the breed/age/lactation estimate. Today's target follows it
     * along her lactation curve.
     */
    @Column(name = "milk_potential_set")
    private Double milkPotentialSet;

    public Double getMilkPotentialSet() { return milkPotentialSet; }
    public void setMilkPotentialSet(Double milkPotentialSet) { this.milkPotentialSet = milkPotentialSet; }

    public Boolean getBaseMinWeightManual() { return baseMinWeightManual; }
    public void setBaseMinWeightManual(Boolean baseMinWeightManual) { this.baseMinWeightManual = baseMinWeightManual; }

    // Computed / UI Fields
    @Transient
    private Double calculatedWeight;

    @Transient
    private String weightStatus;

    // Audit Fields (At the end)
    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Column(name = "created_by")
    private String createdBy;

    @Column(name = "updated_by")
    private String updatedBy;

    public Herd() {}

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    // Getters and Setters
    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getMilkType() { return milkType; }
    public void setMilkType(String milkType) { this.milkType = milkType; }

    public String getAnimalStatus() { return animalStatus; }
    public void setAnimalStatus(String animalStatus) { this.animalStatus = animalStatus; }

    public String getTagNumber() { return tagNumber; }
    public void setTagNumber(String tagNumber) { this.tagNumber = tagNumber; }

    public String getAnimalType() { return animalType; }
    public void setAnimalType(String animalType) { this.animalType = animalType; }

    public String getAnimalName() { return animalName; }
    public void setAnimalName(String animalName) { this.animalName = animalName; }

    public String getBreed() { return breed; }
    public void setBreed(String breed) { this.breed = breed; }


    public LocalDate getBirthDate() { return birthDate; }
    public void setBirthDate(LocalDate birthDate) { this.birthDate = birthDate; }

    public java.time.LocalTime getBirthTime() { return birthTime; }
    public void setBirthTime(java.time.LocalTime birthTime) { this.birthTime = birthTime; }

    public LocalDate getDisposedDate() { return disposedDate; }
    public void setDisposedDate(LocalDate disposedDate) { this.disposedDate = disposedDate; }

    public LocalDate getProcuredDate() { return procuredDate; }
    public void setProcuredDate(LocalDate procuredDate) { this.procuredDate = procuredDate; }

    public String getHealthStatus() { return healthStatus; }
    public void setHealthStatus(String healthStatus) { this.healthStatus = healthStatus; }

    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }

    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }

    public String getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(String updatedBy) { this.updatedBy = updatedBy; }

    public String getAge() { return age; }
    public void setAge(String age) { this.age = age; }

    public Double getHeartGirth() { return heartGirth; }
    public void setHeartGirth(Double heartGirth) { this.heartGirth = heartGirth; }

    public String getMotherName() { return motherName; }
    public void setMotherName(String motherName) { this.motherName = motherName; }

    public String getFatherSemen() { return fatherSemen; }
    public void setFatherSemen(String fatherSemen) { this.fatherSemen = fatherSemen; }

    @Transient
    @com.fasterxml.jackson.annotation.JsonProperty("calculatedAge")
    public String getCalculatedAge() {
        if (birthDate == null) return "N/A";
        java.time.Period period = java.time.Period.between(birthDate, java.time.LocalDate.now());
        if (period.getYears() > 0) return period.getYears() + "y " + period.getMonths() + "m";
        if (period.getMonths() > 0) return period.getMonths() + "m";
        return period.getDays() + "d";
    }

    @Transient
    private Double avgMilk30Days;
    public Double getAvgMilk30Days() { return avgMilk30Days; }
    public void setAvgMilk30Days(Double avgMilk30Days) { this.avgMilk30Days = avgMilk30Days; }

    @Transient
    private Integer milkPotential;
    public Integer getMilkPotential() { return milkPotential; }
    public void setMilkPotential(Integer milkPotential) { this.milkPotential = milkPotential; }

    @Transient
    private String milkPotentialConfidence;
    public String getMilkPotentialConfidence() { return milkPotentialConfidence; }
    public void setMilkPotentialConfidence(String milkPotentialConfidence) { this.milkPotentialConfidence = milkPotentialConfidence; }

    /** Parity: previousLactations + the calvings recorded in the app (see HerdService). */
    @Transient
    private Integer lactationNumber;
    public Integer getLactationNumber() { return lactationNumber; }
    public void setLactationNumber(Integer lactationNumber) { this.lactationNumber = lactationNumber; }

    /**
     * Calvings before her calving records start - e.g. a cow bought in her 3rd lactation. Entered
     * once on the animal form; calvings recorded afterwards add to it on their own.
     */
    @Column(name = "previous_lactations")
    private Integer previousLactations;
    public Integer getPreviousLactations() { return previousLactations; }
    public void setPreviousLactations(Integer previousLactations) { this.previousLactations = previousLactations; }

    // Days in milk - computed from the most recent LACTATION_STARTED HerdEvent,
    // only meaningful while animalStatus is LACTATING. See HerdService.enrichHerd.
    @Transient
    private Integer dim;
    public Integer getDim() { return dim; }
    public void setDim(Integer dim) { this.dim = dim; }

    // Days pregnant - computed from the most recent PREGNANCY_CONFIRMED HerdEvent,
    // only meaningful while animalStatus is PREGNANT. See HerdService.enrichHerd.
    @Transient
    private Integer pregnancyDaysPregnant;
    public Integer getPregnancyDaysPregnant() { return pregnancyDaysPregnant; }
    public void setPregnancyDaysPregnant(Integer pregnancyDaysPregnant) { this.pregnancyDaysPregnant = pregnancyDaysPregnant; }

    // Deworming - computed from DEWORMED HerdEvents and the schedule in DewormingSchedule.
    @Transient
    private LocalDate lastDewormingDate;
    public LocalDate getLastDewormingDate() { return lastDewormingDate; }
    public void setLastDewormingDate(LocalDate lastDewormingDate) { this.lastDewormingDate = lastDewormingDate; }

    @Transient
    private LocalDate nextDewormingDate;
    public LocalDate getNextDewormingDate() { return nextDewormingDate; }
    public void setNextDewormingDate(LocalDate nextDewormingDate) { this.nextDewormingDate = nextDewormingDate; }

    @Transient
    private Integer nextDewormingDose;
    public Integer getNextDewormingDose() { return nextDewormingDose; }
    public void setNextDewormingDose(Integer nextDewormingDose) { this.nextDewormingDose = nextDewormingDose; }

    // Onboarding - set while the animal is still in quarantine after arrival (see OnboardingService).
    @Transient
    private Integer onboardingDay;
    public Integer getOnboardingDay() { return onboardingDay; }
    public void setOnboardingDay(Integer onboardingDay) { this.onboardingDay = onboardingDay; }

    @Transient
    private Integer quarantineDays;
    public Integer getQuarantineDays() { return quarantineDays; }
    public void setQuarantineDays(Integer quarantineDays) { this.quarantineDays = quarantineDays; }

    @Transient
    private String pregnancyStatus;
    public String getPregnancyStatus() { return pregnancyStatus; }
    public void setPregnancyStatus(String pregnancyStatus) { this.pregnancyStatus = pregnancyStatus; }

    public Double getCalculatedWeight() { return calculatedWeight; }
    public void setCalculatedWeight(Double calculatedWeight) { this.calculatedWeight = calculatedWeight; }

    public String getWeightStatus() { return weightStatus; }
    public void setWeightStatus(String weightStatus) { this.weightStatus = weightStatus; }
}
