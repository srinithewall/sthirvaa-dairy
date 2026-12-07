package com.dairy.repo.shed;

import com.dairy.model.shed.FeedWeighing;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;

public interface FeedWeighingRepository extends JpaRepository<FeedWeighing, Long> {
    List<FeedWeighing> findByWeighedAtBetweenOrderByWeighedAtDesc(LocalDateTime from, LocalDateTime to);
}
