package com.dairy.repo.shed;

import com.dairy.model.shed.ShedBreedExample;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ShedBreedExampleRepository extends JpaRepository<ShedBreedExample, Long> {
    List<ShedBreedExample> findByEmbedModel(String embedModel);
    Optional<ShedBreedExample> findBySnapshotIdAndBoxIndex(Long snapshotId, Integer boxIndex);
    long countByBreed(String breed);
}
