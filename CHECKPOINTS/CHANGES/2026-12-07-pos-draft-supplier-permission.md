# POS — supplier from the same invoice draft

## Ownership and current status

- Owner: `/root`; branch: `feat/pos-draft-supplier-permission-20261207`.
- Before-source claim: PR #4573, merged as `e9242303a3b6d8e2dfd237e5e7a4f7de0df3b612`; see [claim](2026-12-07-pos-draft-supplier-permission-claim.md).
- Source implementation and focused local validation complete. Full PR/main CI, guarded deployment and normal POS LAB acceptance remain pending at this source checkpoint. This is **NOT LIVE / NOT LAB PASS**.
- No production supplier, invoice, operator grant, payment, stock or fiscal write was made for implementation/testing. The user's existing operating store is not a replay target.

## User-visible change

The operator catalog now offers the separate **«Δημιουργία προμηθευτή από πρόχειρο τιμολογίου (PoS)»** permission (`createInvoiceSupplier`). It defaults to false and is configurable for both seller and manager operator profiles through the existing editors and delegated permission ceilings. Existing profile values are not migrated or granted automatically. The normal POS session must also have the existing invoice/orders access.

An authorized operator opens an initial invoice draft and selects **«Προμηθευτής τιμολογίου»**. A verified myDATA original fixes the issuer AFM. For a manual draft, or an owned OCR original without an authoritative myDATA issuer, the operator enters the AFM and the server verifies its legal name using that store's official AADE lookup. A missing myDATA issuer name can also use this lookup. The AADE branch retains its DOCUMENTS entitlement requirement and requires an active production VAT_LOOKUP integration.

After the operator checks the original invoice, the action either reuses the unique active company supplier with the same normalized AFM or creates a card with the verified AFM/name. It links that supplier to the same draft and its eligible original in one transaction. The mounted editor, invoice lines, dirty unrelated header fields and POS cart remain in place. The existing supplier's stored name, AFM formatting and other data are preserved.

## Boundary and verification

- Ordinary `STORE_OPERATOR` only. Both employee and manager require persisted strict `true`; payment permission, posting permission or role name is not an implicit grant. BackOffice retains its existing separate workflow.
- Initial `NEW`, unlinked, unreopened and unpaid/unallocated state only. OCR must own one exact, scoped original `DRAFT` invoice. Posted, paid, allocated, reopened, shared, merged or ambiguous records fail closed.
- A short-lived signed preview binds the verified identity to company, store, operator, current session, role and original draft version. The POST accepts only store and proof, never a browser-selected legal name or supplier ID.
- The transaction rechecks the live profile/session, active company/store, licenses/modules and original state under the existing lifecycle/store locks. Normalized AFM locking and the existing unique constraint prevent competing creates. The same proof is idempotent while its linked draft remains eligible.
- Creation/reuse, order/original links and audit are atomic; an audit failure rolls everything back. No amount, line, payment, stock, posting or fiscal operation is part of this action.
- The shared AADE SOAP adapter keeps the legacy normalizer contract. The new flow additionally verifies the actual `basic_rec/afm` returned by AADE, using an exact element boundary. Official reference: [AADE developer material v1.1](https://www.aade.gr/sites/default/files/2023-07/RgWsPublic2DevelopersInfoV1.1.zip).
- `purchaseSupplierCorrection.js` and the existing posted/paid correction service remain unchanged; their ownership and pending acceptance are preserved.

## Local checks, 07/12/2026

Node20 was used, without production database configuration or a server start/migration.

1. Runtime/editor/UI/delegation target: **31 PASS, 0 FAIL, 0 SKIP**. This includes actual registered access reads with grant/revoke, the operator profile editor for both roles, the mounted invoice editor preserving dirty fields, manual/myDATA previews, existing supplier reuse, double-click, stale context, cancellation and old POS/cart/correction regressions.
2. Backend/SQL/HTTP/legacy VAT target: **49 tests, 42 PASS, 0 FAIL, 7 SKIP**. The new isolated PGlite suite ran **12 PASS**. Six existing native correction tests and the new native cross-store concurrency test require CI's actual PostgreSQL service; they are not claimed locally tested. The latter uses separate operators/sessions in two stores of one company, plus same-store retry.
3. `npm run build:client`: **PASS**, including the existing bundle invariant. No server startup or production build was run in Work.
4. `git diff --check`: **PASS**. An independent UI/backend contract review was completed. Review fixes covered formatted existing AFM, actual AADE response identity and safe-state replay validation.

Reproducible targets:

```text
node --test server/test/pos-draft-supplier-permission-runtime.test.js server/test/pos-draft-supplier-ui.test.js server/test/pos-purchase-orders-ui.test.js server/test/purchase-supplier-correction-ui.test.js server/test/staff-operator-permission-grant.test.mjs

POS_INVOICE_SUPPLIER_PGLITE_MODULE=<scratch-only installed PGlite module> node --test server/test/pos-invoice-supplier.test.js server/test/pos-purchase-order-access.test.js server/test/vat-lookup-lab-v1.test.js server/test/staff-invoice-supplier-directory.test.js server/test/purchase-supplier-correction.test.js
```

No PGlite dependency was added to the application. Under CI, the new native SQL tests automatically use the existing isolated PostgreSQL harness.

## Release and acceptance still required

Require the exact full PR and main CI gates and the existing guarded deploy with matching healthy revision. Preserve the independent cosmetic POS release until its exact target is live; do not invalidate or bypass its guard.

Normal POS LAB acceptance requires a real authorized LAB operator session, the specific new grant and a new explicitly synthetic nonfinancial draft, with fresh before/after and unaffected-store controls. Read-only inspection found no eligible existing unlinked LAB draft and no ordinary LAB operator session in this browser. PlatformAdmin support access is a BackOffice context and cannot substitute for POS operator evidence. Do not extract PINs/tokens, copy production AADE credentials into LAB or replay accepted financial records.

After activation, record the exact installed result and actual acceptance scope and provide the short Greek owner/operator PDF. Until normal LAB evidence is obtained, retain **AWAITING LAB** rather than a global FIXED/PASS claim.
