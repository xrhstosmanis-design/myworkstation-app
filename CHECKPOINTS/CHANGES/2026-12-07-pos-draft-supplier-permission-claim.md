# POS — Supplier creation from an existing invoice draft

## 7 December 2026 — ASSIGNED / BEFORE SOURCE

Owner: `/root`; implementation branch: `feat/pos-draft-supplier-permission-20261207`.

The owner requested that supplier creation from an already open invoice draft be available centrally to every POS operator through an explicit permission. Current ordinary POS invoice access can edit an existing draft and select an existing supplier, but it does not expose the privileged BackOffice supplier-correction workflow. This claim adds an independent initial-assignment lane; it does not take over posted/paid supplier correction or invoice/OCR recognition ownership.

## Bounded implementation

- Add `createInvoiceSupplier`, labelled **Δημιουργία προμηθευτή από πρόχειρο τιμολογίου (PoS)**, to the shared operator permission catalogue, default false. Make it available in the existing operator editors and recheck the persisted permission on every preview/commit. Existing operator grants are preserved; no automatic blanket grant.
- Retain the existing `backofficeMenu.orders` entry requirement and selected company/store, active operator/session, licence/module and lifecycle checks.
- Add a separate POS supplier dialog for initial `NEW`, unreopened drafts with no assigned supplier. Show verified issuer details and reuse an existing active same-company VAT match before allowing creation. Keep the same editor, draft, lines and unsaved unrelated fields mounted.
- A linked authoritative myDATA issuer fixes the VAT identity on the server. Missing legal name can be resolved through that store's official AADE lookup. For an eligible original/manual draft without authoritative issuer identity, require an entered VAT number and server-side official verification. Browser-provided legal names or arbitrary supplier IDs never authorize a new supplier record.
- Use a short-lived preview bound to the current actor/session, company, store, draft and verified issuer. Commit rechecks permission and draft state under transaction locks, prevents duplicate VAT cards and atomically creates/reuses the supplier and assigns only the same unposted draft and its eligible original draft document.
- Reject closed, reopened, paid, allocated, reversed, shared or otherwise ambiguous originals rather than extending the existing posted/payment-correction flow. Never post stock, finalize an invoice, alter payment amounts, issue a fiscal document or change myDATA credentials.

Expected source boundaries: shared operator permission/access plumbing; ordinary POS invoice modal/editor plus a new isolated dialog; a new bounded server preview/commit service/router and focused authorization/integration/UI tests. Existing BackOffice/staff supplier correction, POS settlement/duplicate detection, OCR, product mapping, fiscal gates and other owners remain protected.

## Evidence and acceptance

Before-source state: **NOT TESTED for the new capability**. Prior invoice workspace and supplier-correction evidence remain protected, including `2026-10-09-pos-invoice-orders-permission.md`, `2026-11-22-no5-invoice-supplier-rights.md`, `2026-11-23-no5-staff-supplier-correction-admission.md` and `2026-12-03-pos-purchase-invoice-rights.md`.

Required focused checks: permission absent/granted/revoked; employee and manager operators; same-store/company/session isolation; stale preview, closed/reopened/paid draft denials; verified missing-name fallback; active/inactive/ambiguous VAT matches; concurrent/repeated commit; preservation of original draft identity, lines, stock and financial records; same mounted editor and unchanged BackOffice/staff paths.

Require full PR CI, exact main CI and the existing guarded deployment with exact healthy revision. Local or CI checks are not LAB PASS. Perform only a separately identified nonfinancial initial supplier/draft action in the LAB after a fresh before baseline and retain an unaffected control. Do not replay accepted real-store invoices or payments for evidence.

After central activation, publish the actual scoped result, remaining limits and a short Greek operator/owner PDF. No secret, customer identifier or real invoice content belongs in this public checkpoint.

Next action: merge this documentation claim before source edits, then implement the bounded permission and initial-assignment flow in the isolated branch.

## 7 December 2026 — before-source extension: one reviewed provenance binding

The first full [PR CI 12131](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47770491302) on [PR #4574](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4574), head `3e4a619dd48e5f1b3dc2c9f2e63f56504500212b`, executed the new native supplier SQL/HTTP cases and the cross-store same-AFM concurrency case successfully. The complete run was not green: eleven company compatibility/package cases correctly refused the changed purchase-orders provenance, alongside four existing fixture mismatches being corrected separately. No merge or release is claimed.

Additional scope is **only** `sourceHashes["server/src/routes/purchase-orders.js"]` in `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json`. This documentation extension must pass its applicable CI and merge before that metadata entry is edited.

Reviewed current binding:

- Existing base route SHA-256: `03b6eb82b9e16da26d6ff24c996e03130817fcb0871d0ca079d10a4de739c106`.
- Reviewed feature route SHA-256: `e9734b52d1d55edb2e2af69e34c97be088dc7debb6ba885a7fa653923b360663`.
- The existing `ensurePurchaseOrderSchema` span through the `requireAccess` boundary is byte-identical; SHA-256 `9e5cc5cb9484f598e8ef9c733a14a1fb66b5e8cfb869229d8506f620f1fb38be`.

The route diff adds one reviewed service import and the two bounded GET/POST handlers. It changes no DDL, catalogue, default, lifecycle guard or existing correction handler. The new service uses existing tables and columns. A read-only audit of all 66 packet bindings found this route as the sole mismatch; all other 65 bindings match.

Independent verification used the actual Node20 compatibility verifier with an in-memory packet clone only. Replacing this single digest verified BASE, CAPTURE and CURRENT_CAPTURE while preserving the complete variants object and both inactive flags. Tampering with the digest or enabling either flag remained rejected. No metadata file was changed by that check.

Preserve packet identity, all BASE/CAPTURE/CURRENT plan and review hashes, inactive flags, ownership classifications, rollback requirements and the other 65 bindings. Preserve the JavaScript/Python source lists, existing Docker copy, guard logic, current-columns/default catalogues and worker behavior. The route is already in both source lists and the Docker package; no dependency-list extension is required. This is the selected schema/provenance binding, not a generic JavaScript import closure. No schema mutation, backup execution, restore, activation or takeover of retained No5/No7/lifecycle ownership is authorized.

Precedents and constraints: [company compatibility preparation](../../docs/roadmap/BACKOFFICE_COMPANY_COMPATIBILITY_PREPARATION.md), the [same purchase-orders provenance extension](2026-11-20-no2-printed-discounts-claim.md) and its cited [earlier No5 binding review](2026-11-18-no5-main-purchase-order-binding.md). The recent same-entry update is commit `9dffc656917b56692ea63f3e7c30b919c6714a0b`.

After this extension is green and merged, apply the exact one-entry refresh and rerun the existing compatibility/profile/package/installation-proof checks. The new exact source head still requires full PR CI, actual recovery-image and native PostgreSQL proofs, exact main CI and the existing guarded deployment. If review requires another binding or policy change, record that distinct scope before editing it. The original supplier feature, normal POS LAB acceptance and user guide remain under the existing owner and their stated gates.
