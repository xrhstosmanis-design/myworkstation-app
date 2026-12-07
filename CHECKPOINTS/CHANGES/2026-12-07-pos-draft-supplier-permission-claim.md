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
