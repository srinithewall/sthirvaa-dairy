package com.dairy.repo;

import com.dairy.model.Customer;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface CustomerRepository extends JpaRepository<Customer, Long> {
    Optional<Customer> findByPhone(String phone);
    Optional<Customer> findFirstByNameIgnoreCase(String name);
    Optional<Customer> findFirstByAmcsBuyerTrue();
}
