package com.dairy.controller;

import com.dairy.service.bank.SettlementService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** The monthly settlement with the partner: the two-sided cost sheet, carry-forwards and the lock. */
@RestController
@RequestMapping("/api/settlement")
public class SettlementController {
    @Autowired
    private SettlementService settlementService;

    @GetMapping("/{month}")
    @PreAuthorize("@ss.can('LEDGER', 'VIEW')")
    public Map<String, Object> sheet(@PathVariable String month) {
        return settlementService.sheet(month);
    }

    /** Body: expenseId, amount, toMonth, purpose. */
    @PostMapping("/{month}/carry")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> carry(@PathVariable String month, @RequestBody Map<String, Object> body) {
        return settlementService.carry(month, body);
    }

    /** Carries an amount to next month from the largest feed and fodder bills. Body: amount. */
    @PostMapping("/{month}/carry-amount")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> carryAmount(@PathVariable String month, @RequestBody Map<String, Object> body) {
        return settlementService.carryAmount(month, body);
    }

    /** Carries what is left of each chosen bill to next month. Body: expenseIds. */
    @PostMapping("/{month}/carry-bills")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> carryBills(@PathVariable String month, @RequestBody Map<String, Object> body) {
        return settlementService.carryBills(month, body);
    }

    /** Marks a bill of this month as carried in from an earlier month. Body: expenseId, fromMonth, purpose. */
    @PostMapping("/{month}/carried-in")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> carriedIn(@PathVariable String month, @RequestBody Map<String, Object> body) {
        return settlementService.carriedIn(month, body);
    }

    /** Settlement features turned on or off under Settings. */
    @GetMapping("/features")
    @PreAuthorize("@ss.can('LEDGER', 'VIEW')")
    public Map<String, Boolean> features() {
        return settlementService.features();
    }

    @PutMapping("/features")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Boolean> saveFeatures(@RequestBody Map<String, Object> body) {
        return settlementService.saveFeatures(body);
    }

    /** The original bill behind a carried-in line: store bill lines, payments, balance. */
    @GetMapping("/carry/{id}/bill")
    @PreAuthorize("@ss.can('LEDGER', 'VIEW')")
    public Map<String, Object> billOf(@PathVariable Long id) {
        return settlementService.billOf(id);
    }

    /** What cancelling it would do: per month, lactation costs and pay now and after. */
    @GetMapping("/carry/{id}/cancel-preview")
    @PreAuthorize("hasRole('ADMIN')")
    public java.util.List<Map<String, Object>> cancelPreview(@PathVariable Long id) {
        return settlementService.cancelPreview(id);
    }

    /** Cancel a carry-forward: admin only, with a reason. Kept on record; never deleted. Body: {reason}. */
    @PostMapping("/{month}/carry/{id}/cancel")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> cancelCarry(@PathVariable String month, @PathVariable Long id, @RequestBody Map<String, Object> body) {
        Object reason = body == null ? null : body.get("reason");
        return settlementService.cancelCarry(month, id, reason == null ? null : reason.toString());
    }

    /** The monthly meeting is held: tick with notes; locks the month's expenses and carry-forwards. Body: {notes}. */
    @PostMapping("/{month}/settle")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> settle(@PathVariable String month, @RequestBody(required = false) Map<String, Object> body) {
        Object notes = body == null ? null : body.get("notes");
        return settlementService.settle(month, notes == null ? null : notes.toString());
    }

    /** Unlock: admin only. */
    @DeleteMapping("/{month}/settle")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> reopen(@PathVariable String month) {
        return settlementService.reopen(month);
    }
}
