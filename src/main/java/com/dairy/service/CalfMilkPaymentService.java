package com.dairy.service;

import com.dairy.model.Income;
import com.dairy.model.Sale;
import com.dairy.repo.IncomeRepository;
import com.dairy.repo.SaleRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Marking a calf's milk bills paid. Calf milk only counts as income once it is paid: it is booked
 * under the CALF_MILK income category on the day it was paid (today unless another day is picked), so
 * the revenue of that day's month picks it up. Marking it unpaid again takes it back out.
 */
@Service
public class CalfMilkPaymentService {

    public static final String INCOME_CATEGORY = "CALF_MILK";

    @Autowired private SaleRepository saleRepository;
    @Autowired private IncomeRepository incomeRepository;

    /**
     * Sets a calf's calf-milk bills dated in `month` (yyyy-MM) paid or pending; returns how many changed.
     * `paidOn` is the day they were paid, null for today. Given for bills already paid, it moves their
     * payment (and its income) to that day.
     */
    @Transactional
    public int setPaid(Long herdId, String month, boolean paid, LocalDate paidOn, LocalDate today) {
        // A day's grace: the server's clock is UTC, so early in the day India is already on the next date
        if (paid && paidOn != null && paidOn.isAfter(today.plusDays(1))) {
            throw new IllegalArgumentException("The payment date can't be in the future");
        }
        LocalDate day = paidOn != null ? paidOn : today;
        Set<LocalDate> touched = new LinkedHashSet<>();
        int changed = 0;
        for (Sale s : saleRepository.findByItemNameOrderByIdAsc(MilkSalesReconciler.CALF_ITEM)) {
            if (!herdId.equals(s.getHerdId()) || s.getDate() == null || !s.getDate().toString().startsWith(month)) continue;
            boolean isPaid = "PAID".equalsIgnoreCase(s.getPaymentStatus());
            boolean moved = paid && isPaid && paidOn != null && !paidOn.equals(s.getPaidOn());
            if (isPaid == paid && !moved) continue;
            if (s.getPaidOn() != null) touched.add(s.getPaidOn());
            s.setPaymentStatus(paid ? "PAID" : "PENDING");
            s.setPaidOn(paid ? day : null);
            if (paid) touched.add(day);
            saleRepository.save(s);
            changed++;
        }
        for (LocalDate d : touched) rebookIncome(d);
        return changed;
    }

    /** CALF_MILK income for a day = the calf milk paid that day. */
    void rebookIncome(LocalDate day) {
        double total = 0;
        StringBuilder calves = new StringBuilder();
        for (Sale s : saleRepository.findByItemNameOrderByIdAsc(MilkSalesReconciler.CALF_ITEM)) {
            if (!"PAID".equalsIgnoreCase(s.getPaymentStatus()) || !day.equals(s.getPaidOn())) continue;
            total += s.getTotalAmount() != null ? s.getTotalAmount() : 0;
            String name = s.getBuyerName();
            if (name != null && !calves.toString().contains(name)) calves.append(calves.length() > 0 ? ", " : "").append(name);
        }
        Income income = incomeRepository.findByCategoryAndDate(INCOME_CATEGORY, day).orElse(null);
        if (total <= 0) {
            if (income != null) incomeRepository.delete(income);
            return;
        }
        if (income == null) {
            income = new Income();
            income.setCategory(INCOME_CATEGORY);
            income.setDate(day);
        }
        income.setAmount((double) Math.round(total));
        income.setDescription("Calf milk paid: " + calves);
        incomeRepository.save(income);
    }
}
