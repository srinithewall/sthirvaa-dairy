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
 * under the CALF_MILK income category on the day it was marked paid, so the dashboard's revenue
 * picks it up then. Marking it unpaid again takes it back out.
 */
@Service
public class CalfMilkPaymentService {

    public static final String INCOME_CATEGORY = "CALF_MILK";

    @Autowired private SaleRepository saleRepository;
    @Autowired private IncomeRepository incomeRepository;

    /** Sets a calf's calf-milk bills dated in `month` (yyyy-MM) paid or pending; returns how many changed. */
    @Transactional
    public int setPaid(Long herdId, String month, boolean paid, LocalDate today) {
        Set<LocalDate> touched = new LinkedHashSet<>();
        int changed = 0;
        for (Sale s : saleRepository.findByItemNameOrderByIdAsc(MilkSalesReconciler.CALF_ITEM)) {
            if (!herdId.equals(s.getHerdId()) || s.getDate() == null || !s.getDate().toString().startsWith(month)) continue;
            boolean isPaid = "PAID".equalsIgnoreCase(s.getPaymentStatus());
            if (isPaid == paid) continue;
            if (s.getPaidOn() != null) touched.add(s.getPaidOn());
            s.setPaymentStatus(paid ? "PAID" : "PENDING");
            s.setPaidOn(paid ? today : null);
            if (paid) touched.add(today);
            saleRepository.save(s);
            changed++;
        }
        for (LocalDate d : touched) rebookIncome(d);
        return changed;
    }

    /** CALF_MILK income for a day = the calf milk marked paid that day. */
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
