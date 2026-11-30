# Invoice matching VAT relation regression — 30/11/2026

Owner /root retained from NEGATIVE-MARGIN-WARNINGS-01. Branch fix/invoice-vat-table-20261130; baseline82e48085dd89020810d5ee30e7fb8dded9212b75, exact live Render dep-dc6aciuq1p3s73d9u9ag.

New real user FAIL: Diadoxou invoice matching cannot open; screenshot shows internal error. Read-only runtime log at30Nov07:03:15UTC confirms PostgreSQL42P01 relation "VatDepartment" does not exist in readOrderDetail at purchase-orders.js278. Canonical schema bootstrap and existing POS/warehouse use ManagementVatDepartment. All three recent margin SQL readers used VatDepartment. Their synthetic native fixtures created the same nonexistent relation, hiding the schema mismatch in prior CI. This supersedes any unverified installed invoice-opening claim; no prior financial LAB PASS is revoked or inferred.

Correction: use existing ManagementVatDepartment in order detail/inspection, standalone invoice margin preview and shared negative-margin reader. Keep every company/store join, VAT override/null behavior, cost expression, existing permission, fiscal/stock/payment/mapping writer unchanged. Correct three native fixture table names to match the actual schema. Refresh only existing inactive backup source binding for changed purchase-orders bytes, without capability/activation/selector changes.

Read-only diagnosis only in production: no schema creation, VAT settings, financial/stock/payment mutation, invoice finalization or business transaction replay. Existing negative-margin ownership covers these exact read projections; peer scopes retained. Local Git push is unauthenticated; connected GitHub operations are the available publication fallback. Required full CI and guarded release remain mandatory. No LAB/USER PASS.

Validation pending; next action focused tests, exact full PR/main CI and guarded release, then grouped real invoice opening/matching acceptance.
