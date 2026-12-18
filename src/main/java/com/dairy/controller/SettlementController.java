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

    /** Marks a bill of this month as carried in from an earlier month. Body: expenseId, fromMonth, purpose. */
    @PostMapping("/{month}/carried-in")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> carriedIn(@PathVariable String month, @RequestBody Map<String, Object> body) {
        return settlementService.carriedIn(month, body);
    }

    @DeleteMapping("/{month}/carry/{id}")
    @PreAuthorize("@ss.can('LEDGER', 'EDIT')")
    public Map<String, Object> deleteCarry(@PathVariable String month, @PathVariable Long id) {
        return settlementService.deleteCarry(month, id);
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
