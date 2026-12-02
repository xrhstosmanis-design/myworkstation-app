# Invoice matching VAT relation regression — 30/11/2026

Owner /root retained from NEGATIVE-MARGIN-WARNINGS-01. Branch fix/invoice-vat-table-20261130; baseline82e48085dd89020810d5ee30e7fb8dded9212b75, exact live Render dep-dc6aciuq1p3s73d9u9ag.

New real user FAIL: Diadoxou invoice matching cannot open; screenshot shows internal error. Read-only runtime log at30Nov07:03:15UTC confirms PostgreSQL42P01 relation "VatDepartment" does not exist in readOrderDetail at purchase-orders.js278. Canonical schema bootstrap and existing POS/warehouse use ManagementVatDepartment. All three recent margin SQL readers used VatDepartment. Their synthetic native fixtures created the same nonexistent relation, hiding the schema mismatch in prior CI. This supersedes any unverified installed invoice-opening claim; no prior financial LAB PASS is revoked or inferred.

Correction: use existing ManagementVatDepartment in order detail/inspection, standalone invoice margin preview and shared negative-margin reader. Keep every company/store join, VAT override/null behavior, cost expression, existing permission, fiscal/stock/payment/mapping writer unchanged. Correct three native fixture table names to match the actual schema. Refresh only existing inactive backup source binding for changed purchase-orders bytes, without capability/activation/selector changes.

Read-only diagnosis only in production: no schema creation, VAT settings, financial/stock/payment mutation, invoice finalization or business transaction replay. Existing negative-margin ownership covers these exact read projections; peer scopes retained. Local Git push is unauthenticated; connected GitHub operations are the available publication fallback. Required full CI and guarded release remain mandatory. No LAB/USER PASS.

Validation pending; next action focused tests, exact full PR/main CI and guarded release, then grouped real invoice opening/matching acceptance.


## 30/11/2026 — TECHNICALLY LIVE / scoped LAB opening observation

Source PR4377 head5b9ae2713692d3e4eb2558a4215e580d8b0d7d8f merged22d42f1137207e6693f7407d53e903b3980de4ba. Exact full PR CI46371352881 and main CI46374416192 SUCCESS, all5jobs; each7547server tests/7543PASS/0FAIL/4existing optionalSKIP,8backupPASS/0FAIL. Corrected native margin/store-VAT, monthly inspection and ALFA19 tests executed successfully. Local Node20:15PASS/0FAIL/7infrastructureSKIP.

Guarded deployment46376398152/job141704901216 SUCCESS; confirmed full-main-CI/freshness, captured previous healthy82e4808 rollback checkpoint, pinned source22d42f1. Render dep-dc6ik85g1s2s73cms6a0 LIVE30Nov07:49:22UTC. Independent public /api/health verified ok=true/exact22d42f1137207e6693f7407d53e903b3980de4ba before UI acceptance.

Actual authenticated Platform Super Admin, cloud Chrome, MYWORKSTATION LAB / ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ, approximately09:50–09:52Europe/Athens. Opened existing FINAL synthetic LAB-4303-DISCOUNT-B (sourceTypeNULL, hence the existing POS OCR repair guard does not run). Actual order editor loaded its saved matched line; line editor loaded product search results, SKU/barcodes and existing store VAT/category/subcategory, without internal error. Returned with ←Επιστροφή, never Καταχώρηση, finalization, invoice, payment or email. Initial/final source reads agree: FINAL,1line, net0.4750/gross0.5890; after quantity1.0000 and original order updatedAt27Nov20:59:54.993082UTC. UI displayed0.48/0.59 and original5% discount, search122items/first25. No invoice/business action replay. This is observed read/open/cancel usability only, not a new financial/stock/control-delta acceptance.

Manual invoices/PASS.md records only the observed opening steps and boundaries. No whole Gate/module/role PASS closure: actual matching SAVE with the Diadoxou STORE_OPERATOR, new financial/stock posting, Owner/Manager parity and broader invoice/negative-margin acceptances remain NOT TESTED/OPEN with retained owners. Existing pending roadmap and numbered Gates are not closed by this read observation. Single next action: refresh the physical Diadoxou POS and confirm normal invoice opening/matching under its actual operator; do not repeat an invoice/payment for diagnosis.


### 30/11/2026 09:55 Europe/Athens — actual negative-margin report read

User follow-up asks about margin. Same authenticated SuperAdmin/LAB session and independently confirmed installed22d42f1. Closed existing invoice without save, then opened Financial Reports → Είδη με αρνητικό margin. Actual report completed normally and displayed3rows with current unit cost/net retail/difference/margin and native item options,1of1page; no internal error or stale loading banner. No row selection, product/price/stock/settings mutation or email. This verifies availability of the installed selected-store read UI only; does not independently certify every source cost/pack or actual monthly mail delivery. Existing native VAT/package/unknown-cost tests and open physical operator/financial scopes retain their status.


## 30/11/2026 — Επιβεβαίωση ιδιοκτήτη για τη διόρθωση

Μετά την ενημέρωση ότι εγκαταστάθηκε η22d42f1 και ελέγχθηκαν στο LAB το άνοιγμα αντιστοίχισης και η αναφορά αρνητικού margin, ο ιδιοκτήτης απάντησε ακριβώς «Είναι οκ..». Καταγράφεται περιορισμένη επιβεβαίωση χρήστη για το αναφερθέν πρόβλημα μετά τη διόρθωση. Δεν προστέθηκαν από τον χρήστη αναγνωριστικό terminal/operator/παραστατικού ή συγκεκριμένη πράξη αποθήκευσης· δεν συνάγεται νέα οικονομική/stock μεταβολή, πλήρης αποδοχή όλων των ρόλων ή παράδοση μηνιαίου email. Δεν ζητείται επανάληψη αποδεκτής πράξης για τεκμηρίωση. Οι άλλες αναθέσεις και τα υπόλοιπα scopes διατηρούνται.
