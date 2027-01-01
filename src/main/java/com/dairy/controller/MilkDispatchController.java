package com.dairy.controller;

import com.dairy.model.MilkDispatch;
import com.dairy.service.MilkDispatchService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/milk-dispatch")
public class MilkDispatchController {

    @Autowired
    private MilkDispatchService service;

    @Autowired
    private com.dairy.service.MilkSalesReconciler salesReconciler;

    /**
     * POST /api/milk-dispatch/reconcile-sales?apply=false - brings the Sales list in line with dispatches
     * (one milk sale per customer per day). apply=false previews: counts and the rows it would remove.
     */
    @PostMapping("/reconcile-sales")
    @org.springframework.security.access.prepost.PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> reconcileSales(
        @RequestParam(defaultValue = "false") boolean apply,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate calvesFrom) {
        var r = salesReconciler.reconcileRange(from != null ? from : LocalDate.of(2026, 1, 1),
                to != null ? to : LocalDate.now(), apply, calvesFrom);
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("applied", apply);
        out.put("created", r.created);
        out.put("addedAmount", r.addedAmount);
        out.put("updated", r.updated);
        out.put("removed", r.removed);
        out.put("removedAmount", r.removedAmount);
        out.put("paidWithoutDelivery", r.orphans);
        out.put("removedRows", r.removedRows);
        return out;
    }

    /** GET /api/milk-dispatch/by-date?date=2026-04-18 */
    @GetMapping("/by-date")
    public List<MilkDispatch> getByDate(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.getByDate(date);
    }

    /**
     * GET /api/milk-dispatch/calf-billing?from=2026-10-01&to=2026-12-31 - what calf milk bills are worked
     * out from: the average paid rate of each month, the age a calf is billed at, and when billing began.
     */
    @GetMapping("/calf-billing")
    public Map<String, Object> calfBilling(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        Map<String, Double> rates = new java.util.LinkedHashMap<>();
        for (LocalDate m = from.withDayOfMonth(1); !m.isAfter(to); m = m.plusMonths(1)) {
            rates.put(m.toString().substring(0, 7), Math.round(salesReconciler.monthRate(m) * 100) / 100.0);
        }
        return Map.of("rates", rates,
                "billDays", com.dairy.service.MilkSalesReconciler.CALF_BILL_DAYS,
                "freeDays", com.dairy.service.MilkSalesReconciler.CALF_FREE_DAYS,
                "billingFrom", com.dairy.service.MilkSalesReconciler.CALF_SALES_FROM);
    }

    @Autowired
    private com.dairy.service.CalfMilkPaymentService calfMilkPaymentService;

    /**
     * POST /api/milk-dispatch/calf-milk/status?herdId=47&month=2026-12&paid=true&paidOn=2026-12-28 - marks
     * a calf's milk bills for the month paid (booked as CALF_MILK income on paidOn, today if left out) or
     * back to pending.
     */
    @PostMapping("/calf-milk/status")
    public Map<String, Object> calfMilkStatus(@RequestParam Long herdId, @RequestParam String month,
                                              @RequestParam boolean paid,
                                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate paidOn) {
        int changed = calfMilkPaymentService.setPaid(herdId, month, paid, paidOn, LocalDate.now());
        return Map.of("changed", changed);
    }

    /** GET /api/milk-dispatch/calves?from=2026-10-01&to=2027-01-01 - milk fed to each calf. */
    @GetMapping("/calves")
    public List<Map<String, Object>> calves(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        LocalDate end = to != null ? to : LocalDate.now();
        return service.calfFeeding(from != null ? from : end.minusDays(365), end);
    }

    /**
     * POST /api/milk-dispatch/session
     * Body: [{ date, shift, dispatchType, customerId, quantity, ratePerLitre }, ...]
     * Replaces existing records for that date+shift and recalculates income.
     */
    @PostMapping("/session")
    public ResponseEntity<List<MilkDispatch>> saveSession(
        @RequestBody List<Map<String, Object>> entries) {
        return ResponseEntity.ok(service.saveSession(entries));
    }
}
