# POS — supplier from the same invoice draft

## Ownership and current status

- Owner: `/root`; branch: `feat/pos-draft-supplier-permission-20261207`.
- Before-source claim: PR #4573, merged as `e9242303a3b6d8e2dfd237e5e7a4f7de0df3b612`; see [claim](2026-12-07-pos-draft-supplier-permission-claim.md).
- The initial source passed full PR CI and merged, but a real-schema authorization mismatch was found before deployment. Its exact main CI was cancelled and the dependent guarded deploy skipped. A narrow service/fixture correction is prepared under the same ownership; fresh full PR/main CI, guarded deployment and normal POS LAB acceptance are required. This is **NOT LIVE / NOT LAB PASS**.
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

## First full CI feedback and reviewed compatibility update

PR #4574 head `3e4a619dd48e5f1b3dc2c9f2e63f56504500212b`, full CI 12131 / 47770491302: **7776 tests, 7757 PASS, 15 FAIL, 4 SKIP**. All new native supplier SQL/HTTP cases passed, including the actual cross-store concurrency case without a skip. The failures were eleven compatibility/package/proof cases rejecting the changed route's pinned source bytes, one explicit operator-checkbox acceptance key set and three legacy staff-invoice fixture cases whose fake router lacked GET registration.

The operator acceptance fixture now explicitly reviews the new key and its initially disabled/saved state. The staff-invoice fixture records and checks the actual GET/POST registrations while retaining its original scope/grant/write/audit assertions. Their focused checks passed: **7/7** runtime/editor target, **3/3** legacy staff-create target and **1/1** selected actual HTTP case. No application behavior was changed to satisfy these fixtures.

The before-source provenance extension was published separately as PR #4576, passed applicable docs CI 12134 / 47773163416 and merged as `e2be9cb754fd7019f0bb466f134be59c45d17968` **before** the metadata edit. Only `sourceHashes["server/src/routes/purchase-orders.js"]` in `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json` changed, from `03b6eb82b9e16da26d6ff24c996e03130817fcb0871d0ca079d10a4de739c106` to the reviewed route digest `e9734b52d1d55edb2e2af69e34c97be088dc7debb6ba885a7fa653923b360663`.

The route's full schema-bootstrap span is byte-identical to the base (`9e5cc5cb9484f598e8ef9c733a14a1fb66b5e8cfb869229d8506f620f1fb38be`). All 65 other bindings, packet identity, variants, plan/review hashes, source lists, Docker copy paths and inactive flags are unchanged. The real verifier passes with the one reviewed entry and continues to reject tampered bytes or activation flags. No guard was weakened, no schema/worker authority was expanded and no backup or restore ran in production.

After the one-entry edit, the existing compatibility/profile/relocated-package/installation-proof targets passed **14 tests, 0 FAIL**, with **2 explicit local skips** for native PostgreSQL and the actual production Docker image. Both remain required in the next full CI. The application runtime files are unchanged from the first full CI; a new exact-head full PR/main run is still required.

## Release and acceptance still required

Require the exact full PR and main CI gates and the existing guarded deploy with matching healthy revision. The intermediate cosmetic revision `855800b7818d625b96317543d7936188af7e3599` passed full CI but its rollout failed on transient PostgreSQL 55P03 contention in the unchanged startup lifecycle path; guarded run 4812 completed FAILURE while retaining the healthy previous revision. The technical outcome is recorded in the existing wording checkpoint by docs PR #4575. The approved continuation is the fully validated feature descendant, which includes the same wording change, through the normal guarded release. Do not retry the old target, bypass startup locks or take over that separate lifecycle source owner.

Normal POS LAB acceptance requires a real authorized LAB operator session, the specific new grant and a new explicitly synthetic nonfinancial draft, with fresh before/after and unaffected-store controls. Read-only inspection found no eligible existing unlinked LAB draft and no ordinary LAB operator session in this browser. PlatformAdmin support access is a BackOffice context and cannot substitute for POS operator evidence. Do not extract PINs/tokens, copy production AADE credentials into LAB or replay accepted financial records.

After activation, record the exact installed result and actual acceptance scope and provide the short Greek owner/operator PDF. Until normal LAB evidence is obtained, retain **AWAITING LAB** rather than a global FIXED/PASS claim.

## Pre-deployment schema correction — 7 December 2026

Corrected head `408568bf4bf6ff0c3bcfb2038d311fe57d7e3dbf` passed [full PR CI 12136](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47773945526), all five jobs SUCCESS: **7776 server tests, 7772 PASS, 0 FAIL, 4 optional skips**, plus eight backup delivery checks. All fifteen previous failures passed explicitly, including the actual recovery Docker package and native BASE/CAPTURE/CURRENT_CAPTURE installation paths. The new supplier SQL/HTTP and cross-store concurrency tests also passed. PR #4574 merged as `588fdaebc951d0330bf759595ae6981a651c8eaa` with exactly the reviewed tree.

A subsequent schema review found that the new authorization SQL referenced `Employee.companyId`, although the existing [Prisma Employee model](https://github.com/xrhstosmanis-design/myworkstation-app/blob/588fdaebc951d0330bf759595ae6981a651c8eaa/server/prisma/schema.prisma) has `storeId` and no `companyId`. The synthetic fixture had incorrectly supplied that extra column, so the passing native-engine tests did not establish this real schema contract. This finding invalidated release readiness despite the green PR run.

[Exact main CI 12137](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47776257484) was deliberately cancelled through the normal GitHub UI before deployment and is terminal **CANCELLED**. Its dependent [guarded run 4816](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47777623290) is terminal **SKIPPED**, including its deploy job. Revision `588fdaeb` was not deployed. The prior healthy release remained in service; no workflow, guard, permission or production database setting was changed to stop this run.

The corrective branch `fix/pos-draft-supplier-employee-schema-20261207` changes only the new service and its existing regression fixture, plus this owned checkpoint and active entry:

- Match the existing normal authentication join through `e.id = c.employeeId`. Keep the credential, profile, Store, Company, active state and workforce scope checks. Do not introduce an employee base-store restriction that would change the existing workforce access model.
- Bind the persisted operator session to the same company and store in addition to its operator ID, with explicit rejection cases for each mismatch.
- Remove the invented Employee company column from the SQL fixture, require its real store column and compare its Employee contract with the committed Prisma model. Align the selected timestamp types and Supplier/Audit required defaults with the existing schema.
- Preserve the PurchaseOrder route bytes, the reviewed sixty-six-entry compatibility packet, middleware, original correction owners, No7 startup path, all permission defaults and business-state restrictions.

Focused Node20 SQL/HTTP/access/legacy registration checks: **28 tests, 27 PASS, 0 FAIL, 1 explicit native-only concurrency skip**. The unchanged native concurrency case must run in the new full CI. Metadata review found no other nonexistent column referenced by this service; optional-table reads retain their existing existence guard. The corrected authorization query compiled under read-only `EXPLAIN (FORMAT JSON)`, without `ANALYZE`, using synthetic nonexistent identities. No production business rows were executed or changed for that check.

An independent service/fixture review completed before publication. This corrective source still requires fresh exact-head full PR CI, exact merged-main CI and the existing guarded deploy with independently matching health. Do not rerun or deploy the known-blocked `588fdaeb` target. Normal operator LAB acceptance and the final Greek guide remain separate from this source correction.
