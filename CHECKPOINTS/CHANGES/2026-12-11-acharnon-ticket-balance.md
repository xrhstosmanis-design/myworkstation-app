# TICKETS-ACHARNON-01 — 11/12/2026

Owner /root, issue #4649, branch feat/acharnon-ticket-balance. ASSIGNED, LAB NOT TESTED.

## Evidence

Main c6d4d4f read with AGENTS, COMMON_WORK_RULE, active/tracker/pending/numbered lists and payments/cash manuals. No competing ticket assignment found. Read-only Acharnon active-shift sample: ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ, 1.20 EUR, quantities 1+2+1, 4.80 EUR. Not full-day totals or financial acceptance. Existing categories and fiscal mappings remain unchanged.

## Scope

Add selected-store ticket ledger to existing BackOffice payments. Explicit products by ID; opening machine amount and counted printed quantities at a precise baseline; top-up links an existing unreversed payment once and stores actual credited value separately; printing moves value from machine to printed tickets; sales read completed existing Sale/SaleLine after baseline. Separate face value from actual sales receipts and machine debit. No duplicate cash/payment/stock/fiscal posting. Records are append-only and auditable, tenant/store/module/grant/lifecycle guarded, serialized and idempotent. Return handling must not infer physical resale from money alone. All missing initialization remains visible.

## Acceptance

Isolated tests for scope, revoked access, concurrency/duplicate payload, payment reuse/reversal, baseline/price differences, top-up/print/sale arithmetic and returns. Full CI and exact ordinary deployment precede measured existing LAB acceptance. Owner/manager parity and control terminal required for financial actions. No real-store write is authorized as a diagnostic. At activation deliver simple Greek PDF for installed behavior only.

## Transport

Local Git read works; authenticated local push unavailable. Owner explicitly instructed connected GitHub route on continuation. Preserve full shared files using local bytes and connector Git objects; no reconstruction/truncation of shared history. No production transaction, migration or deployment performed by this claim.
