## 19/12/2026 — Δράκου: override ΦΠΑ καταστήματος υπερισχύει της διόρθωσης στο BackOffice · FIX / AWAITING CI

Το MYBLU διορθώθηκε στο είδος (24%), αλλά το POS θα κρατούσε το override ΞΥΣΤΟ 0%. Η αντικατάσταση δεν γράφει πλέον override. Ένα one-shot startup script καθαρίζει τα 6.835 πλεονάζοντα overrides της Δράκου. [Καταγραφή](CHANGES/2026-12-19-catalog-replace-store-vat-override.md)

## 18/12/2026 — Epsilon σελίδα προβολής · αυτόματο πρόχειρο από XML myDATA · CODE / LOCAL PASS / AWAITING CI

Branch `claude/nifty-bardeen-35nyzq`. Τα links Epsilon που ανακατευθύνουν σε σελίδα προβολής (`/DocViewer`) καταγράφονται με σαφές μήνυμα αντί για «αποτυχία σύνδεσης» και, με ενεργό προμηθευτή ίδιου ΑΦΜ, δημιουργούν αυτόματα το υπάρχον πρόχειρο από XML. Χωρίς αποθήκη/οριστικοποίηση. Hosted LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-18-mydata-epsilon-viewer-xml-draft.md).

## 18/12/2026 — CLAUDE-MWS-01 · Βήμα 1 σύνδεσης Claude · PR CI PASS / AWAITING MAIN DEPLOY / LAB NOT TESTED

Νέο module `claude-workstation` (default OFF): OAuth με δυναμική εγγραφή για το Claude, σύνδεση Ιδιοκτήτη, Προσωπικού (συνέταιρος, υπεύθυνος) ή Super Admin με 2FA (μέσω της καταγεγραμμένης πρόσβασης υποστήριξης) και 3 εργαλεία ανάγνωσης μέσω των native διαδρομών με το token του χρήστη, άρα με τα ίδια δικαιώματα όπως στην οθόνη. Ο ChatGPT connector δεν αλλάζει. [Checkpoint](CHANGES/2026-12-18-claude-workstation-connector-step1.md)

## 18/12/2026 — Deploy blocked: PlatformStoreCatalogReplaceAudit · FIX / CI PASS

Το deploy του `f6d6ab6` απέτυχε στον έλεγχο σχέσεων lifecycle, επειδή υπήρχε ο νέος πίνακας audit της αντικατάστασης καταλόγου. Το live παρέμεινε στο `354c169`. Ο `store-lifecycle-executor.js` είναι hash-bound και δεν αλλάζει. Ο κενός πίνακας γίνεται drop στην εκκίνηση, και το audit της αντικατάστασης γράφεται πλέον στο εσωτερικό `PlatformStoreCatalogTransferAudit`. [Καταγραφή](CHANGES/2026-12-18-catalog-replace-audit-relation.md)

## 18/12/2026 — CLAUDE-MWS-01 · Σύνδεση MyWorkStation με το Claude του πελάτη · ΑΝΑΛΗΨΗ / NOT TESTED

Owner σελίδα Claude. Νέο ξεχωριστό module (MCP): ο ιδιοκτήτης, ο συνεργάτης και ο υπεύθυνος, ο καθένας με τα δικά του native δικαιώματα, ζητούν από το Claude αναλύσεις, ελέγχους, μηνιαία αποτελέσματα και email, καθώς και πρόχειρα (τιμολόγιο από φωτογραφία, πληρωμή μέσα στο πρόγραμμα) με επιβεβαίωση. Ο ChatGPT connector δεν αλλάζει. [Checkpoint](CHANGES/2026-12-18-claude-workstation-claim.md)

## 18/12/2026 — Δράκου ← Διαδόχου · τμήματα 62/63 και επιλογές ανά είδος · LOCAL PG PASS / AWAITING CI

Η πραγματική προεπισκόπηση μπλόκαρε σωστά 13 είδη: η Δράκου δεν έχει τμήματα 62 και 63, και 5 είδη της Διαδόχου είναι λάθος ταξινομημένα. Προστέθηκε προαιρετική δημιουργία των τμημάτων που λείπουν, με τον ίδιο κωδικό, τμήμα ταμειακής και ΦΠΑ, και ρητή επιλογή τμήματος ή παράλειψης ανά είδος. Καμία εκτέλεση. [Καταγραφή](CHANGES/2026-12-18-catalog-replace-missing-departments.md)

## 18/12/2026 — Νο 1 · Νυχτερινό backup 03:00 Αθήνας · ΑΝΑΜΟΝΗ CI

Το πλήρες backup περνά από 8 φορές την ημέρα σε μία, στο slot 01:00 UTC (03:00 Αθήνας χειμώνα / 04:00 καλοκαίρι), κατά εντολή ιδιοκτήτη. Ένδειξη καθυστέρησης στις 26 ώρες. Το cron παραμένει σε αναστολή μέχρι merge και επανενεργοποίηση από τον ιδιοκτήτη. Επαναφορά NOT TESTED. [Checkpoint](CHANGES/2026-12-18-backup-nightly-0300.md).

## 18/12/2026 — Δράκου ← Διαδόχου · αντικατάσταση καταλόγου · CODE / LOCAL PG PASS / AWAITING CI

Owner σελίδα Claude, branch `feat/store-catalog-replace-drakou-20261218`, tracker `STORE-CATALOG-REPLACE-01`. Νέα λειτουργία Super Admin «Αντικατάσταση καταλόγου»: οριστική διαγραφή ειδών εταιρείας προορισμού (αρχειοθέτηση όσων κρατά FK), αντιγραφή ενεργών ειδών πηγής, τμήματα ΦΠΑ προορισμού με κωδικό Kiosk (όχι μόνο ποσοστό), τιμές Δράκου ανά barcode, απόθεμα 0, audit snapshot. Τοπική PostgreSQL 16 PASS. CI εκκρεμεί. Πραγματική εκτέλεση NOT TESTED. [Καταγραφή](CHANGES/2026-12-18-store-catalog-replace-drakou.md)

## 17/12/2026 — Λήψη πρωτοτύπων myDATA με προειδοποίηση ταυτοποίησης

PR για κεντρική αλλαγή: το χειροκίνητο «Λήψη πρωτοτύπου» κρατά το PDF ακόμη και όταν το MARK/ΑΦΜ/αριθμός δεν επιβεβαιώνεται. Το παραστατικό παραμένει πρόχειρο και απαιτεί ανθρώπινο έλεγχο· δεν ενημερώνεται αυτόματα η αποθήκη. Λυκόβρυση/Μούχαλης. Hosted LAB NOT TESTED. Παραγωγική εγκατάσταση εκκρεμεί.

## 17/12/2026 — Αποθηκευμένες αντιστοιχίσεις ΚΒ → ΤΜΧ

Owner κεντρική σελίδα MyWorkStation. PR #4757, branch `fix/saved-invoice-mapping-package-units-20261217`. Εφαρμογή επιβεβαιωμένων τεμαχίων συσκευασίας σε πρόχειρα PACKAGE, ακόμη και σε ήδη συνδεδεμένο προϊόν. Προεπισκόπηση μετατροπής, χωρίς μεταβολή ποσού παραστατικού. Checkpoint `CHANGES/2026-12-17-saved-invoice-mapping-units.md`. CI επανάληψη εκκρεμεί, υπάρχον LAB NOT TESTED.

## 15/12/2026 — Netlink independent ftext preparation LAB · partial PASS

Actual ftext service on synthetic isolated native PostgreSQL: missing/denied proof 0 requests/0 dispatch; accepted proof exactly 1 prepared, 0 dispatched; existing replay same ID despite later denial, changed hash blocked. Combined native suite 2 PASS/0 FAIL/0 SKIP; log SHA256 727fc617803345e5eda8a66687c1d687e4b0d21f620392bfcfd454edce674a4d. Hosted full POS/RBS/ftext terminal acceptance NOT TESTED; no production action. [Checkpoint](CHANGES/2026-12-15-netlink-prepayment-proof-source.md).

## 15/12/2026 — Netlink independent technical LAB · /root retained · partial PASS / hosted terminal NOT TESTED

Owner confirmed provider reported no available balance and approved central only after LAB. Independent local synthetic PostgreSQL 16.16 + loopback Express actual HTTP on e7505c97 (same source as 6bdb787b plus history merge), explicit zero day, zero week, both zero: each before/after 0 sales / 0 payments / 0 native requests / 0 cash acknowledgements and 0 mock provider executions; direct cash ack rejected. Entire native mixed/recovery/fiscal/once-only test PASS 1/0/0. Log SHA256 7c8122256a4083e60e64633fabe71bc790da6d2f395e22c8398c35563ee5cff8. 10/12 provider email identifies day/week as balances available for transactions; separate funding possibility unverified. Hosted POS/terminal RBS/ftext measured acceptance and strict rollout remain NOT TESTED; no live payment or production install. [Checkpoint](CHANGES/2026-12-15-netlink-prepayment-proof-source.md).

## 15/12/2026 — CHATGPT-MWS-REAL-01 · Owner/Partner payment recording amendment / ASSIGNED /root

Retained owner feat/chatgpt-payment-recording-20261215, based d0768cef. Scope: record already made supplier payments and link native invoices after exact preview/confirmation; no external bank execution. Existing read grants remain read-only. Native Partner profile plus actual per-store payments.supplier/native operation permissions required; no Owner impersonation or bypass of review gates. Persistent idempotency/reconciliation, original authority/store/lifecycle/module guards and isolated LAB before/after required. No runtime/config/schema/key/business write or commercial activation in this claim. Full module OPEN. See CHECKPOINTS/CHANGES/2026-12-15-chatgpt-payment-recording-claim.md. Earlier accepted reads/files and all peer owners retained.

## 15/12/2026 — POS-SHIFT-HISTORY-SEARCH-01 · ASSIGNED /root · NOT TESTED

Owner /root, source `fix/pos-shift-history-search-20261215`. Independent bounded continuation of the shared POS read-list experience: owner reports the older 16.50 EUR sale cannot be reached after the 50.50 EUR cancellation. Source diagnosis: `/sales/recent` hard LIMIT 50, no older-page/search controls in either shift timeline or return flow. Add bounded server-side retrieval by page/search and chronological ordering, scrollable responsive controls within current selected store and original OPEN shift. Preserve previous POS-SHIFT-LOAD-01, No33/35, existing fiscal/internal return, permissions/terminal and duplicate gates, ledger totals and EFTPOS history; do not change connectors, payment/refund/fiscal actions or shifts. Real incident availability NOT TESTED. Before source, this documentation claim must merge. Required isolated synthetic coverage >50 rows, amount/time/receipt search, chronological order, same company/store/terminal/shift, role and stale requests, mobile/desktop scrolling; no real financial mutation. Checkpoint `CHECKPOINTS/CHANGES/2026-12-15-pos-shift-history-search.md`.

## 15/12/2026 — Netlink scoped prepayment proof slice 2 · /root retained · AWAITING CI/LAB

Draft #4746; server records sealed exact checkout/tenant/actor/card-set checks and supersedes prior success with denials; staged new payment guard (flag off until verified), preserves acknowledged cash and existing RBS/ftext continuation. 39 local synthetic focused PASS/0FAIL/0SKIP; native and hosted LAB NOT TESTED. No production action, no Netlink execution. [Source checkpoint](CHANGES/2026-12-15-netlink-prepayment-proof-source.md). Open: exact full CI, measured mock-provider LAB, coordinated activation, real incident reconciliation.

## 15/12/2026 — Netlink projection and controlled diagnostics slice 1 · /root retained · AWAITING CI/LAB

Claim #4745 green/merged before source. Source branch `feat/netlink-limits-visible-20261215`; selected-store read-only balance projection, guarded POS refresh and fixed safe persistent rejection messages; existing HTTP code, UNKNOWN, paid reconciliation/no-repeat/fiscal gates unchanged. 38 local focused PASS/0FAIL/0SKIP (Node24), native test additions and full CI/client/hosted LAB pending. Server checkout-bound prepayment proof/enforcement slice remains OPEN. [Source checkpoint](CHANGES/2026-12-15-netlink-limits-projection-diagnostics-source.md). No production transaction or installation.

## 15/12/2026 — Netlink prepayment limits and safe rejection diagnostics · /root retained · NOT TESTED

Continuation of #4640/#4641/#4646/#4480 on `fix/netlink-prepayment-diagnostics-20261215`; owner requested central correction. Read-only evidence: paid provider HTTP 400 UNKNOWN and reviewed nonexecution, exact cause/available balance not verified. Claim: [Netlink prepayment diagnostics](CHANGES/2026-12-15-netlink-prepayment-diagnostics-claim.md). Selected-station read-only balances, scoped server-side prepayment enforcement, safe diagnostic categories; preserve reviewed recovery/once-only dispatch and all fiscal/payment gates. No production mutation. Next before-source claim green/main, then isolated source/CI/LAB.

## 16/12/2026 · Νο 7 · /root · ASSIGNED · fix/pos-append-cash-photos-20261216

Συμπληρωματικές φωτογραφίες χειρογράφων, αναλυτικής Netlink και EFTPOS στην ίδια ημέρα POS. Διατήρηση πρωτοτύπων και αποφυγή διπλής ανάγνωσης. Χωριστή παρουσίαση Netlink στην αναφορά. LAB NOT TESTED.

## 15/12/2026 — CHATGPT-MWS-REAL-01 · resource-scope correction RELEASED / full module OPEN · ASSIGNED /root

#4731 merged536ff63b; source/main full CI SUCCESS5/5, combined8019serverPASS/0FAIL/5optionalSKIP plus13HTTP E2E PASS. Guarded release49529538805 / Renderdep-dcgi8tavcj2c73dic5gg LIVE11:30:41UTC. Exact-health/anonymous synthetic authorization-entry200, read-only metadata and anonymous MCP401 verified. No credential/grant/financial action in these protocol checks; no new authenticated refresh/customer/commercial PASS is inferred. Private acceptance records remain outside public Git. Prior scoped Owner/report/native export evidence retained. Operator guide MyWorkStation_ChatGPT_Odigies_2026-12-15.pdf updated. Read-only applies only to this connector; independent native administration is unaffected. Full residual remains OPEN, including client refresh/customer-owned ChatGPT/native reader roles/entitlement. Checkpoint: CHECKPOINTS/CHANGES/2026-12-15-chatgpt-read-scope-release.md.

## 15/12/2026 — FTEXT-INTERNAL-RETURN · source / AWAITING CI AND LAB

Claim #4741. Central internal return for eligible Ftext POS receipts, matching the original terminal and open shift. Source branch `feat/ftext-internal-return`. See `CHECKPOINTS/CHANGES/2026-12-15-ftext-internal-return.md`.

## 15/12/2026 — CHATGPT-MWS-REAL-01 · resource-scope correction implemented / AWAITING full CI+hosted acceptance · ASSIGNED /root

Candidate feat/chatgpt-resource-scope-20261215 uses only mws:read for authorization, token scopes, protected metadata and challenges; refresh_token remains supported after explicit renewable consent and original native expiry. Synthetic Node20/PG16 suite21PASS/0FAIL/0SKIP, including real HTTP form + official SDK exchange/refresh/revoke and rejection of prototype-token upgrade. Broad connector92PASS/0FAIL/2nativeSKIP. No schema/key/role/business-data/start/backup change. Claim #4729 merged before source edits. Full module OPEN; hosted acceptance pending. Checkpoint: CHECKPOINTS/CHANGES/2026-12-15-chatgpt-resource-scope-correction.md. Private acceptance records remain outside Git.

## 15/12/2026 — CHATGPT-MWS-REAL-01 · resource-scope interoperability / ASSIGNED /root

Technical source-review follow-up on feat/chatgpt-resource-scope-20261215. Keep mws:read as the sole protected-resource permission; retain refresh_token grant support, explicit renewable consent, native session expiry and all existing security boundaries. Add synthetic regression coverage for the read-only predefined client. No schema/key/native permission or business-data change. Full client acceptance remains OPEN; no new PASS claimed. Checkpoint: CHECKPOINTS/CHANGES/2026-12-15-chatgpt-resource-scope-review.md. Private acceptance records remain outside this public repository.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · READ-ONLY runtime ACTIVATED / fresh client renewal acceptance OPEN · ASSIGNED /root

Approved four auth tables and dedicated key installed; auth relations isolated in mws_chatgpt_auth, native public catalogue unchanged. Corrective #4720 source739db04d merged8d9aeb629ae128c894fb668b0f9d5dada4d4ad67. SourceCI49380644339 and exact-mainCI49385173602 SUCCESS5/5, each8014serverPASS/0FAIL/5optionalSKIP +13HTTP E2E PASS. Guarded release49389019620 SUCCESS; Renderdep-dcg5c3avcj2c73d10m70 LIVE20:50:17Z. Public health200/exact8d9, discovery refresh_token + offline_access, protected scopes exactly mws:read/offline_access; anonymous MCP401 with renewable challenge. Key reused, no new infrastructure or financial writes. Earlier failed activation is superseded; no further7147 retry. Native Owner/report/files PASS reused, no new real report read. Current fresh hosted consent/refresh/restart and customer-owned ChatGPT acceptance remain NOT TESTED; full commercial module OPEN /root. Guide updated with bounded renewal and pending first reconnection. Checkpoint: CHECKPOINTS/CHANGES/2026-12-14-chatgpt-readonly-runtime-activated.md. Single next action: normal Reconnect and fresh native read-only consent, then grouped authenticated acceptance; no repeated financial transaction.

## 15/12/2026 · Νο 7 · /root · fix/cash-pos-scoped-model-20261215

Προαιρετική επιλογή μοντέλου μόνο για φωτογραφίες χειρογράφων POS συγκεκριμένων καταστημάτων. Προέλεγχος εισόδου και κόστους πριν από την καταχώριση πρόθεσης. Καμία αλλαγή σε τιμές, διαθέσιμα ή παλιές δεσμεύσεις. Η ενεργοποίηση είναι χωριστή από την εγκατάσταση. LAB NOT TESTED.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · auth schema isolation implemented / AWAITING full CI+hosted activation · ASSIGNED /root

Corrective branch feat/chatgpt-auth-schema-isolation-20261214 after main claim #4719. Explicit mws_chatgpt_auth SQL preserves native public catalogue and runtime start command. Native PG16 OAuth+runtime+actual startup regression20PASS/0FAIL/0SKIP (synthetic optional PriceChecker-absent profile); broad92PASS/0FAIL/2nativeSKIP; fresh PG17 actual dump/revoke/restore PASS against new schema. Dedicated production tables/key exist, flag saved OFF, previous live7147 healthy200. Full module OPEN; hosted durable NOT TESTED. Checkpoint: CHECKPOINTS/CHANGES/2026-12-14-chatgpt-auth-schema-isolation.md.

## 16/12/2026 · Νο 7 · /root · ASSIGNED · feat/cash-daily-owner-brief-20261216

Ημερήσιο email με σύνολα, πίνακα βαρδιών και συγκεκριμένες παρατηρήσεις σύμφωνα με το υπόδειγμα του ιδιοκτήτη. Μόνο παρουσίαση, χωρίς μεταβολή ποσών, οριστικοποίηση, μεταφορά διαφοράς ή αλλαγή παραληπτών. LAB NOT TESTED.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · installation APPROVED / activation FAILED / corrective isolation · ASSIGNED /root

User explicitly approved four auth tables and dedicated key in production, read-only activation only after checks. Source7147 CI49362691517 SUCCESS; guarded deploy dep-dcg3s2utlv9c73cnvn10 LIVE. Four empty auth tables installed, dedicated key saved privately. Config redeploy dep-dcg4g40n74is73b6u9l0 FAILED: native startup rejected public.ChatgptOAuthActor as unreviewed. Old instance retained. Corrective mitigation: durable flag saved false without deploy; four empty auth tables moved transactionally to mws_chatgpt_auth, zero cross-schema FKs, native tables unchanged. ASSIGNED /root remains; corrective source branch feat/chatgpt-auth-schema-isolation-20261214 will qualify only connector SQL and test actual native startup catalogue compatibility; do not relax native guards. Full module OPEN / hosted durable NOT TESTED. Checkpoint: CHECKPOINTS/CHANGES/2026-12-14-chatgpt-activation-startup-failure.md.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · source #4713 CI5/5 + MERGED / installation APPROVAL PENDING · ASSIGNED /root

Source cd4b397a merged main7147ef496c808f42c18a8e3a65da4f0465310099, preserving peers #4710/#4712/#4716. Exact source CI49353675581 attempt2 SUCCESS5/5: server8011PASS/0FAIL/5optionalSKIP, HTTP E2E13PASS/0FAIL/0SKIP/client build PASS. Prior2Chrome timeouts passed unchanged rerun; no waiver/source/UI change. Main CI49362691517 pending; normal guarded release/exact health and hosted acceptance still required. Four auth relations verified absent by read-only catalog query; key/flag absent by names-only audit; no schema/key/config/permission/charge or backup/business changes. A single explicit production auth-schema/key approval question is pending; do not treat silence as approval. Native12h bound and ALL-role read-only retained; original Owner/native file PASS #4707 reused. Full module OPEN. /root retained; next exact-main CI + specific installation authorization. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-durable-source-green-install-pending.md.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · restart-safe candidate + existing restore-control binding / AWAITING CI+installation · ASSIGNED /root

Branch feat/chatgpt-readonly-module-finish-20261214 / source #4713 DRAFT; claim #4711/main1358555b. Reuse actual Owner/native file PASS #4707. Read-only ALL connector roles; previous write expansion CANCELLED. Persist consent/codes/grants across restart; preserve Owner form/company/token-version/actor isolation and original5min/60s/native-JWT bounds. Persisted state also binds the exact OAuth redirect URI. Explicit default-OFF durable runtime requires dedicated key plus validated existing external restore control; no schema provisioning/fallback. Opportunistic bounded cleanup once/minute on begin only. Node20 broader92PASS/0FAIL/1nativeSKIP; native PG16 delegation17PASS/0FAIL/0SKIP; actual fresh PG17 dump/revoke/restore proves rotated external epoch rejects old access+refresh and fresh consent works. Existing controlledRestore synthetic boundary tested; no backup source changes or production restore. AWAITING exact updated-head full CI and normal source/main/release gates. Four-table SQL UNINSTALLED; no key/env/charge/permission/native-business changes. Full commercial module OPEN; customer plan unknown does not block source work. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-readonly-module-finish-implementation.md. /root retained; next exact-head CI then reviewed installation.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · commercial READ-ONLY module completion / scope amendment · ASSIGNED /root

User explicitly clarified that the prior connection was a trial in this personal ChatGPT, while the actual customer will use their OWN ChatGPT and native MyWorkStation account. Final connector scope is READ-ONLY FOR EVERY ROLE, including Super Admin: reports/checks/native Excel/PDF, no business linking/merge/approval/delete/payment/stock/fiscal or native upload writes. The earlier proposed Super Admin write expansion is CANCELLED by the user's latest direction; normal administrative work in other authorized Work pages is separate. Commercial target remains300EUR one-off without a module monthly fee; do not activate charges or promise plan availability before actual customer acceptance. Customer ChatGPT subscription currently unknown; the final separate-account test remains blocked on that information/access, not an excuse to stop independent source work.

/root retains the existing full read-only integration scope on feat/chatgpt-readonly-module-finish-20261214 based on main914053c3bb7e448142b4911561ee903310dc128b. Reuse scoped actual Owner login/selected-store sales/native PDF/XLSX PASS #4707 and prior actual Super Admin reads; do not repeat financial transactions for paperwork. Subsequent actual Owner December invoice metadata read succeeded after normal reauthentication, without writes; raw draft/approved rows are not proof of distinct invoices or missing native links. Real values/files/account identities remain private outside Git. Actual pending consent failures were separately observed after5min request expiry and service restart; Renderdep-dcg1fqlbedkc73e5s4eg LIVE914053c3 at16:25UTC invalidated RAM-only pending requests. No foreign/shared native session was inspected following an automatic safety-review refusal; use only the specifically authorized account/form.

Inactive durable draft #4697/cdb5283c6dbf00015bb6e6716082cdc7453f17af fullCI49286458830 SUCCESS remains uninstalled. It must preserve the newer actual Owner form/additional actor/actor-specific disconnect #4700 when integrated. Current candidate refresh/grants persist encrypted but pending/code still depend on process RAM; original native JWT12h caps delegation and must not be weakened or replaced with a fabricated Owner JWT. Next bounded source batch: reconcile this reviewed candidate with current main, make authorization flow/revocation/lifecycle resilient, preserve exact native company/role/session/module/store authority and explicit offline_access consent, then native isolated restart/replay/expiry tests and full source/main CI. Runtime/schema/key/config activation follows concrete reviewed source and isolated evidence; no HTTP/startup DDL, production schema install, backup/restore or secret retrieval here.

Remaining full-module work: reviewed durable native-session policy/storage/restore/key/cleanup; customer-specific setup and authorization; native permitted reader roles without impersonation; module entitlement/one-off commercial terms without provider calls; canonical invoice grouping and other agreed report coverage; one final separate customer ChatGPT acceptance and updated operator guide. Managers/partners are NOT silently admitted by an OWNER role shortcut. All old unrelated owners/PASS/tenant/fiscal/backup controls retained. Full module OPEN. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-readonly-module-finish-claim.md.

**14/12/2026 latest candidate/CI receipt — /root retained:** source #4713/cd4b397a6c5b1d151fa1ecfaeadf5b7e660bdba6 now implements persisted consent/codes/refresh, strict client+redirect+resource binding, default-OFF runtime, existing restore-control epoch and bounded cleanup. Original native12h bound/read-only ALL roles retained. Broader92PASS/0FAIL/1nativeSKIP; native17PASS and combined native+runtime19PASS; actual isolated PG17 dump/revoke/restore/epoch proof PASS, not hosted/production. Full CI49353675581 attempt1 FAIL:8009PASS/2Chrome CDP timeouts/5optionalSKIP; new connector cases passed, downstream client/E2E skipped. Failed job rerun only; attempt2 build151894820284 IN PROGRESS, exact source unchanged. Candidate DRAFT/unmerged, no schema/key/flag/permission/charge or backup changes. Full module OPEN. Next exact-head rerun result before any merge/install. Authoritative details CHECKPOINTS/CHANGES/2026-12-14-chatgpt-durable-ci-install-handoff.md.

## 14/12/2026 · Νο 7 · /root · fix/platform-cash-paper-confirmed-zero-20261214

Επίλυση μεμονωμένης δέσμευσης χειρογράφου POS με σφάλμα 404 από Platform Super Admin μόνο μετά από επιβεβαίωση μηδενικού κόστους παρόχου. Άμεση σύνδεση με την αρχική φωτογραφία. Καμία αλλαγή σε τιμές, πιστώσεις ή αυτόματες αναγνώσεις. LAB NOT TESTED.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · SCOPED LIVE PASS: actual Owner read + native Excel/PDF · full module OPEN /root

Supersedes earlier pending Owner/file acceptance notes ONLY for this bounded flow. On exact hosted5445d9332afedda5a5b0800c7e6f1ad627757c2f, the user's selected actual native Owner authenticated through the new isolated first-party email/password form via secure browserAuth. Original native company selection chose the existing active target company; OAuth context positively showed OWNER with existing rights. User explicitly approved this different account's real-data read/Excel/PDF for15min at action time before Allow. ChatGPT returned MyWorkStation is connected; real MCP status independently returned synthetic:false/actorRole:OWNER/readOnly:true. The original account link was retained; the new link was explicitly selected for every MCP call. No shared native browser storage/logout, manufactured identity or role/grant/module/license change.

Actual authorized store discovery and one complete selected-store November2026 canonical sales report succeeded under OWNER_SELECTED_STORE, complete:true/truncated:false/reversalAware:true. Native PDF and XLSX were exported from that SAME report more than71seconds after its return, exercising the prior60s-read-signal regression. Both original native download URLs returnedHTTP200: PDF17303bytes/two pages; XLSX21042bytes/two sheets. Local PDF text and both rendered pages, XLSX numeric cells, source/date/store scope and sales/net/VAT values agreed with canonical evidence. Real report values, names/account IDs, opaque report/download capabilities, browser/native bearer and the financial files stay private outside Git. Both files saved for the user; no manual financial-report reconstruction or SQL substitute.

SCOPED LIVE PASS only for actual Owner isolated login/company selection/explicit consent, this directory and selected-store monthly sales, and original native PDF/XLSX creation/download beyond60s. Prior actual Super Admin read scope preserved. Other Owner report types/companies, partner access, cross-company aggregate, uploads/actions/payments/bank import, profit source and durable/restart policy remain NOT TESTED/OPEN. Current delegation remains15min/RAM-only; inactive durable #4697 does not override original12h native JWT policy. No real financial/stock/fiscal operation, production schema/migration/seed/backup/restore or paid-provider call.

Source #4700/fullCI49286007663 and main5445d933/fullCI49289185720 all-five SUCCESS, each7990server PASS/0FAIL/5optionalSKIP and13HTTP E2E PASS/0FAIL/0SKIP; normal guarded release49292191130 SUCCESS/Renderdep-dcfuhhg473hc73dueku0 LIVE. Independent health still200/ok/exact5445d933 during this real trial. Owner /root retained on docs/chatgpt-owner-read-file-pass-20261214; full module/commercial availability NOT closed. Manual docs/manual/chatgpt-workstation/PASS.md and operator guide MyWorkStation_ChatGPT_Odigies_2026-12-14.pdf updated to actual observed Owner/file flow. Next remaining action: independent durable native delegation/session policy and remaining full-module requirements; do not repeat already-accepted financial reads or business transactions solely for paperwork. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-owner-read-file-pass.md.

## 14/12/2026 17:38 · Νο 7 · /root · fix/cash-pos-retry-reviewed-404-20261214

Χειροκίνητη επανάληψη για αποτυχία 404 φωτογραφίας ταμείου POS. Κατάσταση παραγωγής: δύο εκκρεμείς δεσμεύσεις REVIEW. Η προηγούμενη καταχώριση και η προστασία από αυτόματη επανάληψη παραμένουν. Χωρίς αλλαγή οικονομικών δεδομένων ή ρυθμίσεων παραγωγής. LAB NOT TESTED.

[Έλεγχος επανάληψης](CHANGES/2026-12-14-cash-pos-reviewed-retry.md)

## 14/12/2026 — CHATGPT-MWS-REAL-01 · Owner entry INSTALLED / actual Owner authentication PENDING · ASSIGNED /root

Exact source #4700 head5c109a9c4b1e81f018123af92c143d0dd0c537e1/fullCI49286007663 and main5445d9332afedda5a5b0800c7e6f1ad627757c2f/fullCI49289185720 all-five SUCCESS, each7990server PASS/0FAIL/5optionalSKIP and13HTTP E2E PASS/0FAIL/0SKIP. Normal guarded release49292191130 SUCCESS, Renderdep-dcfuhhg473hc73dueku0 LIVE finished2026-12-14T13:08:07Z. Independent public health returned200/oktrue/exact5445d933. Explicit additional actor setting saved without manual deployment before this release; primary retained. No native role/grant/module/license change or other Owner browser logout. Documentation #4703 merged75f582dd with shared records/guide/central PDFs; documentation-only follow-on release did not trigger a second service deployment.

This confirms installed source/transport only. Actual selected Owner login/company choice, new financial-read consent, actual Owner reports and post60s native PDF/XLSX downloads remain NOT TESTED. Existing15min RAM-only prototype remains; durable #4697 latestcdb5283c6dbf00015bb6e6716082cdc7453f17af fullCI49286458830 SUCCESS but DRAFT/inactive and original native12h JWT policy remains unchanged. Full module OPEN, /root retained on docs/chatgpt-owner-live-handoff-20261214. Next single action: existing private app Connect another account, secure first-party Owner form, choose the authorized active target company, check original Owner identity, then obtain action-time real-data read consent and test the requested selected-store report/files. Do not reuse another browser Owner, bypass native rights, fake a JWT, use financial SQL or label source CI as Owner acceptance. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-owner-entry-live-handoff.md.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · real Super Admin reads recorded / Owner source merged / full module OPEN · ASSIGNED /root

Supersedes historical pending-source/consent notes for this scope only. Actual personal MyWorkStation app real Super Admin read-only observations are recorded in docs/manual/chatgpt-workstation/PASS.md: selected authorized stores, cash review, applied-offer sales, total monthly sales and cash transfers on hosted20a1303671f7b5b5b9923178bba7b5cdebe7e373. Original handwritten attachment inspection used native BackOffice separately, not an MCP image reader. No financial values/credentials/file capabilities are recorded in Git. Native PDF/XLSX creation was observed but actual hosted downloads failed; no file-delivery PASS.

Export correction #4696/source88623a126cf1546a98618e97d101a5f16967ca4e mergedf779112ed4ada60e7daa0f19bea9e8e47bdd501a. Full sourceCI49276056234 and mainCI49278935861 all-five SUCCESS,7980server PASS/0FAIL/5optionalSKIP and13HTTP E2E PASS/0FAIL/0SKIP. Normal guarded release49282444410 SUCCESS; Renderdep-dcfto2mgekts73ec5ka0 LIVE and public health200/exactf779112. Native cached60s read signal no longer bounds later report verification in causal native/SDK/HTTP regressions; real post60s PDF/XLSX download remains OPEN after required reauthentication.

Explicit additional Owner source #4700/head5c109a9c4b1e81f018123af92c143d0dd0c537e1 fullCI49286007663 all-five SUCCESS,7990server PASS/0FAIL/5optionalSKIP,13HTTP E2E PASS/0FAIL/0SKIP. Merged5445d9332afedda5a5b0800c7e6f1ad627757c2f atop peer ticket29f90a8cb9342d552b5f3ab9799e9cdedecd7236. Strict opt-in actor allowlist, actor-specific disconnect and first-party isolated Owner login/company selection preserve native authority and other active browser sessions. Actual selected account role/grants/module/license metadata verified without changes; additional-actor setting saved replace:false,deploy:false, primary retained. No actual identity copied to Git. Exact-mainCI49289185720 IN PROGRESS at12:50UTC; this is source/config evidence, NOT Owner LIVE PASS. Public health currently200/ok/exact29f90a8c.

Full module remains OPEN with /root: Owner/partner acceptance, post60s native file downloads, durable native-session policy/storage/restore review, uploads/payments/actions/bank import and broader native sources/profit remain unfinished. Durable #4697 is DRAFT/inactive, original12h native JWT bounds any candidate; no production auth tables installed. Existing synthetic LAB, native authentication/2FA, company/store/module/licence checks, POS/fiscal/backup/other owners preserved. No financial write, production DDL/migration/seed/backup/restore or paid-provider call. Next single action: exact-main green and normal guarded release of5445d933, then secure actual Owner login/company choice, new read-only consent and selected-store report/native-file acceptance. Owner /root retained on docs/chatgpt-owner-activation-receipt-20261214; this record is not a full PASS closure. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-owner-activation-receipt.md.

## 14/12/2026 · /root · #4649 · feat/ticket-pos-balance-4649

[POS ticket balance](CHANGES/2026-12-14-ticket-pos-balance.md) · OPEN / AWAITING LAB. Use actual completed line amounts including price overrides. No manual print counts and no change to payment or fiscal execution.

## 14/12/2026 09:33 · /root · fix/cash-paper-jumbo-startup-20261214

Εκκίνηση φωτογραφιών ταμείου με την εγκατεστημένη έκδοση Jumbo. Η 6452dd2 απέτυχε στο VERIFY και παρέμεινε ενεργή η be7db5ce. Τα τρία video_event χρησιμοποιούν την ίδια ακριβώς συνάρτηση στην παραγωγή (SHA-256 e0d34157…04cf3). Επαληθεύτηκε με σύγκριση του SQL πριν και μετά τη στοχευμένη αλλαγή POS_RETURN του LAB. Η εργασία περιορίζεται στην επαλήθευση ήδη εγκατεστημένου καταλόγου αναφορών. Καμία αλλαγή στη βάση, τα δικαιώματα, την εγγραφή συμβάντος ή τη διαδικασία επαναφοράς. LAB NOT TESTED.

[Έλεγχος εκκίνησης](CHANGES/2026-12-14-cash-paper-jumbo-startup.md)

## 14/12/2026 — CHATGPT-MWS-REAL-01 · source #4681 MERGED / guarded release and real consent PENDING · ASSIGNED /root

Owner trial continuation: user supplied the actual second Owner account; read-only native account/store metadata confirmed OWNER and an existing active target-store grant. No role, company/store grant or licence was changed; no financial SQL/credentials were read. Bounded source adds an explicit server-configured additional actor allowlist while retaining the primary Super Admin and ORIGINAL native authentication/role/session/module/store checks. Default unchanged, no wildcard/self-service role bypass. Additional IDs are private server configuration, not MCP arguments or public Git data. Local Node20 real+LAB+Platform regressions110 PASS/0 FAIL/0 SKIP. AWAITING exact full source/main CI, guarded release, opt-in config, actual Owner authentication and native report/file acceptance. Existing prototype remains15min/RAM; independent durable/partner/payments/full module remain OPEN. /root retained on feat/chatgpt-explicit-owner-allowlist-20261214. Parent export fix #4696 mergedf779112ed4ada60e7daa0f19bea9e8e47bdd501a; all-five sourceCI49276056234 and exact-mainCI49278935861 SUCCESS; normal guarded deploy49282444410 started Renderdep-dcfto2mgekts73ec5ka0 (last seen building, not live). Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-explicit-owner-allowlist.md.

Earlier export-fix stage (retained):

Current real personal MCP reads CONFIRMED in ChatGPT: actual authorized stores, selected-store cash review, original handwritten attachment viewed through native UI, applied-offer sales, full monthly sales and cash transfers. No synthetic LAB substitute. No financial values, originals, tokens or download capabilities are stored here. Native PDF/XLSX creation succeeded but live download returned503 while public health stayed200. Local regression now reproduces a concrete cause: a report retains the original native60s AbortSignal although report/file capabilities last up to5min. Bounded correction gives each later verification its own60s signal, preserving original actor/session/grant, scope, module requirements, access snapshot, revocation and expiry. Original read cancellation remains enforced. Real native-session + actual SDK/HTTP/PDF/XLSX regression fails before the change and passes after; Owner module/access/cancel tests included. AWAITING fullCI, guarded release and hosted file acceptance, not LIVE PASS. Owner/partner hosted acceptance, durable delegation, uploads/native mutations/other modules and full commercial module remain OPEN. /root retained on fix/chatgpt-export-verification-lifetime-20261214. Next complete focused Node20 checks, exact fullCI/mainCI and guarded release, then actual user-requested report download. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-export-verification-lifetime.md.

Earlier OAuth-stage evidence (retained):

Current personal real-data OAuth connection CONFIRMED: secure native Email/Password/DeviceName and2FA completed; Platform Admin dashboard and fresh consent context both identify Χρήστος Μάνης / SUPER_ADMIN_CENTRAL. User explicitly approved real read-only data in this ChatGPT conversation before Allow. Private MyWorkStation app plugin_asdk_app_6b1fbf94f77081918b4e8808915b4b91 returned to ChatGPT with MyWorkStation is connected; Plugin Management independently confirms Primary connection granted mws:read. Default app permission remains unchanged. This running turn still exposes only old synthetic LAB tools; no real financial report was called and no fake LAB data substitutes for it. Next activate this separate private MyWorkStation app in the conversation/new message, then real MCP status/stores/requested sales/ΑΛΦΑ330/native comparison/XLSX/PDF. Grant is the bounded15min RAM-only prototype, not durable commercial acceptance. Full module OPEN, /root retained. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-oauth-connected.md.

Earlier hosted-stage evidence (retained):

Current hosted transport verified2026-12-14T10:01:29Z: source #4688 merged20a1303671f7b5b5b9923178bba7b5cdebe7e373, exact sourceCI49251592422 and mainCI49254721111 ALL FIVE SUCCESS (each7978 server PASS/0FAIL/5SKIP;13 HTTP E2E PASS/0FAIL/0SKIP). Normal guarded release49259174875 SUCCESS; Render dep-dcfrpudg1s2s73bl6lq0 LIVE exact20a1303, public health200/oktrue. Real issuer/resource/S256 metadata, anonymous MCP401 with correct challenge, GET405, normal localized PKCE consent page200/CSP and unchanged oldLAB metadata/401 all verified. This is hosted transport evidence ONLY: private app form prepared, no real-data grant/report/native comparison/XLSX/PDF accepted yet. Actual source/report acceptance and full actions/uploads/bank/Owner/partner/durable/commercial scope remain OPEN, /root retained. No production SQL/schema/backup/financial/camera action. Next concrete private-app OAuth and user approval of real-financial-data read scope. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-read-hosted.md.

Earlier release-stage evidence (retained):

Current release integration #4688 MERGED20a1303671f7b5b5b9923178bba7b5cdebe7e373 after exact c908d651 fullCI49251592422 ALL FIVE JOBS SUCCESS. Security suite7983 total/7978 PASS/0 FAIL/5 SKIP; real isolated HTTP E2E13 PASS/0 FAIL/0 SKIP; native PostgreSQL compatibility fixtures now pass in mandatory CI. Merge tree0220785d5f53b2413cdcfb54760b5c213fde5d0b equals tested source. Healthy81a remains an ancestor and all six shared runtime/package files are unchanged. Exact-main fullCI49254721111 IN PROGRESS; normal guarded deployment and real-data consent still pending, NOT deployed/real-report PASS. No production SQL/schema/backup/financial/camera action. /root retained; full module OPEN. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-read-main-ci.md.

Earlier fixture-stage evidence (retained):

Latest integration CI49242526070 for exact head24cbe06e FAILED:7974 PASS/4 FAIL/5 SKIP. Four failures are native isolated cash-paper compatibility/retry fixtures retaining the old video body while the preserved live source selects the reviewed Jumbo body. Other four jobs SUCCESS. No unchanged retry or production deployment. Bounded correction is TEST FIXTURE ONLY: retain historical enrollment/readiness assertions; explicitly reject old installed guards against current source, install the exact statically reviewed current function only in the isolated native test database before measuring startup, then compare every row/function/trigger before/after verification and roll fixture setup back. Retry fixture installs current function before its lock/snapshot baseline. Runtime, manifests, guards and source-bound recovery package remain byte-identical to healthy81a. Local selected tests11 PASS/0 FAIL/5 SKIP (no isolated PG locally); mandatory fresh full CI pending. Peer81a rollout independently LIVE and public health200/oktrue confirmed. Full module and real consent/reports remain OPEN, /root retained. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-current-video-test-fixture.md.

Current combined candidate: upstream #4690 revision95a04076 fullCI49238387741 ALL FIVE SUCCESS plus AI wallet recovery contract SUCCESS, merged main4915d36. Its compatibility packet changes only the reviewed executor source hash, matching actual a9d2701c…05006; no policy/plan/schema/right field change. This integration preserves current main and peer release candidate81a044a4 as ancestors, together with previous healthy be7. The six shared runtime/package files are byte-identical to81a; its Render rollout was still update_in_progress at last observation, NOT a new healthy PASS. Current focused combination91 PASS/0 FAIL/1 SKIP (native PG unavailable locally; mandatory fullCI remains required). Fresh exact combined PR/main CI, normal guarded healthy release and explicit real-data consent still pending; #4688 retained /root, full module OPEN.

Earlier blocked-stage evidence (retained):

Current release status — BLOCKED upstream startup compatibility: #4688 remote bcd275bc fullCI49233707739 ALL FIVE SUCCESS, but source-only and deliberately DRAFT/UNMERGED. Healthy be7db5ce remains active after peer6452dd2 failed startup VERIFY on changed reviewed video guard. Read-only DB/static source proof matches three video triggers to exact be7 bodye0d34157…04cf3 versus reviewed prior2d7f0f4f…6402fb. The responsible photo page owns #4690; its fullCI49236419489 FAILED eleven company/backup source-package checks for changed executor hash. No unchanged retry/hash weakening/backup/schema/financial action or takeover of retained lifecycle work. Local36c187a combines main07664f1/be7/unchanged eb97 and83/0/0 focused tests, but LOCAL ONLY, NOT PUSHED/fullCI/deployed. Await corrected fully-green dependency, then retained owner /root updates #4688, exact fullCI/main/normal guarded release and explicit real-data consent. Actual sales/ΑΛΦΑ330/files/full module still OPEN. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-startup-blocker.md.

Historical earlier-stage receipt (superseded by current status above):

Full source CI49225024810 SUCCESS (five jobs); source116cb9fb and main2632f2a share tree0ca58a06. Local76/0/0 including existingLAB53; actual consent frontend isolated smoke PASS. Exact main CI49227364847 pending; no new adapter deployment or real-data grant yet. Dedicated Render config saved with replace:false,deploy:false, enabled only for the NEXT guarded release after source merge; current observed healthy5864075 unchanged, oldLAB settings/app untouched. New personal Pro app form prepared only, not submitted. Seven native real-read sources/ten typed tools, native Excel/PDF, no /ask/provider or financial/schema/backup operation. Read audit also found existing bank-preview ALTER Supplier and absolute-amount parsing: NOT exposed/invoked; pure safe import remains OPEN. Full mutations/payments/uploads/partner/daily-cash-safe-bridge/other modules/durable sessions/commercial scope remain OPEN, retained /root. Next guarded release, explicit real-data consent, actual Nov1–Dec14/ΑΛΦΑ330 native comparison and exports. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-read-release-status.md. This supersedes historical draft counts/status; no hosted business PASS or full delivery.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · read-only route audit correction / ASSIGNED /root

Pre-release audit found legacy cash_details GET handlers run lazy schema initialization (ensureCashControlSchema/ensureTables/ensurePosSaleSafetySchema). The NEW real-data adapter now neither advertises nor admits that source; its unused Owner transport is removed. Existing native cash routes/UI remain unchanged and no initializer was invoked during this audit. Actual sales, product/family/category/applied-offer sales, stock, cash_review, consumption and business sources remain connected under native rights (7 source definitions). Daily-cash pure read bridge remains part of full-module OPEN residual. Node20 focused + existingLAB regression76 PASS/0 FAIL/0 SKIP, including an explicit guard against the legacy route and real PDF/XLSX builders. Supersedes earlier8-reader/75-test source draft; requires fresh exact fullCI on new head. No production config/real grant/source deployment yet. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-readonly-route-audit.md. Retain /root, feat/chatgpt-real-access-20261214; full native writes/uploads/partner/other modules still OPEN.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · real-read adapter implemented / AWAITING fullCI and explicit real-data consent · ASSIGNED /root

New separate /chatgpt-workstation issuer/scope mws:read, default OFF; existing LAB unchanged. Implemented original-native-session delegation and repeated persisted actor/session/MFA checks, explicit selected/central context, native Platform/Owner access +8 source readers including actual sales totals, product/family/category/applied-offer sales, stock, cash, consumption and business records; grant-bound native XLSX/PDF downloads. No /ask/provider call, arbitrary SQL/URL executor, schema or financial mutation. Local Node20.20.2:75 PASS/0 FAIL/0 SKIP across new tests and existing LAB53, including official SDK ordinary OAuth/native-file builders and negative revocation/foreign/incomplete/owner-module cases. These are isolated fixtures, NOT hosted real-data acceptance. Overall full access remains OPEN: mutations/payments, uploads, partner rights and unsupported modules/session durability/commercial acceptance remain incomplete. Source branch feat/chatgpt-real-access-20261214; this owner retains all residual scope. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-read-adapter.md. Next: exact full source/mainCI, guarded disabled-first rollout/configuration and concrete user consent to real data, then verify actual sales2026-11-01 through2026-12-14 and ΑΛΦΑ330 from here against native reports. Do not mark the entire module delivered or replace the accepted LAB grant silently.

## 14/12/2026 — CHATGPT-MWS-REAL-01 · full business access requested / ASSIGNED /root

User explicitly rejected synthetic-only acceptance and authorized implementing full MyWorkStation functionality FROM personal ChatGPT, according to the real connected actor's rights (own Super Admin central scope; separate owner/partner rights). Retained owner /root, source branch feat/chatgpt-real-access-20261214, new adapter scope server/src/integrations/chatgpt-workstation plus dedicated tests/bootstrap; do not alter another page's assigned native business controllers. Existing CHATGPT-PRO-LAB-02 normal OAuth +3 fictional tools PASS remains protected and is not full-module acceptance. Full real business access NOT TESTED/OPEN. First concrete acceptance is actual sales from2026-11-01 through today2026-12-14 and product/family ΑΛΦΑ330 across explicitly authorized stores, with real canonical values and XLSX/PDF. Reuse native readers/export builders/access checks directly; never call metered internal /ask. Plan explicit real-data authorization separate from LAB, per-call current session/role/store/module checks, native operation catalog, read/write distinction, validated confirmation/idempotency for mutations. Sales/offers/stock/cash/suppliers/invoices/uploads/payments/actions remain individually OPEN until actually wired/tested; no generic SQL/URL executor or broad fictional PASS. No backup/schema/production financial action for development. Checkpoint CHECKPOINTS/CHANGES/2026-12-14-chatgpt-real-access-claim.md. Next: review canonical services/operation coverage, implement isolated authorized real-read path and exports, then fullCI/guarded release and explicit real-data consent; extend each native action under its verified safety rules.

## 14/12/2026 - Backup lock protection - ASSIGNED /root - fix/backup-yield-to-store-locks-20261214

Local worker guard, NOT TESTED on Render. Cron stays suspended. Preserve #4656, #4659 and verified streaming. See CHECKPOINTS/CHANGES/2026-12-14-backup-lock-guard.md.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · ordinary Pro connection + synthetic tools LAB PASS · module OPEN / ASSIGNED /root

Authoritative scoped observation23:36–23:37 Europe/Athens: existing personal ChatGPT app Reconnect → ordinary authorization with ui_locales=en-US intact → first-party Check account displayed Χρήστος Μάνης / fixed LAB → allow LAB → ChatGPT connected. No query removal or credential/token inspection. All three native tools succeeded in THIS conversation; preview92c9e9e6-2c16-417e-802f-2499acf1e44d returned six fictional rows and exact readback matched; financialWritesEnabled=false. This closes only the normal authorization/synthetic-preview subtask and supersedes its earlier installed FAIL/CI blocker. Source586407587cb4fead6e9a8c5bd9a10a1d4f4c88d2 is healthy via normal guard49166226390/Renderdep-dcfgs68473hc73akpvng; PR fullCI49159686150 SUCCESS and exact-mainCI49161552818 retry SUCCESS (7951/0/5 optional +9/0/0 recovery). Original main attempt's unrelated monthly source-cap timeout is preserved in history; no source/timeout weakening. Both public locale consent200 and HTTPS/anonymous401 checks passed; observed DB lock waiters/blocked0. Manual docs/manual/chatgpt-lab/PASS.md and operator PDF MyWorkStation_ChatGPT_LAB_Odigies_2026-12-13.pdf record only this verified scope. Remaining ASSIGNED /root: real owner/partner authorization, real multi-store sales/offers/files/exports/payment flows and commercial/distribution acceptance. Module NOT complete. No backup/schema/production financial action. Receipt CHECKPOINTS/CHANGES/2026-12-13-chatgpt-normal-pass.md.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · source merged / exact-main CI blocked by timeout · ASSIGNED /root

Source #4672 merged at586407587cb4fead6e9a8c5bd9a10a1d4f4c88d2, exact tree177be607737a51c6c3333c3633aa4d65db3817b4 equals full-PR-CI49159686150 (all5 SUCCESS;7951 PASS/0 FAIL/5 optional WASM skips +9 recovery PASS). Normal installed authorization remains FAIL/invalid_request; healthy installed3451e065 is unchanged. MainCI49161552818 attempt1 failed one monthly-invoice snapshot source-cap child test with PostgreSQL57014 (8000ms statement timeout); its parent is the second counted failure (7949 PASS/2 FAIL/5 skips). One retry of only failed build job151231540370 submitted, new job151238734634; no timeout, test, source or monthly module change. Do not deploy from old PR CI or bypass the exact-main/normal deployment guard. Retained /root; module OPEN and no normal OAuth PASS/manual. Receipt: CHECKPOINTS/CHANGES/2026-12-13-chatgpt-ci-release-handoff.md. Next: reconcile latest retry result; only after exact-main full success, guarded rollout preserving live baseline, one unmodified own-account consent and native synthetic acceptance. If timeout repeats, retain blocker for monthly module owner rather than change their locked scope. No backup/schema/financial action.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · normal reconnect FAIL / diagnostic tools verified · ASSIGNED /root

Personal Pro diagnostic connection returned all three synthetic tools inside this ChatGPT conversation and generated fictional Excel/PDF. Only the optional ui_locales hint was removed for that diagnostic; normal unmodified authorization is NOT PASSED. The user's later screenshot confirms invalid_request on the still-unpatched hosted authorization endpoint. Prior exact combined CI49136090829 passed all five jobs, but healthy Render subsequently advanced to3451e065a16125c13b599de01e6980f139511128 (Jumbo LAB terminal recognition). This release preserves that entire installed revision and main purchase-order lock fix as ancestors, unchanged. Fresh combined CI/mainCI/guarded deployment required before a new ordinary authorization. User requested continuation after the Too many requests pause; no evidence attributes that separate ChatGPT error to this adapter. Module OPEN: no real sales/offers/uploads, partner access or payments are implemented. No backup/schema/financial action. Retained owner /root, fix/chatgpt-lab-ui-locales-20261213. Receipt: CHECKPOINTS/CHANGES/2026-12-13-chatgpt-normal-reconnect.md. Next: exact combined fullCI, merge/mainCI/normal guard, then one unmodified first-party consent and synthetic-only native-tool verification.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · first hosted authorization FAIL / ui_locales fix · ASSIGNED /root

Actual personal Pro created MyWorkStation LAB and discovered the enabled endpoint; full account connection NOT PASSED. First official authorization sends optional ui_locales=en-US; current allowlist rejects it with invalid_request before consent/code/token. Stable callback was observed and saved; configuration-only pinned redeploy dep-dcfc56bl550s738lk8e0 is live at fully checked0badb64. Both enabled HTTPS installation smokes passed (health/metadata/anonymous401), not business/account acceptance. Source/mainCI49126649631/49128793223 and guard49130527888 SUCCESS;7950/0/5 optional skips plus9/0/0 recovery. Retained /root branch `fix/chatgpt-lab-ui-locales-20261213`: bounded optional language hint accepted/ignored, original client/redirect/resource/scope/PKCE/identity/tenant rules preserved. Local Node20 suites53 PASS/0 FAIL/0 SKIP, including real loopback SDK flow with the observed hint and negative locale/binding cases. Full new CI/guarded release pending. No real account grant, files, payments, schema or backup. Module OPEN; real-data owner/partner use FROM ChatGPT remains residual. Checkpoints `CHECKPOINTS/CHANGES/2026-12-13-chatgpt-lab-connection-receipt.md` and `CHECKPOINTS/CHANGES/2026-12-13-chatgpt-ui-locales.md`. Next: full CI/release, fresh normal OAuth and synthetic tool acceptance.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · direct ChatGPT scope clarified / configuration saved / guarded rollout pending

Retained /root. User explicitly requires requests FROM THIS ChatGPT conversation (e.g. «προσφορές Νοεμβρίου», «πωλήσεις ΑΛΦΑ330 από όλα τα καταστήματα», follow-up Excel/PDF), for owner OR authorized partner with own accounts and existing rights. Reuse existing canonical owner-assistant readers/export builders; do not rebuild its internal UI or route the new MCP through its metered model /ask. Existing product/multi-store sales and XLSX/PDF/CSV/DOCX implementations found; the exact real sales example was not run and is not PASS. Current MCP remains fixed-LAB/synthetic only. Installation source #4667 merged `0badb64deee1985910b02468a9c80a66e5cc72d6` after full PR CI49126649631 all five SUCCESS: 7950 PASS /0 FAIL /5 optional skips plus9 recovery PASS; source/main trees identical. Five scoped Render config keys saved merge-only/deploy:false, key-only verified; no deploy triggered by save. Exact main CI49128793223 in progress, normal guarded deployment pending; latest observed healthy live remains8f122. No final ChatGPT Create/Install/Allow or real account grant, no financial/file/schema/backup change. Personal Pro creation form is observed; end-to-end account/mobile/distribution/€300 commercial acceptance remains unverified. Next: finish exact main CI/guarded rollout, read-only endpoint smoke, then official synthetic account connection. Module OPEN; checkpoint `CHECKPOINTS/CHANGES/2026-12-13-chatgpt-direct-chat-scope.md`.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · installed disabled / secure identity verified / configuration preparation

Retained /root, branch `docs/chatgpt-lab-install-auth-handoff-20261213`. Source #4665 deployed by the guarded workflow at `8f122c3b5b663eb49b936974bc2058f798507542`, Render `dep-dcfb246gekts73agd6ng`; public health independently returned ok=true and that exact revision. Main CI 49121573079 SUCCESS. Receipt #4666 merged `c06f31c4874593dd2c15b9f667503490c25aa379` after CI 49121788590 SUCCESS. Secure first-party login/2FA visibly reached Platform Admin as Χρήστος Μάνης; narrow read-only DB lookup uniquely verified SUPER_ADMIN/MFA/password state. ChatGPT web visibly signed in as χρηστος Μανης, Pro; Add custom MCP server and its OAuth form are available. The initial Google identifier error was subsequently resolved by the user; it is no longer a blocker. Exact callback copied from the live form, predefined public client prepared; no final app creation or account grant yet. Initial discovery fails as expected while integration routes are disabled. Render key-only audit still has no CHATGPT_LAB keys. Preparing a read-only deployment smoke and controlled save-only configuration followed by full CI/guarded deployment. No real files, financial writes, schema change or backup. Module OPEN; actual authenticated ChatGPT tools and Pro end-to-end/€300 distribution remain NOT TESTED. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-13-chatgpt-lab-installation.md`.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · source CI PASS / merged / disabled

Retained /root. OAuth/MCP source #4665 merged `8f122c3b5b663eb49b936974bc2058f798507542`; exact combined head `4827ad9fd2bae264d0806954c8c7425fae034301` and merge trees are identical. Full [CI 49119633895](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/49119633895) SUCCESS all five jobs: 7950 PASS / 0 FAIL / 5 optional WASM skips, plus 9 recovery PASS, browser/invariants/HTTP and isolated wholesale SUCCESS. Local Node20 suites 52/0/0 and official SDK automatic OAuth discovery/PKCE exchange smoke PASS. Existing live Jumbo merge c9c89a18 preserved exactly as an ancestor. User selected My Workspace; read-only DB confirmed exact active LAB and CASH_CONTROL enabled. Integration keys absent; no config/deploy/user grant/payment changed. Own-user secure login, exact OpenAI client/callback, guarded activation and actual personal ChatGPT/LAB acceptance remain pending/NOT TESTED. Chromium-specific new consent UI test blocked locally by missing browser binary and CDN 403; script compilation/HTTP flow passed. [Receipt and next action](CHANGES/2026-12-13-chatgpt-lab-oauth-mcp.md).

## 13/12/2026 — CHATGPT-PRO-LAB-02 · ASSIGNED /root · local OAuth/MCP tests PASS

Retained owner, source branch `feat/chatgpt-lab-oauth-mcp-20261213`; claim #4664 merged `42eeff59`. Implemented default-disabled OAuth PKCE/consent/opaque token/revocation and official SDK stateless HTTP over the existing fixture-only core. Existing first-party auth and live session/LAB/module checks are reused; no schema, files or financial writes. Node20: 52 combined tests PASS / 0 FAIL / 0 SKIP, including real loopback SDK handshake/tools and negative/race cases with isolated DB/session fixtures. Full source CI pending. No environment changes/deployment or actual account link; personal ChatGPT/LAB acceptance NOT TESTED. [Source checkpoint](CHANGES/2026-12-13-chatgpt-lab-oauth-mcp.md). Next: source CI/review, guarded installation with exact verified actor/client/callback configuration, then official user authorization.

## 13/12/2026 — CHATGPT-PRO-LAB-02 · ASSIGNED /root · OAuth/MCP claim before source

Same retained ChatGPT LAB owner. Source branch `feat/chatgpt-lab-oauth-mcp-20261213`. Narrow scope: new short-lived OAuth PKCE service, existing-session/LAB read-only authority adapter, consent page, official SDK stateless HTTP transport, default-disabled bootstrap and dedicated tests. Only additive bootstrap call in server index and pinned server SDK dependency; no existing auth/payment/OCR behavior, schema, real files, financial writes, licenses or production environment changes. Fixed verified LAB IDs and explicit allowed actor/client/redirect configuration; never infer identity from chat. Claim must merge before source. Prior core #4662 and receipt #4663 preserved; actual personal ChatGPT/LAB acceptance NOT TESTED. [Claim](CHANGES/2026-12-13-chatgpt-lab-oauth-claim.md).

## 13/12/2026 — CHATGPT-PRO-LAB-01 · source CI PASS / unmounted / module OPEN

Retained /root. #4661 claim merged `1861ec9a`; source #4662 merged `df90e56846d3823680e4e9b5c510f0e90446acbd`. Source head `806047d12d2f364ec379a46da578800d85878caa`, full CI [49099436621](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/49099436621) SUCCESS all five jobs: 7917 PASS / 0 FAIL / 5 optional PostgreSQL-WASM skips, plus 9 recovery PASS, browser/invariants/HTTP E2E and isolated wholesale SUCCESS. Source and merge trees are identical. Local Node20 core tests 19/0/0. Only the unmounted synthetic preview core is implemented. No OAuth, MCP transport, actual account link, files, DB or financial writes; actual Pro/LAB acceptance remains NOT TESTED. Whole module OPEN. No deployment requested; last read-only health was healthy `8dca652`. [Receipt and next action](CHANGES/2026-12-13-chatgpt-lab-preview-core.md). Preserve existing assistant/payment owners; reconcile a separate authenticated transport scope before further source work.

## 13/12/2026 — CHATGPT-PRO-LAB-01 · ASSIGNED /root · local synthetic core

Same retained owner and source branch `feat/chatgpt-lab-preview-core-20261213`; claim merged in #4661 at `1861ec9a`. Implemented only the new unmounted fixture preview core, dedicated tests and local runner. Node 20.20.2: 19 tests PASS / 0 FAIL / 0 SKIP and synthetic demo PASS. Source CI and actual LAB remain NOT TESTED/pending; no OAuth, MCP transport, account link, files, DB or financial writes. Protected existing scopes unchanged. [Source checkpoint](CHANGES/2026-12-13-chatgpt-lab-preview-core.md). Next: source CI/review, then separately claim the authenticated transport/account-linking phase.

## 13/12/2026 — CHATGPT-PRO-LAB-01 · ASSIGNED /root · source claim

Owner: /root in the ChatGPT Pro LAB conversation. Source branch: `feat/chatgpt-lab-preview-core-20261213`. Narrow scope: new unmounted, dependency-free synthetic LAB preview core under `server/src/integrations/chatgpt-lab/`, its isolated tests and a local fixture runner. No changes to existing auth, payment/OCR routes, production mounts, schemas, credentials, licenses or deployments. Existing assistant/payment assignments remain protected. Local executor is available again. OAuth/account linking, actual Pro compatibility, real file import, financial writes and LAB acceptance remain NOT TESTED. Publish this documentation-only claim on main before source changes. [Plan and evidence](CHANGES/2026-12-13-chatgpt-pro-lab-preparation.md).

## 13/12/2026 — CHATGPT-PRO-LAB-01 · PREPARATION ONLY / NOT IMPLEMENTED

Owner requested a LAB prototype using his own ChatGPT account. Documentation-only preparation on `docs/chatgpt-pro-lab-preparation-20261213`; no runtime/config/schema/account/financial changes and no authoritative source-code claim. Selected executor startup is blocked by HTTP 502; GitHub read/write preparation remains available. Personal-account eligibility, OAuth, deployment, file processing and settlement acceptance are NOT TESTED. Existing assistant/payment assignments remain protected. [Preparation and next action](CHANGES/2026-12-13-chatgpt-pro-lab-preparation.md).

## 12/12/2026 — POS login during backup · AWAITING CI

Login recovered after the current dump was canceled. Production backup remains paused. The POS session bootstrap avoids redundant exclusive ALTER when terminalPos exists. [Incident and verification](CHANGES/2026-12-12-pos-session-backup-lock.md).

## 12/12/2026 — Render reconciliation for credit-note margin · AWAITING CI

Preserves the running Jumbo revision while incorporating the already-merged credit-note warning. Guarded release and the draft-only Super Admin retest remain pending. [Checkpoint](CHANGES/2026-12-12-render-jumbo-main-reconciliation.md).

## 12/12/2026 — NEGATIVE-MARGIN-WARNINGS-01 · credit notes · AWAITING CI

Retained /root. LIVE FAIL reproduced on a Diadochou draft credit note. Focused local notice and cancellation checks passed. CI, release and read-only recheck pending. [Checkpoint](CHANGES/2026-12-12-credit-note-margin-warning.md).

## 12/12/2026 — Παραγγελίες και backup / απομονωμένη PostgreSQL PASS / hosted LAB εκκρεμεί

Νο 1, κλάδος `fix/purchase-order-backup-locks-20261212`. Η εκτέλεση `pg_dump` των 20:00 κρατούσε κλείδωμα όταν το περιττό `ALTER TABLE` για το `PurchaseOrder.sourceType` ζήτησε αποκλειστικό κλείδωμα και μπλόκαρε αναγνώσεις. Ο υπάρχων έλεγχος του καταλόγου PostgreSQL επεκτάθηκε στις ελεγμένες εντολές για παραγγελίες και γραμμές τους. Τοπικά πέρασαν 58 στοχευμένοι έλεγχοι και η αναπαραγωγή της ουράς σε απομονωμένη PostgreSQL 18.1. Εκκρεμούν GitHub CI, hosted LAB και απόφαση εγκατάστασης. [Καταγραφή και κριτήρια](CHANGES/2026-12-12-purchase-order-backup-locks.md)

## 11/12/2026 — TICKETS-ACHARNON-01 · DEPLOYED / AWAITING LAB LOGIN

Retained owner /root, #4649. PR #4651 merged; exact head CI 48862680799 and main CI 48866594257 passed. Guarded deployment 48870767461 and public health confirm main `2281a13e39655b4ceea3bf1559b6e423797f6f3d`. Existing ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ and LAB-POS-01/02 were located, but Πλήρες Backoffice requires renewed Super Admin authentication. LAB NOT TESTED; no financial/stock/fiscal action or Acharnon initialization. Next: secure login, existing LAB acceptance, then verified Greek guide. [Current continuation](CHANGES/2026-12-11-acharnon-tickets-deployed-awaiting-lab.md). Earlier CI-pending notes below are historical.

## 11/12/2026 — TICKETS-ACHARNON-01 · implementation / AWAITING CI AND LAB

Same retained owner /root, `feat/acharnon-ticket-balance`, #4649; published claim #4650. Selected-store ticket opening inventory, linked existing prepaid supplier payments, printing, existing POS sales and append-only correction/reversal are implemented. 55 focused checks and isolated embedded-PostgreSQL SQL contract passed. Ticket entries use the existing canonical audit stream without runtime schema or lifecycle-profile changes; full CI, exact deploy, measured existing LAB acceptance and activation PDF remain pending. No real-store write or financial/stock/fiscal posting. [Implementation checkpoint](CHANGES/2026-12-11-acharnon-ticket-ledger-implementation.md).

## 11/12/2026 — TICKETS-ACHARNON-01 · ASSIGNED /root

Owner /root, branch `feat/acharnon-ticket-balance`, issue #4649. Explicit owner instruction: proceed through connected GitHub like other pages. Scope: selected-store ticket opening balance, linked prepaid top-ups, print quantities and existing completed sales, with separate machine and printed balances. No new fiscal/payment/stock engine. Existing payment is linked once; cash is handled by the existing payment flow. Claim precedes code. Current state: implementation NOT TESTED; observed Acharnon 11/12 active-shift sample 4 tickets / 4.80 EUR is read-only evidence only. Preserve all other owners. [Checkpoint](CHANGES/2026-12-11-acharnon-ticket-balance.md).

## 11/12/2026 — #4636 · Συμψηφισμός τιμολογημένου παραστατικού POS

Υπεύθυνος 02, `fix/turnover-credit-posted-pos-invoice`. Πέρασε στοχευμένος έλεγχος SQL για την αρχική οφειλή, χωρίς διπλή εγγραφή. CI, εγκατάσταση και αποδοχή LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-11-turnover-credit-posted-pos-invoice.md)

## 10/12/2026 — Startup compatibility for turnover credit allocations

Owner /root, branch fix/turnover-credit-cash-paper-startup. Production deploy of #4641 blocked at startup by the existing #4636 allocation relation. Focused compatibility and an isolated PostgreSQL startup test passed. CI and production deployment pending. [Checkpoint](CHANGES/2026-12-10-turnover-credit-cash-paper-startup.md).

## 10/12/2026 — #4639 · Κεντρική διαχείριση IP καμερών · ASSIGNED /root

`feat/4639-ip-camera-lab` · [Ανάληψη](CHANGES/2026-12-10-ip-camera-lab-4639.md).

## 10/12/2026 — POS · Πιστωτικό τζίρου και συμψηφισμός

## 10/12/2026 - Netlink pre-payment limits

POS pre-payment check implemented locally. Four focused tests passed. CI and LAB pending. [Checkpoint](CHANGES/2026-12-10-netlink-pre-payment-limits-implementation.md).

**Ανάληψη 10/12/2026, /root, feat/netlink-pre-payment-limits — NOT TESTED.** Έλεγχος του ημερήσιου και εβδομαδιαίου διαθέσιμου υπολοίπου του επιλεγμένου σταθμού Netlink πριν από νέα πληρωμή στο POS. Ποσά σε ευρώ, όπως επιβεβαίωσε ο ιδιοκτήτης. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-10-netlink-pre-payment-limits-claim.md`.


Επιλογή πιστωτικού τζίρου στο POS, οικονομική καταχώριση και συμψηφισμός με ανεξόφλητο τιμολόγιο. Πέρασε απομονωμένη δοκιμή με συνθετικά στοιχεία και επαναχρησιμοποίηση εγκεκριμένου πιστωτικού myDATA. Εκκρεμεί LAB. [Καταγραφή](CHANGES/2026-12-10-pos-turnover-credit.md).

## 10/12/2026 — Ανάλυση και εκτύπωση κεντρικών πωλήσεων ειδών

Συνέχεια #4631 · /root · `codex/central-sales-breakdown`. [Καταγραφή](CHANGES/2026-12-10-central-sales-breakdown.md).


## 10/12/2026 — Λυκόβρυση · Καφές Daily Bite

Συνέχεια της υπάρχουσας ανάθεσης /root. Ατομική προσθήκη ροφημάτων, συνταγών, υλικών, SET/τέλους, επιλογών κατανάλωσης και κουμπιών POS μόνο στο επιβεβαιωμένο κατάστημα Λυκόβρυσης, με μηδενικό αρχικό stock. Τοπικά 6 PASS και build PASS. CI, εγκατάσταση και πραγματική εφαρμογή εκκρεμούν. [Πεδίο και δοκιμές](CHANGES/2026-12-10-lykovrysi-coffee-transfer.md).
## 09/12/2026 — Κεντρικές αναφορές στην Αρχική ιδιοκτήτη

[Καταγραφή](CHANGES/2026-12-09-owner-central-reports.md).

## 10/12/2026 — #4633 · Εισαγωγή φωτογραφιών και συσχέτιση myDATA · ASSIGNED

Σελίδα «Λειτουργίες Super Admin Ιδιοκτήτη Υπευθύνου». Συνέχεια #4628, στη φόρμα Νέα παραγγελία. [Ανάληψη και όρια αποδοχής](CHANGES/2026-12-10-invoice-intake-mydata-4633-claim.md). [Υλοποίηση](CHANGES/2026-12-10-invoice-intake-mydata-4633.md).

## 09/12/2026 — Προεπισκόπηση PDF με γραμμή σε κιλά

[Καταγραφή](CHANGES/2026-12-09-mydata-measured-pdf-preview.md).

## 2026-12-09 — Προβολή απορρίψεων EFTPOS

[Καταγραφή και έλεγχοι](CHANGES/2026-12-09-eftpos-attempt-visibility.md).

## 09/12/2026 — Δικαιώματα υπευθύνου για ΑΑΔΕ και γραμμές πιστωτικών από PDF

[Καταγραφή και δοκιμές](CHANGES/2026-12-09-delegated-aade-and-impact-credit-pdf.md).

## 09/12/2026 — Νο 26 · Ελληνική αιτιολογία στη μισθοδοσία από έξοδα

Κοινή εμφάνιση αιτιολογίας και εξηγήσεων απόδοσης. Χρήση του ρητού δικαιώματος αναφοράς ανά κατάστημα. [Καταγραφή](CHANGES/2026-12-09-payroll-expense-greek.md).

## 09/12/2026 — Πρόχειρο τιμολογίου από φωτογραφίες

Νέα είσοδος από «Τιμολόγια / Παραλαβές» με έλεγχο ρητών δικαιωμάτων ανά κατάστημα. [Καταγραφή](CHANGES/2026-12-09-invoice-photo-draft-entry.md).

## 2026-12-09 — Νο 2 · Συμπλήρωση γραμμών myDATA χωρίς χρέωση ανάγνωσης

Οι επαληθευμένες γραμμές του πρωτότυπου PDF μπορούν να συμπληρώσουν το συνδεδεμένο κενό πρόχειρο. Εκκρεμούν κεντρικό CI, εγκατάσταση και λειτουργική αποδοχή. [Καταγραφή](CHANGES/2026-12-09-mydata-free-pdf-prefill.md).

## 09/12/2026 — Συμβατότητα εκκίνησης για μονάδες παραστατικού

[Διάγνωση και έλεγχοι](CHANGES/2026-12-09-pos-cash-paper-measure-columns.md).

## 09/12/2026 — Νο 5/14 · Νέος προμηθευτής από Υπεύθυνο BackOffice

Ρητό δικαίωμα ανά κατάστημα από Ιδιοκτήτη ή Super Admin, αναζήτηση ΑΦΜ με χωριστή άδεια και επεξεργάσιμη καρτέλα. Εκκρεμούν κεντρικό CI, εγκατάσταση και αποδοχή με Υπεύθυνο. [Καταγραφή και έλεγχοι](CHANGES/2026-12-09-store-supplier-create.md).

## 2026-12-08 — Λιανική, barcode και ιστορικό καταστήματος

## 08/12/2026 — Διόρθωση πρόχειρων πιστωτικών myDATA

[Σύνδεση προμηθευτή και συμπλήρωση γραμμών](CHANGES/2026-12-08-mydata-credit-drafts.md).


Σύνδεση των αλλαγών με το κατάστημα και συγχρονισμός της τιμής τεμαχίου σε είδη ενός καταστήματος. [Καταγραφή](CHANGES/2026-12-08-retail-barcode-store-history.md).

## 09/12/2026 — Συγκεντρωτική λίστα εργασίας MyWorkStation

Η [κοινή λίστα εργασίας](https://chatgpt.com/space/page_7c5ace06fbe08191af4f7f253e34b60a) συγκεντρώνει τις εκκρεμότητες σε επτά ομάδες και διατηρεί τους αρχικούς αριθμούς 1–31. Είναι διαθέσιμη από την αρχική σελίδα του κοινού χώρου Εγκατάσταση MyWorkStation.

## 2026-12-08 — Νο 2 · Ορατές γραμμές στο κενό πρόχειρο myDATA

Συνέχεια Λυκόβρυσης, /root. Στόχος η επαληθευμένη προεπισκόπηση αυθεντικών γραμμών στο ίδιο πρόχειρο, με την πραγματική μονάδα ποσότητας. [Ανάληψη, εύρημα και όρια](CHANGES/2026-12-08-lykovrysi-mydata-line-preview.md).

## 2026-12-08 — Νο 3–4 · Kg, g, L και ml στον Βοηθό τιμολογίου

Συνέχεια της υπάρχουσας ροής, /root. [Καταγραφή και κριτήρια](CHANGES/2026-12-08-invoice-assistant-measured-units.md).

## 2026-12-08 — Καρτελάκια Αχαρνών και κοινή εκτύπωση

## 08/12/2026 — Κουμπί κεντρικών προσφορών

Η φόρμα ανοίγει από κουμπί στην Αρχική ιδιοκτήτη και εξουσιοδοτημένου προσωπικού. [Καταγραφή και έλεγχος τύπων](CHANGES/2026-12-08-central-promotions-launcher.md).


Υποστήριξη EAN-8, UPC-A και UPC-E στην υπάρχουσα ροή. [Καταγραφή](CHANGES/2026-12-08-pos-shelf-label-gtin.md).

## 2026-12-08 — Εκκίνηση Render και κατάλογος StoreTransaction

## 08/12/2026 — Κεντρική δημοσίευση προσφορών · Κώδικας προς CI

Αρχική Ιδιοκτήτη και εξουσιοδοτημένου Υπευθύνου. Μία αποστολή σε όλα ή στα επιλεγμένα καταστήματα με λιανική ανά κατάστημα. Έλεγχοι τεσσάρων εικονικών καταστημάτων και build PASS. Κεντρική εγκατάσταση και έλεγχος πραγματικών καταστημάτων εκκρεμούν. [Συνέχεια](CHANGES/2026-12-08-central-store-promotions.md).


Η παραγωγική βάση έχει τη στήλη `returnablePackagingOffset` που πρόσθεσε ο συμψηφισμός τελάρων. Ο έλεγχος αναγνωρίζει την ακριβή προαιρετική στήλη μόνο στο υφιστάμενο προφίλ αναφορών POS. Εκκρεμούν πλήρες CI, εγκατάσταση και έλεγχος LAB. [Καταγραφή](CHANGES/2026-12-08-storetransaction-startup.md).

## 2026-12-08 — Λυκόβρυση · Ταξινόμηση νέου είδους από τιμολόγιο

Η φόρμα διατηρεί κατηγορία, υποκατηγορία και τμήμα ΦΠΑ όταν ο τελικός έλεγχος barcode επιβεβαιώνει ξανά ότι πρόκειται για νέο είδος. Έξι τοπικοί έλεγχοι πέρασαν. Εκκρεμούν CI, εγκατάσταση και αποδοχή LAB. [Καταγραφή](CHANGES/2026-12-08-lykovrysi-invoice-taxonomy.md).

## 08/12/2026 — Νο 26 · Μισθοδοσία από έξοδα στην οθόνη εξόδων

Μεταφέρθηκε η πρόσβαση στην υπάρχουσα αναφορά από τα Στατιστικά πωλήσεων στα Έξοδα & Πληρωμές. Η μισθοδοσία ανοίγει για το επιλεγμένο κατάστημα όταν καθυστερεί ή αποτυγχάνει η χωριστή αναφορά εξόδων και διατηρούνται τα εφαρμοσμένα φίλτρα της οθόνης εξόδων. Πέρασαν 44 στοχευμένοι έλεγχοι. Εκκρεμούν CI της τελευταίας διόρθωσης, εγκατάσταση και επιβεβαίωση της νέας διαδρομής στο LAB. [Καταγραφή](CHANGES/2026-12-08-payroll-report-under-expenses.md).

## 2026-12-07T21:36+02:00 — #4546 · Εμφάνιση Price Checker στο κατάστημα

Ο έλεγχος barcode και η ενεργή τιμή POS εμφανίζονται πρώτοι, με χωριστές ενότητες για καρτελάκια, τιμοκατάλογο ψυγείου, αναφορά και συσκευές. Επιβεβαιώθηκε τοπικά σε Chromium σε πλάτη 1410 και 390 px με συνθετικά δεδομένα. [Έλεγχοι και κατάσταση](CHANGES/2026-12-07-price-checker-owner-layout.md).

## 2026-12-07 — Αναφορά μισθοδοσίας σε πρόσβαση υποστήριξης

LAB: 403 στην ανάγνωση από το BackOffice. Περιορισμένη διόρθωση στη συνεδρία υποστήριξης του συγκεκριμένου καταστήματος, με εκκρεμή CI και επανέλεγχο LAB. [Καταγραφή](CHANGES/2026-12-07-payroll-report-support.md).

## 2026-12-07T19:30+02:00 — #4546 · Ημερήσια αποστολή Price Checker

Στο draft #4593 ο scheduler συνδέθηκε με το σημερινό στιγμιότυπο και την υπάρχουσα εξουσιοδότηση ημερήσιων παραληπτών του ίδιου καταστήματος, με προγραμματισμό από τις 08:00. Πέρασαν PostgreSQL με συνθετική μεταφορά, δοκιμές και build. Εκκρεμούν κεντρικό CI και εγκατάσταση. [Καταγραφή](CHANGES/2026-12-07-price-checker-daily-scheduler.md).

## 2026-12-07T19:24+02:00 — #4546 · Δηλωμένοι παραλήπτες του Price Checker

Στο draft #4593 η Κεντρική Διαχείριση προβάλλει τους ενεργούς δηλωμένους παραλήπτες από την υπάρχουσα λίστα κάθε καταστήματος. Πέρασαν οι έλεγχοι απομόνωσης καταστημάτων και ανάκλησης. Η αυτόματη αποστολή παραμένει ανενεργή. [Καταγραφή](CHANGES/2026-12-07-price-checker-declared-recipients.md).

## 2026-12-07T19:18+02:00 — #4546 · Δοκιμή μηχανισμού ημερήσιου email Price Checker

Το draft #4593 χρησιμοποιεί την ίδια μορφοποίηση για την προεπισκόπηση και το μήνυμα του ημερήσιου στιγμιότυπου. Πέρασαν 50 τοπικές δοκιμές με συνθετικό παραλήπτη και χωρίς SMTP. Η αδειοδότηση παραληπτών και ο scheduler παραμένουν σε εκκρεμότητα. [Καταγραφή](CHANGES/2026-12-07-price-checker-email-transport.md).

## 2026-12-07T19:09+02:00 — #4546 · Προεπισκόπηση ημερήσιου email Price Checker

Το θέμα και το κείμενο προβάλλονται από το αποθηκευμένο ημερήσιο στιγμιότυπο στο BackOffice. Τοπικές δοκιμές, Chromium και build PASS. Η εξουσιοδότηση παραληπτών και η αυτόματη αποστολή εκκρεμούν. [Καταγραφή](CHANGES/2026-12-07-price-checker-email-preview.md).

## 2026-12-07T19:23+02:00 — BackOffice · Φόρτωση κατηγοριών ειδών · SOURCE /root

Πεδίο: η κοινή οθόνη κατηγοριών ειδών. Κλάδος υλοποίησης `fix/backoffice-item-categories-loading`. Καταστάσεις αρχικής φόρτωσης και αποτυχίας, επιβεβαίωση αποθήκευσης και χωριστή ενημέρωση όταν δεν ανανεωθεί η λίστα. Το BACKOFFICE-SESSION-01 διατηρεί τον ιδιοκτήτη του. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-07-backoffice-item-categories-loading.md).

## 07/12/2026 — Θυρίδα myDATA · Πρόχειρο από αποθηκευμένο XML

Προστέθηκε επιλογή για εισερχόμενα τιμολόγια χωρίς συνημμένο. Εκκρεμεί δοκιμή με PostgreSQL και εγκατάσταση. [Checkpoint](CHANGES/2026-12-07-mydata-stored-xml-review.md).

## 07/12/2026 — POS · Πιστωτικό myDATA με MARK

PR #4587. Ο χειριστής αναζητά το MARK στο κατάστημά του και χρησιμοποιεί τον ακριβή αριθμό myDATA στη ροή πιστωτικού. Στο CI 12173 πέρασε το build-and-test, το wholesale LAB σταμάτησε σε Chromium Target.createTarget timeout. Νέο CI μετά την ενσωμάτωση του ενημερωμένου main. Η δοκιμή με χειριστή POS εκκρεμεί. [Checkpoint](CHANGES/2026-12-07-pos-credit-mydata-mark.md).

## 07/12/2026 — POS Παραγγελίες · δικαιώματα χειριστών · ΚΩΔΙΚΑΣ ΠΡΟΣ CI /root

Δικαιώματα αρχειοθέτησης, διόρθωσης προμηθευτή και αποστολής email, διόρθωση καταλόγου και γραμμών, συμπλήρωση myDATA. 45 στοχευμένοι έλεγχοι ενσωμάτωσης PASS. Κεντρικό CI και κοινό LAB εκκρεμούν. [Υλοποίηση](CHANGES/2026-12-07-pos-invoice-operator-rights.md).

Μεμονωμένη και μαζική αρχειοθέτηση, προμηθευτής, γραμμές, myDATA, ταμπελάκια, τιμολόγηση και επιμέρους δικαιώματα. LAB NOT TESTED. [Πεδίο και αναθέσεις](CHANGES/2026-12-07-pos-invoice-operator-rights-claim.md).

## 07/12/2026 — POS · Αντιστοίχιση σειράς myDATA για πληρωμή

PR #4586. Η αντιστοίχιση της σειράς ΆνευX/ΆνευΧ πέρασε απομονωμένο έλεγχο με προσομοιωμένα αποτελέσματα βάσης. Εκκρεμούν CI, εγκατάσταση και εξόφληση του 036535 στη Διαδόχου. [Checkpoint](CHANGES/2026-12-07-pos-mydata-invoice-series.md).

## 07/12/2026 — POS · Όριο φωτογραφίας πληρωμής προμηθευτή

PR #4582. Υποψήφια αύξηση από 1,2 σε 5 MB για JPEG, PNG και WEBP στην απευθείας πληρωμή προμηθευτή. Οι τέσσερις τοπικοί έλεγχοι ορίων πέρασαν. Εκκρεμούν κεντρικό CI, LAB και εγκατάσταση. [Checkpoint](CHANGES/2026-12-07-pos-supplier-payment-photo-limit.md).

## 07/12/2026 — POS supplier release · startup catalogue dependency · TECHNICAL RELEASE VERIFIED / UI AUTH PENDING / AWAITING LAB

/root, merged claim #4578 και source PR #4579. Το αρχικό full CI12144 διατηρείται ως FAIL: δύο νέα native cases σταμάτησαν στον shared fixture loader πριν από assertions. Η διόρθωση μόνο helper/pure test πέρασε ανεξάρτητο byte review· runtime/definition/68-entry packet και guards έμειναν ίδια. Final head `ab8bdf9a`: full PR CI12145 και exact main CI12146 όλα5 SUCCESS, 7.788 PASS/0 FAIL/5 expected SKIP, με πραγματικό PASS και των δύο νέων native cases και actual Docker/worker· πρόσθετο AIwallet9/9 PASS. Merge `90ab563bf7079deadbe3fabdcbfb735849f64193`. Πρώτο guard4819 attempt1 FAIL από bounded55P03· το automatic επόμενο start πέρασε catalogue/listening αλλά το healthy324 παρέμεινε σε όλα τα health samples. Μετά πλήρη διάγνωση και fresh preflight εγκρίθηκε και χρησιμοποιήθηκε ακριβώς μία κανονική επανεκτέλεση του ίδιου guarded job, χωρίς source/guard/DB/settings αλλαγή. Attempt2 SUCCESS, exact90ab LIVE 07/12 13:22:32 Ελλάδας και ανεξάρτητο HTTP200/oktrue/exact revision στις13:23:26. No7/PriceChecker/No5 και #4569 ιδιοκτησία διατηρούνται. Fresh authenticated UI εκκρεμεί μετά λήξη συνεδρίας και απαιτεί χειροκίνητη σύνδεση· κανονικό POS LAB παραμένει NOT TESTED. Ο τελικός περιορισμένος read-only έλεγχος δεν βρήκε grant της νέας άδειας στα εξετασμένα ενεργά προφίλ, χωρίς μεταβολή δικαιωμάτων/συνεδριών/business records. Ο δίσελιδος ελληνικός οδηγός ιδιοκτήτη/χειριστή δημιουργήθηκε, ελέγχθηκε οπτικά και αποθηκεύτηκε για χωριστή παράδοση. [Πλήρες ιστορικό και τεχνική closure](CHANGES/2026-12-07-pos-supplier-release-catalogue.md).

## 07/12/2026 — POS · Προμηθευτής από πρόχειρο τιμολογίου · TECHNICAL RELEASE VERIFIED / UI AUTH PENDING / AWAITING LAB

/root, claims #4573/#4576, source #4574 και actual-schema correction #4577. Το αρχικό `588fdaeb` ακυρώθηκε πριν από deployment λόγω ανύπαρκτου Employee.companyId στο νέο query/fixture· mainCI12137 CANCELLED, guard4816 SKIPPED, χωρίς εγκατάσταση. Το διορθωμένο auth ακολουθεί employee ID και ρητή αντιστοίχιση session company/store, διατηρώντας όλα τα tenant/profile/workforce και αρχικά NEW/unlinked/unpaid όρια. Corrective PR/main πλήρη CI PASS, actual native SQL/HTTP/concurrency PASS· ο μεταγενέστερος startup blocker αντιμετωπίστηκε χωριστά με claims/source #4578/#4579. Final90ab: full PR/main όλα5 SUCCESS, guard4819 attempt1 FAIL από55P03 διατηρημένο, ακριβώς μία diagnosed κανονική επανεκτέλεση attempt2 SUCCESS. Exact `90ab563bf7079deadbe3fabdcbfb735849f64193` LIVE και ανεξάρτητο health PASS στις07/12. Η νέα `createInvoiceSupplier` διατίθεται ως χωριστή ρύθμιση ανά χειριστή, με default `false`. Ο τελικός scoped read-only έλεγχος επιβεβαίωσε ότι παραμένει χωρίς grant στα εξετασμένα τρέχοντα ενεργά προφίλ· το invoice/orders prerequisite παραμένει ανεξάρτητο. Καμία αλλαγή δικαιωμάτων ή παραγωγική δοκιμαστική δημιουργία. Δεν υπήρχε κατάλληλη ordinary POS συνεδρία για αποδοχή στο συγκεκριμένο snapshot, χωρίς συμπέρασμα για logout ή κλείσιμο καταστήματος. Fresh admin UI auth/χειροκίνητη σύνδεση και POS LAB αποδοχή εκκρεμούν. Ο δίσελιδος ελληνικός οδηγός ελέγχθηκε οπτικά και αποθηκεύτηκε. [Υλοποίηση, πλήρες release history και όρια αποδοχής](CHANGES/2026-12-07-pos-draft-supplier-permission.md).

## 07/12/2026 — Δράκου · σαφείς ενδείξεις POS · TECHNICAL RELEASE VERIFIED / UI AUTH PENDING / AWAITING LAB

/root, claim #4571 και PR #4572. Οι τρεις λεκτικές αλλαγές και όλα τα conditions/handlers/runtime μηνύματα παραμένουν όπως ελέγχθηκαν. Το πρώτο CI είχε παλιό assertion και synthetic clock fixture, διορθωμένα μόνο στα tests· final PR/main CI PASS. Το αρχικό `855800b7` rollout απέτυχε από startup55P03 και δεν επαναλήφθηκε. Οι ίδιες wording bytes περιλαμβάνονται πλέον στο πλήρως ελεγμένο descendant `90ab563bf7079deadbe3fabdcbfb735849f64193`: exact mainCI12146 SUCCESS, πρώτη guarded απόπειρα FAIL διατηρημένη, μία diagnosed guarded επανεκτέλεση SUCCESS και ανεξάρτητο exact health LIVE στις07/12. Fresh authenticated visual check/χειροκίνητη σύνδεση εκκρεμούν μετά λήξη συνεδρίας· δεν προκύπτει νέα terminal/card/POS acceptance. Η ήδη επιβεβαιωμένη κανονική λειτουργία καταστήματος παραμένει επιλυμένη. Ο χωριστός δίσελιδος ελληνικός οδηγός ιδιοκτήτη/χειριστή ολοκληρώθηκε και αποθηκεύτηκε· η νέα άδεια προμηθευτή δεν χορηγήθηκε από αυτή τη λεκτική αλλαγή. [Τεχνική εγκατάσταση και όλα τα προηγούμενα αποτελέσματα](CHANGES/2026-12-07-pos-status-wording-source.md).

## 2026-12-06T20:52+02:00 — #4546 · Αναζήτηση προϊόντων από φωτογραφία ψυγείου

Στο draft #4547 προστέθηκε ανάγνωση κειμένου όταν η φωτογραφία ψυγείου δεν έχει αναγνώσιμο barcode. Ο υπεύθυνος επιβεβαιώνει είδος από τον ενεργό κατάλογο του καταστήματος. PostgreSQL/PGlite, Chromium και build PASS. Το προηγούμενο CI του POS πέρασε. Εκκρεμούν νέο CI, εγκατάσταση και ενιαία φυσική δοκιμή LAB. [Καταγραφή](CHANGES/2026-12-06-price-checker-fridge-photo-text.md).

## 2026-12-06T20:25+02:00 — #4546 · Ένδειξη Price Checker στο POS

Στο draft #4547 προστέθηκε ένδειξη στην κύρια οθόνη POS με αυτόματη ανανέωση και ανάλυση εκκρεμοτήτων ανά κατάστημα. Τοπικές δοκιμές API, PostgreSQL/PGlite, Chromium και build επιβεβαιώνουν το σκέλος POS. Κεντρικό CI, εγκατάσταση και ενιαία φυσική δοκιμή LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-pos-alerts.md).

## 2026-12-06T20:14+02:00 — #4546 · Ημερήσιο στιγμιότυπο Price Checker

Στο draft #4547 προστέθηκε ημερήσιο στιγμιότυπο ανά κατάστημα από τις 08:00 ώρα Ελλάδας, με ατομική αποθήκευση και προβολή/CSV στο υπάρχον BackOffice. Τοπικό PostgreSQL/PGlite, UI, ώρα Ελλάδας και build PASS. Κεντρικό CI, ειδική εξουσιοδότηση και αποστολή email, αναγνώριση χωρίς ορατό barcode και φυσικό LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-daily-snapshot.md).

## 2026-12-06T20:08+02:00 — #4546 · Αναφορά εκκρεμοτήτων Price Checker

Στο draft #4547 προστέθηκε προβολή και CSV ανά κατάστημα για καρτελάκια, αλλαγές καταλόγου και ψυγεία. Διορθώθηκε η μοναδική αποτυχία του προηγούμενου CI για μορφή ώρας 24ώρου. Τοπικές δοκιμές ώρας, CSV, UI και build PASS. Κεντρικό CI, αυτόματη αποστολή, αναγνώριση χωρίς ορατό barcode και φυσικό LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-exception-report.md).

## 2026-12-06T19:40+02:00 — #4546 · Αυτόματος έλεγχος ενεργού καταλόγου Price Checker

Στο draft #4547 προστέθηκε σταδιακός έλεγχος καταλόγου ανά κατάστημα. Αλλαγή ενεργής τιμής χωρίς καταγραφή ραφιού εμφανίζεται για φυσικό έλεγχο από τον υπεύθυνο. Τοπικό PostgreSQL/PGlite, UI και build PASS. Κεντρικό CI, αναφορές και φυσικό LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-active-catalog-watch.md).

## 2026-12-06T19:26+02:00 — #4546 · Μαζική εκτύπωση καρτελακίων Price Checker

Στο draft #4547 προστέθηκε μία προεπισκόπηση για επιλεγμένες εκκρεμείς ετικέτες EAN-13, με επανέλεγχο όλων των ενεργών τιμών και χωριστή επιβεβαίωση τοποθέτησης. Τοπικό PostgreSQL/PGlite, UI, Chromium και build PASS. Κεντρικό CI, γενική κάλυψη ενεργών ειδών, αναφορές και φυσικό LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-shelf-print-batch.md).

## 2026-12-06T19:21+02:00 — #4546 · Εκτύπωση καρτελακίου και σάρωση τοποθέτησης

Στο draft #4547 προστέθηκε προεπισκόπηση ετικέτας EAN-13 από την ενεργή λιανική και χωριστή επιβεβαίωση τοποθέτησης με έλεγχο έκδοσης και barcode. Τοπικό PostgreSQL/PGlite, Chromium και build PASS. Εκκρεμούν γενική κάλυψη ενεργών ειδών, μαζική εκτύπωση, αναφορές, κεντρικό CI και φυσικό LAB. [Καταγραφή](CHANGES/2026-12-06-price-checker-shelf-print-placement.md).

## 2026-12-06T19:12+02:00 — #4546 · Αυτόματος έλεγχος τιμών Price Checker

Στο draft #4547 προστέθηκε έλεγχος server για καταγεγραμμένα καρτελάκια και αποθηκευμένους καταλόγους ψυγείου χωρίς ανοιχτό BackOffice. Έλεγχος ενεργής τιμής POS και άδειας, με απομόνωση καταστήματος. Τοπικό PostgreSQL/PGlite PASS. Εκκρεμούν γενική κάλυψη ενεργών ειδών, επιβεβαίωση τοποθέτησης, εκτύπωση καρτελακίων, αναφορές και φυσικό LAB. [Καταγραφή](CHANGES/2026-12-06-price-checker-background-watch.md).

## 2026-12-06T19:06+02:00 — #4546 · Παρακολούθηση τιμής καρτελακίου

Στο draft #4547 η παρατηρημένη τιμή ραφιού συγκρίνεται με την ενεργή λιανική του POS για τα είδη που έχουν καταγραφεί ανά κατάστημα. Διαφορά εμφανίζεται ως εκκρεμότητα επανεκτύπωσης. Τοπικές δοκιμές και build PASS. Εκτύπωση από την ίδια λίστα, αναφορές, κεντρικό CI και φυσικό LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-shelf-watch.md).

## 2026-12-06T19:01+02:00 — #4546 · QR κινητού και αποθήκευση καταλόγων ψυγείου

Στο draft #4547 προστέθηκε αποθήκευση ανά κατάστημα με έκδοση και QR κινητού για μεταφορά barcode. Τοπικός ενιαίος έλεγχος UI / HTTP / PostgreSQL μέχρι το παράθυρο Α6 PASS. Κεντρικό CI, πραγματική κάμερα/εκτύπωση LAB και υπόλοιπες λειτουργίες συμμόρφωσης εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-fridge-qr-save.md).

## 2026-12-06T18:51+02:00 — #4546 · Προεπισκόπηση και εκτύπωση τιμοκαταλόγου ψυγείου Α6

Στο draft #4547 προστέθηκε προσωρινός κατάλογος για το τρέχον κατάστημα με barcode ή φωτογραφία με ορατά barcode, τιμή μονάδας, προεπισκόπηση Α6 και επανέλεγχο ενεργής τιμής πριν την εκτύπωση. Τοπικό UI/build PASS. Εγκατάσταση, φυσική εκτύπωση LAB, QR κινητού, αποθήκευση καταλόγων και αυτόματη παρακολούθηση αλλαγών εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-price-checker-fridge-a6.md).

## 2026-12-06T18:37+02:00 — #4546 · Έλεγχος τιμής στο BackOffice

Στο υπάρχον Price Checker προστέθηκε ανάγνωση ενεργής τιμής POS και σύγκριση με την τιμή του καρτελακίου, καθώς και σύνδεσμος ΔΙ.Ε.Π.Π.Υ. Τοπικό HTTP και frontend build PASS. Κεντρικό CI, εγκατάσταση και ενιαία αποδοχή LAB εκκρεμούν. [Καταγραφή πρώτου σκέλους](CHANGES/2026-12-06-price-checker-backoffice-quote.md).

## 06/12/2026 — Νέες ιδέες ν2 · STOPPED BY USER / ζητείται άλλη σελίδα

**Η /root δεν ολοκλήρωσε σωστά την οργάνωση/εκτέλεση της μεταφοράς και ο χρήστης τη σταμάτησε ρητά λόγω της ταλαιπωρίας με συνεχείς συνδέσεις. Όλες οι εργασίες αυτής της σελίδας παύουν. ΖΗΤΕΙΤΑΙ ΑΝΑΛΗΨΗ ΑΠΟ ΑΛΛΗ ΣΕΛΙΔΑ· δεν έχει ακόμη οριστεί νέα.** [Μέρος36 — πλήρης παράδοση και ακριβές σημείο συνέχειας](CHANGES/2026-12-06-new-ideas-v2-36-user-stop-handoff.md). Δύο υπάρχοντα terminals ενεργοποιήθηκαν, μία εγκεκριμένη εικονική FUND01 2€ στο POS01 ολοκληρώθηκε· καμία paired μεταφορά. Τελευταία μετρημένα20:40:POS01cash2€/1,MAIN4,75€/1,combined6,75,expenses0· ιστορικά, όχι νέο baseline. LABPOS2 μπλοκάρει λόγω OPEN MAIN, παλιά POS01 συνεδρία έκλεισε, πρόσθετη εγκεκριμένη επανέκδοση POS01 δεν έγινε και SuperAdmin είσοδος εκκρεμεί. Η νέα σελίδα διαβάζει/αναλαμβάνει πρώτα και μετά ελέγχει φρέσκια κανονική πρόσβαση/ποσά για μία1€ POS01→MAIN. Δεν επαναλαμβάνει FUND01, δεν κλείνει MAIN και δεν αλλάζει PIN/άδειες/CapDriver. Όλα προηγούμενα scoped PASS και ανεξάρτητοι owners διατηρούνται. Παλιές ενδείξεις ενεργής συνέχισης /root παρακάτω είναι ιστορικές.

## 06/12/2026 — Δράκου · προφίλ RBS · CODE / CI / RELEASE PASS

/root, claim #4562, source #4563. Εγκαταστάθηκε το ειδικό προφίλ εννέα τμημάτων με ιδιωτικό company/store binding· υπηρεσίες τμήμα 7 / 24%. Exact PR CI και πλήρες CI της εγκατεστημένης έκδοσης PASS. Παραγωγικό revision `324c6514baf883adef17f0cc4801ddda91c1054d`, guarded release και health PASS. Φυσική απόδειξη/κάρτα NOT TESTED. Η εισαγωγή καταλόγου #3751 και οι άλλες αναθέσεις διατηρούνται. [Εγκατάσταση και υπόλοιπο](CHANGES/2026-12-06-drakou-rbs-profile-release.md).

## 06/12/2026 — Νέες ιδέες ν2 · POS02 ενεργοποιήθηκε / προσωπικήείσοδοςpending

/root,ίδιαcashανάθεση. Μετά4556green12084/mainf40fκαιρητήέγκριση:μίαΝέοlink/κανονικήενεργοποίησηLAB-POS-02/tab19,θετικόbinding. SecureLABPOS2loginεπέστρεψεsubmission_failed/παλιόtab19έκλεισε·κανονικήfreshverification24δείχνεισωστόbindingLABPOS2/POS02καιφόρμαPIN,όχιθετικήoperatorσυνεδρία. [Μέρος35](CHANGES/2026-12-06-new-ideas-v2-35-pos02-login.md). Καμίαinitial3€/pairedtransfer·μόνηχρηματικήπράξηFUND01στοΜέρος34,δενεπαναλαμβάνεται. Επόμενοπροσωπικήείσοδοςστο24χωρίςνέοlink,μετάνέοfreshbaseline. Όλαάλλαόρια/owners/PASSδιατηρούνται.

## 06/12/2026 — TABLE_SERVICE · QR καταστήματος · ASSIGNED /root

Κλάδος υλοποίησης: `fix/table-service-qr`. Ρητή έγκριση Χρήστου για QR που ανοίγει το Store Mode του επιλεγμένου καταστήματος. Η είσοδος με προσωπικό PIN, τα δικαιώματα, η αποστολή γύρου και η εξόφληση στο POS χρησιμοποιούν την υπάρχουσα ροή. QR: NOT TESTED. Καμία αλλαγή σε υφιστάμενη ανάθεση ή αποδοχή του TABLE_SERVICE. [Πεδίο και έλεγχος](CHANGES/2026-12-06-table-service-store-qr-claim.md).

Το PR #4560 προσθέτει το QR του επιλεγμένου καταστήματος στο BackOffice. Το CI 47691189132 πέρασε στο προηγούμενο head `7784b524`. Εκκρεμούν πλήρες CI στο νέο head, εγκατάσταση και φυσική δοκιμή QR/PIN σε δύο καταστήματα. [Υλοποίηση και αποδοχή](CHANGES/2026-12-06-table-service-store-qr-source.md).

## 06/12/2026 20:40 Europe/Athens — Νέες ιδέες ν2 · μία εικονική FUND01 / POS02setuppending

/root,ίδιαcashανάθεση. Μετάρητήέγκριση/4555green12082/maind22f:μίαOwner→POS01ενίσχυση2€μεαιτίαFUND01. ΠρινPOS01cash0/count0,μετάcash2/inflows-ownerIN2/count1/movement1,opening/sales-total/expenses/cardsIRIS0·MAIN4,75€/1/last16:37αμετάβλητο,combined4,75→6,75. Θετικόμήνυμα/κλειδωμένοsubmit,μίαledgerκίνηση20:40. [Μέρος34](CHANGES/2026-12-06-new-ideas-v2-34-funding-result.md). Setupμόνο,όχιpairedtransferPASS. Μετάgreen/mainμίαεγκεκριμένηενεργοποίησηPOS02,ασφαλέςloginκαινέοbeforeπρινinitial3€. ΚαμίαεπανάληψηFUND01/κλείσιμο/άδεια/stock/fiscal/CapDriver. Άλλοιowners/PASSδιατηρούνται.

## 06/12/2026 20:36 Europe/Athens — Νέες ιδέες ν2 · POS01 συνδέθηκε / αρχικό0 / transferOPEN

/root, ίδιαcashανάθεση. ΘετικόΧειριστής1/tab14/καλάθι0/ουρά0· υπάρχουσαPOS01βάρδια20:34:25με0€/0κινήσεις. ΑνεξάρτητοBO17δύοενεργά:POS01όλα0,MAIN4,75€/1/last16:37/λοιπά0. Καμίαsubmittransfer· read-onlyφόρμασωστόPOS01/MAIN. Η manualβάρδιαδενείχεμετρημένοbeforeκαιδενπαρουσιάζεταιPASS. [Μέρος33](CHANGES/2026-12-06-new-ideas-v2-33-zero-opening.md). Εγκρίθηκε ρητά συγκεκριμένηεικονικήOwnerενίσχυση2€αντίinitial2€,δενεκτελέστηκε· μετάgreen/mainφρέσκιαεπιβεβαίωσηίδιωνποσώνπρινμίαfund01· ανεξάρτητασυνεχίζεταιτοεγκεκριμένοlinkPOS02. ΠροηγούμεναPASS/owners/όριαδιατηρούνται.

## 06/12/2026 — Νέες ιδέες ν2 · LAB-POS-01 ενεργοποιήθηκε / προσωπικό PIN pending

/root, ίδιαcashανάθεση. Μετά4553/green12075/main5380 και ρητήLABέγκριση: έναΝέοlink/κανονικόΆνοιγμασεαυτόPC, θετικόbindingLAB-POS-01 στοtab14. LABPOS2→POS01PINrequest απορρίφθηκε πρινυποβολή απόautoreviewmismatch· αντίστοιχοςΧειριστής1 επιλέχθηκε και secureloginαπάντησεΛανθασμένοPIN. Καμίανέαβάρδια/χρήματα/stock/άδεια/mapping/CapDriver και κανέναδεύτεροlink. [Μέρος32](CHANGES/2026-12-06-new-ideas-v2-32-terminal-one.md). Επόμενο προσωπικήείσοδοςΧειριστή1 στοήδηενεργοποιημένοPOS01, έπειτα νέοfreshbaseline πρινopening2€. Λοιπάsetup/μεταφορέςOPEN/NOTTESTED, προηγούμεναPASS/ownersδιατηρούνται.

## 06/12/2026 20:19 Europe/Athens — Νέες ιδέες ν2 · cash setup πριν / OPEN

/root, ίδια ανάθεση. Μετά νέα είσοδο άνοιξε κανονικά η λίστα υπαρχόντωνLAB-POS-01/02· παλιό403 ιστορικό, καμίαauthsourceαλλαγή. Ρητή έγκριση μόνοLAB για νέαlinks/δύοεικονικέςαρχικές2€/3€/χωριστές1€μεταφορέςπροςMAIN. ΦρέσκοBO μόνοMAIN4,75€/1/last16:37, λοιπά0. Κανέναsetup/transferακόμη. [Μέρος31](CHANGES/2026-12-06-new-ideas-v2-31-cash-setup.md). Μετάgreen/main κανονικάlinks/login, νέοfreshbaseline πρινκάθεάνοιγμα/μεταφορά. Άλλεςάδειες/καταστήματα/CapDriver/owners/PASS διατηρούνται.

## 06/12/2026 20:15 Europe/Athens — Νέες ιδέες ν2 · μεταφορά ταμείου OPEN / πρόσβαση τερματικών

/root, συνέχεια ίδιας cash ανάθεσης. Μετά κανονική ασφαλή είσοδο, θετικό PlatformAdminUI αλλά Εγκαταστάσεις/Τερματικά σωστούLAB απορρίφθηκε με403/«Δεν υπάρχει δικαίωμα». Report b7769911… επιβεβαίωσε installation-terminals/device-routing. Δεν έγινε καμία μεταφορά/setup/άδεια ή οικονομικήπράξη και δεν υπάρχει φρέσκο baseline/PASS. [Μέρος30](CHANGES/2026-12-06-new-ideas-v2-30-cash-access.md). Επόμενο κανονική αποκατάσταση πρόσβασης από υπάρχον session/access owner, μετά φρέσκο συγκεκριμένο LAB setup/μετρήσεις. Όλα προηγούμεναPASS/άλλοιowners διατηρούνται· κανένα auth bypass ή νέαπαράλληληανάθεση.

## 06/12/2026 19:23 Europe/Athens — Νέες ιδέες ν2 · πλοήγηση scoped LAB PASS

/root, ίδια bounded dependency4/5. PR4545/head244ce7f8/fullCI12049 και main0f4dd1f87/fullCI12053 όλα5SUCCESS· guard4791/RenderLIVE19:11:24/ανεξάρτητο exacthealth. Φρέσκος SuperAdmin στο σωστόLAB:4 κύκλοι Suppliers→Orders→Suppliers χωρίςreload/κενήπροβολή, κάθεβήμα μόνοσωστόsuitevisible/selectedLAB. Πριν/μετά MAIN4,75€/1/last16:37, ownstock2/retail2,50,controlstock1/retail1,20,supplier7,84€/10,85 αμετάβλητα. Καμία νέα επιχειρησιακή πράξη. ManualκαιδίσελιδοPDFversion2 ενημερώθηκαν. [Μέρος29](CHANGES/2026-12-06-new-ideas-v2-29-navigation-pass.md). Οι παλιότερες OPEN/AWAITING για αυτή τη συγκεκριμένη πλοήγηση είναι ιστορικές· λοιποί owners/επτά εργασίες/φυσικόςεκτυπωτής παραμένουν με τα όριά τους.

## 2026-12-06T18:32+02:00 — #4546 · Ενιαίο Price Checker · ASSIGNED /root

Συνέχεια #4547 στον κλάδο `feature/price-compliance-4546`. Στο υπάρχον BackOffice → Price Checker μπαίνουν έλεγχος τιμής POS και καρτελακίων, κατάλογος ψυγείου από φωτογραφία ή QR/σάρωση barcode και ο επίσημος κανονισμός. Υφιστάμενη σάρωση και εκτύπωση επαναχρησιμοποιούνται. Έξι τοπικές δοκιμές των αρχικών κανόνων επιτυχείς. Ενσωμάτωση, εγκατάσταση και LAB εκκρεμούν. [Πεδίο και κριτήρια](CHANGES/2026-12-06-price-compliance-4546-claim.md).

## 06/12/2026 — Νέες ιδέες ν2 · source πλοήγησης AWAITING LAB

/root, ίδια bounded dependency4/5. Claim4544/003800e30 πριν source. Ένας strip capture listener αποχωρεί από PO και για μεταγενέστερο Suppliers button, με native handlers/selected store/permissions/writers/4532 αμετάβλητα. Native actual integration OWNER/SUPER_ADMIN απέτυχε πριν και περνά μετά. Batches26/26 και31/31 χωρίς FAIL/SKIP, Workbuild/TABLE_SERVICE PASS. FullCI/main/exactrelease και πραγματική read-only LAB εναλλαγή εκκρεμούν. Προστατευμένα01/02 και labels δεν επαναλαμβάνονται. [Μέρος28](CHANGES/2026-12-06-new-ideas-v2-28-navigation-source.md). Κανένα συνολικό functional PASS.

## 2026-12-06T17:16+02:00 — Νέες ιδέες ν2 · διόρθωση εναλλαγής πινάκων ASSIGNED

/root, ίδια scopes4/5 και καταγεγραμμένη dependency του Μέρους26. Μόνο PO αποχώρηση προς μεταγενέστερο κουμπί Suppliers στο ίδιο module strip. LAB FAIL κρυμμένων πινάκων επιβεβαιωμένο· current main29a6052 περιέχει νέο supplier-first4532 που διατηρείται. Καμία επιχειρησιακή επανάληψη/stock/πληρωμή/άδεια. Claim πριν source, native integration και fullCI/exact release/read-only LAB απαιτούνται. [Μέρος27](CHANGES/2026-12-06-new-ideas-v2-27-navigation-claim.md). Όλοι άλλοι owners/PASS/όρια παραμένουν.

## 06/12/2026 15:58 Europe/Athens — Νέες ιδέες ν2 · Ετικέτες scoped LAB PASS

/root, ίδια scopes4/5. Verified LIVE4725301 / mainCI12019 όλα5SUCCESS / guard4783 / Render dep-dcamd70jo6nc73bt4rtg. Ήδη υπάρχοντα CREDIT01/02: χωριστά FINAL→INVOICED μία φορά, stock0→1→2 και δύο PURCHASE15:49:34/15:55:50, supplier5,58→6,71→7,84€, MAIN6,90€/3 και controlstock1 αμετάβλητα. NEW1 στο01 και Changed1 στο02, δύο οπτικά σωστά αντίτυπα2€/2,50€, παλιό01 διάβασε φρέσκια2,50€. Scoped UI PASS, όχι φυσικός Zebra/scanner ή γενικό ρόλων/καταστημάτων. Πλοήγηση Παραγγελίες→Προμηθευτές OPEN: αντίθετες κλάσεις απόκρυψης επιβεβαιωμένες, κανονική reload ανακτά· καμία επανάληψη καταχώρισης. Δίσελιδο PDF barcode/ετικετών αποθηκεύτηκε version1. [Μέρος26](CHANGES/2026-12-06-new-ideas-v2-26-label-lab-result.md), [μετρημένη παρτίδα](CHANGES/2026-12-06-new-ideas-v2-25-label-lab-baseline.md). Νεότερη αυτή η καταγραφή για το δοκιμασμένο σκέλος· ιστορικό AWAITING INSTALL παρακάτω δεν είναι τρέχον. Υπόλοιπα επτά εργασιών/άλλοι owners διατηρούνται.

## 06/12/2026 — Ετικέτες από τιμολόγηση POS

/root/labels · [Ανάθεση και κριτήριο LAB](CHANGES/2026-12-06-pos-invoice-label-print.md).

## 06/12/2026 — Νέες ιδέες ν2 · Barcode PASS / ετικέτες AWAITING INSTALL

/root, ίδια scopes4/5. NEW01 και explicit EXISTING02 στο ίδιο SKU100028984/barcode9906120600025: μία καρτέλα/ένα barcode, retail2€, stock0/κινήσεις0, controlstock1 και MAIN6,90€/count3 αμετάβλητα. Μόνο το συγκεκριμένο UI εύρος έχει PASS. PDF barcode ετοιμάστηκε και αποθηκεύτηκε. Διόρθωση prepared NEW:4539/head5172f1e/fullPRCI12011 όλα5 SUCCESS,7721 tests/7717 PASS/0 FAIL/4 optional SKIP+8 recovery PASS, main4af41144. MainCI12019/4725301 όλα5 SUCCESS. Guard4783 trigger SUCCESS / Render dep-dcamd70jo6nc73bt4rtg LIVE15:45:42, ανεξάρτητο /api/health exact4725301· το12016 superseded/cancelled. [Φρέσκο πριν/παρτίδα](CHANGES/2026-12-06-new-ideas-v2-25-label-lab-baseline.md). Θετική προεπισκόπηση/φυσικός Zebra OPEN. [Μέρος24](CHANGES/2026-12-06-new-ideas-v2-24-label-installation.md),[πριν/μετά barcode](CHANGES/2026-12-06-new-ideas-v2-23-existing-match-baseline.md).

## 06/12/2026 14:28 Europe/Athens — Νέες ιδέες ν2 · ένα CREDIT πρόχειρο / πριν barcode save

/root, ίδιοscope4/5. Baseline4534/6702b8db/CI11999πρινμίαupload-submit. ΝέοLAB-V2-BC-20261206-01:ακριβέςφίλτρο0→1,NEW+1/net1€/gross1,13€,1σωστήφυσικήγραμμή,ίδιες3POSκινήσεις/MAIN6,90€/δικέςτουπληρωμές0€. Linebcc58416…μεκενόbarcode/stock0/retail0. Read-onlyέλεγχος9906120600025,ρητόNEW/retail2€/ΔΟΚΙΜΑΣΤΙΚΑ/ΕΙΔΗ13%. Δενπατήθηκεconfirm·επόμενομίααποθήκευσημετάδημοσίευσηbaseline. ΚανένασυνολικόPASS. [Μέρος21](CHANGES/2026-12-06-new-ideas-v2-21-barcode-save.md).

## 06/12/2026 14:23 Europe/Athens — Νέες ιδέες ν2 · barcode baseline / NOT TESTED

/root, ίδιος owner4/5. Νέα κανονική είσοδος LABPOS2 στο δικό μας POS57· καλάθι/ουρά0. Φρέσκο ίδιο POSshift22/11 11:51:23 με3 κινήσεις μετρητών συνολικά6,90€ και μηδενικές δικέςτου πληρωμές/έξοδα· BO58 μόνοMAIN συμφωνεί. Επόμενο ένα συνθετικό CREDIT upload01 χωρίς πληρωμή/stock. Καμία μεταβολή ακόμη, θετικό barcode/ετικέτες NOT TESTED. [Μέρος20 — αναγνωρισμένο επόμενο βήμα και όρια](CHANGES/2026-12-06-new-ideas-v2-20-barcode-lab.md).

## 06/12/2026 13:07 Europe/Athens — Νέες ιδέες ν2 · legacy συνεδρία / scoped LAB UI PASS

/root, ίδια ανάθεση ετικετών και barcode. Runtime70ca0821 / PR4527, sourceCI11987, mainCI11988 και guard4772, ακριβής εγκατάσταση. Baseline PR4528 / main86268a03 πριν τη μία κανονική επιστροφή στο Super Admin. Στο LAB51/53 ο ανοικτός native διάλογος ετικετών αποσύρθηκε: μόνο μήνυμα επανεισόδου, open/modal0, εστίαση στο «Άνοιγμα Backoffice». Νέα LAB πρόσβαση δεν αναβίωσε την παλιά φόρμα. Το Enter έφερε φρέσκο σωστό LAB και επανάνοιξε το ίδιο τιμολόγιο/ετικέτες. MAIN6,90 € / count3 / κινήσεις3, ίδια4 INVOICED / net8,05 / gross9,98 και SKU LAB-NO21-COMPARE-01 stock2 με ίδιες τιμές. Καμία επιχειρησιακή ή οικονομική καταχώριση, αλλαγή δικαιωμάτων ή AI billing. Ενημερώθηκε το manual και αποθηκεύτηκε ελεγμένο μονοσέλιδο PDF. Μόνο η συγκεκριμένη ροή UI πέρασε· κεντρικό BACKOFFICE-SESSION-01 με ίδιο ιδιοκτήτη/OPEN, λοιποί ρόλοι, barcode persistence, θετική εκτύπωση και φυσικός Zebra OPEN. [Μέρος19 — baseline και πραγματικό αποτέλεσμα](CHANGES/2026-12-06-new-ideas-v2-19-session-installation.md).

## 06/12/2026 — Daily Bite · Κεντρική κατανάλωση αποθέματος ανά επιλογή καφέ

Η καρτέλα παρασκευής απέκτησε ορισμό ποσότητας για κάθε ήδη συνδεδεμένη επιλογή. Ο κατάλογος εμφανίζει και τα ενεργά υλικά αποθήκης Daily Bite και τα αναλώσιμα που χρησιμοποιούνται ήδη στις συνταγές. Πέρασε ο τοπικός έλεγχος 0/4/8 g. CI, εγκατάσταση και ενιαία πώληση LAB εκκρεμούν. [Καταγραφή](CHANGES/2026-12-06-daily-bite-modifier-stock-editor.md).

## 06/12/2026 — Price Checker · Εναλλαγή κάμερας

[Δοκιμή Διαδόχου](CHANGES/2026-12-06-price-checker-camera.md). [Κάδρο και ταχύτητα σάρωσης](CHANGES/2026-12-06-price-checker-responsive-scan.md). [Ορατή τιμή και μπροστινή κάμερα](CHANGES/2026-12-06-price-checker-visible-result.md).

## 06/12/2026 — Κατηγορίες εξόδων σε POS και BackOffice

[Κοινός κατάλογος και αναφορά εξόδων](CHANGES/2026-12-06-shared-expense-categories.md). [Κάδρο και ταχύτητα σάρωσης](CHANGES/2026-12-06-price-checker-responsive-scan.md). [Ορατή τιμή και μπροστινή κάμερα](CHANGES/2026-12-06-price-checker-visible-result.md).

## 06/12/2026 — Μαζική αρχειοθέτηση προχείρων myDATA

[Υλοποίηση και έλεγχος](CHANGES/2026-12-06-mydata-bulk-archive.md).

## 05/12/2026 23:34 Europe/Athens — Νέες ιδέες ν2 · POS επιστροφή τοπικά / δικαίωμα επανήλθε

/root, ίδια ανάθεση. LABPOS2 δημιούργησε ένα πρόχειρο23:28:21 και οριστικοποίησε τοπικά την ίδια ΔΑ-ΕΠ-03574E3D9A72548FF0A6: FINALIZED_LOCAL/NOT_SUBMITTED, ορατό blocked provider reference. Baseline πριν κάθε πράξη δημοσιεύτηκε με4521/b4723a8c και4522/637dc209, πράσινο docs CI. Stock1/ledger21/control−2/ledger2/MAIN6,90€/count3 αμετάβλητα πριν/μετά. Αντικατάσταση δεν εκτελέστηκε: πραγματικό picker χωρίς διαθέσιμες μηδενικές γραμμές ίδιου supplier/store. Πραγματική έκδοση/αφαίρεση BLOCKED PROVIDER. Προσωρινό supplierReturnsPos true μόνο με νέα έγκριση, μετά επανήλθεfalse· όλα αρχικά checkbox ίδια, fresh POS request απορρίφθηκε/κουμπί αποσύρθηκε, τελικό καλάθι0/ουρά0. Δύο καταστροφές Μέρους13 ολοκληρωμένες, δεν επαναλαμβάνονται. Κανένα συνολικό τελικόPASS. [Μέρος16 — IDs, μετρήσεις, όρια και επόμενη ασφαλής πράξη](CHANGES/2026-12-05-new-ideas-v2-16-pos-return-result.md).

## 05/12/2026 23:20 Europe/Athens — Νέες ιδέες ν2 · δύο υπόλοιπες καταστροφές LAB

/root, ίδια ανάθεση. Πραγματικός LAB POS2, ίδιο store/SKU1, μία Φθορά23:16:01 (33e5d82a…) και μία Λάθος παρασκευή23:19:47 (732b00b5…). Δημοσιευμένο fresh baseline πριν από κάθε πράξη: PR4518/4519, πράσινο docs CI και merge. Stock3→2→1, ledger19→20→21/διαφορά0/διπλές0· controlSKU2−2/2 αμετάβλητο. MAIN6,90€/count3/κινήσεις3/τελευταία23:03 αμετάβλητα, λοιπά0€. Τρεις χωριστές αιτίες στην αναφορά με συνολική αξία αναφοράς3,60€, όχι είσπραξη. Sourcebd579dbbd/fullmainCI11954/livehealth verified. Δεν επαναλαμβάνονται οι πράξεις. Οι δύο υποβολές ολοκληρώθηκαν· raw fiscal/physical printing/δεύτερο terminal και ευρύτερη αποδοχή OPEN. Επόμενο επιστροφές POS με νέο πριν/permission readback, provider BLOCKED. [Μέρος13 — μετρήσεις, IDs και όρια](CHANGES/2026-12-05-new-ideas-v2-13-two-reasons-result.md).

## 05/12/2026 — Διόρθωση επιβεβαίωσης κάρτας FTEXT

[Ριζαρείου POS 01](CHANGES/2026-12-05-ftext-existing-card-confirm.md).

## 05/12/2026 — Αρχειοθέτηση προχείρων myDATA

[Αλλαγή και έλεγχος](CHANGES/2026-12-05-mydata-draft-archive.md).

## 05/12/2026 17:20 Europe/Athens — Νέες ιδέες ν2 · μία πραγματική Καταστροφή Λήξη

/root, ίδιος owner. Baseline4509/ede745 δημοσιεύτηκε πριν το ένα submit17:18:12, source1687/CI11928/guard4749/Renderlive verified. LABPOS2, SKU LAB-EXCEL-20260909-01: stock4→3, ledger18→19/διαφορά0/διπλές0, reference f9c9e161-938a-473f-ac23-b7dd0b68e11a. ControlSKU2 stock−2/ledger2 αμετάβλητα. MAIN count/κινήσεις0, cash/card/IRIS/έξοδα/σύνολο όλα0€ πριν/μετά. Νέα οικονομική γραμμή Λήξη/1PIECE/LABPOS2/reference1,20€· το άγνωστο κόστος μένει Μη διαθέσιμο. Δεν επαναλαμβάνεται αυτή η πράξη και δεν επαναφέρεται stock για διάγνωση. Φυσική εκτύπωση/raw flags/δεύτερο terminal/άλλες αιτίες και ευρύτερα ν2 παραμένουν OPEN, κανένα συνολικό τελικό PASS. [Μέρος09 — ακριβές αποτέλεσμα, όρια και συνέχεια](CHANGES/2026-12-05-new-ideas-v2-09-lab-result.md).

## 05/12/2026 16:10 Europe/Athens — Νέες ιδέες ν2 · αιτίες Καταστροφής / INSTALLED

/root με4βοηθούς. PR4503/main4635e5af1, CI11920/11921 όλα5/5SUCCESS και guardedRender4747 2/2SUCCESS. ExactRenderlive/health4635e5af1, πραγματική οθόνη LAB POS2 με τις3αιτίες μόνο στην Καταστροφή· κάθε επιλογή συμπληρώνει την αιτιολογία και απαιτεί επιβεβαίωση. Δεν έγινε business submit, τελικό καλάθι κενό. Παραδόθηκαν απλές οδηγίες PDF. Πλήρης μετρημένη stock/financial αποδοχή και λοιπά ν2 παραμένουν OPEN, κανένα νέο τελικό PASS. [Μέρος07 — ακριβή τεκμήρια και επόμενο βήμα](CHANGES/2026-12-05-new-ideas-v2-07-installation.md).

## 05/12/2026 — Νέες ιδέες ν2 · αιτίες στην Καταστροφή / IN PROGRESS

## 05/12/2026 — Νο 7 · Συνδεδεμένα παραστατικά πληρωμών

Οι συμφωνημένες πληρωμές προμηθευτών εμφανίζονται χωρίς εκκρεμότητα έγκρισης ταμείου. [Έλεγχοι](CHANGES/2026-12-05-cash-report-matched-draft.md).


/root, ίδια ανάθεση με τρεις βοηθούς. Ρητή διόρθωση ιδιοκτήτη: Λήξη, Φθορά, Λάθος παρασκευή στην υπάρχουσα Καταστροφή, χωρίς αλλαγή των λογιστικών κανόνων Φύρας. [Μέρος05 — scope, προηγούμενος έλεγχος δικαιωμάτων και υπόλοιπα](CHANGES/2026-12-05-new-ideas-v2-05-destruction.md). Claim δημοσιεύτηκε στο main με #4502. Κανένα νέο τελικό LAB PASS.

## 05/12/2026 — Ημερομηνία έκδοσης στα πρόχειρα αγορών

[Διάγνωση και αλλαγή εμφάνισης](CHANGES/2026-12-05-purchase-invoice-issue-date.md).

## 05/12/2026 03:28 Europe/Athens - Νέες ιδέες ν2 / δικαιώματα και POS επιστροφές - INSTALLED / AWAITING LAB

/root με 4 βοηθούς. Το PR4498 εγκαταστάθηκε στο ακριβές b3e921807. Πλήρες PR/main CI11900/11901 και guarded Render4740: SUCCESS, ανεξάρτητο health200/ok=true. Δικαιώματα ενεργειών PARTNER ανά κατάστημα και POS επιστροφές/αντικαταστάσεις με supplierReturnsPos, ασφαλή retry και σύνδεση χωρίς δεύτερη κίνηση. Παραδόθηκε απλό PDF. Το σημείο6 παραμένει BLOCKED PROVIDER, το hosted LAB και οι ευρύτερες πράξεις εκτός catalogue παραμένουν OPEN. Κανένα τελικό PASS. [Πλήρης καταγραφή και επόμενο βήμα](CHANGES/2026-12-05-new-ideas-v2-03.md).

## 05/12/2026 — Νέες ιδέες ν2 · υλοποίηση δικαιωμάτων και POS επιστροφών / AWAITING CI

/root με τέσσερις βοηθούς. Configurable PARTNER store actions, νέο operator permission supplierReturnsPos και scoped create/list/finalize/exchange από POS, immutable retries και no-stock link. Πάροχος BLOCKED, hosted LAB NOT TESTED. [Τρέχον μέρος 03](CHANGES/2026-12-05-new-ideas-v2-03.md).

## 05/12/2026 — Νέες ιδέες ν2 · δικαιώματα συνεταίρου και POS επιστροφές

Συνέχεια /root με τέσσερις βοηθούς, NOT TESTED. Νέα ρητή απαίτηση για configurable πλήρη δικαιώματα PARTNER και επιστροφές/αντικαταστάσεις από POS με operator permissions. [Ανάθεση και όρια](CHANGES/2026-12-05-new-ideas-v2-03.md).

## 04/12/2026 22:01 Europe/Athens — Νέες ιδέες ν2 · INSTALLED / AWAITING LAB

- 05/12/2026 · Νο 16 · [Καθαριότητες – Εκκρεμότητες στο Chat](CHANGES/2026-12-05-chat-cleaning-tasks.md). Εκκρεμεί LAB.

/root, συνέχεια #4492/#4493. Κοινός κώδικας1–5/7 εγκαταστάθηκε στο ακριβές f1ff525a με fullPR/mainCI και guarded deploy SUCCESS, ανεξάρτητο health200/oktrue. Το6 παραμένει BLOCKED PROVIDER. Ασφαλής σύνδεση SuperAdmin2FA και ενιαία hostedLAB/Zebra αποδοχή εκκρεμούν. Κανένα τελικό PASS. [Νεότερη καταγραφή και οδηγίες PDF](CHANGES/2026-12-04-new-ideas-v2-02.md).

## 04/12/2026 — Νέες ιδέες ν2 · Υλοποίηση / AWAITING CI και LAB

Συνέχεια #4492 με τέσσερις βοηθούς. Το μικρό [ενεργό μητρώο ν2](CHANGES/2026-12-04-new-ideas-v2-01.md) περιέχει τις επτά αναθέσεις, την τρέχουσα πρόοδο και τα ακριβή υπόλοιπα. Οι παλιές αναθέσεις διατηρούνται. Κανένα νέο LAB PASS.

## 04/12/2026 — Διάγνωση λήψης Megasoft

[Καταγραφή](CHANGES/2026-12-04-megasoft-receiving-diagnostic.md). [Διάγνωση ανακατεύθυνσης](CHANGES/2026-12-04-megasoft-redirect-diagnosis.md).

## 04/12/2026 — Κοινές μορφές παρόχων myDATA

Κοινή ενημέρωση για όλες τις σελίδες MyWorkStation. Οι επαληθευμένες μορφές λήψης προστίθενται στο κοινό μητρώο παρόχων για όλα τα καταστήματα. Πρώτη διόρθωση η μορφή Megasoft InvoiceLink. [Καταγραφή](CHANGES/2026-12-04-central-mydata-provider-formats.md).

## 03/12/2026 — Νο 7 · Τεκμηρίωση πληρωμών ταμείου

/root · [Διόρθωση και έλεγχοι](CHANGES/2026-12-03-diadoxou-cash-payment-evidence.md).

## 03/12/2026 — Λυκόβρυση · πρωτότυπα και πρόχειρα myDATA

Επιβεβαιώθηκαν νέες λήψεις και εντοπίστηκαν εκκρεμότητες ανά μορφή παρόχου. Προτεραιότητα σε συμβατούς συνδέσμους και στα τιμολόγια με λιγότερες προσπάθειες. [Checkpoint](CHANGES/2026-12-03-lykovrysi-mydata-original-queue.md).

## 03/12/2026 — Λυκόβρυση · κατηγορίες αποθήκης καταχωρισμένες

Με καθαρή προβολή του BackOffice Λυκόβρυσης καταχωρίστηκαν οι 27 ζητημένες κύριες κατηγορίες και 72 ενεργές υποκατηγορίες. Διασταύρωση στην παραγωγή: όλες οι ζητημένες κατηγορίες έχουν υποκατηγορία, 5 υποκατηγορίες εγγυοδοσίας, 6 μη αποθηκευτικές υποκατηγορίες υπηρεσίας και μηδέν καταχωρισμένα προϊόντα. Η πρώτη νέα εγγραφή επιβεβαιώθηκε στη Λυκόβρυση πριν συνεχιστούν οι υπόλοιπες. Λειτουργική επιβεβαίωση myDATA και Μητρώου ΑΑΔΕ από πραγματική λήψη και αναζήτηση ΑΦΜ. Εκκρεμούν η πρόσβαση υπευθύνου, ο έλεγχος καταχώρισης με τον λογαριασμό παράδοσης και η εγκατάσταση του #4485 με την τελική δοκιμή δύο καρτελών. Πεδίο παράδοσης: BackOffice για καταχώριση ειδών.

## 03/12/2026 — Price Checker · QR ζεύξης

[Υλοποίηση και αποδοχή](CHANGES/2026-12-03-price-checker-pairing-qr.md).
## 03/12/2026 — Λυκόβρυση · ανεξάρτητη φόρμα κατηγοριών

Το #4482 είναι στην παραγωγή. Η παλιά φόρμα κατηγοριών χρειάζεται ξεχωριστή απομόνωση συνεδρίας. [Checkpoint](CHANGES/2026-12-03-category-installer-company-scope.md).

## 03/12/2026 — Ενεργοποίηση Price Checker ως module

/root · [Price Checker ανά κατάστημα](CHANGES/2026-12-03-price-checker-module.md).

## 03/12/2026 — Λυκόβρυση · απομόνωση συνεδρίας εμπορικού BackOffice

Διόρθωση δρομολόγησης αιτημάτων της αποθήκης μετά από αλλαγή εταιρείας σε άλλη καρτέλα. 21 unit tests πέρασαν. CI, εγκατάσταση και LAB εκκρεμούν. [Checkpoint](CHANGES/2026-12-03-commerce-workspace-company-scope.md).

## 03/12/2026 — Λυκόβρυση · αστοχία εταιρικού περιβάλλοντος και αποκατάσταση Daily Bite

Η κατηγορία «Καφέδες» επιβεβαιώθηκε στη Λυκόβρυση. Μετά από αλλαγή του κοινού εταιρικού περιβάλλοντος του browser, η ανοικτή οθόνη Λυκόβρυσης έγραψε 26 νέες κατηγορίες και 5 υποκατηγορίες στο Daily Bite. Επιβεβαιώθηκαν μηδενικές συνδέσεις με είδη. Απενεργοποιήθηκαν μέσω της κανονικής εφαρμογής αποκλειστικά οι 31 νέες εγγραφές. Η παραγωγή επιβεβαιώνει 0 ενεργές από τις 26 κατηγορίες και 0 ενεργές από τις 5 υποκατηγορίες. Διατηρήθηκε το ιστορικό.

Στον κώδικα ο `CommerceLauncher` διαβάζει σε κάθε αίτημα το token από κοινό `localStorage`, ενώ η επιλεγμένη εγκατάσταση παραμένει δεμένη με την οθόνη. Οι διαδρομές κατηγοριών χρησιμοποιούν την εταιρεία του token. Εκκρεμεί επαλήθευση ασφαλούς απομόνωσης πριν από νέες μαζικές εγγραφές Λυκόβρυσης. Τελική αποδοχή εκκρεμεί.

## 03/12/2026 — ALL DAY STORES Λυκόβρυσης · ανάληψη και προέλεγχος παραγωγής

Υπεύθυνος /root. [Ανάληψη](../docs/roadmap/OPEN_WORK_TRACKER.md) και [πλήρης εντολή Work](https://chatgpt.com/space/page_ce0b490996bc8191b500cb4871185d5e). Επαληθεύτηκε στην παραγωγή το μοναδικό ενεργό κατάστημα της εταιρείας, Enterprise ACTIVE, με μηδέν καταχωρισμένα προϊόντα και χωρίς δημοσιευμένη διάταξη POS. Η παραγωγή απάντησε healthy στο `5edbd89b`, με τη διόρθωση μονάδων συνταγών #4472 στο ιστορικό του εγκατεστημένου κώδικα. Η διαθέσιμη σύνδεση προς την πραγματική βάση επιτρέπει ανάγνωση. Η καταχώριση μέσω της εφαρμογής εκκρεμεί μέχρι να υπάρξει εξουσιοδοτημένη συνεδρία Super Admin. Επόμενο βήμα η αποθήκη, με κατηγορίες, υποκατηγορίες και είδη καφέ χωρίς αρχικό απόθεμα. LAB και ενεργοποίηση εκκρεμούν.

## 03/12/2026 — Διατήρηση λιανικής καταστήματος στην καταχώριση αγοράς

/root · [Διόρθωση τιμών](CHANGES/2026-12-03-preserve-store-retail-on-invoice.md).

## 03/12/2026 — Δικαιώματα οριστικής καταχώρισης και ταξινόμησης ειδών στο POS

/root · [Δικαιώματα χειριστή](CHANGES/2026-12-03-pos-purchase-invoice-rights.md).

## 03/12/2026 — Daily Bite · κατηγορίες αποθήκης και κουμπί POS

Καταχωρίστηκαν οι υποκατηγορίες κυλικείου και δημοσιεύτηκε η ομάδα «Προϊόντα διατίμησης». Εκκρεμεί αποδοχή στο φυσικό POS και ταξινόμηση των υπόλοιπων ειδών. [Καταγραφή](CHANGES/2026-12-03-daily-bite-taxonomy-receipt.md).

## 03/12/2026 — Daily Bite · μονάδες αποθέματος συνταγών

Το PR #4472 διορθώνει τη μετατροπή ποσοτήτων παρασκευής για είδη αποθήκης σε κιλά και λίτρα. [Έλεγχοι](CHANGES/2026-12-03-daily-bite-recipe-stock-units.md).

## 03/12/2026 — Νο 8–9 · LAB PASS κουμπιού σύγκρισης χειριστή POS

Ο LAB POS 2 επιβεβαίωσε εμφάνιση, προεπισκόπηση, ανάκληση και απομόνωση δεύτερης εκχώρησης. Οι δοκιμαστικές ρυθμίσεις επανήλθαν. Η μηνιαία απογραφή Νοεμβρίου έχει οκτώ παραστατικά χωρίς επιβεβαιωμένη ημερομηνία έκδοσης. [Τεκμήρια και εκκρεμότητες](CHANGES/2026-12-03-no8-no9-hosted-lab-acceptance.md).

## 03/12/2026 — Νο 8–9 · Μερική αποδοχή LAB

Επιβεβαιώθηκαν σύγκριση Backoffice, προεπισκόπηση εκτύπωσης, Excel και παραστατικό, καθώς και πραγματική παραλαβή της ειδοποίησης αύξησης και των δύο συνθετικών αναφορών. Εκκρεμούν ο χειριστής σε δύο καταστήματα, η μηνιαία απογραφή και οι προγραμματισμένες παραλαβές. [Τεκμήρια](CHANGES/2026-12-03-no8-no9-hosted-lab-acceptance.md).

## 03/12/2026 — Netlink · αναγνώριση συνδεδεμένης πλήρους επιστροφής

Συνέχεια #4455 /root. [Διόρθωση και έλεγχοι](CHANGES/2026-12-03-netlink-linked-full-reversal.md).
## 02/12/2026 — Ετικέτες τιμολογίου, Price Checker και αντικλεπτικές πύλες · AWAITING CI / LAB

Πρώτη ενοποιημένη υλοποίηση στους τέσσερις κλάδους της ανάθεσης #4464.

- Ταμπελάκια από οριστικοποιημένο τιμολόγιο για νέα είδη και αλλαγές λιανικής, με έλεγχο ενεργής τιμής πριν από εκτύπωση.
- Price Checker με κάμερα, έως τέσσερις ονομασμένες συσκευές ανά κατάστημα και διαγραφή αποτελέσματος στα 30 δευτερόλεπτα ή στο επόμενο scan. Εφάπαξ διασύνδεση 300 €.
- EAS RF/AM με συμβάντα πύλης στο POS και ιστορικό στο BackOffice.
- RFID με εγγραφή μοναδικού EPC, έλεγχο πληρωμής στο POS και ειδοποίηση εξόδου. Εφάπαξ διασύνδεση αντικλεπτικής λύσης 500 €, με χωριστή κοστολόγηση εξοπλισμού και εγκατάστασης.

Εκκρεμούν πλήρες CI, LAB με Zebra και tablet, επιλογή και σύνδεση πραγματικού εξοπλισμού EAS/RFID, και αποδοχή της αντιστοίχισης πληρωμής RFID σε όλες τις υποστηριζόμενες ροές POS. Η διασύνδεση με Video Audit παραμένει ανοιχτή.

[Checkpoint](CHANGES/2026-12-02-retail-shelf-tools-source.md).

## 02/12/2026 — Αναζήτηση ειδών Internet σε POS και BackOffice / AWAITING CI

- 03/12/2026 · [Android Chat Super Admin · διατήρηση σύνδεσης](CHANGES/2026-12-03-android-chat-admin-remembered.md). Τοπική υλοποίηση. Εκκρεμούν GitHub, Android CI, υπογραφή και δοκιμή συσκευής.

[Καταγραφή και αποδοχή](CHANGES/2026-12-02-pos-backoffice-internet-search.md).

## 02/12/2026 21:46 Europe/Athens — Ταμπελάκια, Price Checker και αντικλεπτικές πύλες · ASSIGNED - /root

Κεντρικός συντονισμός: /root, κλάδος `feat/retail-shelf-tools`. Ανεξάρτητες αναθέσεις:

- `/root/labels`: προτάσεις ετικετών Zebra από οριστικοποιημένο τιμολόγιο για νέα είδη και αλλαγές λιανικής.
- `/root/price`: Price Checker ανά κατάστημα με έως τέσσερα tablet, κάμερα, ενεργή τιμή POS και εκκαθάριση μετά από 30 δευτερόλεπτα ή επόμενο scan. Εφάπαξ διασύνδεση 300 €.
- `/root/eas`: συμβάν πύλης EAS RF/AM ανά κατάστημα, ώρα και πύλη, με ειδοποίηση POS.
- `/root/rfid`: ταυτοποίηση EPC ανά τεμάχιο και διασταύρωση με επιτυχή πληρωμή POS. Εφάπαξ διασύνδεση αντικλεπτικής λύσης 500 €, με χωριστή κοστολόγηση εξοπλισμού και εγκατάστασης.

Κατάσταση: ανάθεση και προέλεγχος. Εκκρεμούν κώδικας, δοκιμές και αποδοχή με εξοπλισμό.

[Checkpoint](CHANGES/2026-12-02-retail-shelf-tools.md).

## 02/12/2026 — Συμβατότητα ελέγχου CI για τον επιλογέα ειδών SET

Ο έλεγχος του επιλογέα αναζητά το πεδίο από την ορατή ετικέτα μετά το #4459. [Καταγραφή και έλεγχοι](CHANGES/2026-12-02-inventory-set-picker-ci.md).

## 02/12/2026 — Νο 9 · Ειδοποίηση μόνο για αύξηση τελικής τιμής αγοράς / ASSIGNED /root

Η μείωση έκπτωσης καταγράφεται στα Συμβάντα. Μόνο η αύξηση συγκρίσιμης καθαρής τελικής τιμής ενεργοποιεί email. 40 στοχευμένοι έλεγχοι πέρασαν. Εκκρεμούν πλήρες CI, διάθεση και αποδοχή LAB. [Καταγραφή και κριτήρια](CHANGES/2026-12-02-final-purchase-price-alert.md).

## 02/12/2026 — Δικαιώματα POS σε εκχωρημένα καταστήματα / AWAITING CI

Από την ίδια καρτέλα εργαζομένου γίνεται σύνδεση υπάρχοντος χειριστή ή προσθήκη POS για πρόσθετο κατάστημα της εταιρείας. [Ανάληψη, έλεγχοι και εκκρεμότητες](CHANGES/2026-12-02-workforce-pos-assigned-stores.md)

## 02/12/2026 — Βοηθός τιμολογίου POS / Αντιστοίχιση στο Πρόχειρο / AWAITING CI

Συνέχεια #4447. [Καταγραφή και έλεγχοι](CHANGES/2026-12-02-staff-invoice-match-in-draft.md). Εκκρεμεί αποδοχή Υπευθύνου στη Διαδόχου.

## 02/12/2026 — REMOTE #4248 / SERVER INSTALLED / WINDOWS UPDATE + OWNER TEST OPEN

PR #4250 merged fa61a37; full PR/main and Windows checks passed, normal guard46869177692 succeeded, independent health verifies exact live source. Matching verified Windows package and one-page Greek update/acceptance guide prepared. Owner must update Agent and personally test harmless Notepad input, stability beyond six minutes and STOP. Physical USER FAIL remains OPEN; retained original owner, no overall/manual PASS. [Release receipt](CHANGES/2026-12-02-remote-input-release.md).

## 02/12/2026 — REMOTE #4248 / continuation / AWAITING LAB

PR #4250 synchronized with main; prior full and Windows CI green. Review reproduced frame-age budget extension and corrected total monotonic age including server age and heartbeat wait. Fresh exact-head CI required; physical input/disconnect USER FAIL remains OPEN. Retained existing owner.

## 25/11/2026 — REMOTE #4248 / Ριζαρείου εικόνα LIVE αλλά εντολές FAIL / BEFORE SOURCE

Owner-directed continuation, existing POS-ATTENDED-REMOTE-02 assignment retained. Branch `fix/remote-rizareio-frame-freshness-20261125`, checkpoint `CHECKPOINTS/CHANGES/2026-11-25-remote-rizareio-input.md`. Read-only audit: attended connection 19:42:40Z, DEVICE_STOP 19:48:38Z; no fixed expiry and no proof of manual STOP. Bounded source fix planned for cross-clock frame freshness gate, with fail-closed original input security. Do not touch remote Windows consent or production, no real desktop/finance input. Native CI and physical owner retest required; PASS NOT TESTED.

## 02/12/2026 — Ενιαία καρτέλα δικαιωμάτων εργαζομένου / AWAITING CI

Από «Προσωπικό & Πρόγραμμα → Εργαζόμενοι → Δικαιώματα» διαχειρίζεσαι POS και Backoffice στην ίδια καρτέλα. Υπάρχει ρητή σύνδεση ήδη καταχωρισμένου λογαριασμού. [Ανάληψη, έλεγχοι και εκκρεμότητες](CHANGES/2026-12-02-workforce-unified-access.md)

## 03/12/2026 — Νο 7 · Μισθοδοσία POS στην ημερήσια αναφορά

Ανοιχτό το #4478. [Έλεγχοι και εκκρεμότητες](CHANGES/2026-12-03-pos-payroll-cash-report.md).

## 06/12/2026 — Καταχώριση μισθοδοσίας ανά εργαζόμενο

[Καταχώριση από POS και BackOffice, υπάρχουσα αναφορά και αποδοχή LAB](CHANGES/2026-12-06-ledger-payroll-employee.md).


## 06/12/2026 — Νο 7 · Προεπισκόπηση email ταμείων

[Διόρθωση φόρτωσης και έλεγχοι](CHANGES/2026-12-06-cash-email-preview-loading.md).

## 02/12/2026 — Νο 7 · Ώρα και περιεχόμενο πρωινής αναφοράς

Το #4436 πέρασε το CI πριν την ενσωμάτωση των νεότερων αλλαγών του main. [Καταγραφή](CHANGES/2026-12-02-cash-morning-available-shifts.md).

## 02/12/2026 — Νο 8 / Σύγκριση προμηθευτών από POS / AWAITING CI

Από «Προσωπικό & Πρόγραμμα → Εργαζόμενοι → Δικαιώματα POS» δίνεται το δικαίωμα της σύγκρισης στο κατάστημα βάσης ενός ήδη συνδεδεμένου χειριστή. [Καταγραφή και εκκρεμότητες](CHANGES/2026-12-02-supplier-comparison-pos.md).

## 02/12/2026 — NEGATIVE-MARGIN-WARNINGS-01 / timeout κοινού ελέγχου / AWAITING CI

Συνέχεια #4440. Ο κοινός έλεγχος POS και Backoffice περιορίζει την ανάγνωση ιστορικών διορθώσεων κόστους σε μία σάρωση του επιλεγμένου καταστήματος. [Μέτρηση και έλεγχοι](CHANGES/2026-12-02-negative-margin-timeout.md). LAB και παραγωγή εκκρεμούν.

## 02/12/2026 — Νο 8 / Κουμπί σύγκρισης στο Backoffice υπαλλήλου / AWAITING CI

Συνέχεια #4427/#4434. Η Σύγκριση Προμηθευτών ανοίγει απευθείας από την κεφαλίδα επιλεγμένου καταστήματος για υπαλλήλους με το ήδη ανατεθειμένο δικαίωμα. [Καταγραφή](CHANGES/2026-12-02-staff-supplier-comparison-shortcut.md). Η αποδοχή με πραγματικό λογαριασμό υπαλλήλου εκκρεμεί.

## 02/12/2026 — Νο 8 / Ομαδοποίηση εκτύπωσης Σύγκρισης Προμηθευτών / AWAITING CI

Συνέχεια #4427. Κάθε είδος εκτυπώνεται σε χωριστή ενότητα, με διαφορές ανά μονάδα από τη χαμηλότερη έγκυρη τιμή της επιλεγμένης βάσης. [Καταγραφή](CHANGES/2026-12-02-supplier-comparison-print-grouping.md). Η αποδοχή εκτύπωσης στο κατάστημα εκκρεμεί.

## 01/12/2026 — Νο 14 / Πρόταση όλων των προμηθευτών / SOURCE

Συνέχεια #4193. Αυξήθηκε το όριο πρότασης και προχείρου. CI και αποδοχή καταστήματος εκκρεμούν. [Καταγραφή](CHANGES/2026-12-01-no14-large-proposal.md).

## 01/12/2026 — Νο 7 / Πρωινή αναφορά ταμείων με εκκρεμότητες / AWAITING CI

Συνέχεια της ενεργής ανάθεσης αυτόματων email από /root. Η πρωινή ενημέρωση των 08:00 περνά από τους υπάρχοντες ελέγχους αποστολής και αναφέρει ελλείψεις βαρδιών, κλεισίματος ή ρύθμισης τερματικού όταν είναι ενεργή η ροή δύο σταδίων. [Checkpoint](CHANGES/2026-12-01-no7-cash-morning-holds.md). LAB και ενεργοποίηση εκκρεμούν.

## 30/11/2026 — #4393 / Συγκεντρωτική αποτίμηση / LIVE, μερικός έλεγχος LAB

- 01/12/2026 · [Άνοιγμα παραστατικού σύγκρισης προμηθευτών](CHANGES/2026-12-01-supplier-comparison-invoice-preview.md) · Περιορισμένη συνέχεια της υπάρχουσας ανάθεσης, /root. NOT TESTED στο LAB.

Η #4411 εγκαταστάθηκε στο Render, έκδοση `9565e5ec`. Πλήρες CI του PR και του main, και έλεγχος υγείας της ακριβούς έκδοσης επιτυχείς. Στο LAB συμφωνούν οθόνη, PDF, Excel και προεπισκόπηση εκτύπωσης ως Super Admin. Εκκρεμούν οι προσωπικοί ρόλοι και η παράδοση email. [Καταγραφή και οδηγίες](CHANGES/2026-11-30-inventory-valuation-delivery.md).

## 30/11/2026 — #4393 / Συγκεντρωτική αποτίμηση / SOURCE AWAITING CI

Ανάληψη #4409 στο main. PDF, Excel, εκτύπωση, χειροκίνητο email και ιστορικό στην υφιστάμενη συγκεντρωτική αναφορά. Δεν αλλάζουν ποσότητες, κόστος, τιμολόγια και κατάσταση απογραφής. [Checkpoint](CHANGES/2026-11-30-inventory-valuation-delivery.md). LAB και Render εκκρεμούν.

## 30/11/2026 20:29 Europe/Athens — #4393 / Συγκεντρωτική αποτίμηση απογραφών / ASSIGNED /root

Κλάδος υλοποίησης `feat/inventory-valuation-delivery-4393`. Στενή ανάθεση για εξαγωγή PDF/Excel, εκτύπωση, χειροκίνητη αποστολή συνημμένων σε επιλεγμένους παραλήπτες και ιστορικό μόνο της υπάρχουσας συγκεντρωτικής αποτίμησης. [Checkpoint](CHANGES/2026-11-30-inventory-valuation-delivery-claim.md). Αναμονή συγχώνευσης της ανάληψης πριν από αλλαγές εφαρμογής.

## 30Nov2026 - POS invoice review display and quantity feedback

Owner /root. Compact invoice margin warning and explicit invalid quantity feedback. See CHECKPOINTS/CHANGES/2026-11-30-pos-invoice-review-feedback.md.

## 30Nov2026 - Staff invoice margin preflight

Production SQLSTATE 25006 verified. Delegated preflight preserves grant locks and store filters. Focused regression passed; CI and release pending. See CHECKPOINTS/CHANGES/2026-11-30-staff-invoice-margin-read.md.

## 30/11/2026 — Κοινός κανόνας ενημερωτικού PDF μετά από κεντρική ενεργοποίηση

Ρητό νέο αίτημα ιδιοκτήτη, με διευκρίνιση «Και τι κάνει». Προστέθηκε κοινή υποχρέωση για όλες τις σελίδες/λογαριασμούς: κάθε κεντρική ενεργοποίηση λειτουργίας/αλλαγής χρήσης συνοδεύεται από απλό PDF για χειριστές και ιδιοκτήτες, με τι κάνει, ποιοι το χρησιμοποιούν, πού βρίσκεται, βήματα, παράδειγμα και ουσιαστικές οδηγίες. AGENTS.md και COMMON_WORK_RULE.md συμφωνούν. Μόνο κανόνας τεκμηρίωσης/παράδοσης· καμία αλλαγή εφαρμογής, τιμών, αποθέματος, δικαιωμάτων ή email. Checkpoint CHANGES/2026-11-30-central-activation-operator-pdf-rule.md. Άλλοι owners/scopes διατηρούνται.

## 30Nov2026 - Shared BackOffice and POS shelf labels - SOURCE / AWAITING CI

Retained owner /root. Claim #4384 merged 34ee27d. Archive toolbar opens the shared label dialog for the selected store with delegated products.print gating. Frontend build, Chromium 50-scan fixture and five focused tests passed locally. Full CI, release and physical print remain open. See CHECKPOINTS/CHANGES/2026-11-30-backoffice-shelf-labels.md.

## 30Nov2026 - Central POS shelf label batches - SOURCE / AWAITING CI

Retained shelf label owner /root. Claim #4382 merged fffdb45. Shared 14.5pt fitted descriptions and selected-store POS scan list for 1-50 labels, with one print command after all images decode. Frontend build and four focused checks passed locally. Full CI, deployment and physical print remain open. See CHECKPOINTS/CHANGES/2026-11-30-shelf-label-batch.md.

## 30/11/2026 — Invoice/margin incident · OWNER CONFIRMED

Owner reply after installed22d42f1 and LAB opening/report checks: «Είναι οκ..». Limited user confirmation of the reported incident correction; prior physical-operator acceptance reminder is superseded only for this reported issue. No new terminal/operator/save/financial/stock/monthly-mail evidence was supplied; wider scopes and peer owners remain unchanged. Checkpoint CHANGES/2026-11-30-invoice-vat-table-regression.md; invoice manual synchronized. No repeat transaction requested.

## 30/11/2026 — Margin report: installed selected-store read observed

Retained /root. User asks about margin after invoice read fix. Same installed22d42f1, authenticated SuperAdmin at selected LAB: Financial Reports → Είδη με αρνητικό margin returned3rows/1page normally, current cost/net-retail/difference/margin and native item options. No price/stock/save/mail operation. Read-availability observation only; actual POS operator, financial source completeness and monthly delivery remain open. Checkpoint CHANGES/2026-11-30-invoice-vat-table-regression.md; invoice manual adds this narrow navigation.

- 30/11/2026 · [Προετοιμασία email σύγκρισης](CHANGES/2026-11-30-supplier-comparison-email-draft.md) · 17 τοπικοί έλεγχοι PASS.

## 30/11/2026 — Invoice matching VAT read regression · INSTALLED / operator acceptance OPEN

Retained /root. PR4377 merged22d42f1; full exact PR46371352881/main46374416192 SUCCESS (7543serverPASS/0FAIL/4existingSKIP,8backupPASS; all5jobs). Guarded deployment46376398152 SUCCESS, Render dep-dc6ik85g1s2s73cms6a0 LIVE; independent exact health22d42f1. Actual SuperAdmin LAB existing FINAL invoice opened, matching search and VAT/category controls loaded; returned without saving. Before/after1line/net0.4750/gross0.5890/FINAL unchanged; original updatedAt retained. Manual documents this limited read/open/cancel observation. Actual Diadoxou operator save/financial/stock acceptance NOT TESTED; no broader Gate/role closure or peer scope change. [Checkpoint](CHANGES/2026-11-30-invoice-vat-table-regression.md). Next: physical POS refresh and operator confirmation, without invoice/payment replay.

# 30/11/2026 — Invoice matching VAT relation regression / AWAITING CI AND RELEASE

Retained /root negative-margin owner, branch fix/invoice-vat-table-20261130. Real user FAIL at Diadoxou: invoice opening returns internal error. Runtime82e4808, Render logs30Nov07:03:15UTC: PostgreSQL42P01 relation VatDepartment does not exist, readOrderDetail purchase-orders.js278. Canonical existing table is ManagementVatDepartment; three new margin reads and three synthetic fixtures used the wrong name. Bounded correction changes only those relation names, preserving company/store joins and original economics/writers. Existing assignment retained; other invoice/permission/report owners unchanged. No schema/data/stock/payment/grant change or transaction replay. Checkpoint CHANGES/2026-11-30-invoice-vat-table-regression.md. No LAB/USER PASS.

## 29/11/2026 — Νο 7–9 · Κλείδωμα στην εφαρμογή των δύο αναφορών του LAB · ASSIGNED /root

[Καταγραφή πηγής και δοκιμών](CHANGES/2026-11-29-report-installer-lock-retry-source.md). Ο προέλεγχος στην παραγωγή πέρασε. Η εφαρμογή σταμάτησε στο κλείδωμα της εγγραφής LAB, με διατήρηση του V4. Η τοπική διόρθωση επαναλαμβάνει μόνο το συγκεκριμένο παροδικό σφάλμα. Εκκρεμούν πλήρες CI και επαλήθευση στο LAB.

## 29/11/2026 — Νο 7–9 · Εγκατάσταση αναφορών με την τρέχουσα αντιστοίχιση γραμμών POS · ASSIGNED /root

[Καταγραφή πηγής και δοκιμών](CHANGES/2026-11-29-report-ocr-guard-compatibility-source.md). Ο αυθεντικός προέλεγχος LAB επέστρεψε 503 λόγω νεότερης συνάρτησης συγχρονισμού POS OCR. Ο ενημερωμένος τοπικός προέλεγχος δέχεται τον κατάλογο που παρατηρήθηκε στην παραγωγή. Εκκρεμούν πλήρες CI, νέα εγκατάσταση και αυθεντικός προέλεγχος.

## 29/11/2026 — Νο 7–9 · Συμβατότητα αυτόματων αναφορών με προκαταβολές · ASSIGNED /root

Ο πραγματικός προέλεγχος του LAB επέστρεψε 503. [Καταγραφή πηγής και δοκιμών](CHANGES/2026-11-29-report-deposit-catalogue-source.md). Η τοπική μετάβαση με τους δύο επιπλέον πίνακες πέρασε σε πραγματικό απομονωμένο PostgreSQL. Εκκρεμούν πλήρες CI, νέος προέλεγχος και ενεργοποίηση στο LAB.

## 29/11/2026 — Νο 7–9 · Συμβατή εγκατάσταση απογραφής και ειδοποιήσεων τιμολογίου · ASSIGNED /root

Συνέχεια του /root, κλάδος `fix/report-composite-transition-20261129`. Ρητός προέλεγχος και μετάβαση από το καταγεγραμμένο σύνθετο V4 στο αντίστοιχο σύνθετο V6, αρχικά στο υπάρχον LAB. Απομονωμένο PostgreSQL και συμβατότητα PASS. Πλήρες CI, προέλεγχος LAB, ενεργοποίηση και παράδοση εκκρεμούν. [Ανάληψη και έλεγχοι](CHANGES/2026-11-29-report-composite-transition.md).

## 28/11/2026 — Νο 7 · Χειρόγραφα της επιχειρησιακής ημέρας στο αυτόματο email

Συνέχεια 29/11, /root, `fix/cash-notebook-email-20261129`. [Ενότητες αποθηκευμένου τετραδίου στο ημερήσιο email](CHANGES/2026-11-29-no7-notebook-email-sections.md). Η αντιστοίχιση παραμένει προς έλεγχο. 116 έλεγχοι Node και 3 PostgreSQL PASS. Πλήρες CI και νέα προγραμματισμένη παράδοση εκκρεμούν.

- [Διόρθωση επιλογής συνημμένων](CHANGES/2026-11-28-auto-cash-paper-business-day-source.md) · 85 στοχευμένοι Node και 4 PostgreSQL έλεγχοι PASS. Πλήρης έλεγχος έκδοσης και πραγματική αποστολή εκκρεμούν.
- [Καταγραφή και ανάληψη](CHANGES/2026-11-28-auto-cash-paper-business-day.md) · Σύγκριση προμηθευτών ενεργή στις ρυθμίσεις 8 καταστημάτων. Στενή συνέχεια του /root για το φίλτρο συνημμένων στο αυτόματο email. Πραγματική μηνιαία παράδοση και μεταβάσεις απογραφής και ειδοποίησης τιμολογίων εκκρεμούν.

## 28/11/2026 — Νο 7–9 · Αυτόματο email εξαιρούμενων γραμμών τιμολογίου

- [Έλεγχοι και υπόλοιπα](CHANGES/2026-11-28-invoice-stock-exclusion-automatic-mail.md) · 73 Node και 14 PostgreSQL PASS σε απομονωμένες δοκιμές. Εγκατάσταση και πραγματική παράδοση εκκρεμούν.

## 28/11/2026 — Νο 7–9 · Έξι παραλήπτες και μηνιαία email ανά κατάστημα

- [Έλεγχοι και υπόλοιπα](CHANGES/2026-11-28-all-store-automatic-mail-source.md) · 81 τοπικοί έλεγχοι PASS. CI, εγκατάσταση και LAB εκκρεμούν.

## 28/11/2026 21:09 Αθήνας — Νο 7–9 · Αυτόματα email σε όλα τα καταστήματα · ASSIGNED /root

- 29/11, 15:51 Αθήνας · [Ενεργοποιημένες ρυθμίσεις παραγωγής](CHANGES/2026-11-29-automatic-mail-eight-stores-live.md) και στα οκτώ εμπορικά καταστήματα. Επιβεβαιώθηκαν ταμεία, σύγκριση προμηθευτών, αποτελέσματα προσφορών και απογραφής και ειδοποιήσεις AI. Εκκρεμούν η μηνιαία σύνοψη απογραφής, οι ειδοποιήσεις γραμμών τιμολογίων και η αντίστοιχη πραγματική παράδοση.

- [Ανάληψη και πεδίο αλλαγής](CHANGES/2026-11-28-all-store-automatic-mail-claim.md). BEFORE SOURCE / NOT TESTED.

## 30/11/2026 — Νο 09 · Κεντρική ανάγνωση παρόχων myDATA

Επέκταση του αυτόματου συγχρονισμού για τα ενεργά καταστήματα. [Τεχνική καταγραφή](CHANGES/2026-11-30-central-mydata-providers.md).

## 28/11/2026 — Νο 09 · Αυτόματα πρόχειρα myDATA στο LAB

Συνέχεια της ανάθεσης 09 για Parochos.gr και iNVOsign. Τοπική υλοποίηση από XML και έλεγχοι. Εγκατάσταση και δοκιμή LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-28-mydata-provider-xml-drafts.md).

## 28Nov2026 — Shelf label product/barcode/price layout — INSTALLED / AWAITING OWNER PRINT

- 28/11/2026 · [Ιστορικό πληρωμών προμηθευτών](CHANGES/2026-11-28-supplier-payment-correction-history.md).

Independent owner expansion: no store heading, product at top, compact barcode bottom left, large complete price bottom right, matching supplied shelf-label reference. Existing 27Nov readability owner /root continued; Citizen device owner unchanged. Claim #4325 green/main before source; source #4326/full PR and main CI green. Combined449b748 full CI46166166601 and guarded46168050751 SUCCESS; exact healthy449b748 and served renderer PNG identical to reviewed preview. Physical print/scanner acceptance OPEN / ASSIGNED /root. [Checkpoint](CHANGES/2026-11-28-shelf-label-layout.md). [Pending](../docs/roadmap/PENDING_WORK_2026-11-28_SHELF_LABEL.md).

## 28/11/2026 — Αναζήτηση είδους και δεξί κλικ στην Αναλυτική / ASSIGNED / BEFORE SOURCE

Owner /root / feat/sales-product-search-actions-20261128, same page continuation of #4311/#4318. User explicitly extends all five SalesAnalysisSuite tabs with product search and item-row context actions for product card and purchases. Independent expansion; historical-cost/hourly/report/POS/inventory owners retain other scopes. Before-source only: NOT TESTED / NOT INSTALLED. [Checkpoint](CHANGES/2026-11-28-sales-product-search-actions.md).

## 27/11/2026 — Διανομή υπογεγραμμένου Android Chat 0.1.19 — LAB

- 28/11/2026 · [Υπογεγραμμένο Android Chat 0.1.20](CHANGES/2026-11-28-android-chat-020-publication.md).

Δημοσίευση του ελεγμένου APK από το signing run 46067143226. [Checkpoint](CHANGES/2026-11-27-chat-android-019-distribution.md).

## 27/11/2026 23:48 Athens — branding and sales fields / TECHNICALLY INSTALLED / AWAITING USER VISUAL

Owner /root / fix/myworkstation-visible-branding-20261127 retained. #4311 merged c16d5694; full PR CI46068024100 and exact main CI46070545528 SUCCESS. Guarded release46072139313 / Render dep-dc4vj8jl550s73e3gaug live; health exact c16d5694 and served application entry verified. Existing LAB report read-only presentation observed, no business operation or financial LAB/USER PASS declared. Both source scopes complete. Only common owner visual acceptance remains; next action: full refresh and inspect selected-store Sales/items. No duplicate source assignment. [Checkpoint](CHANGES/2026-11-27-visible-branding.md).

## 27/11/2026 — branding + sales fields / source prepared / AWAITING CI

Owner /root retained. Claim4310 merged6e4ba424 before edits. Visible competitor copy removed; protocol/path/import identity preserved. Existing historical-cost reader unchanged; explicit store-scoped detailed items/categories/results, full-source cap validation, genuine missing-cost states and Athens calendar daily averages/CSV. 61 focused PASS + separate10 native PostgreSQL PASS; build PASS before final print CSS. Full CI/release/visual acceptance pending; no functional/manual PASS. [Checkpoint](CHANGES/2026-11-27-visible-branding.md).

## 27/11/2026 — ASSIGNED /root — branding and sales-item completeness

Explicit owner approval covers public code/docs publication. Bounded visible-copy cleanup and selected-store sales metadata/cost/daily-average display; existing writers, fiscal/auth/store/cost invariants and other owners preserved. Claim before source, NOT TESTED/NOT INSTALLED. [Scope](CHANGES/2026-11-27-visible-branding.md).

## 27/11/2026 — Απογραφή, μισθοδοσία, μηδενισμός αποθήκης και Chat — LAB

Τέσσερις αλλαγές BackOffice για δοκιμή πριν την παραγωγή. [Checkpoint](CHANGES/2026-11-27-inventory-payroll-chat-workflows.md).

## 27/11/2026 — Καταστροφές / Ιδιοκατανάλωση στις Οικονομικές αναφορές

ASSIGNED /root. INSTALLED: source #4308, green full PR/main CI; exact healthy runtime f66e1db. Both inside-panel report reads observed in controlled LAB support. AWAITING GROUPED LAB for ordinary Owner/Manager rights, independent totals and first scheduled monthly delivery. [Checkpoint](CHANGES/2026-11-27-financial-consumption.md). [Ανεξάρτητο μητρώο](../docs/roadmap/OPEN_WORK_TRACKER_FINANCIAL_CONSUMPTION_2026-11-27.md).

## 27/11/2026 — FINANCIAL-CONSUMPTION-01 — ASSIGNED /root

- 27/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών προβολών](CHANGES/2026-11-27-no5-company-read-delegation.md).
- 27/11/2026 · Νο 5 · [Πρόσθετες εταιρικές προβολές](CHANGES/2026-11-27-no5-more-company-reads.md).
- 28/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών προβολών προϊόντος](CHANGES/2026-11-28-no5-product-read-delegation.md).
- 28/11/2026 · Νο 5 · [Επανεκχώρηση προβολών καρτέλας προϊόντος](CHANGES/2026-11-28-no5-product-detail-reads.md).
- 28/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών τιμών και αγορών προϊόντος](CHANGES/2026-11-28-no5-product-price-purchase-reads.md).
- 29/11/2026 · Νο 5 · [Επανεκχώρηση προβολών Observer και διακίνησης](CHANGES/2026-11-29-no5-logistics-read-delegation.md).
- 29/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών προβολών χονδρικής](CHANGES/2026-11-29-no5-wholesale-read-delegation.md).
- 29/11/2026 · Νο 5 · [Επανεκχώρηση προβολών προμηθευτών και πελατών](CHANGES/2026-11-29-no5-party-reads.md).
- 29/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών αναφορών Ιδιοκτήτη](CHANGES/2026-11-29-no5-owner-report-reads.md).
- 29/11/2026 · Νο 5 · [Επανεκχώρηση προβολών εταιρικών ρυθμίσεων](CHANGES/2026-11-29-no5-config-reads.md).
- 30/11/2026 · Νο 5 · [Επανεκχώρηση εταιρικών λειτουργικών αναφορών](CHANGES/2026-11-30-no5-operational-report-reads.md).
- 30/11/2026 · Νο 5 · [Επανεκχώρηση αναφορών αποθέματος και παραστατικών](CHANGES/2026-11-30-no5-inventory-report-reads.md).
- 30/11/2026 · Νο 5 · [Επανεκχώρηση υπόλοιπων εταιρικών αναφορών](CHANGES/2026-11-30-no5-remaining-report-reads.md).

Branch `feat/financial-consumption-20261127`. Explicit owner request: Καταστροφές and Ιδιοκατανάλωση INSIDE existing Οικονομικές αναφορές; purchase and sale values, SuperAdmin/Owner and separately authorized Manager; monthly analysis in the existing monthly store email and configured recipients. Owner approved publication in this existing public repository on 27/11 after the disclosure question.

Independent additive scope. Preserve financial sales, existing POS consumption writers, stock/fiscal, dispatch controls and other assignments. Before source: merge claim green/main. Then read-only selected-store endpoint, independent report permissions, historical approved purchase evidence without present-price substitution, recorded sale value, missing-value/limit disclosure, panel choices, immutable monthly cash-payload supplement through the existing delivery lifecycle. No new recipient or consent schema, activation, production DB write or diagnostic POS transaction.

Current evidence: NOT TESTED. Read instructions/current registries, financial25Nov and consumption31Oct checkpoints, automatic-report implementation. Existing sales and POS entry limited PASS retained. Require date/source/precision/limits/isolation/rights/revocation/UI-switch/monthly-payload tests, full CI, exact guarded release, grouped LAB. CI is not LAB PASS.

Checkpoint `CHECKPOINTS/CHANGES/2026-11-27-financial-consumption.md`. Next: merge claim before source.

## 27/11/2026 — Επιλέξιμα τιμολόγια στην αντιστοίχιση πληρωμής — LAB

Κοινός έλεγχος επιλεξιμότητας λίστας και προεπισκόπησης για την εργασία #4232. [Checkpoint](CHANGES/2026-11-27-manual-allocation-eligible-documents.md).

- 27/11/2026 · Ειδοποιήσεις αύξησης τιμής αγοράς και μείωσης έκπτωσης · [Checkpoint](CHANGES/2026-11-26-purchase-cost-increase-events.md).

## 26/11/2026 — Συμπλήρωση μερικής αντιστοίχισης πληρωμών — LAB

Επέκταση #4232 για εκκρεμείς πληρωμές προμηθευτών, υπάρχουσες κατανομές και τραπεζικό αποδεικτικό. [Checkpoint](CHANGES/2026-11-26-pending-supplier-allocation.md).

## 26/11/2026 — Χειροκίνητη αντιστοίχιση υπάρχουσας πληρωμής — LAB / AWAITING RELEASE

PR #4272 (αντικαθιστά #4235), εργασία #4232. Προεπισκόπηση, κατανομή με audit, επιλογή προμηθευτή και τιμολογίων, μόνο OWNER/SUPER_ADMIN. Προηγούμενο CI #11187 PASS με απομονωμένη PostgreSQL δοκιμή. CI #11272 PASS πριν τη νέα συγχώνευση του main. Η ίδια φόρμα συνδέθηκε στις Εκκρεμείς επιβεβαιώσεις ιδιοκτήτη. Εκκρεμούν CI της τελικής έκδοσης και LAB. Καμία εγκατάσταση ή αλλαγή παραγωγής. [Checkpoint](CHANGES/2026-11-26-manual-supplier-payment-allocation.md).

- 26/11/2026 · [Μετατροπή συσκευασίας σε πιστωτικά](CHANGES/2026-11-26-credit-note-pack-stock.md) · Εκκρεμεί LAB.

- 26/11/2026 · [Έλεγχος διπλών παραστατικών και ακύρωση πιστωτικού](CHANGES/2026-11-26-purchase-duplicate-actions.md) · Εκκρεμούν PostgreSQL και LAB.

- 26/11/2026 · [Ριζάρειο: χρόνος παραλαβής αποτελέσματος FTEXT](CHANGES/2026-11-26-ftext-result-received-at.md) · Εκκρεμεί μέτρηση μετά την εγκατάσταση.

- 26/11/2026 · [Ριζάρειο: ετοιμότητα στη διαδοχική πληρωμή](CHANGES/2026-11-26-ftext-consecutive-checkout.md) · Εκκρεμεί αποδοχή στο LAB.

- 26/11/2026 · [Ριζάρειο: προτεραιότητα πωλήσεων με έγκυρο STATUS](CHANGES/2026-11-26-ftext-valid-readiness-work-window.md) · Εκκρεμεί αποδοχή στο POS.

- 26/11/2026 · Νο 9 · Διαχείριση μηνιαίας σύνοψης απογραφής LAB · [Checkpoint](CHANGES/2026-11-26-no9-monthly-inventory-management.md).

## 26/11/2026 — Κάλυψη POS από παραλαβές

Προστέθηκε προτεινόμενη κάλυψη με επιλογή εφαρμογής ανά προμηθευτή και κατάστημα. Εκκρεμεί δοκιμή στην παραγωγή. Βλ. CHECKPOINTS/CHANGES/2026-11-26-pos-receipt-cadence.md.

- 25/11/2026 · [Ριζάρειο: ιστορικό STATUS 101 χωρίς τιμή InputLine](CHANGES/2026-11-25-ftext-status101-empty-inputline.md) · Εκκρεμεί αποδοχή στο POS.

- 25/11/2026 · [Ριζάρειο: αρχειοθέτηση ιστορικών STATUS 101](CHANGES/2026-11-25-rizareio-status101-archive.md) · Εκκρεμεί Windows CI και αποδοχή στο POS.

- 25/11/2026 · Ριζάρειο · [Ταχύτερη αρχειοθέτηση FText μεταξύ συναλλαγών](CHANGES/2026-11-25-rizareio-ftext-output-throughput.md) · Εκκρεμεί αποδοχή στο POS.

## 27Nov2026 — Price-label readability /root — INSTALLED / AWAITING OWNER PRINT

Source #4294/388c578 full CI46001286938 and exact main dc469c7 CI46003914361 SUCCESS; guarded46007060712 SUCCESS. Render dep-dc4oa4ei0phs73b0rttg LIVE15:28:31 Athens; exact public health and actual served minified renderer verified15:29:46. Larger product/price and compact barcode are installed centrally. Eight local real-browser/decoder/contract checks and client build PASS. New physical print/scanner readback remain OPEN; old user photo is not new acceptance. Retained Citizen device owner unchanged; no driver/settings/financial/Netlink changes. See `CHECKPOINTS/CHANGES/2026-11-27-label-readability-live.md`.

## 27Nov2026 — Price-label readability /root — SOURCE READY / AWAITING CI/LAB

Independent owner request after successful Acharnon Zebra output: larger product/price text, smaller barcode. Claim4293/1aa691ad green/main1b3457b before source; retained Citizen device/physical-acceptance owner is not reassigned. Shared raster label keeps exact per-store dimensions/PNG decode/explicit print/checksum/95 modules/scoping/Audit; product14pt with at most2lines, price22pt with full amount fitted, compact7mm bars and capped integer module width. No StorePosPanel, settings/device/fiscal/stock/price mutation. Node20 real minified Chromium8PASS0FAIL0SKIP; independent ZXing exact EAN at300dpi and203dpi with both resampling modes, five supported size cases including60x38/70x38.1/min/max, retained error/no-auto-print/XSS/tenant contracts. Build PASS. Earlier local system Chromium wrapper lacked its executable; pinned temporary Chromium143 resolved harness without weakening/skipping tests. Fresh physical layout/scanner acceptance still NOT TESTED. See `CHECKPOINTS/CHANGES/2026-11-27-label-readability.md` and `docs/roadmap/PENDING_WORK_2026-11-27_LABEL_READABILITY.md`.

## 26Nov2026 — Common Netlink RBS completion installed centrally /root — AWAITING USER

SourcePR4278 final237710e652757ea611d7837ca974dbe0e10057fd: fullCI45832944403 all5SUCCESS. Merged96278b0fce39c49bc6c9bd0c4696dc0d765e27f4 has identical tested treecf6b5e4a6d134aae6c5928cbb0c6a296cb7369e7. Render dep-dc43pjt6e07s73e3aot0 LIVE26Nov14:08:06UTC; exact public health ok/revision96278b0 verified. Common code for every configured/licensed RBS store: after native CASH close/acknowledged collection or persisted CARD YES+native completion; automatic0.50 per card, mixed goods/multiple cards, canonical scoped paid evidence, once-only issue and reviewed same-purchase recovery. No fake machine fiscal number. Existing ftext and employee initial-only PIN/no-reprint policies retained.145 local native/SQL/HTTP/mounted/regression tests0FAIL0SKIP and Node20buildPASS. Acharnon scoped read-only configuration/licence/online writer preflight confirmed, no agent purchase/PIN/financial mutation. Fresh physical/normal-sale/provider acceptance remains NOT TESTED. Earlier receipt-adapter-only blocker superseded by explicit owner native-RBS policy. /root retains scope. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-rbs-native-completion-live.md`.

## 26Nov2026 — Common Netlink RBS native completion /root — AWAITING CI/LAB

Owner explicitly requests the same native CASH close / CARD YES+close flow for ALL RBS stores, superseding the earlier ftext-only readiness assumption for RBS only. Claim4277 merged9f4cad6 before source. New server-only encrypted intent context binds authenticated terminal and lifecycle; current licensed signed/scoped writer readiness before selection. Actual SALE_COMMITTED RBS request, native sale/payment/audit, canonical original-manifest hash and CP1253 command hash rechecked under once-only claim. Explicit RBS_NATIVE_COMMIT provenance; no invented machine receipt number. Both background finalizers and ordinary continuation write the Netlink manifest. Responsible-reviewed UNKNOWN recovery binds original RBS evidence and completes the same paid purchase once, preserving ftext fingerprints. ftext verified receipt,0.50 allocation/mixed goods/multiple cards, UNKNOWN no-retry and employee first-only PIN delivery preserved. Local145 native/HTTP/mounted/regression tests PASS0skip; Node20 client build PASS. Full CI/central deploy/physical acceptance pending; no production purchase or financial mutation. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-rbs-native-completion.md`.

## 26Nov2026 — Acharnon Netlink mapped/catalogue LIVE PASS; RBS receipt adapter BLOCKED /root

Claim4275 merged before normal-UI setup. Two separate non-stock Netlink services created with reviewed0%/24% departments; automatic0.50 mapping saved. Actual no-issuance catalogue check PASS. Native before/after original goods/history/stock unchanged, new services zero movements, Netlink transactions0. Current runtime172c8c unchanged. Remaining concrete blocker: Netlink preflight/evidence requires verified fiscal receipt; current Acharnon RBS Writer acknowledges written commands without a verified receipt result, and no FiscalDocument evidence exists. Do not bypass or fabricate proof. /root retains Netlink boundary pending documented RBS receipt-return contract/sample; physical printer/new sale/provider station statement NOT TESTED. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-acharnon-configured-fiscal-blocker.md`.

## 26Nov2026 — Netlink operator visual USER PASS; Acharnon NOT READY /root

Owner confirms employee reprint is absent after refresh: narrow visual USER PASS on installed172c8c, not a fresh-sale/physical/provider-statement acceptance. Read-only Acharnon check finds active stored connection/module but no Netlink POS mapping; existing0.50 service/card goods track stock. Active RBS heartbeat is not complete readiness proof; fresh provider access/physical print untested. No state or financial change. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-acharnon-readiness.md`.

## 26Nov2026 — Netlink employee no-reprint installed centrally — AWAITING VISUAL ACCEPTANCE /root

PR4268 final5876386 passed full CI45817588068 all5SUCCESS, merged172c8c2 (same tested tree).71 targeted native/mounted tests PASS. Render dep-dc42dfvlk1mc739e6jng LIVE12:33:40UTC, exact health verified. Ordinary employee reprint is hidden and repeated PIN delivery is server-denied under row lock/historical audit; initial print submission is consumed even on uncertain print errors. Responsible exceptional reprint remains audited. New-card flag already enabled by prior d199718 config release; no env/schema/role/credential changes here. Original completed-card financial state, one provider dispatch and delivery count unchanged before/after; no agent production PIN read/purchase. Existing-card USER PASS retained; refreshed employee visual check and fresh normal purchase/physical/redemption/provider statement remain OPEN. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-voucher-no-reprint-live.md`.

## 26Nov2026 — Netlink employee no-reprint source — AWAITING RELEASE /root

Retained claim4267/30b50bf, newer explicit owner security policy supersedes employee saved-card reprint. Common catalog hides employee completed-card print action; server row-lock/legacy-audit gate allows only the initial unprivileged PIN delivery. Repeat requests403, responsible reprints get explicit audit mode/actor. Initial popup fallback remains, successful print action clears PIN state/button and duplicate callbacks are locked.71 native/HTTP/mounted tests PASS0skip, Node20 client build PASS. Full CI/release/live UI pending. New paid issuance flag now active from d199718 env release; no extra financial action. Existing one-card USER PASS retained, fresh-sale/physical/redemption acceptance OPEN. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-voucher-no-reprint-source.md`.

## 26Nov2026 — Netlink existing card issued; new-card activation ASSIGNED /root

26Nov2026 owner reports the existing card came out; supplied POS screenshots show Issued card, saved-card print dialog and Reprint same card under the normal operator. Scoped native read-only check confirms COMPLETED at11:47:39UTC, saved encrypted result, provider transaction present, exactly one recovery dispatch and one completion audit, one original payment and two original sale lines. No PIN/result text is exposed or copied into public source. This is a narrow USER PASS for existing paid-card fulfillment and saved-voucher UI; physical legibility/redemption/provider terminal statement and a fresh normal purchase are not independently verified.

Explicit owner instruction now requests new cards after the successful recovery. /root retains Netlink scope. Before-state: tested source4263/4139977, full CI45802678789 all5SUCCESS, installed af7998a; global NETLINK_ENABLE_EXECUTE=false and separate reviewed recovery=true. Authorized next action is merge-only service configuration NETLINK_ENABLE_EXECUTE=true, preserve every other variable including recovery, then deploy the existing tested source plus documentation and verify exact LIVE health/config. No provider purchase will be performed by the agent. New issuance is available only through existing licensed/scoped native paid checkout: automatic0.50 fee, mixed goods, verified cash/approved-card payment, fiscal receipt, bounded numeric provider ID and once-only dispatch remain mandatory. Legacy raw execute is mock-test-only in production, and UNKNOWN remains no-replay. No schema, privilege, PIN, credential or financial data rewrite. Activation and fresh normal purchase acceptance remain pending. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-new-issuance-activation.md`.

## 26Nov2026 — Netlink operator recovery installed centrally — AWAITING STORE ACCEPTANCE /root

PR4263/4139977 passed full CI45802678789 all5SUCCESS, merged af7998a (same tested source tree). Render dep-dc40uhd6e07s73drioa0 LIVE10:53:29UTC; exact public health ok/revision verified. 68 targeted native/mounted tests PASS. Any active same-store POS operator can complete a privileged-reviewed paid card across shifts; actual completing actor is audited and can reopen the same saved voucher. Review remains privileged; unrelated completed PINs stay isolated. Original paid intent/payment/fiscal/counts unchanged in read-only before/after; reviewed card still pending with no recovery dispatch/provider result. No role/PIN/env/schema/new sale changes. Actual operator fulfillment/provider charge/PIN/physical print remains OPEN. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-operator-recovery-live.md`.

## 26Nov2026 — Netlink operator-first reviewed paid recovery — AWAITING RELEASE /root

Any authenticated active same-store POS operator can complete a canonically reviewed already-paid recovery from another shift. Provider non-execution review remains privileged. Original operator/privileged users retain access; the actual winning recovery operator gains same saved voucher/reprint access, while other employees cannot retrieve that PIN. Atomic dispatch/completion audit records the completing actor. Mounted operator change discards old permissions/cards. Native SQL/HTTP and mounted suite: 68 PASS, zero skipped/failed; Node20 frontend build PASS. Full CI/deploy pending. No production execution, sale/payment/fiscal change or new-issuance flag change. Real store voucher/print acceptance remains OPEN. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-operator-recovery-source.md`.

##26Nov2026 — Netlink recovery installed; original paid card reviewed — OPEN /root

PR4257/651ba888 passed fullCI45793599247 all5SUCCESS, merged89cc197; Render dep-dc404vui0phs738op950 LIVE and exact health200/ok verified.66native targeted tests and client build PASS. New issuance remains OFF; separately gated reviewed paid recovery ON. Actual selected-store SuperAdmin/Full BackOffice review recorded one provider non-execution attestation and showed RECOVERY_READY with enabled fulfillment button. Read-only before/after preserves original encrypted intent hash, sale/checkout, dispatch, fiscal receipt, payment and lines; no provider dispatch/result/completion. Limited metadata review LIVE PASS only, manual synchronized. Actual card/PIN/provider statement/physical print OPEN; user must perform the final consequential fulfillment. Never recollect or create another sale for this paid card. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-paid-recovery-live.md`.

##26Nov2026 — Owner BackOffice entry for reviewed paid Netlink recovery

The selected-store owner BackOffice now mounts the same audited paid-recovery panel and saved-voucher hook after its authorized module/status check. No employee privilege or PIN change; it cannot add cards, create a checkout or bypass provider/payment/fiscal review. This addresses the observed lack of a privileged POS login in the selected store.66targeted native SQL/HTTP/mounted tests and Node20 frontend build PASS. Existing source db55 passed full CI45783983521 all5jobs; current exact-head combined CI is required. Actual production review/fulfillment remains NOT TESTED. Same /root and claim4256.

##26Nov2026 — Netlink provider-confirmed non-execution; audited paid recovery source — ASSIGNED /root

Provider now explicitly confirms the original request never arrived/executed, superseding the pending-email/external-result blocker in25Nov notes. Retained /root after claim4256/a28d786. Source adds privileged evidence/station-bound review and once-only fulfillment of the existing paid intent with preserved original identity/history, no new sale/payment/fiscal receipt, no schema addition. Separate recovery flag defaults closed; new issuance remains paused.66targeted native SQL/HTTP/mounted tests PASS,0FAIL/0SKIP, including atomic audit rollback and uncertain recovery no-repeat. Node20 frontend build PASS. Full CI/release/actual voucher acceptance pending; no production review/issuance performed. See `CHECKPOINTS/CHANGES/2026-11-26-netlink-paid-recovery-source.md`. Earlier live report/catalogue USER PASS remains narrow; real card/PIN printing NOT TESTED.

##25Nov2026 — Netlink numeric-ID correction installed; paid UNKNOWN remains OPEN /root

Source#4241 head d2b3dcc82a69ee609cff7c78fe2d6ebc047c79eb passed full CI45647815255 (all5jobs), merged d6694542c758636b4da7f7f39a39b481b3af43cb. Render dep-dc3h5sgu01pc73elbvlg LIVE; public health200/ok confirms exact revision. Native read-only verification confirms bounded provider sequence exists and is unconsumed; original paid UNKNOWN sale/receipt/dispatch record is unchanged. New issuance remains PAUSED. The user reports no corresponding card charge in the provider terminal's current daily report; this is user evidence, not provider final confirmation. No retry, new payment, refund, deletion or fiscal correction was performed. Await provider reconciliation and explicit authorization to transmit the prepared incident email. Next: obtain existing provider result/non-execution confirmation; never replay the UNKNOWN purchase. See `CHECKPOINTS/CHANGES/2026-11-25-netlink-unknown-correction-live.md`.

##25Nov2026 — Netlink real paid receipt, provider result UNKNOWN — OPEN /root

User reports a real cash checkout/fiscal receipt and correct separate card/service sale lines; provider issuance is UNKNOWN. No before-baseline financial delta was captured, so this is not a full LAB balance PASS. No confirmed provider PIN/charge result exists. NETLINK_ENABLE_EXECUTE was paused; pause deploy dep-dc3fur4ipgvc738itlk0 LIVE. Preserve the paid sale/receipt, frozen original request, provider dispatch identity and existing UNKNOWN status. No purchase/payment retry, new intent for this paid sale or inferred no-charge claim is permitted. Provider reconciliation is required.

Continuation branch `fix/netlink-unknown-request-id-20261125`: bound future provider IDs to seconds-sized numeric range using an atomic non-cycling SQL sequence, reject legacy oversized READY intents before payment/dispatch, expose scoped non-secret provider trace ID for support, and retain only safe HTTP status diagnostics. The28Aug provider email recommends seconds rather than millisecond/nanosecond timestamps; this is a compatibility correction, not proof of the historical exception's cause. Existing paid UNKNOWN intent must never be rewritten/resubmitted.63Netlink local tests PASS with isolated PostgreSQL18.7,0FAIL/0SKIP. Full CI/build/release pending. Existing catalogue/report printing PASS remains intact. See `CHECKPOINTS/CHANGES/2026-11-25-netlink-unknown-request-id.md`.


## 25/11/2026 - Αυτόματο alarm stock: κεντρικά LIVE, πρώτη Διαδόχου LIVE PASS

Retained owner /root /4194. FullCI45664460655 all5jobsPASS + AIwallet45664460868PASS; merged/deployed0fce7daa0eec2e1a461fa6773d7c3deb8ae2cf6a. Explicit3table installation299→302, existingfencegeneration0preserved/target93d396e0; runtimeLIVE, installerOFF. ΜόνοΔιαδόχουSTOREon28/3/2/floor0. Αυτόματη αλλαγήSKU1002071→8 στις20:02:40Athens, ιστορικόb6325860-c4af-4cca-b49c-9b6f7c47e69f/εβδομάδα23Nov, μοναδικήεγγραφή, απόθεμα0/οικονομικάαμετάβλητα. Αυτό αντικαθιστά τις ιστορικές SOURCE/OFF/INSTALLpendingεγγραφές για το συγκεκριμένοscope.

Δεν κλείνει ολόκληροGate14/No14. Full-store completion, future-week rollover, automaticdecreases withavailability/promotionhistory, sharedrestoreexercise and long-durationperformance remainOPEN. ExistingPOSprint/inboxacceptance separate. Nootherstoresactivated. [Checkpoint](../../CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-central-release.md) · [Manual](../manual/weekly-stock-alarm/PASS.md).


##25Nov2026 — Netlink paid issuance installed; production setup complete — AWAITING USER ACCEPTANCE /root

PR#4229 head e7ed47d3125a2a589716d2079a84532dd7be89f0 passed full CI45633162691 (all5jobs), merged7623888cc63d95f1c1f4283231e4e938b565f397. Render code deploy dep-dc3fgqd9el5s73d8tuqg and activation deploy dep-dc3fllk0916s738m9v80 LIVE at the same source revision. Global paid-execution feature enabled with all payment/fiscal/tenant gates retained. Selected production-store POS mapping completed through authenticated UI; existing fee reused as non-stock service, dedicated non-stock electronic value item created with existing fiscal department. Read-only SQL confirms the existing fee stock and movement history stayed unchanged. No real card/provider purchase or physical voucher print test performed.61targeted local tests PASS including isolated native PostgreSQL and mounted UI; user acceptance remains OPEN. Existing catalogue/report-print USER PASS remains protected. See `CHECKPOINTS/CHANGES/2026-11-25-netlink-paid-live-setup.md`.

##25Nov2026 — Netlink paid mixed basket implementation — ASSIGNED /root

Branch `fix/netlink-paid-issuance-20261125`, continuation of claim PR#4225. Adds encrypted scoped card intents, EUR0.50 per card, mixed ordinary goods/multiple cards, whole basket cash/card and native fiscal proof, atomic provider dispatch, safe recovery/reprint, central accounting-product mapping.59 all-Netlink local tests PASS with isolated PostgreSQL18.7,0FAIL/0SKIP; includes native SQL/HTTP and mounted React. CI45629329482 found migration-test prepared-statement execution and the changed integration-form count; both corrected,59native Netlink and2integration-preview tests PASS locally; multiple completed vouchers remain queued individually and are cleared on store/operator changes. Client production build PASS. NOT LIVE, NOT LAB/USER PASS; execute flag remains unchanged. Full CI and user acceptance remain pending. See `CHECKPOINTS/CHANGES/2026-11-25-netlink-paid-mixed-basket.md`.

## 25/11/2026 — NETLINK paid issuance with automatic0.50 service — ASSIGNED /root

- 25/11/2026 · Επιλεγμένο κατάστημα · [Οικονομικές αναφορές ιδιοκτήτη και εξουσιοδοτημένου υπευθύνου](CHANGES/2026-11-25-store-financial-reports.md) · Έλεγχοι τοπικά, εκκρεμούν CI και LAB.


Continuation of existing /root Netlink ownership; source branch planned fix/netlink-paid-issuance-20261125. Owner explicitly requests central implementation: every card carries automatic0.50EUR service, cash receipt confirmed by employee or successful card-machine transaction, then fiscal receipt, then one provider issuance. No production sale/PIN/provider execution is authorized merely for implementation testing. Cash/CARD proof and same-store receipt must be bound to the same durable request and sale. Timeout/uncertain provider result must never cause an automatic second issuance. Fee and price must be validated before provider execution, not only reviewed afterwards.

Baseline main f010fdbee0e5f8d5e895a15bde036108281817db. Existing catalogue/print release #4219/ac3ae31 is installed; user now confirms report printed correctly after POS58 driver selection and shows actual populated catalogue. Narrow USER PASS: catalogue visibility and internal report printing only. Exact runtime at the user observation was not independently recorded. No financial deltas or card issuance PASS. Prior distorted Greek receipt is superseded only for this user's corrected printer test. Manual docs/manual/netlink/PASS.md records the narrow observation.

Code inspection: shared POS panel has no issuance handler; current execute endpoint has a fiscal guard but no pre-dispatch fee/payment proof/atomic prepared-row claim/result recovery contract. Client prepare/confirmation payload also needs documented-contract verification. Scope: additive durable encrypted issuance intent/result, central cash/card/fiscal evidence gates, automatic paired POS lines, common panel+existing checkout integration, same-request recovery/reprint without reissue, store setup validation and meaningful isolated concurrency/payment/fiscal/UI tests. Preserve ordinary checkout/ftext/RBS, tenant/module/demo/licensing, all established tests and reports. No broad fiscal rewrite, provider-report invention, real credentials or new service. Provider certification remains independent. Existing cash/report/rights owners are not reassigned.

Acceptance and remaining work are continued in docs/roadmap/NETLINK_PAID_ISSUANCE_2026-11-25.md. Status NOT IMPLEMENTED / NOT TESTED for paid issuance; no execute flag change. Single next action after claim green/main: implement durable fee/payment/receipt proof and once-only dispatch with isolated tests, then common POS integration; install only after full required CI and grouped acceptance preparation.

## 25/11/2026 — NETLINK central catalogue / report print — SOURCE INSTALLED, AWAITING USER

Owner /root retained. Source PR4219 merged ac3ae31ef7ef052c8ba0f7be9d83709f8acdded6 after exact head de9dce5bf0452a796495719529db86dce4a8bf5b CI45602564367 SUCCESS. All5 jobs succeeded after only wholesale browser infrastructure retry: first Target.createTarget timeout before assertions, unchanged code then PASS. Full server7333 tests/7329PASS/0FAIL/4optional PostgreSQL-WASM skips; native SQL and real HTTP E2E (including Netlink) succeeded. Local common-panel/print tests8/8PASS; frontend build PASS; stored provider-menu shape replay22groups/113services. No real-store identifiers or credentials included.

Existing central service deployed exact merge ac3ae31ef7ef052c8ba0f7be9d83709f8acdded6 LIVE25Nov13:34Athens. Independent public health returned HTTP200/ok:true/exact same revision. No plan, service, credentials, database, provider execution flag or store activation changed by this release. Common catalogue adapter and selected-report print now installed for all stores; each store retains separate connection credentials and identity. Existing module/auth/store/demo/fiscal/execute/idempotency gates remain protected. No card/PIN/charge/stock/fiscal action executed.

Physical production catalogue display and58mm print acceptance are AWAITING USER, not LAB/LIVE functional PASS. Report print is explicitly MyWorkStation internal ledger, not provider statement. Provider identity verification/report API remains externally unresolved. No provider report endpoint invented. Browser print dialogue selects the installed thermal printer; popup failure is visible. Next: one grouped existing POS refresh, catalogue observation, selected report print; do not replay a sale for proof. No new manual PASS entry because physical/business acceptance is still pending. This receipt supersedes source-candidate release status only, not broader Netlink certification.

## 25/11/2026 — NETLINK central catalogue and report print / SOURCE, AWAITING CI + RELEASE

Owner /root; continuation claim PR4217 merged92ad27933579548289ab7b2c1e5e2a3f1cf2cf24 after CI45601536239 SUCCESS. Source branch fix/netlink-catalogue-source-20261125. Owner explicitly requests common correction for every store and report print button. No real-store identifiers or credentials are recorded.

Cause: common panel assumed groups at root, while provider menu uses data.tabs[].groups[]. Add shared adapter for tabs/direct groups and mock id/name compatibility, unique group anchors, disabled products/tabs preservation and explicit malformed-menu error. Refresh clears stale selection. Provider response replay yields22groups/113available services (no provider transaction). Existing credential/auth/module/store/fiscal/execute locks remain unchanged. No prepare/execute/PIN/charge calls added.

Add selected internal report print for detail/summary/weekly, selected-store name/identity and date range, values/totals/cancellation status and explicit MyWorkStation ledger label (not provider statement). Text-only DOM construction, popup failure handling and58mm print stylesheet. Print disabled while refreshing, on errors, before current report context matches store+period; no request/submission from printing. Both common POS callers pass their existing selected-store name. Browser printer dialogue selects device; physical58mm print NOT TESTED.

Local Node20.20.2:8/8 targeted tests PASS,0FAIL0SKIP, including actual mounted common panel with nested provider tabs/disabled item, popup print/current report, refresh lock and stale store response; three print report variants, escaped provider text, totals/period/store and blocked popup. Existing credential-save/store/unmount fences and no-execute tests passed. Frontend build PASS, TABLE_SERVICE verifier PASS. git diff --check PASS. These are local automated results, not LAB/LIVE feature PASS. Production catalogue display/physical printer/provider identity/sale remain NOT TESTED. Source not installed; review/green full CI and release required. No production config/schema/credentials/financial mutation in this change. Certification/report contract remains externally blocked.

- 24/11/2026 · ASSIGNED /root · POS4197 deployment dependency: null-category VAT0 startup no-op recognition; prior owner retained. SOURCE LIVE 678e4645 / full CI PASS / native PostgreSQL + adapter 7PASS / LAB acceptance pending. Checkpoint: CHECKPOINTS/CHANGES/2026-11-24-pos-proposal-startup-null-category.md.
- 24/11/2026 · ASSIGNED /root · Πρόσθετοι παραλήπτες ειδοποιήσεων πορτοφολιού AI · [Checkpoint](CHANGES/2026-11-24-ai-wallet-extra-email.md) · Υλοποίηση σε έλεγχο CI και PostgreSQL.

- 24/11/2026 · ASSIGNED /root · Ανεξάρτητη πρόταση παραγγελίας POS με ανακλητό orderSuggestionsPos · feat/pos-order-proposals-20261124 · claim4193. Χρήση μόνο υπαρχόντων πινάκων/υπολογισμού, χωρίς weekly schema/worker/ρυθμίσεις. Native HTTP/PostgreSQL + React8PASS, υπάρχον editor/header/coffee + POS UI11PASS. SOURCE LIVE 678e4645 / full CI PASS / κοινή LAB αποδοχή εκκρεμεί. Το αυτόματο alarm διατηρείται BLOCKED ON SCHEMA ADMISSION στο4194. [Checkpoint](CHANGES/2026-11-24-pos-order-proposals-release.md).
- 24/11/2026 · Νο 9 · Μηνιαία σύνοψη απογραφής · [Checkpoint](CHANGES/2026-11-22-no9-monthly-inventory-summary.md).

- 24/11/2026 · POS / Super Admin · Συμφωνία 53 ιστορικών πληρωμών μετρητών Αχαρνών/Ριζαρείου — απομονωμένο PostgreSQL test, LAB HOLD, καμία αλλαγή παραγωγής. [Checkpoint](CHANGES/2026-11-24-historical-cash-approval-reconciliation.md).

- 24/11/2026 · Νέο κεντρικό εβδομαδιαίο alarm stock και πρόταση παραγγελίας μπροστινού POS με ανακλητό δικαίωμα χειριστή · /root · CLAIM PROPOSED / SOURCE NOT STARTED. [Scope και εμπόδιο τοπικής εγγραφής Git](CHANGES/2026-11-24-central-weekly-stock-alarm-claim.md). Συνέχεια μητρώων: [Αναθέσεις](../docs/roadmap/OPEN_WORK_TRACKER_2026-11-24_STOCK_ALARM.md) / [Εκκρεμότητες](../docs/roadmap/PENDING_WORK_2026-11-24_STOCK_ALARM.md). Προηγούμενοι owners διατηρούνται.

- 24/11/2026 · Νο 7 · ASSIGNED /root · Μία βάρδια την Κυριακή στο Ριζαρίου · [Checkpoint](CHANGES/2026-11-24-rizariou-sunday-shift.md) · Live #4190, προεπισκοπήσεις 22/11 (μία βάρδια) και 23/11 (δύο) επιβεβαιώθηκαν. Παραλαβή της πρώτης κυριακάτικης αναφοράς εκκρεμεί.

- 24/11/2026 · Νο 5 · [Εκχώρηση διαχείρισης εταιρικών κατηγοριών](CHANGES/2026-11-24-no5-company-category-delegation.md).

- 23/11/2026 · POS / Super Admin · Κεντρικός κανόνας εκκρεμών εγκρίσεων: τραπεζική κατάθεση χωρίς αποδεικτικό ή διαφορά πληρωμής >1,00€. Draft PR #4180, CI/LAB σε αναμονή, καμία μεταβολή πραγματικών οικονομικών εγγραφών. [Checkpoint](CHANGES/2026-11-23-payment-approval-policy-lab.md).

- 23/11/2026 · Νο 5 · ΦΠΑ και ταξινόμηση είδους από γραμμή τιμολογίου · [Καταγραφή](CHANGES/2026-11-23-no5-staff-invoice-line-taxonomy.md).

- 22/11/2026 · POS · Ευκολότερο σύρσιμο κοινών διαχωριστικών · [Checkpoint](CHANGES/2026-11-22-pos-divider-drag.md).

- 22/11/2026 · POS · Χρώμα σε όλη την επιφάνεια του γρήγορου πλήκτρου · [Checkpoint](CHANGES/2026-11-22-pos-full-key-color.md).

- 22/11/2026 · POS · Πλάτος κατηγοριών και γρήγορων πλήκτρων, δεύτερη σελίδα και χρώματα · /root · 22 τοπικοί έλεγχοι, LAB NOT TESTED · [Checkpoint](CHANGES/2026-11-22-pos-quick-pages-resize.md).

- 22/11/2026 · Νο 5 · Αλλαγή PIN χειριστή POS · 22 τοπικοί έλεγχοι πέρασαν · [Checkpoint](CHANGES/2026-11-22-no5-operator-pin-reset.md).

## 22/11/2026 — Κεντρική διόρθωση Margin αποθήκης — AWAITING LAB

Κοινός υπολογισμός για όλα τα καταστήματα. 16 στοχευμένοι έλεγχοι πέρασαν. [Checkpoint](CHANGES/2026-11-22-central-warehouse-net-margin.md).

- 22/11/2026 · Νο 7 · Ένδειξη ελέγχου POS–EFTPOS στην ημερήσια αναφορά · [Checkpoint](CHANGES/2026-11-22-no7-card-detail-review.md).
## 22/11/2026 — Κεντρικές προβολές παραγγελιών — AWAITING LAB

Owner /root, fix/central-purchase-status-buttons. Τρία κουμπιά κατάστασης στην κεντρική οθόνη, 18 τοπικοί έλεγχοι PASS. [Checkpoint](CHANGES/2026-11-22-central-purchase-status-buttons.md).

- 29/11/2026 · Νο 7 · [Ανάγνωση μικτής φωτογραφίας τετραδίου και τυπωμένων χαρτιών](CHANGES/2026-11-29-no7-notebook-mixed-photo-reader.md) · 117 στοχευμένοι έλεγχοι PASS. Εκκρεμεί πραγματική ανάγνωση μετά την εγκατάσταση.

- 22/11/2026 · Νο 7 · Αυτόματη ανάγνωση χειρόγραφων πριν από το ημερήσιο email · [Checkpoint](CHANGES/2026-11-22-no7-scheduled-cash-papers.md).

- 21/11/2026 · Νο 7 · CASH-UNIFIED-AUDIT-15 · Τρεις βάρδιες ανά χειρόγραφο του Chat · 78 τοπικοί έλεγχοι PASS · CI και τελική κοινή δοκιμή εκκρεμούν · [Checkpoint](CHANGES/2026-11-21-no7-cash-chat-three-shifts.md).

- 22/11/2026 · Νο 5 · Δικαιώματα τιμολογίων και προμηθευτών · [Καταγραφή](CHANGES/2026-11-22-no5-invoice-supplier-rights.md).

- 22/11/2026 · Νο 5 · Διόρθωση δημιουργίας προμηθευτή από τιμολόγιο · [Καταγραφή](CHANGES/2026-11-22-no5-supplier-correction-fix.md).

- 23/11/2026 · Νο 5 · Νέος προμηθευτής στο ίδιο τιμολόγιο · [Καταγραφή](CHANGES/2026-11-23-no5-supplier-same-screen.md).

- 22/11/2026 · Νο 5 · Διοικητικό κλείσιμο χωρίς καταμέτρηση · Εκκρεμής και μεταγενέστερη καταμέτρηση, αναφορές Ιδιοκτήτη και χειριστών · 138 στοχευμένοι έλεγχοι με PostgreSQL · [Έλεγχοι](CHANGES/2026-11-22-no5-uncounted-close.md).

## 21/11/2026,20:18Ελλάδας — No02 — recovery source4048 TECHNICAL LIVE / SCOPE GAPS OPEN

RetainedNo02coordinator /root, read-only compatibility/release review, no new source ownership or bulkactivation. Peer4048 mergemain3e8ef0ee4f50d5af5aa3d49fd02465ec9e47eb13: exactmainCI44933032622 ALL5SUCCESS7085PASS0FAIL4optionalSKIP+8recoveryPASS; newNovember recovery and allALFAnative cases actualPASS, notSKIP. Automaticworkflow_run guard44934407289/deploy136937843689 Verify/Trigger/WaitALLSUCCESS; Renderdep-dc0tv6bm8hqs73fk7mkg deploy_hook LIVE20:16:30Ελλάδας exact3e8. Independent20:17:59freshhealthHTTP200/oktrue/exactrevision +servedentry-IRcjvUXn.js3332356bytes/SHA2565984248be47e6b0d460f1476860d698cd9bd38d3e796ec733fd94573cc294225: legacyNo02proofmarkers and newmissing-link UI markers PRESENT. SixinstalledALFA/EINV/profile/testblobs byte-identical toee7d; no ordinaryregression found. Historicalcode ONLYNov2026/LIMIT2/explicitstoreopt-in; actualproductionvariable NOT inspected, noactivation/businessaction byreviewer. Selector remains7Epsilonpairs/suffix7/noOneSign vsbroaderordinaryregistry; falseacquire stillwritesoriginalJobId:null andskips true-only9.3guard, a staticneutral-monthly-classification risk, notobservedcustomerfailure. WithreconcileExisting notuniversallyattachment-only. Retainedowner4048 notified7067070444; corrections or explicitboundedhandoff pending. OverallNo02/4019,allhistory,missingproviders,legacydrafts andgroupedexistingLABacceptance OPEN. No newtests/providerdownload/paidmodel/hosteddata/env/grant/financial/stock action. [Detailed review](CHANGES/2026-11-21-no2-alfa19-printed-discounts.md).

## 21/11/2026 — Νο02 — ALFA/Epsilon19 / TECHNICAL INSTALLATION VERIFIED — AWAITING GROUPED LAB

Retained /root. Before-source claim4128/e1730dd green merged before edits; source4131 head81e4e655/tree4d8953f mergedee7d24fdb43cec501e8b57b7899aec52a569fc9a. Actual mergedtree0543a386 EXACT independent clean preview over parent33f24bc; all peer files preserved,6ownruntime/testblobs exact tested source. SourceCI44889092025 ALL5SUCCESS7041PASS0FAIL4optionalSKIP+8recoveryPASS; exactmainCI44890417227 ALL5SUCCESS7065PASS0FAIL4optionalSKIP+8recoveryPASS, everynewALFAnativecase actualPASS. Root49targeted/47isolatednativePASS0FAIL0SKIP, actual cachedPDF/exactstoredXML23/23 productionreplay. Normalguard44892306287/deploy136810603931 Verify/Trigger/WaitALLSUCCESS, Renderdep-dc0mo3rm8hqs73f0nv40 LIVE21Nov12:03:30Ελλάδας exactee7d/deploy_hook. Independent12:04:23 freshhealthHTTP200/oktrue/exactrevision and servedentry-GTkggWIY.js3331774bytes/SHA256aadd36478dddd3f9a6637be1d0a4b765e614bfc51a48c76beb479cdc719510ea bothNo02markersPRESENT. Only closedALFA19/1772page firstempty/unreopenedinsert:23code/PIECE/net-bound rows, original212.57/typedsequentialdiscount63.73/net148.84/VAT19.35/gross168.19, XMLorder/VATpreserved. OldEINVcompatibility remainsprotected. TECHNICALONLY, nothuman/LAB/finalizationPASS; groupedexistingLABacceptanceOPEN. OverallNo02/#4019, unsupported/legacy/history4048remainOPEN; No4writers/recovery/No5/No7ownership preserved. No additional payment/upload/stock/finalization/hostedDDL/env/model action. [Exact receipt and limits](CHANGES/2026-11-21-no2-alfa19-printed-discounts.md). This receipt is docs-only; preserve pendingpeerfullmainqueue.

## 21/11/2026 — Νο02 — printed supplier discounts / TECHNICAL INSTALLATION VERIFIED — GROUPED LAB OPEN

Source4120/7cb3b2b mergedbdc192ab/tree4a6eb6ac; exactNo02mainCI44881381819 ALL5SUCCESS7014PASS0FAIL4optionalSKIP+8recoveryPASS. Combinedbe74 retains all12No02non-docblobs unchanged, exactmainCI44881589761 ALL5SUCCESS7024PASS0FAIL4optionalSKIP+8recoveryPASS. Normalguard44883647409/deployjob136784184376 VerifyTriggerWaitALLSUCCESS; Renderdep-dc0l4bjm8hqs73es6le0 LIVE21Nov10:16:41Ελλάδας exactbe74d9a1c704bdd65c3e2e3ead772cba100f969d. Root10:18:21HTTP200/oktrue/exactrevision+actualservedentry-BgXtFx1O.js3331344bytes/hashdaad1a9e… bothNo02markersPRESENT. Earlier44882530939deferredbdc/TriggerWaitSKIPwasnotdeployment. NewerNo16main5c785ff hasidenticalNo02blobs/ownCIrunning, nottheobservedrelease. Only provene-invoicingdetailedsinglepageLINE_AMOUNT/newemptydraft support; unknown/legacy/providers/history4048 andonegroupedexistingLABacceptanceOPEN. No second upload/payment/stock/finalize, No4 takeover orhumanrole/businessPASS. [Exact technical receipt, hashes and protected limits](CHANGES/2026-11-20-no2-printed-discounts-claim.md). This follow-up isdocs-only; preservepeerfullmainCIqueue.

## 21/11/2026 — Νο02 — proposed company packet source-hash extension / ASSIGNED BEFORE SOURCE

Retained owner /root, same first-insert printed-discount scope. Local reconstructed source remains WIP / NOT DEPLOYED / NOT LAB TESTED. Full local regression detected a proposed compatibility packet source hash for the touched purchase-orders detail reader. Claim extension only the exact route entry in `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json`, after native regression and independent invariant review; other52 source hashes (53 total) and BASE/CAPTURE/CURRENT plan/review hashes unchanged, no activation/backup/restore/schema/policy changes. This docs-only extension must pass applicable CI and merge before metadata edit. [Exact bounded claim](CHANGES/2026-11-20-no2-printed-discounts-claim.md). Existing No4 writers and other owners remain untouched; overall No02 OPEN, one grouped final manual session.

<!-- Νο 3: PR #4052, CHECKPOINTS/CHANGES/2026-11-19-no3-ocr-consolidated.md. Πλήρες CI PASS 44779396092. Τελική κοινή δοκιμή εκκρεμεί. -->
Warning: truncated output (original token count: 45914)
Total output lines: 860

## 28/11/2026 — Πανόρμου · Ανάκτηση PDF Νοεμβρίου

- [Πεδίο αλλαγής και δοκιμές](CHANGES/2026-11-28-panormou-november-pdf-recovery.md) · PR #4342, 23 τοπικοί έλεγχοι. CI και εγκατάσταση εκκρεμούν.

## 30/11/2026 — Πανόρμου · Μορφές Epsilon 145 και 169

- [Πεδίο και δοκιμές](CHANGES/2026-11-30-panormou-epsilon-recovery-formats.md). CI και εγκατάσταση εκκρεμούν.

## 29/11/2026 — Πανόρμου · Ταυτοποίηση PDF Epsilon Digital

- [Δοκιμές και κατάσταση](CHANGES/2026-11-29-panormou-epsilon-ocr.md) · 39 τοπικοί έλεγχοι. CI και εγκατάσταση εκκρεμούν.

## 30/11/2026 — Πανόρμου · Επανεπεξεργασία εκκρεμών XML Νοεμβρίου

- [Πεδίο και δοκιμές](CHANGES/2026-11-30-panormou-xml-replay.md). CI και εγκατάσταση εκκρεμούν.

## 20/11/2026 — SHIFT-CLOSE-SIGNED-LEDGER-01 — bounded pre-source claim

Owner /root, fix/shift-close-return-totals-20261120. Real LAB normal close rejects negative cashSales from returns before transaction. Only bounded close-schema signed ledger fields plus regression and necessary pinned hash; preserve physical-count/PIN/tenant/authoritative-ledger/pending guards and other No5/shared owners. [Claim and exact evidence](CHANGES/2026-11-20-shift-close-signed-ledger.md). Claim4107 merged a2929e8 before source. Source candidate:26targeted+32nativePASS/0FAIL; signed schema only, physical counts/credentials/authoritative transaction unchanged. FullCI/deploy and normalLAB close OPEN.

## 20/11/2026 — Νο02 — ordinary verified original attachment / ROOT REVIEW APPROVED — AWAITING FULL SOURCE CI

SameNo02owner/root. Before-source4098/heada51c1ca8 passed docsCI44758637414SUCCESS3applicable/2docs-runtimeSKIP and merged7335e740 before code. Actual ordinary createAiJob=true9.3branch nowuses scoped read-only metadata/purepolicy/recheckunderexistinglocks; provenstrictzeroPDF attacheswithoutjob/purchase/originalJobId and replayreusesit. NineactualstrictPASSexactEpsilonpairswiredthroughnewexactregistry; validIssuer/main8/Impact/S1/e-invoicing6–8/vs/OneSignretained,159/169/failedredirectprofilesexcluded. Root73pure/original/providerPASS/0FAIL/0SKIP and9actualprivatePDFcachedadapterreplaysPASS(Node20/0network); finalprofile12PASS/0FAIL/0SKIP304.27ms; actualnativeNode20.20.2PG18.7final9PASS/0FAIL/0SKIP6342.819012ms aftertypedXMLreviewguard, exit0/PGshutdownverified. Initialnativeharnesswrongpre-networkassumption correctedtoafterdownloadproof; uppercaseFDfixturecorrectedtopreserveoldcaseinsensitivecontract. RootlateactualXMLarrayflatteningidentitybugfixedwithtypedtuple+initialXMLstringguard; delayedarraymutation/initialnonstringsrefuse, finalcombined73PASS249.82ms+9cachePDFreplaysagainPASS/0network. Old4099/e90CI44761099674historical/supersedednotproofnewhead. Rootfoundforeign-storeMARKqueryomission andPDFprefix-onlyreplayacceptance; metadataquery/signature-minlengthguardfixed andfinalnativeproofPASS. Earlyempty/npm-onlylogs gave no testproof; localUnixsocketpermissionfailure resolvedbyisolatedTCPloopbacksetup, notproductionchanges. No falsecall/bulk/scheduler/activation/No04/No27 changes. Draft4095policycarriedinordinaryintegration, notseparatelymerged. Full exactsource/mainCI/guardedrelease/hostedacceptancePENDING; overallNo02OPEN. [Actual implementation, review history and limits](CHANGES/2026-11-20-no2-ordinary-original-boundary-claim.md).

## 20/11/2026 — Νο02 — independent read-only standalone original eligibility / ASSIGNED BEFORE SOURCE

Same retainedNo02owner `/root`, claim branch `docs/no2-standalone-original-eligibility-claim-20261120`, time2026-11-20T16:13:38+02:00. Claims only NEW unused `server/src/lib/mydata-standalone-original-eligibility.js` and its NEW dedicated pure/native read-only tests. Exact9.3/strictzero/unique scoped source/full no-link proof; missing metadata, nonzero, conflicting identities and originalJobId evennull refuse. No imports/callers/writes/network/schema/financial/stock actions. Existing acquireOriginal/routes/provider/bulk/scheduler remain retained4048; no takeover or runtime integration before explicit coordination/handoff. No04/No27/monthly projection and peer owners preserved. SOURCE NOTSTARTED/NOTTESTED until green merged claim; this is a preparatory helper, NOT the UI fix, recovery or overallPASS. [Exact independent boundaries](CHANGES/2026-11-20-no2-standalone-original-eligibility-claim.md).

## 20/11/2026 — Νο02 — standalone zero-value delivery-note financial scope / TECHNICAL LIVE — HOSTED ENTRY BLOCKED

4082/finalhead671f1649 mergedbeb5858f. SourceCI44700330647SUCCESS5/5,6881PASS0FAIL3optionalSKIP+8recoveryPASS; exactcombinedmainCI44702789986SUCCESS5/5,6892PASS0FAIL4optionalWASM-catalogueSKIP+8recoveryPASS. Namedactualnativezero-note/nulljob, realdesktop/mobileChromium andactualDTOneutral/conflictingreviewcasesPASS. Normalguard44706019758SUCCESS2/2, Renderdep-dc00ks3rjlhs73fvu6u0 LIVE10:54:45Ελλάδας exactbeb; independenthealth+servedlabelsPASS. Boundedhostedfresh-tabentryblocked by mismatch betweenselectedheading andcontextrequeststore; normalcorrection/reopenstill404/unavailable, NOmonthlyGETreached. Noauth/token/storageinspection/newlogin/role/financialwrites. Handoffto retainedNo27entryscope viaACTIVE/common, noNo27sourceedits. MonthlyhostedrowacceptanceNOTTESTED; overallNo02/4019OPEN. [Exactrelease andblockedentryscope](CHANGES/2026-11-20-no2-delivery-note-financial-scope.md).

## 20/11/2026 — Νο02 — e-invoicing six-character corpus profile / TECHNICAL LIVE

4078/head099e654e merged63233319. FullsourceCI44694932236/mainCI44696708290SUCCESS5/5each,6875PASS0FAIL3optionalSKIP+8recoveryPASS. Actual6suffixPDFstrictidentity/cachedpipelinePASS;6/7/8fullfetchacceptedand5/9rejected. Normalguard44698418077SUCCESS2/2, Renderdep-dbvvplv40ujc73f1arm0 LIVE10:00:11Ελλάδας exact632, independenthealthPASS; retainedincombinedbebLIVE. Corpus782rawURLrows matchpatterns, NOT782downloads/recoveredinvoices. Old-rowrecoveryhandoff/hostedapplicationacceptanceOPEN. [Proof andscope](CHANGES/2026-11-20-no2-einvoicing-six-character-profile.md).

## 20/11/2026 — Νο02 — all-supplier PDF audit across three stores / VERIFIED PROVIDER FORMATS TECHNICAL LIVE

RetainedNo02owner/root, three-storemetadataaudit53providerprofiles/511supplier-name-profilegroups. ApprovedactualPDFstrictidentityPASS forS1/e-invoicing/OneSign/vs; fourexactformatsinstalled4076→6d, verified6suffix4078→632, retainedcombinedbebLIVE. ExistingEpsilonMAINstrictPASS; blockedthirdpartd159unchanged. Separatethirdparte169PDFdownloaded butissuerVATisimage-only/notextractable⇒automaticidentityFAIL/notenabled; reader-ownerOCRscope. Megasoftmetadata/viewactionhasDevExpresssite_error, notprovenCFdenial;Wedo/ESKAPHTMLnotenabled. NoHTMLfallback/financialwrites. Adapterdeploydoesnotretryoldrows. 4048November-onlydefaultOFFbulkretainsunknownpageowner; explicitrelease/handoffrequestedcomment7033927674; No7integrationcoordinatedcomment7034654114. Rawrows≠logicalinvoices≠financialbalances. OverallNo02OPEN. [Evidence andremaininglimits](CHANGES/2026-11-20-no2-three-store-provider-compatibility.md).

## 20/11/2026 — Νο02 — Epsilon third-party original PDF / EXTERNAL RETRIEVAL BLOCKED — NO SOURCE CHANGE

Same No02 owner `/root`, future exact provider adapter remains assigned. Before-source claim #4072 merged9bb18809. Read-only browser inspection confirmed the official provider viewer renders the invoice and identity. Its Save → PDF export produced no observed file or new tab during the bounded capture retry; a provider verification warning was observed. Actual PDF retrieval and application-side verification remain BLOCKED / NOT VERIFIED. Provider attempts and runtime implementation stopped. No source changed, no actual app writes; installed9246 PDF bridge and prior evidence retained. This is not evidence of a missing document or incorrect VAT. OverallNo02OPEN. [Observed result and remaining scope](CHANGES/2026-11-20-no2-epsilon-thirdparty-original.md).

## 19/11/2026 — Νο02 — άνοιγμα/ανάγνωση PDF στο ίδιο πρόχειρο / TECHNICAL LIVE — GROUPED PDF ACCEPTANCE OPEN

#4069/headc6f748e2 merged9246dfcb. Full sourceCI44569426991 and exactmainCI44571614418 SUCCESS5/5 each,6413PASS0FAIL3optionalSKIP+8recoveryPASS, named actualnativePG/desktop-mobileChromium PDFreadiness PASS. Normalguarddeploy44573707801 SUCCESS2/2, Renderdep-dbvipsk0916s73b97ia0 LIVE19:09:44Ελλάδας exact9246dfcb, independenthealth/servedassetsPASS. Scoped existingdraft PDFreader bridge installed. Prior tolerance recheck18:44–18:45 existing-session limitedhostedPASS for paid-within-tolerance label and financialfilter. PostLIVE existingbrowserauthinactive; new hostedPDFlabel/reading/linequality/confirmedline-transfer remains groupedNOTTESTED; overallNo02OPEN. [Exact release evidence and limits](CHANGES/2026-11-19-no2-mydata-pdf-reading-bridge.md).

### Νο02 ανοχή — προηγούμενη τεχνική διόρθωση εγκατεστημένη

#4066/head885d5783 mergedb44532a5. SourceCI44560834092 και mainCI44563163386 SUCCESS5/5, έκαστο6397PASS/0FAIL/3optionalSKIP+8backupPASS· actual nativePG/Chromium ανοχή PASS. Normal deployment44565168381/dep-dbvi48g8v5cc73ancke0 RenderLIVE18:23:40Ελλάδας ωςb44532a5. Η bounded hosted επανεπαλήθευση ανοχής διατηρείται στην κοινή τελική δοκιμή μαζί με το PDF, χωρίς δεύτερη σύνδεση ή συναλλαγή. Τα προηγούμενα limited hosted PASS και το εύρημα ανοχής δεν επαναλαμβάνονται ως νέες επιχειρησιακές πράξεις.

## 19/11/2026 — Νο02 — ordinary payment ανοχή / ASSIGNED BEFORE SOURCE

Ίδιος owner /root, fix/no2-payment-observation-tolerance. Claim#4065 merged1ed36bdb πριν κώδικα. Υλοποίηση και121pure/reader/D1 regressions+4mountedUI PASS, production build PASS. ExactfullCI/nativePG/Chromium, normal installation και bounded hosted tolerance recheck PENDING.  Νέα περιορισμένη hosted αποδοχή #4063: σωστό draft subset, υπάρχουσες γραμμές, paid pages, αρχικός μήνας/μία πληρωμή και actual αυτόματη συσχέτιση PASS. Χωριστό finding: η ordinary οικονομική ένδειξη απαιτεί μη μηδενική διαφορά εντός της ήδη αποδεκτής payment ανοχής 0,05€. Claim πριν κώδικα: explicit ordinary opt-in5c μετά όλα τα payment proof gates, ακριβή ποσά αμετάβλητα, φανερή ανοχή/UI και cursor policy. Default observer, raw C/D1/writers/stock/fiscal/άλλοι owners ανέπαφοι. Νέα διόρθωση NOT STARTED/NOT TESTED· συνολικό Νο02 OPEN. [Claim και τεκμήρια](CHANGES/2026-11-19-no2-payment-tolerance-claim.md).

## 19/11/2026 — Νο02 — αυτόματη ordinary συμφωνία / TECHNICAL LIVE / COMMON LAB OPEN

Source #4063/head684e7524 merged964f05bd. Exact PR CI44494855233 και mainCI44497167143 SUCCESS5/5, έκαστο6389PASS/0FAIL/3optionalWASM-PGliteSKIP+8backupPASS. Νέες actual nativePG και Chromium desktop/mobile evidence disclosures PASS χωρίς skip. Normal guardeddeploy44498829800 SUCCESS2/2, Renderdep-dbvc94e7bikc738726bg LIVE11:44:24Ελλάδας, ανεξάρτητο exacthealth/servedassets PASS. Πλήρης FINAL posting απόδειξη στον αρχικό μήνα, μοναδική myDATA ταυτότητα και αμετάβλητα modern/legacy payment receipts, με συγκεκριμένες εξαιρέσεις. Raw C/D1/writers/stock/ποσά και άλλοι owners ανέπαφοι· η ordinary συσχέτιση δεν βαφτίζεται persisted merge. Δεν ζητείται επανάληψη συναλλαγής ή έλεγχος όλων των γραμμών. Νέα signed-in hosted αποδοχή NOT TESTED, συνολικό Νο02/#4019 OPEN. [Ακριβές τεκμήριο](CHANGES/2026-11-19-no2-canonical-reconciliation-release.md).

## 18/11/2026 — myDATA Epsilon Digital PDF / AWAITING CI AND LAB

PR #4036. Read-only provider check for Diadochou Pavlou invoice 34795 returned HTTP 200 and PDF from /pdf. [Checkpoint](CHANGES/2026-11-18-mydata-epsilon-original-pdf.md). Attachment verification pending.

## 22/11/2026 — Νο 19 · Συνθετική παραγγελία efood στο LAB — CI σε εκκρεμότητα

PR #4156 · Vendor 9344842. Τοπικά πέρασαν 20 δοκιμές και ο έλεγχος συναλλαγής PGlite. Εκκρεμούν πλήρες CI, έλεγχος στο εγκατεστημένο LAB και δοκιμή μέσω Pelican. [Checkpoint](CHANGES/2026-11-22-no19-efood-lab-order-run.md).

## 18/11/2026 — Νο 15 — ΕΓΚΑΤΕΣΤΗΜΕΝΟ c88b7aad / ΜΕΡΙΚΗ LIVE ΑΠΟΔΟΧΗ / OPEN

Ίδιος υπεύθυνος /root, ίδια ανάθεση TABLE_SERVICE. #4023/#4024 εγκαταστάθηκαν μέσω πλήρους main CI44385977787 (5SUCCESS, 6241PASS/0FAIL/2προαιρετικάSKIP +8backupPASS) και κανονικού guarded release44390636363· Render dep-dbv0j1brjlhs73aguvl0 LIVE 18/11 22:29:52 Ελλάδας, ακριβές c88b7aad, ανεξάρτητο health200/oktrue από τον συντονιστή. Νέο scoped LIVE PASS: μεταφορά/διαίρεση/ένωση, αλλαγή σερβιτόρου, μπλοκάρισμα επαναποστολής φορτωμένων γραμμών, 3 ανεξάρτητα KDS READY (3→2→1→0), πραγματική κινητή ροή responsive browser με χρέωση0,50€ σε καφέ1€ και μία αποστολή1,50€ / μία γραμμή / ένα δελτίο / ένα request / ένα Audit. Δεν επαναλαμβάνονται αυτά ή το ιστορικό τραπέζι3€.

Hosted μερική/τελική πληρωμή BLOCKED από τον σωστό έλεγχο δύο ενεργών συνθετικών ταμειακών στο κοινό LAB· cashParts[]/saleIdnull/μηδέν ledger μερικής/stock-2 αμετάβλητα. Καμία αλλαγή συσκευής ή παράκαμψη. Νέο χρεώσιμο δελτίο: KDS persistence PASS, δικό του οπτικό READY εκκρεμεί μετά την αλλαγή κοινής OWNER συνεδρίας. Φυσικό Android offline/αμφίβολη απόκριση και εκτυπωτής NOT TESTED. Τα CI/native αποτελέσματα είναι χωριστά. [Ακριβές checkpoint](CHANGES/2026-11-18-table-service-live-acceptance.md) · [Επιβεβαιωμένες οδηγίες](../docs/manual/table-service/PASS.md). Το παρόν υπερισχύει μόνο των παλιών AWAITING CI/εγκατάστασης για τα ίδια #4023/#4024· το συνολικό scope παραμένει OPEN.

## 19/11/2026 — Νο2 — αυτόματη συμφωνία αποθηκευμένων canonical εγγραφών / ASSIGNED BEFORE SOURCE

Owner ίδια σελίδα Νο2 `/root`, branch `fix/no2-automatic-canonical-review`. Claim #4058 merged6380442 πριν κώδικα. Η ordinary υλοποίηση A/B/C και συγκεκριμένες εξαιρέσεις έχουν ενσωματωθεί· στοχευμένοι reader/pure/D1 έλεγχοι και production build PASS. Πλήρες source/main CI, κανονική διάθεση και hosted αποδοχή PENDING· τοπικό Chromium launch ECONNRESET, native PG SKIP χωρίς βάση.  Νεότερο owner feedback19/11: η εμφάνιση/πλοήγηση#4045 δεν ολοκληρώνει από μόνη της την απαιτούμενη αυτόματη συμφωνία. Αποδεδειγμένη παλιά FINAL οικογένεια έχει ήδη commonDraft receipt/μία υπάρχουσα πληρωμή/μοναδικά order→source→posting→stock links, αλλά απορρίπτεται μόνο από status gate και η προβολή παίρνει μήνα posting αντί αρχικού τιμολογίου. ASSIGNED μόνο ordinary μηνιαία αυτόματη canonical ανάλυση με αυστηρή υπάρχουσα απόδειξη και υπάρχοντα οικονομικά IDs· όχι raw C/D1 ή business writers/οικονομική μεταβολή. Πιθανές απλές header ενδείξεις δεν αποτελούν οικονομική απόδειξη. [Πριν-source scope/όρια](CHANGES/2026-11-19-no2-automatic-canonical-review.md). NOT TESTED νέα υλοποίηση· τα προηγούμενα περιορισμένα PASS και οι υπόλοιποι owners διατηρούνται. Δεν ζητείται έλεγχος όλων των γραμμών ή νέα συναλλαγή από τον ιδιοκτήτη.

## 18/11/2026 — Νο2 — verified ordinary posting projection / ASSIGNED BEFORE SOURCE

Owner `/root` Νο2, συνέχεια ρητού αιτήματος πραγματικών εκκρεμοτήτων. Στενό ordinary derived view για ρητά αποδεδειγμένα source/projection pairs, μοναδική πλήρη posting/stock απόδειξη και raw provenance. Ο C classifier code, D1, writers και email διατηρούνται. [Checkpoint](CHANGES/2026-11-18-no2-ordinary-posting-projection.md). NOT STARTED/NOT TESTED πριν merged claim, καμία οικονομική/stock πράξη.

### Νεότερο αίτημα 18/11/2026 — Νο2 — άνοιγμα παραστατικού και ουσιαστική ταξινόμηση / TECHNICAL LIVE / AWAITING COMMON LAB

19/11/2026,00:41Ελλάδας: #4045/final28f744a9 merged e79bdd0b, πλήρη sourceCI44409759165 και mainCI44411743364 SUCCESS5/5, έκαστο6312PASS/0FAIL/3optionalPG-WASM SKIP+8backupPASS. Actual nativePG/Chromium νέων flows PASS. Guardeddeploy44413540667 SUCCESS2/2, Renderdep-dbv2i66k1f9s73b7ugq0 LIVE exacte79, ανεξάρτητο health/HTML/newentrymarkers PASS. Η νέα τεχνική έκδοση ανοίγει την υπάρχουσα scoped αγορά ή αποθηκευμένες πηγές και διαχωρίζει draft από linkreview/οικονομική κατάσταση. Δεν έγινε επιχειρησιακή εγγραφή ή νέα είσοδος χρήστη. Η προηγούμενη owner FAIL μένει ιστορικό· νέα hosted αποδοχή AWAITING COMMON LAB, συνολικό Νο2 OPEN. [Ακριβές τεκμήριο](CHANGES/2026-11-19-no2-invoice-opening-release.md).

Ο ιδιοκτήτης επιβεβαίωσε νέο FAIL: η παλιά κατηγορία μη καταχωρισμένων αναμειγνύει ασύνδετες myDATA/πιστωτικές/merged εγγραφές και ο αριθμός δεν ανοίγει την υπάρχουσα αγορά. Ίδιος owner `/root`, branch `fix/no2-invoice-open-review`, μόνο ordinary eligibility/navigation και αυστηρή ανάγνωση υφιστάμενου detail χωρίς implicit repair/bootstrap. Raw C/D1/writers και άλλων σελίδων markup/εμφάνιση διατηρούνται. Το περιορισμένο LIVE counter PASS παρακάτω παραμένει, όχι PASS της σημασιολογίας ή νέας πλοήγησης. [Claim](CHANGES/2026-11-18-no2-invoice-opening-review.md). Source μετά green merged claim, καμία νέα πληρωμή/καταχώριση.

Νέα υλοποίηση μετά claim#4042: ordinary-only διαχωρισμός ενεργών προχείρων/ελέγχου αντιστοίχισης, ξεχωριστή οικονομική κατάσταση και κλικ προς υπάρχουσα scoped αγορά με αποθηκευμένες γραμμές. Η νέα inspection διαδρομή είναι READ ONLY/RepeatableRead, παρακάμπτει bootstrap/implicit repair· ο default writer παραμένει. Πρώτοι HTTP+mounted inspection6PASS. PR#4045: το αρχικό CI6305PASS/5FAIL/3SKIP εντόπισε δύο παλιά test harness/fixture ασυμβατότητες· διορθώθηκαν χωρίς αλλαγή οικονομικών ή εξασθένηση assertions, αναμονή νέου πλήρους CI. Νέα προεπισκόπηση με ορατή εστίαση και πραγματικά αποθηκευμένα στοιχεία, 34mountedPASS, αναμονή exact-head πλήρους CI. Owner semantics FAIL παραμένει μέχρι εγκατάσταση και πραγματική αποδοχή. Καμία νέα αγορά/πληρωμή/stock. Οι άλλοι owners και markup αλλαγές διατηρούνται.

### Νεότερη κατάσταση 18/11/2026 — Νο2 — ΕΓΚΑΤΕΣΤΗΜΕΝΟ / LIMITED LIVE UI PASS

Source#4037/head8975b1ca, mergec36a4ffb. PR CI44393082061:6264PASS/0FAIL/2optionalPG-WASM skips+8backupPASS. Main CI44395223533:6271PASS/0FAIL/3optionalPG-WASM skips+8backupPASS· actual nativePG και Chromium counter flows PASS χωρίς skip. Render c36 LIVE23:13:02Ελλάδας, descendant893e009c LIVE23:16:14 με ίδια τέσσερα runtime blobs Νο2 και exact health. LIVE προσωπικό Super Admin/Chromium desktop23:17:23: «Δεν έχουν καταχωριστεί» ακριβές υποσύνολο, «Εξοφλημένα» πρώτη50+τελευταία σελίδα μόνο πράσινα, «Οικονομικές εκκρεμότητες» μόνο καταγεγραμμένες διαφορές. Χωρίς νέα πληρωμή/ανέβασμα/έγκριση/stock πράξη. Η συνεδρία άλλαξε έπειτα· άλλοι μετρητές έχουν CI PASS αλλά όχι νέο hosted PASS, λοιποί ρόλοι/συσκευές και κοινή τελική Νο2 αποδοχή OPEN. [Receipt](CHANGES/2026-11-18-no2-counter-live-receipt.md), [Manual](../docs/manual/monthly-invoice-audit/PASS.md). C classifier/D1/writers/dispatch και άλλοι owners διατηρούνται. Το email preview κληρονομεί τα διορθωμένα ordinary workflow counts, χωρίς νέα financial μορφοποίηση ή αποστολή. Δεν επαναλαμβάνουμε τεκμηριωμένες συναλλαγές.

- 25/11/2026 · Νο 7 · Ημερήσια αναφορά ταμείων την ημέρα ενεργοποίησης · [Checkpoint](CHANGES/2026-11-25-no7-daily-cash-activation-day.md).

- 25/11/2026 · Νο 7 · Ημερομηνία ταμείου στο Chat · [Checkpoint](CHANGES/2026-11-25-no7-chat-cash-day.md).

## 18/11/2026 — Νο2 — summary counter drill-down / ASSIGNED BEFORE SOURCE

Νέο ρητό αίτημα ιδιοκτήτη: εμφάνιση αντίστοιχων παραστατικών όταν πατά κάθε σύνολο· πρώτα οι μη καταχωρισμένες αγορές. Owner `/root` Νο2, branch `feat/no2-monthly-counter-drilldown`, μόνο ordinary GET filter/UI και regressions. Όλο το month subset πριν pagination, bound cursors και αμετάβλητα global totals. Άλλοι owners/C/D1/email/classifier/writers διατηρούνται. [Checkpoint](CHANGES/2026-11-18-no2-monthly-counter-drilldown.md). NOT STARTED / NOT TESTED, source μετά merged claim, καμία οικονομική/stock πράξη.

## 18/11/2026 — Νο 15 — Μερική πληρωμή φόρμας POS / AWAITING CI AND LAB

Η κανονική φόρμα CASH έστελνε payments:null και απορριπτόταν από το υπάρχον checkout schema πριν από συναλλαγή. Μονογραμμική διόρθωση του caller και regression πραγματικού callback/serializer/schema. [Checkpoint](CHANGES/2026-11-18-table-service-partial-cash-form.md). Ίδια ανάθεση TABLE_SERVICE, πλήρες CI και επαναδοκιμή υπάρχοντος LAB εκκρεμούν.

## 18/11/2026 21:31 Αθήνας — CENTRAL-WAREHOUSE-FILTER-PARITY-01 — ASSIGNED /root / BEFORE SOURCE

Νέο αίτημα ιδιοκτήτη της 18/11/2026 με δύο εικόνες: ίδια επάνω φίλτρα στην αποθήκη της Κεντρικής Διαχείρισης όπως στην αποθήκη από POS. Branch `feat/central-warehouse-filter-parity-20261118`, base `0a45f48d6`. Ανεξάρτητο στενό scope εμφάνισης/αναζήτησης, χωρίς ανάληψη δικαιωμάτων, επεξεργασίας προϊόντων, imports, merges ή αποθέματος άλλων σελίδων.

Before-source scope: μόνο `client/src/components/commerce/InventoryArchivePanel.jsx` για κοινά φίλτρα/κουμπί μετάβασης και `client/src/components/commerce/inventory-archive.css` για το αντίστοιχο responsive πλαίσιο. Επαναχρησιμοποίηση υπαρχόντων VAT department και marginMin/marginMax controls, state και selected-store GET query, χωρίς νέο API ή server αλλαγή. Κατηγορία, υποκατηγορία, Περιγραφή/SKU/Barcode, ενεργά/όλα/ανενεργά, Τμήμα ΦΠΑ/χωρίς τμήμα και Margin από–έως παραμένουν στο ίδιο κατάστημα και επαναφέρουν τη σελιδοποίηση κατά την εφαρμογή. Τα POS capabilities/readOnly/staff permissions, writers, ποσότητες/τιμές, stock/financial/fiscal και οι λοιπές αναθέσεις παραμένουν ανέπαφα.

Έγινε ανάγνωση τρέχοντος AGENTS/COMMON_WORK_RULE, tracker, pending roadmap, ενεργών/ιστορικών checkpoints, αριθμημένης λίστας, εγχειριδίου inventory και σχετικών warehouse checkpoints της 14/11. Το source επιβεβαιώνει ότι το ίδιο component ήδη έχει τα δύο νέα φίλτρα μόνο υπό operatorMode. Το POS layout παρέχεται από το scoped overlay CSS. Το existing USER PASS του POS κουμπιού Φίλτρα προστατεύεται, δεν επαναλαμβάνεται. Δεν βρέθηκε ξεχωριστή τρέχουσα ανάθεση για αυτήν τη γενική parity επέκταση.

Κατάσταση BEFORE SOURCE / NOT TESTED. Η καταγραφή πρέπει να δημοσιευτεί στο main πριν τη συγκεκριμένη αλλαγή κώδικα. Έλεγχοι: υφιστάμενες στοχευμένες δοκιμές archive/filters και build, με συνθετική μη οικονομική επαλήθευση ότι Κεντρική και POS στέλνουν τα ίδια scoped φίλτρα. Καμία παραγωγική αλλαγή δεδομένων, νέα άδεια ή οικονομική δοκιμή. Πραγματική αποδοχή Κεντρικής παραμένει για την κοινή συνεδρία στο τέλος. Source publication/deployment προς τελική έγκριση μετά από συγκεκριμένο ελεγμένο PR.

Checkpoint: `CHECKPOINTS/CHANGES/2026-11-18-central-warehouse-filter-parity.md`.

## 18/11/2026 — NETLINK explicit-store E2E caller correction / AWAITING FINAL CI

Corrected source head `bd0e268f27ea2c5d39a97397e3ad426130fff5cc`, CI `44322976065` / job `134866723229`: full server suite **6178 tests / 6177 PASS / 0 FAIL / 1 optional PGlite SKIP**, plus **8/8 backup-monitor tests PASS**. Native PostgreSQL credentials/migration/HTTP and legacy EFOOD SQL checks passed. Node20 client build, browser pointer/geometry checks, production safety invariants, full isolated archive import and the other four jobs passed. This is CI evidence, not a LAB or deployed feature PASS.

The real HTTP E2E batch reached `netlink-prepaid-flow.mjs` and correctly rejected the old owner catalogue call without storeId: HTTP400 / NETLINK_STORE_REQUIRED, formerly expected200 at line70. Causal correction updates the E2E caller's status/menu URLs to the fixture's explicit selected store, asserts the returned storeId and adds a retained missing-store400/code assertion. Runtime source and all existing auth/licensing/fiscal/idempotency/settlement assertions are unchanged. No global-store fallback or production guard is relaxed. The retained POS header browser fixture also recognizes the selected-store status query when simulating a disabled Netlink module; its prior disabled-module geometry intent is preserved.

Next: exact-head full CI including the corrected existing mock-provider E2E, then review/approved installation and the final common LAB session. No real store, credential, transaction, source merge or production deployment was changed. Same /root owner and source PR #4016.

- 25/11/2026 · Νο 7 · Δημοσίευση Android Chat 0.1.18 · [Checkpoint](CHANGES/2026-11-25-no7-chat-android-018-publication.md).

## 20/11/2026 — Ανάκτηση PDF myDATA Νοεμβρίου

PR #4048. Έλεγχοι CI και LAB 5/5 στο b9bdd08a. Εκκρεμεί εγκατάσταση. [Checkpoint](CHANGES/2026-11-19-mydata-pdf-recovery-three-stores.md).

## 18/11/2026 — NETLINK source CI correction, still AWAITING FULL CI / LAB

First source head `2e2a1054a258c6563d7a0f5941671559b0cfe169`, CI run `44320432551`, full server suite **6176 PASS / 1 FAIL / 1 SKIP**. New native PostgreSQL migration/HTTP/atomic-audit test and ordinary selected-store HTTP test both passed with no skip. All new credential/mounted/scoped tests passed. Existing Windows checks and isolated wholesale browser/offline job passed.

Only failure: retained `store-installation-terminals-v1.test.js` rejects a direct Netlink label in the general PlatformAdminApp installation surface. Causal fix: keep the generic selected-store launcher named «Διασυνδέσεις»; the credential form remains inside its existing integrations dialog. The protective installation test is unchanged. Review also scoped the new transport deadline/redirect restriction to authentication/read-only catalogue calls: existing prepare/execute transport behavior remains intact, with an explicit retained execute assertion. No financial flow was run.

Corrected local Node20 validation: **46 tests / 44 PASS / 0 FAIL / 2 local SQL skips**, including the unchanged installation test; Node20 frontend build PASS (Vite 27.03s, TABLE_SERVICE verifier PASS). The earlier remote native SQL PASS is separate evidence for the first head.

The first head's full suite failure is not hidden by its native SQL PASS. New exact-head full CI/build/E2E is required. No production change, LAB/manual PASS or owner testing requested. Same owner and source PR #4016.

## 18/11/2026 — NETLINK-STORE-CREDENTIALS-01 — SOURCE CANDIDATE / AWAITING CI AND LAB

Owner /root; source branch `codex/netlink-store-connection-source-20261118`. Documentation claim PR #4015 passed its documentation checks and merged `8a9c433329e224011fe5a352ec4057e85a78a4b9` before source edits. This source does not transfer Netlink certification or another page's cash/report work.

Implemented per-store encrypted username/password and Station ID within existing `StoreIntegrationCredential` kind NETLINK. Versioned migration expands the existing kind constraint, preserves MYDATA/VAT_LOOKUP/EFOOD, handles legacy kind-check names and is repeatable. Existing integration bootstrap retains NETLINK on later EFOOD initialization. No new table/columns or ownership/backup layout. Existing lifecycle RESET value guard is deliberately unchanged: configured NETLINK stores remain blocked from an unreviewed fresh-store reset; no destructive credential/reset scope is silently expanded.

Platform Super Admin: existing selected-store integration dialog now includes Netlink save, explicit enable/disable and authentication/catalogue check. Fresh saved connections default disabled. Admin can explicitly run the read-only check while disabled; normal POS requests cannot use disabled/missing connections. Username/password never return in response/status/audit. Saving and its credential audit are one DB transaction. Current `INTEGRATION_CREDENTIALS_KEY` or `PARAMETERS_ENCRYPTION_KEY` is required; do not enter real credentials in chat/repository. Provider app URL/client credentials stay in server environment; no user-supplied outbound URL.

Connector resolves encrypted credentials for the authorized company/store on every operation; no global-credential fallback and no cross-request singleton/token cache. Ordinary status/menu use explicit selected store; STORE_OPERATOR cannot request another store. Same-store refresh, store changes and unmount discard late UI catalogue/report/form responses. Save is serialized; form secrets clear after success. Authentication/catalogue checks have bounded requests and reject redirects; prepare/execute request timeout/redirect behavior remains unchanged. Invalid access tokens are rejected.

Only documented Netlink authentication and GET catalogue are used by the check. It explicitly returns `storeIdentityVerified:false`: no provider report API contract is available in source. MyWorkStation reports remain its own ledger. Before real store activation, compare the requested Station ID to the store's Netlink report as recommended by the provider. No invented report endpoint, prepare/execute, PIN, real charge, production secret/configuration, migration or deployment has been performed.

Protected: ordinary auth/licensing/module mount, demo outbound fence, required issued fiscal receipt, execute lock, fee/product mapping, commission/idempotency and old LAB/USER PASS. Test assertions changed only where the deliberate selected-store string, additive NETLINK kind or extra non-nested form changed; prior behavioral coverage remains.

Validation on Node 20.20.2: targeted Netlink, ordinary selected-store HTTP, mounted React store/unmount/save tests, customer-demo and retained efood suites: **42 tests / 40 PASS / 0 FAIL / 2 SKIP**. The two skips are native PostgreSQL connection/migration/HTTP and legacy EFOOD SQL checks; local environment has no isolated PostgreSQL server, so these remain pending the full CI environment. Frontend `npm run build` PASS on Node20 (Vite 34.93s, TABLE_SERVICE bundle verifier PASS). `git diff --check` PASS. Full exact-head CI/native PostgreSQL/E2E remains pending. No manual/LAB/live functional PASS is claimed.

Remaining: full exact-head CI and native migration/HTTP tests, review/approved source installation with the versioned migration, verify deployed revision, then grouped acceptance in existing MYWORKSTATION LAB. Actual Αχαρνών 309 / Ριζαρείου–Χασόγια credentials, provider report identity, printers and production acceptance remain NOT TESTED. Do not replay real transactions or ask owner to reopen multiple roles for partial tests.

## 18/11/2026 — NETLINK-STORE-CREDENTIALS-01 — ASSIGNED / NOT TESTED

Owner /root, branch `codex/netlink-store-credentials-20261118`. Explicit owner request: implement separate Netlink connection credentials for each selected store, with safe configuration and a non-issuing connection check. Scope does not transfer provider certification, cash reconciliation or another page's work.

Read-only baseline main `31c8c46a221fc465d02c9fb55378d0d11497a690`: NetlinkStoreConfig contains POS product/fee mapping only; client singleton uses global environment credentials. No per-store credential form or provider identity/report verification exists. Existing reports read MyWorkStation's ledger, not a provider statement. Existing Netlink checkpoint and current tracker show provider certification/production acceptance BLOCKED EXTERNAL; no new LAB PASS.

Bounded implementation: encrypted store-bound username/password/Station ID in a versioned migration; Platform Super Admin form within existing selected-store integrations; scoped provider resolution with no global credential fallback for scoped calls; selected-store status/menu requests; safe authentication/catalogue check. Provider report API contract is not present in the repository, so catalogue authentication must not be described as provider-store identity verification. No invented report endpoint, card issuance or charges during checks.

Preserve existing licensing/authentication, demo outbound block, fiscal receipt gates, execute lock, POS product/service mapping, commission, idempotency and all old LAB PASS. Save/disable and check require authorized company/store context; secrets never returned. No production migration, configuration, credentials, transaction, merge/deploy of source or actual store check authorized by this documentation claim.

Acceptance: isolated crypto/storage isolation and HTTP route tests; cross-company/store/operator denials; fresh connection after credential replacement/disable; no token reuse across tenants; UI store-change stale-response protection and build; full exact-head CI. Existing shared LAB and physical provider/store checks remain NOT TESTED until observed. Final user tests are grouped at the end.

This small continuation preserves the oversized historical tracker/roadmap unchanged. Prior tracker: [OPEN_WORK_TRACKER.md](OPEN_WORK_TRACKER.md). Prior roadmap: [PENDING_WORK.md](PENDING_WORK.md). Companion checkpoint: `CHECKPOINTS/CHANGES/2026-11-18-netlink-store-credentials.md`.

<!-- NO5-STATUS:BEGIN -->
## No5 — Δικαιώματα προβολών Ιδιοκτήτη / ASSIGNED — OPEN

CENTRAL-BACKOFFICE-ACCESS-01. Δημοσιευμένη STORE85 / COMPANY106 πηγή `b64fffa3`: δικαιώματα προσωπικού, συσκευών, αποδεικτικών, ανεξάρτητων εκκρεμοτήτων, εταιρικής πολιτικής, audit context και προϊόντων. Η τελική απογραφή οθονών πρόσθεσε τέσσερα συγκεκριμένα κενά: ημερήσια σύνοψη ταμείου, διερεύνηση βάρδιας, αιτήματα τιμής barcode και πωλήσεις barcode. Ολοκληρώθηκαν στην πηγή. Συγκεντρωτική182fileσουίτα980tests:932PASS/11παλιάharnessFAIL/37SKIP· διορθώθηκαν όλα11 και τελικός affected13fileέλεγχος96PASS/3actualPGSKIP/0FAIL. Client build1m19sPASS. Δεν αθροίζονται επικαλυπτόμενα reruns.

Τα πραγματικά native οικονομικά/SQL διατηρούνται με ανεξάρτητα frozen proofs. Γνήσια EMPLOYEE contexts, μόνο παθητικές αναγνώσεις, νέα ονομαστικά grants χωρίς αυτόματη παραχώρηση. Έλεγχοι εταιρείας/καταστήματος/γονέων/modules και ανάκλησης πριν και μετά την ανάγνωση. Όλα20 source-bound backup hashes αμετάβλητα. Τα αποδεικτικά προβάλλονται τοπικά με checksum/MIME validation· stored video metadata δεν δίνει εντολές/media. Cash έχει CASH_CONTROL, barcode STORE_MODE χωρίς πλαστό ONLINE_RADIO γονέα.

COMPANY100 CI44348648489:6528PASS/3FAIL/1SKIP. Native BASE/CAPTURE πέρασαν party74 και ολόκληρο wholesale helper, κατόπιν operations6 θετικές αναγνώσεις. Σταμάτησαν σε fixture Decimal αντί HTTP number· product100 και επόμενα operations negatives δεν εκτελέστηκαν. Τρίτη αστοχία ήταν VM extraction async δήλωσης. Οι δύο διορθώσεις fixtures έγιναν χωρίς χαλάρωση runtime ελέγχων. Wallet44348648478/Chat44348649215SUCCESS δεν είναι πλήρης αποδοχή. Νέα native CI αποδοχή παραμένει υποχρεωτική.

[Τρέχον checkpoint](CHANGES/2026-11-18-no5-main-report-compatibility.md) · [Product NULL διόρθωση](CHANGES/2026-11-18-no5-product-card-null-settings.md) · [Typed-query διόρθωση](CHANGES/2026-11-18-no5-native-query-contract.md) · [Cash compatibility](CHANGES/2026-11-18-no5-native-null-variance.md) · [Προηγούμενη διόρθωση harness](CHANGES/2026-11-18-no5-native-acceptance-harness.md) · [Πλήρης νέα παθητική πηγή](CHANGES/2026-11-18-no5-final-passive-rights.md) · [Προηγούμενη COMPANY100 πηγή](CHANGES/2026-11-18-no5-product-center-pricing.md) · [Πλήρες ιστορικό](NO5_ACTIVE_HISTORY_2026-11-18.md) · [Κάλυψη Owner](../docs/roadmap/BACKOFFICE_OWNER_VIEW_COVERAGE.md). Exact-head CI44361868226 ολοκληρώθηκε με6575PASS/14FAIL/1SKIP: nativeBASE/CAPTURE σταμάτησαν πριν από εγκατάσταση σε fixture μηνιαίου ledger20 αντί stored-session25. Διορθώθηκε με ρητή σύγκριση προς πραγματικό canonical reader και χωριστή rolling25 απόδειξη. Άλλες2αποτυχίες είχαν stale74 αντί85 count και10 είχαν VM named-export extraction. Μόνο5testαρχεία άλλαξαν· τελικός7fileέλεγχος35PASS/5nativePG-or-imageSKIP/0FAIL. Πραγματική native αποδοχή νέων4STORE/Company106 δεν εκτελέστηκε ακόμη. Wallet, wholesale και ChatretrySUCCESS δεν είναι συνολική αποδοχή. Νέο exact-head CI παραμένει υποχρεωτικό. Legacy94rows και Company1629rows ελέγχθηκαν χωρίς αλλαγή schema/backup profiles. Δεν έγινε παραγωγικό merge/deploy/install, ανθρώπινη σύνδεση ή οικονομική/stock πράξη. Μία κοινή υπάρχουσα LAB συνεδρία στο τέλος με διατήρηση παλιών PASS. Η καταγραφή μένει σε αυτό το block, όχι στο κοινό EOF.

Νεότερο CI44364613030:6587PASS/2FAIL/1SKIP. Προηγούμενες12noninstaller αστοχίες λύθηκαν. NativeBASE/CAPTURE πέρασαν7νέεςSTOREθετικές/monthly20/rolling25 καιdailycash200, μετάinvestigation503· barcode/laterlegacynegatives/install/Company106 δενεκτελέστηκαν. Στενό delegated3regclass::text compatibility προετοιμάστηκε με actualPGprobe και diagnostics, αλλά η αιτία/διόρθωση παραμένουν προςnativeεπιβεβαίωση. Νόμιμο storedvarianceNULL πλέονδιατηρείται ωςNULL μεcanonicaleffective0. Τελικόςaffectedέλεγχος44PASS/3actualPGSKIP/0FAIL, clientbuild27.75sPASS,20hashesαμετάβλητα. Καμία παραγωγική διάθεση ή ανθρώπινη αποδοχή.

Exactb9 CI44368265130:6591PASS/2FAIL/1SKIP. ActualPGregclassprobePASS και BASE/CAPTURE πέρασαν όλες11νέεςSTOREθετικές, nullablecash/investigation200/foreign404 καιsignedbarcode1τεμ/3€. Σταμάτησανσε fixtureBADstatus400αντί403. Διορθώθηκαν3typedSTOREqueryassertions400+exactcode (barcodeBAD/date, cloudq), ενώCOMPANYcentral403/tenant/writer/module/revocation παραμένουν. Μόνο2fixtureαρχείαάλλαξαν·18PASS/2PGSKIP/0FAIL. Source/build/browser αμετάβληταεπαναχρησιμοποιήθηκαν,20hashesσταθερά. ΥπόλοιπανέαSTOREαρνητικά/legacynegatives/install/Company106 δενεκτελέστηκαν ακόμη. ΝέοnativeCIυποχρεωτικό, ανθρώπινεςδοκιμέςόλεςμαζίστοτέλος.

Νεότεροb64CI:6591PASS/2FAIL/1SKIP. ΠλήρηςlegacySTORE7+new4 μεόλααρνητικά, πραγματικόbackup/restore/install/epochs/audit καιCompanyhelpersέωςOperations88PASS. Product100catalogPASS, card503σενόμιμοStoreProductminStockNULL. SalePrice/minStock πλέονnullableχωρίςμετατροπήσε0, UIδείχνεικληρονομούμενητιμή/μηορισμένοόριο. 40PASS/2PGSKIP/0FAILκαιbuild34.47sPASS. ΥπόλοιποProduct100/Company106εκκρεμεί. Νέοmain199916bc περιέχειreportoperational/core20καιmonthlypayments· ηενσωμάτωσηκαιελεγχόμενοproposalrebind/nativeproofεκκρεμούν, όχιτυφλήαλλαγήhashesήαυτόματηCOMPANYoperationaleligibility.

Main199916bc ενσωματώθηκεμεpeer4021/4022: διατηρούνταιNo5readonly/freshgrant/UI-scopesκαιηχωριστήπαρατήρησηπληρωμής. Ελεγχόμενοsourceclosure20→23 (4reviewedrebind+3newdependencies,16παλιάσταθερά), BASE/CAPTUREtarget/review/authorityαμετάβλητα. Dockerσυσκευασία+PythonselectorsκρατούνCompanyκαιREPORTS_ONLYχωριστά·τα9operationaltablesδενκάνουνCompanyeligibleαυτόματα. Integrated19file175tests:170PASS/5native-image-browserSKIP/0FAIL,build36.42sPASS. Fresh23-sourcepairedworker/fullprivatebackup/restoreκαιυπόλοιποProduct100/Company106CIεκκρεμούν. Καμίαπαραγωγικήδιάθεση/εγκατάστασηήανθρώπινηδοκιμή.

18/11 νέα τεκμηρίωση: δημοσιευμένο f6d8c740 πλήρεςCI44378280707 SUCCESS6654PASS/0FAIL/2optionalSKIP, πραγματικά BASE/CAPTURE privatebackup/restore/native106 και Docker,8HTTP E2E και browser jobs PASS. Προετοιμάστηκε χωριστό CURRENT_CAPTURE291tables Company-read-only, SOURCE8/TARGET9 Account,45sourceclosure,6canonical runtimecolumns/240FK/388guards και source-derived defaults. Δεν υπάρχει νέο πραγματικόCurrent PostgreSQL/Docker proof ή παραγωγική εγκατάσταση. Combined179PASS/1legacy-importFAIL/5SKIP: γνήσια regression διορθώθηκε χωρίς αλλαγήfixture, focused19PASS/2PG-DockerSKIP. BuildPASS48.02s· Python8PASS. Ενσωμάτωση νεότερουmain και freshCI εκκρεμούν. Human tests μία φορά στο τέλος.

Mainc88b7aad ενσωματώθηκεκαθαρά·τελικό192tests187PASS/0FAIL/5PG-Docker-browserSKIP,build55.84sPASS. FreshCurrentactualCIεκκρεμεί.

Επόμενηγέφυρα: προσωπικόSA HTTPdescribe/inspect/install στο υπάρχονInstallationCenter· strictsession/DTO/υπογεγραμμέναreceipts/defaultOFF. Runtimeprerequisitesμόνοread-onlyflags, όχιprovisioning. Affected23PASS/1actualPGSKIP/0FAIL,build18.83sPASS·45sourcebindingsαμετάβλητα. ΔημοσιευμένοCurrentfb7cc753 CI44389809351τρέχει·chat/wallet/wholesaleSUCCESS. Bridgeεκκρεμείpublication,παραγωγή/ανθρώπινηαποδοχήNOTTESTED.

ActualCurrentfb7CI:6677PASS/2FAIL/2optionalSKIP. DockerκαιlegacyBASE/CAPTURE106PASS. CurrentfixtureέλειπεcanonicalMONTHLYcheck·διορθώθηκεμόνοfixture,όχιinspector. OwnerUItestξεχωρίζειnamedavailabilitystatusαπόsaveconfirmation·48/48PASS. CurrentnativeinstallationπαραμένειNOTTESTEDμέχρινέοCI.

Main6992085 warehouseVAT/Marginparity+No2claimsενσωματώθηκε·σύγκρουσηστοίδιοarchive λύθηκεκρατώνταςnativeOwner/POSφίλτρα καιdelegatedreadOnlyόρια. Νέοmountedparity1PASS,build22.13sPASS. Source45αμετάβλητα. Τοπικόmergeμενέοmain προςδημοσίευση γιαναξεκινήσειexactCI,όχιπαραγωγή.

Νεότεροmaine614529ReportV2ενσωματώθηκεμερητήεπίλυσηexecutor/worker/Docker. Closure45→47(6reviewedbytechanges+2newcolumninputs),όλαBASE/CAPTURE/Currenttarget-identitiesαμετάβλητα.34targeted:31PASS/0FAIL/3localSKIP,Python23PASS,bridge/warehouse14PASS,build33.07sPASS. Company291καιReportsV2292έχουνχωριστάfences·κανέναcomposedproductioneligibility. FreshCIυποχρεωτικό·όλεςοιανθρώπινεςδοκιμέςστοτέλος.

Συνέχεια:6700PASS/1FAIL/3optionalSKIP στο013ef85·SQLobserverπεριλάμβανεindexattributesσανcolumns. Διορθώθηκεrelkindfilter,strictcatalogueαμετάβλητο,47hashesverified. ActualSOURCE+10driftcasesPASS·fullnative17ENV-BLOCKEDστοprivateUnixsocketpg_ctl(1FAIL,όχιPASS). Python24PASS. ΥποστηριζόμεναVAT/Marginφίλτραφαίνονταιπλέονκαιμεproducts.read/readOnlyχωρίςwriters·UI53PASS/build18.05sPASS. NativeCurrentfullproofκαιproductionεκκρεμούν,όλεςhumanδοκιμέςστοτέλος.

Main42601f0No2counters/postingενσωματώθηκε·κοινόreadonlycoreκρατάpeerπροβολές/φίλτρα/cursorκαιγνήσιοNo5pre/postgrant. Server85PASS,actualReactUI44PASS(πραγματικόChromiumεξαιρέθηκετοπικά),build26.45sPASS. Νέοdelegatedcounterfilterέχειίδιαcompany/store/month/filterταυτότητακαικαμίαemailενέργεια. Source47αμετάβλητααπόobserverfix·freshCurrentCIεκκρεμεί.

PR4007 CI44402256147 tested the synthetic merge and exposed a stale COMPANY source binding after No4 changed the purchase-order route. Reviewed the scoped invoice transfer and refreshed only its SHA-256 in the inactive COMPANY compatibility packet. Local rights and verifier checks passed; native backup/restore and final shared LAB acceptance remain open.

Main 885f00f0 changed the bound purchase-order route again. The refreshed inactive COMPANY packet retains its existing guards and passed targeted local checks. Native acceptance and the shared LAB session remain open.

Installation candidate integrates 868feb5d. Resolved seven shared-file overlaps with invoice inspection, expected receipts and reversal costing. Full candidate CI and guarded common LAB installation remain pending.

20/11 No5 follow-up: gated navigation and sales/cash/shift table presentation prepared after the observed delegated UI issue. Common LAB acceptance and review of remaining capabilities are open.

20/11: local server candidate for explicitly delegated shift-template create, update and status actions. Staff editor, staff rules and LAB acceptance remain open. See [checkpoint](CHANGES/2026-11-20-no5-shift-template-actions.md).

20/11 No5: scoped staff actions for Workforce rules and shift templates include create/edit/status controls. Local build and focused regression checks passed. Browser/LAB and release remain open. See [checkpoint](CHANGES/2026-11-20-no5-workforce-action-editors.md).

20/11 No5 — scoped leave approval and rejection prepared locally. [Checkpoint](CHANGES/2026-11-20-no5-leave-decisions.md).

20/11 No5 — επιβεβαίωση λοιπών εξόδων Υπευθύνου. [Checkpoint](CHANGES/2026-11-20-no5-expense-confirm.md).

21/11 No5 — φωτογραφική προεπισκόπηση βοηθού για Υπεύθυνο. [Checkpoint](CHANGES/2026-11-21-no5-invoice-photo.md).

21/11 No5 — Αντιστοίχιση ειδών στις νέες γραμμές φωτογραφίας. [Checkpoint](CHANGES/2026-11-21-no5-invoice-photo-products.md).

21/11 No5 — Σύνδεση υπάρχοντος εξόδου ως έναντι. [Checkpoint](CHANGES/2026-11-21-no5-supplier-recovery.md).

21/11 No5 — Owner comparison: separate bulk selection for available company views, matching action grants for leave approval/rejection/cancellation, scoped to the original store. Six focused tests pass. Full combined CI and LAB pending. [Checkpoint](CHANGES/2026-11-21-no5-owner-parity.md).

21/11 No5 — added selectable store-scoped leave request creation, with live authorization, eligible employee selection and replay-safe submission. [Checkpoint](CHANGES/2026-11-21-no5-owner-parity.md).

21/11 No5 — selectable attendance correction, review and overtime approval plus first schedule draft. Fixed catalogue and all-rights PostgreSQL fixture regressions. Joint CI and LAB acceptance pending. [Checkpoint](CHANGES/2026-11-21-no5-owner-parity.md).

21/11 No5 — delegate assignment editing and schedule preview, approval and publication independently by store. Release scope limited to owner/manager rights. [Checkpoint](CHANGES/2026-11-21-no5-owner-parity.md).

22/11 No5 — opt-in CSV of displayed shifts for the selected store. [Checkpoint](CHANGES/2026-11-22-no5-shift-report-export.md).

22/11 No5 — prioritized delegated editing of individual POS operator permissions. [Checkpoint](CHANGES/2026-11-22-no5-operator-permissions.md).

22/11 No5 — combined manager rights follow-up for POS invoice access, schedule exceptions, attendance CSV, shift print and warehouse print. [Checkpoint](CHANGES/2026-11-22-no5-rights-batch.md).
22/11 No5 — delegated print of the loaded inventory archive page. [Checkpoint](CHANGES/2026-11-22-no5-warehouse-print.md).

22/11 No5 — delegated edits to employee contact and shift availability. [Checkpoint](CHANGES/2026-11-22-no5-workforce-employee-details.md).

<!-- NO5-STATUS:END -->

- 26/11/2026 · Νο 7 · [Πρωινό και τελικό email ταμείων](CHANGES/2026-11-26-no7-two-daily-cash-emails.md).

## 17/11/2026 — SHIFT-CLOSE-INVOICE-MOBILE-01 — TECHNICALLY LIVE / AWAITING COMMON LAB

Owner approved source merge and publication on 17/11/2026. PR #4011 exact head `0c4f97cc7ea83cc6d1a4d15d3e173351d60c67fa` passed full Node20 CI `44169632000` (all five jobs SUCCESS). Expected-head squash merged `1af6d3173a462cf1f610307db14af5202a5cbf04`. Main retains the unrelated #4010 table-service documentation; runtime source matches the reviewed candidate. Full combined-main CI `44172996676` also passed all five jobs. No required check was bypassed or manually replaced.

Ordinary guarded deploy workflow `44174787012` SUCCESS triggered the existing Render service `srv-d9isenfavr4c73bdh52g` in confirmed workspace `tea-d9ie26vaqgkc739uudqg`. Deploy `dep-dbubvtl6e07s73f5m69g`, trigger deploy_hook, became LIVE exact `1af6d3173a462cf1f610307db14af5202a5cbf04` at 17Nov2026 21:00:08.487877 UTC / 23:00:08 Athens. Previous healthy revision `e4210cf93987596cb0ec59cb4daefd1f399fc386` was independently observed before release. No manual redeploy, service/plan/configuration change, rollback, credential change or financial action.

Independent no-cache GET /api/health at 21:00:43.905797 UTC and 21:02:59.144401 UTC returned HTTP200 / ok=true / exact new revision. The public application HTML also responded and references `/assets/main-g2A23gbV.js`. This proves technical installation, not authenticated invoice/POS/device acceptance.

Post-live observation: the new instance emitted connection-pool/transaction timeouts during its first minute, including cash-control/auth/FTEXT and the existing invoice worker. These were real observations, not ignored successes. An initial follow-up log query from 21:01:30 UTC returned zero error-level entries. A later query showed only the separately retained TABLE_SERVICE/Online module-denial messages already present before rollout; no new database timeout was observed in that follow-up window. HTTP 21:02 bucket had 8x500, 11x503, 13x499; the 21:03 bucket had 0x500, 1x503 and 0x499, with 220x200 (partial/latest measurement); 1x503 per minute also existed before rollout. CPU/memory showed no process resource exhaustion. Recovery was observed, but the cause is NOT DIAGNOSED and a long-term performance claim is not made. No pool-size/timeout/role/module settings or business records were changed for diagnosis.

Scope installed: QR mobile photo transfer and camera capture on both missing-invoice acquisition paths; safe selected-store/payment/fingerprint fencing and exact retry; NFD normalization of stored invoice numbers in existing payment lookup, preserving all supplier/company/store/type/reversal/full-number/amount guards and the 0.05 EUR tolerance.

Remaining acceptance belongs in the owner's final shared session on the existing LAB: physical phone QR multi-page transfer, camera photo, connection to one existing unpaid-document obligation/original payment, refreshed pending close state, and retained no-double-payment behavior. No actual supplier invoice/payment/shift-close replay, new stock/fiscal operation or new LAB/USER/PASS manual claim occurred. Source implementation and technical release are complete; functional acceptance remains NOT TESTED. Keep original invoices/payments; do not repay the real invoice to test recovery.

Evidence: PR https://github.com/xrhstosmanis-design/myworkstation-app/pull/4011 · main CI https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/44172996676 · guarded release https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/44174787012 · Render https://dashboard.render.com/web/srv-d9isenfavr4c73bdh52g/deploys/dep-dbubvtl6e07s73f5m69g .

## 17/11/2026 — SHIFT-CLOSE-INVOICE-MOBILE-01 — source candidate / AWAITING CI AND LAB

Approved assignment #4008 merged `0a1e6f4`; causal amendment #4009 merged `be6c767` before their source edits. Source candidate is based on `be6c767`. Owner remains /root. No deployment or live financial operation performed.

Implemented shared QR mobile-photo reception, camera capture and page management in both the plain pending-invoice panel and the upper FAST_PAYMENT_WITHOUT_DRAFT close recovery form. Each acquisition is fenced to store, API, selected original payment and fingerprint; cancellation, replacement and unmount reject late uploads/streams. Preserve one PDF or up to five photos and existing 6.5 MB total limits. Submission is explicit, serialized and reuses prepared original bytes after an uncertain response. Confirmed handoff refreshes close pending state; plain capture remains without AI, existing fast recovery retains its guarded AI/draft semantics.

Root cause reproduced in isolated PostgreSQL: JavaScript invoiceToken deaccented Greek, but the SQL lookup discarded the accented letter itself. Synthetic number `ΆνευΧ-12345` could not find its own payment. SQL now applies NFD normalization before uppercase/filtering, matching JavaScript. The before regression had 6 failures; the corrected native Unicode suite and retained pending-invoice fixture all pass. Company/supplier/store/type/reversal/full-number/amount guards and the existing 0.05 EUR tolerance remain unchanged. No production repair, re-payment, historical replay, stock/fiscal action or shift-close bypass.

Local validation (Node 24.22.1):
- 67/67 protected tests PASS, 0 failed, 0 skipped: invoice-payment-reuse-v1, pos-fast-handoff-recovery-v1, pos-pending-invoices, pos-pending-invoices-ui and new pos-pending-invoices-mobile-ui.
- 33/33 isolated native PostgreSQL 18.6 tests PASS, 0 failed, 0 skipped: new invoice-payment-unicode-postgres plus retained pos-pending-invoices-postgres.
- Initial retained native fixture ran with the embedded server's Europe/Athens timezone and had three dependent assertion failures. The unchanged fixture passed when the isolated server was configured to UTC, matching its expected test environment. No assertion, timeout or skip was relaxed.
- `npm run build` PASS, Vite 10.64s; TABLE_SERVICE bundle verification PASS. `git diff --check` PASS.

Hosted LAB and physical mobile/camera acceptance remain NOT TESTED, to join the user's final common test session. Source merge/deployment requires the owner's approval; only documentation claims have been approved for merge so far. Next: full exact-head Node20 CI, review the source PR, then approved installation and the final shared LAB session. Do not ask the user to repeat the real supplier payment.

## 17/11/2026 — SHIFT-CLOSE-INVOICE-MOBILE-01 — causal amendment before source

User screenshot reports paid invoice recovery rejected by fast-handoff despite the pending close row. The upper FAST_PAYMENT_WITHOUT_DRAFT recovery form is distinct from the plain pending panel. Read-only source diagnosis: invoiceToken removes NFD combining marks, while findInvoicePayment SQL currently uppercases then drops non-range characters, losing precomposed accented Greek letters. Synthetic reproduction target: ΆνευΧ-12345. This is a suspected cause pending native PostgreSQL proof, not a repair of live data.

Same /root owner and branch; extend the bounded source scope to `client/src/components/store/StoreShiftClosePanel.jsx` (FastPaymentDraft acquisition and stale response guards only), `server/src/lib/invoice-payment-reuse.js` (lookup normalization only), new `server/test/invoice-payment-unicode-postgres.test.js`, and existing `server/test/invoice-payment-reuse-v1.test.js` (normalization regression only). Retain originally claimed pending panel and new mobile UI test. Reuse the same acquisition UI in both close attachment paths, without changing close/PIN guards, payment identity, supplier/store/type/reversal/amount checks, AI route semantics or financial state. Existing invoice/payment and shift owners retain all other scope.

Required before completion: native accented/decomposed Greek lookup matching and rejection boundaries, protected payment reuse/handoff/pending tests, mounted QR/camera scenarios on both close paths, build and full CI. One original payment, no duplicate charge, no live financial repair, no historical replay, no close bypass. This amendment must merge before the newly added source paths are edited. Final functional LAB remains in the common session and NOT TESTED.

## 17/11/2026 22:08 EET — SHIFT-CLOSE-INVOICE-MOBILE-01 — proposed independent assignment /root

Branch `fix/shift-close-expense-mobile-20261117`, base `e4210cf`. User requests QR photo transfer from mobile and camera acquisition when attaching a missing invoice at shift closure, matching the existing POS payment flow. Status: CLAIM PREPARED; source and hosted LAB NOT TESTED. Claim must land on main before source edits under AGENTS.md. Existing invoice, cash, PIN, scanner, myDATA and role owners remain retained.

Bounded proposed source scope: `client/src/components/store/StorePendingInvoicePanel.jsx` and new `server/test/pos-pending-invoices-mobile-ui.test.js` only. Reuse existing `useMobileDocumentPhotos`, `MobileDocumentPhotosQr`, camera acquisition helpers and document photo bundling unchanged. Do not edit shared close/PIN, backend routes, payments, AI/OCR, mobile upload service or other assigned files. Bind each mobile/camera session to the selected store/payment/fingerprint; cancel on selection, store/API change, cancellation, unmount and submission. Preserve up to five pages, current attachment limits, plain capture, original payment identity, durable confirmation and safe exact retry. Automatic pending-list/close refresh only after confirmed attachment.

Acceptance preparation: mounted component checks for mobile multi-photo reception and upload against original pending payment, camera capture, stale async responses after store/payment switch, cancellation, limits, duplicate-submit suppression and failed-upload retry. Run existing pending UI/service regressions and client build. Hosted existing LAB acceptance belongs in the final shared session; no repeated payment or unmeasured shift close. No implementation, deployment, new functional PASS or financial action is claimed here.

Checkpoint: `CHECKPOINTS/CHANGES/2026-11-17-shift-close-invoice-mobile.md`.

## 17/11/2026 — POS-PACK-STOCK-01 / POS-SCAN-RETURN-01 — DEPLOYED / AWAITING GROUPED LAB

Owner /root; source branch `feat/pos-packs-cash-returns`; PR #4006. Claims #4001/#4005 are merged. Distinct store-priced package sale products consume linked base units (24/6), and direct scanned customer returns atomically restore stock and reduce only current-terminal cash, with audit/replay/cancel protection. Original card totals and existing fiscal/return/permission gates are preserved. No production data or fiscal/provider action was run.

Node 20.20.2 / isolated PostgreSQL 18.6: **25 PASS / 0 FAIL / 0 SKIP**, including the complete 26,656-product read-only catalog and existing cancellation/baking controls. Frontend build PASS. PR CI 44170419099 passed (6,113/0/0). Approved PR #4006 merged as a7bb1c4c00662118dc0c5e794172ca6e3817b0d2; main CI 44183245449 attempt 2 passed (6,170 PASS / 0 FAIL / 1 SKIP + 8 backup-monitor PASS). Guarded Render deployment 44188819828 succeeded; public health confirms the exact merged revision. Real LAB remains pending. User acceptance is one grouped Owner → POS → final Owner review session at the end; no repeated role switching requested now.

Release checkpoint: `CHECKPOINTS/CHANGES/2026-11-17-pos-packs-cash-returns-release.md`. Implementation and complete validation history: `CHECKPOINTS/CHANGES/2026-11-17-pos-packs-cash-returns-implementation.md`. Foundation history remains in `CHECKPOINTS/CHANGES/2026-11-17-pos-package-cash-return-foundation.md`. Scope/pending acceptance: `docs/roadmap/POS_PACKS_RETURNS_2026-11-17.md`; evidence `CHECKPOINTS/EVIDENCE/pos-packages-cash-return-20261117/local-validation.json`. Other owners remain unchanged. This update edits only this module's existing row so independent pages may continue prepending their own updates without a shared-prefix conflict.

- 2026-11-17 · Νο 15 TABLE_SERVICE · Κινητό, μεταφορά, ένωση και διαίρεση λογαριασμού · [Checkpoint](CHANGES/2026-11-17-table-service-account-operations.md) · #3998 / e4210cf · main CI 6105 PASS + 8 recovery, guarded LIVE 22:26 Αθήνας · κοινή φυσική αποδοχή LAB εκκρεμεί.

# MyWorkStation — Μικρό ενεργό μητρώο βοηθών

- 2026-11-17 · 13–14 · Διόρθωση ιστορικού κόστους και επισκόπηση εκκρεμών αγορών · [Checkpoint](CHANGES/2026-11-17-no13-no14-batch-source.md) · Τοπικοί έλεγχοι, CI και κοινή αποδοχή LAB σε συνέχεια.

- 2026-11-17 · Νο 13 · LAB PASS για CSV και εκτυπώσιμη προβολή «Χωρίς ΦΠΑ» στο c19e099 · [Checkpoint](CHANGES/2026-11-17-no13-csv-vat-scope.md) · PDF, φυσική εκτύπωση και υπόλοιπο 13–14 ανοιχτά.
- 2026-11-17 · Νο 4 · POS → Βοηθός → BackOffice · [Checkpoint](CHANGES/2026-11-17-no4-pos-assistant-backoffice.md) · Ενιαία συναλλαγή μεταφοράς, 64 τοπικοί έλεγχοι PASS, CI και LAB εκκρεμούν.

- 2026-11-17 · Νο 7 CASH-UNIFIED-AUDIT-15 · Ημερήσια αυτόματη αναφορά με ελεγμένα ευρήματα · [Checkpoint](CHANGES/2026-11-17-daily-cash-delivery-evidence.md) · 43 τοπικοί έλεγχοι PASS, CI και LAB εκκρεμούν.
- 22/11/2026 · Νο 7 · Προγραμματισμός αυτόματων αποστολών ανά κατάστημα · [Checkpoint](CHANGES/2026-11-22-no7-automatic-delivery-schedules.md).
- 23/11/2026 · Νο 7 · Ανάγνωση χειρογράφων στην προγραμματισμένη ώρα · [Checkpoint](CHANGES/2026-11-23-no7-scheduled-paper-window.md).

- 2026-11-17 · Νο 27 · Κεντρική Διαχείριση και σελίδα Ιδιοκτήτη · [Checkpoint](CHANGES/2026-11-17-no27-central-owner.md) · Τοπική υλοποίηση στο `work/no27-central-owner`, 96 συνδυασμένοι τοπικοί έλεγχοι και build PASS · CI και LAB εκκρεμούν.

- 2026-11-17 · #23 TABLE_SERVICE · Ενιαίο συνθετικό HTTP E2E · [Checkpoint](CHANGES/2026-11-17-table-service-combined-ci.md) · CI και hosted LAB εκκρεμούν.

- 2026-11-17 · [Ιστορικό κόστος από αρχική γραμμή αγοράς](CHANGES/2026-11-17-sales-report-original-pack.md) · Εκκρεμούν CI και LAB.

- 2026-11-17 · #23 TABLE_SERVICE · Μερική πληρωμή μετρητών LAB · [Checkpoint](CHANGES/2026-11-17-table-service-partial-cash-lab.md) · CI PASS στο f572ff9, λειτουργική δοκιμή εκκρεμεί.

- 2026-11-16 · #23 TABLE_SERVICE · Χρέωση επιλογών στον γύρο · [Checkpoint](CHANGES/2026-11-16-table-service-modifier-prices.md) · Draft, CI PASS στο 4a45dd39, μερική πληρωμή και LAB εκκρεμούν.

- 2026-11-17 · Ιστορικό κόστος Στατιστικών Πωλήσεων · [Checkpoint](CHANGES/2026-11-16-sales-report-pack-cost.md) · PR #3969 · LAB NOT TESTED.

- 2026-11-16 · #23 TABLE_SERVICE · Αλλαγή σερβιτόρου σε ανοιχτό τραπέζι · [Checkpoint](CHANGES/2026-11-16-table-service-waiter-assignment.md) · CI/LAB εκκρεμούν.

- 2026-11-16 · #28 · Μικτή επιλογή αποθήκης από εξουσιοδοτημένο χειριστή · [Checkpoint](CHANGES/2026-11-16-backoffice-staff-stock-line-exclusions.md) · AWAITING LAB.

- POS εσωτερική διακίνηση · Διόρθωση αναγνωριστικού χειριστή στην κίνηση αποθέματος · [Checkpoint](CHANGES/2026-11-16-pos-transfer-minimize-lab.md) · LAB επαναδοκιμή εκκρεμεί.

- 2026-11-17 · Νο 9 · Αυτόματα email προσφορών και απογραφής · [Checkpoint](CHANGES/2026-11-17-promotion-result-email.md) · Προσφορές CI 5/5, προστέθηκαν απογραφή και lifecycle, ενιαίο CI και τελικό LAB εκκρεμούν.
- 2026-11-21 · 7–9 · ASSIGNED /root · Stage B πριν-source: νέο ρητό No7 V4 και V3→V4 metadata-only μετάβαση, strict source projection/revalidation και διατήρηση όλων των security deny rows χωρίς ανάγνωση/hash/DML τους. No14 V1 αρχεία/19f6/75dd ανέπαφα, καμία default/env/hosted εφαρμογή. Αναγκαία μόνο computed No5 provenance/packaging/parity αρμοδιότητα, χωρίς authority αλλαγή. [Claim](CHANGES/2026-11-21-report-security-v4-transition-claim.md). Claim #4138 merged f96d2a4. Stage B source candidate: explicit V3→V4, runtime/profile/UI και πραγματικό isolated PG18.7/Node20 native 12 PASS / 0 FAIL / 0 SKIP· 57-source closure/Python parity και frontend build PASS, full CI εκκρεμεί, όχι hosted apply. [Validation](CHANGES/2026-11-21-report-security-v4-transition-validation.md). Draft/root review πριν δημοσίευση source.
- 2026-11-21 · 7–9 · ASSIGNED /root · Stage A claim #4130 merged 28fb789 πριν source. Τέσσερα νέα ανεξάρτητα αρχεία: frozen security definition/strict read-only collector και SNAPSHOT_ONLY projection/tests. Actual isolated PostgreSQL18.7 + pure batch 7 PASS / 0 FAIL / 0 SKIP, deny rows αμετάβλητα και unknown relations reject. Καμία shared εισαγωγή/profile/No14 αλλαγή ή hosted apply· μελλοντική integration απαιτεί χωριστή ανάληψη. [Receipt](CHANGES/2026-11-21-report-security-compatibility-stage-a.md).

- 28/11/2026 · [Σύνδεση ειδών καταλόγου με εγγυοδοσίες](CHANGES/2026-11-27-supplier-deposit-catalog.md) · Εκκρεμεί LAB BackOffice.

- 2026-11-20 · 7–9 · ASSIGNED /root · #4096 merged 46ec68e, full source/main CI 5/5 SUCCESS, 6915 PASS / 0 FAIL / 4 optional SKIP και 8 backup PASS· native driver/dispatch/legacy/START εκτελέστηκαν. Ανθρώπινη CASH παρουσίαση και ιδιωτικό actual-payload preview με ίδια στοιχεία, χωρίς resend/reset. LIVE 46ec68e επιβεβαιώθηκε με κανονικό guard 44759535947 και exact no-cache health· παλιό ledger 2 ACCEPTED/version 4 αμετάβλητο έως 15:13:59 UTC και θετικό mailbox control 15:14:38 UTC μόνο αρχικό μήνυμα. Δεν έγινε resend και δεν δηλώνεται νέο formatted inbox. Το παλιό RAW JSON email παραμένει παλιό delivery proof, όχι νέο formatted inbox PASS. [Validation](CHANGES/2026-11-20-report-cash-human-mail-validation.md).
- 2026-11-20 · 7–9 · ASSIGNED /root, συνέχεια fix/report-closed-carry-in-20261120 · Προ-source claim #4085 merged 4c25a5a μετά CI 44720105539 SUCCESS. Πραγματικό Διαδόχου DAILY 19/11 πριν: 4 βάρδιες/HOLD. Υποψήφια περιορισμένη διόρθωση: έγκυρος κλειστός μη επικαλυπτόμενος predecessor context, εκτός owned totals/count/reviewed evidence, εντός fingerprint· open/invalid/foreign/duplicate/overlap HOLD προστατεύονται. Node20 42 PASS / 0 FAIL / 1 native-env SKIP, ανεξάρτητη ανασκόπηση χωρίς blocker. Πλήρες native CI και πραγματικό after εκκρεμούν. [Ανάληψη](CHANGES/2026-11-20-report-closed-carry-in.md), [validation](CHANGES/2026-11-20-report-closed-carry-in-validation.md).
- 2026-11-20 · 7–9 · ASSIGNED /root, συνέχεια fix/report-chat-compatibility-20261120 · Προ-source ανάληψη strict reports-only V3 για τους τέσσερις υφιστάμενους πίνακες Chat που αποκλείουν το πραγματικό installer inspect με 503. V1/V2 και auth διατηρούνται, καμία αλλαγή συμπεριφοράς Chat ή ανάληψη Νο16/Νο14. [Checkpoint](CHANGES/2026-11-20-report-chat-compatibility-claim.md). Claim #4079 merged e23eaa1 πριν source. V3 source prepared: 25 focused PASS και 16 ανεξάρτητοι COMPANY/package PASS, 1 τοπικό Docker skip· native PostgreSQL V3 PASS στο source CI44697723679, μία παλιά προσδοκία 47→49 διορθώθηκε· νέο full CI και LAB εκκρεμούν. Κλειστή provenance 47→49, παλιά manifest/COMPANY hashes αμετάβλητα. [Ανασκόπηση](CHANGES/2026-11-20-report-chat-compatibility-provenance.md).
- 2026-11-19 · 7–9 · Συνεδρία καρτέλας εγκατάστασης αναφορών · /root · fix/report-installer-session-binding-20261119 ·13 context/mounted +2 πραγματικά issueSession/auth HTTP PASS· installer-only mount capture, ακριβές request binding και ακύρωση πακέτου/έγκρισης σε αλλαγή identity· shared login και γενική PlatformAdminApp ανέπαφες, κοινή αρμοδιότητα Νο5 διατηρείται· CI και hosted αποδοχή εκκρεμούν. [Checkpoint](CHANGES/2026-11-19-report-installer-tab-session.md).
- 2026-11-18 · 7–9 · Κεντρική οθόνη προετοιμασίας αναφορών · /root · fix/report-event-installation-ui-20261118 · [Checkpoint](CHANGES/2026-11-18-report-event-installation-ui.md) · Συνέχεια #4000/#4021: UI και reports-only συμβατότητα εννέα πραγματικών πινάκων, strict hosted preflight PASS, native εγκατάσταση/CI σε εξέλιξη· hosted SQL/profile και επιχειρησιακή αποδοχή OPEN.
- 2026-11-18 · 7–9 · Canonical session installer · /root · fix/report-installer-backoffice-session-20261118 · [Checkpoint](CHANGES/2026-11-18-report-installer-backoffice-session.md) · Real central preflight403 λόγω BACKOFFICE_USER, περιορισμένη διόρθωση τύπου συνεδρίας με ίδιους role/session ελέγχους· hosted SQL ακόμη OPEN.
- 2026-11-18 · 7–9 · Strict έξι στήλες εγκαταστάτη V2 · /root · fix/report-installer-column-compatibility-20261118 · [Checkpoint](CHANGES/2026-11-18-report-installer-column-compatibility-v2.md) · Νέο αμετάβλητο προφίλ,8 Node+14 Python+3 strict/WASM+4 native PASS χωρίς FAIL/SKIP· hosted κατάλογος συμφωνεί· CI/εγκατάσταση/αποστολή OPEN.

**Κατάσταση:** ΕΝΕΡΓΟ ΜΙΚΡΟ ΜΗΤΡΩΟ CI από το merge #3719 — το OPEN_WORK_TRACKER.md παραμένει authoritative για ownership/PASS.

- Εσωτερική διακίνηση POS · Συμβάντα · [Checkpoint](CHANGES/2026-11-15-pos-internal-transfer.md) · LAB NOT TESTED. Καρτέλα POS με ελαχιστοποίηση σε προετοιμασία.

- 2026-11-15 · Εσωτερική διακίνηση POS · [Checkpoint](CHANGES/2026-11-15-pos-internal-transfer.md) · LAB NOT TESTED.

Σκοπός: σύντομες, συχνές ενημερώσεις ανά εργασία χωρίς συνεχή επεξεργασία του μεγάλου `CHECKPOINTS/KAT_ACTIVE_LIST_2026-09-05.md`.

- 2026-11-16 · Υπόλοιπα προμηθευτών · [Checkpoint](CHANGES/2026-11-16-supplier-balance-payment-review.md) · PR #3921 · LAB εκκρεμεί.

- 2026-11-15 · BackOffice τιμολόγηση με όλα τα είδη στην αποθήκη · [Checkpoint](CHANGES/2026-11-15-backoffice-invoice-stock-selection.md).

- 2026-11-14 · Επιλογή δικαιωμάτων BackOffice ανά κατάστημα · [Checkpoint](CHANGES/2026-11-14-backoffice-store-permission-selection.md).

- 2026-11-14 · Δικαίωμα επαναφοράς οριστικοποιημένου τιμολογίου · [Checkpoint](CHANGES/2026-11-14-staff-invoice-reopen.md).

- 2026-11-14 · Πλήρης καρτέλα υπευθύνου · [Checkpoint](CHANGES/2026-11-14-staff-full-product-card.md).

| Προτεραιότητα | Εργασία | Υπεύθυνος | PR / issue | Τρέχουσα κατάσταση | Επόμενο βήμα |
| --- | --- | --- | --- | --- | --- |
| 1 | Προσθήκη γραμμής από υπεύθυνο | /root | #3828 | Ενεργό στο Render · LAB PASS για προσθήκη σε πρόχειρο | [Αποτέλεσμα δοκιμής](CHANGES/2026-11-12-staff-invoice-add-line.md) |
| 1 | POS-MYDATA-QR-LEARNING-01 | Ενεργός χειρισμός τιμολογίων POS / myDATA | #3823 | [Κεντρική εκμάθηση επαληθευμένου QR ανά εταιρεία, ΑΦΜ προμηθευτή και τύπο παρόχου](CHANGES/2026-11-11-pos-mydata-qr-learning.md) · source candidate, όχι εγκατεστημένο / LAB NOT TESTED | Πλήρες CI, επαλήθευση στο υπάρχον LAB και δοκιμή πραγματικού scanner χωρίς νέα πληρωμή |\n| 1 | Επιμερισμός ΕΦΚ ανά τεμάχιο | Τιμολόγια προμηθευτών | #3820 | [Τοπικός έλεγχος προεπισκόπησης, καταχώρισης και περιθωρίου](CHANGES/2026-11-11-invoice-excise-per-piece.md) | Πλήρες CI και φιλοξενούμενη δοκιμή |
| 0 | POS shift close with invoice draft recovery | Current POS work | — | [Local candidate](CHANGES/2026-11-10-pos-shift-invoice-draft-guard.md), focused 19 PASS and isolated native PostgreSQL 24 PASS | CI and existing LAB validation |
| 0 | INVOICE-OWNER-FINALIZATION-01 (#28) | Εγκεκριμένη υλοποίηση / παράλληλος πιλότος Claude | #2705, #3715, #3725, #3726, #3727, #3728, #3729 | [Υλοποίηση #3727](CHANGES/2026-11-08-invoice-owner-posting.md), 81 τοπικοί έλεγχοι. Χωριστός πιλότος Claude | 5.959 δοκιμές server πέρασαν. Διορθώθηκε το fixture του καταλόγου. Νέο CI και LAB πριν από πραγματικό παραστατικό; Claude preview lineAudit #3731 merged (CI PASS); BackOffice lineAudit UI #3737 merged (CI PASS, LAB NOT TESTED); Claude workflow scope fix #3741 MERGED (CI PASS); [server cancel step](CHANGES/2026-11-08-invoice-owner-finalization-cancel.md) Claude native-DB 11/11 on initial commit; coordinator added terminal CANCELLED guards and tests; #3743 exact-head CI #9501 PASS; LAB NOT TESTED; BackOffice owner cancel dialog UI #3746 Draft, exact-head CI/LAB pending |
| 0 | INVOICE-OWNER-FINALIZATION-01 / Two-page assistant reopen | Retained #28 owner | #3727 | [Isolated test 2/2 PASS](CHANGES/2026-11-08-invoice-assistant-reopen-two-page-isolated.md) | Hosted LAB pending |
| 0 | INVOICE-OWNER-FINALIZATION-01 / BackOffice multi-photo intake | Retained #28 owner | #3775 | [Dispatch correction](CHANGES/2026-11-09-backoffice-multi-photo-dispatch-fix.md) | Hosted selector and same draft reopen passed; second photo missing in Assistant; loader deployed; hosted replay exposed legacy create interceptor; [#3790 hosted: 2/2 read, draft creation rejected](CHANGES/2026-11-10-backoffice-invoice-reviewed-source.md); [#3804 hosted: draft and return verified, second photo missing](CHANGES/2026-11-10-backoffice-invoice-page-transport.md); [#3807 hosted LAB PASS: both originals after return](CHANGES/2026-11-10-backoffice-invoice-two-page-lab-pass.md); [repeated-code price correction](CHANGES/2026-11-10-invoice-repeated-code-line-prices.md) [LAB preview PASS](CHANGES/2026-11-12-invoice-repeated-code-lab-pass.md) |
| 1 | AUTO-REPORT-OBSERVABILITY-01 | υπάρχουσα ανάθεση — επιβεβαίωση tracker | #2704 | Preview verified; email delivery NOT TESTED | Verify recipients and controlled send |
| 1 | OCR-CONFIDENCE-01 | υπάρχουσα ανάθεση — επιβεβαίωση tracker | #3706, #3709 | Code merged; hosted LAB NOT TESTED | LAB confidence and multipage checks |
| 2 | INVOICE-HEADER-LATENCY / σύγκρουση ποσών σε φωτογραφίες | /root | #3688, #3732, #3733 | Hosted LAB PASS for payable order and review prompt | Physical POS, real-photo repeatability, invoice number and issuer VAT remain open |
| 2 | INVOICE-HEADER-LATENCY / μοναδικό ανεπιβεβαίωτο πληρωτέο | /root | #3688, #3777, #3787 | VAT table payable check implemented and tested locally | Awaiting CI and real-photo LAB retest |
| 2 | INVOICE-HEADER-LATENCY / αριθμός από πολλαπλές φωτογραφίες | /root | #3688, #3739, #3740 | Hosted LAB PASS for number agreement and conflict review | Single candidate proof, real-photo accuracy, issuer VAT and physical POS remain open |
| 2 | INVOICE-HEADER-LATENCY / ΑΦΜ προμηθευτή από φωτογραφίες | /root | #3688, #3748, #3750 | Hosted LAB PASS for VAT agreement and conflict review | Lone candidate, real photos and physical POS remain open |
| 2 | INVOICE-HEADER-LATENCY / ΑΦΜ εκδότη και παραλήπτη | /root | #3688, #3755, #3756 | Hosted LAB PASS for same-VAT review and distinct-VAT control | Unknown or unrelated VAT misread, real photos and physical POS remain open |
| 2 | AI-WALLET-HISTORY-02 | υπάρχουσα ανάθεση — επιβεβαίωση tracker | #3713 | Draft; LAB NOT TESTED | Scoped LAB acceptance |
| 0 | FTEXT-STATUS-ORPHAN-01 / CMD option 9 | retained FTEXT recovery owner | #3695, #3721, #3724 | Source d6fc7958 CI 6/6 PASS; source branch rebased, exact-head CI pending; physical NOT TESTED | Verify native PS5.1 and full PR CI; merge approved by owner; separate approval required for PC install |
| — | Claude automation | Συντονιστής | #3714, #3716, #3717, #3718, #3719 | Compact registry merged in #3719; isolated policy tests PASS in #3718; old central CI #9416 FAIL | Read-only Claude pilot #2 PASS per owner screenshot; invoice write pilot #3725 merged; run #42504018843 Claude step succeeded, git push auth failed; auth fix #3726 merged; push trigger merged #3728 but run not observed; issue-comment trigger proposed; line-audit step on owner reopen added (CI/LAB NOT TESTED, see CHANGES/2026-11-08-invoice-owner-finalization-line-audit.md) |
| 1 | CASH-UNIFIED-AUDIT-15 | retained cash owner | #3708, #3711, #3712, #3736 | Personal preview, one native send and inbox delivery PASS; financial HOLD | [Delivery receipt](CHANGES/2026-11-08-cash-personal-test-delivery.md) · [Layout #3745: production preview PASS; new-layout delivery NOT TESTED](CHANGES/2026-11-09-cash-owner-email-layout-preview.md) · [Readable evidence candidate](CHANGES/2026-11-09-cash-owner-report-readable-evidence.md) · [Return evidence candidate](CHANGES/2026-11-10-cash-return-evidence.md) · [Return preview PASS; paper scope candidate](CHANGES/2026-11-10-cash-paper-report-scope.md) · [Complete evidence claim](CHANGES/2026-11-10-cash-complete-evidence-claim.md) · [Reading reasons candidate](CHANGES/2026-11-10-cash-paper-reading-reasons.md) · [EFTPOS slip difference](CHANGES/2026-11-10-cash-eftpos-slip-difference.md) · [Netlink shift ledger](CHANGES/2026-11-10-cash-netlink-shift-ledger.md) · [Netlink slip comparison](CHANGES/2026-11-10-cash-netlink-slip-comparison.md) · [Selected paper preparation](CHANGES/2026-11-10-cash-selected-paper-preparation.md) · [Automatic cash search UI candidate](CHANGES/2026-11-14-automatic-cash-search.md) |
| — | PLATFORM-COMPANY-LAYOUT-02 | Συντονιστής | #3734 | Chromium layout fixture PASS στα 1920, 1024 και 390 px. `wholesale-isolated-lab` PASS στο CI #9481 | Πλήρες CI στο νέο commit και έλεγχος με σύνδεση πριν από δημοσίευση. [Checkpoint](CHANGES/2026-11-08-platform-company-layout-compact.md) |

| 1 | INVENTORY-RECONCILIATION-01 | retained /root | #3693, #3696, #3645 | FREE/FREE two-code comparison, PDF and XLSX: scoped LAB PASS | Cross-code identity, physical warehouse/time and verified originals remain open |
| — | Invoice stock selection after stocktake | Συντονιστής | #28 | Δύο απομονωμένα σενάρια τιμολόγησης και ακύρωσης πέρασαν | Πλήρες CI και λειτουργικός έλεγχος στο υπάρχον LAB. [Checkpoint](CHANGES/2026-11-10-invoice-stock-selection.md) |
| — | Invoice stock exclusion email | Συντονιστής | #3785 | Local queue and retry simulation | Full CI and LAB SMTP pending. [Checkpoint](CHANGES/2026-11-10-invoice-stock-exclusion-email.md) |
| — | INVENTORY-CATALOG-XLSX-01 | /root | #3798, #3801 | [Ανάθεση](CHANGES/2026-11-10-inventory-catalog-xlsx.md) · Υλοποίηση σε branch, LAB NOT TESTED | CI και δοκιμή XLSX όλων/επιλεγμένων στο υπάρχον LAB |
| — | STORE-CATALOG-APPEND-XLSX | /root | #3811, #3813 | Hosted LAB PASS · 1 νέο είδος · επαλήθευση και με τα δύο barcode | [Τεκμήριο](CHANGES/2026-11-10-store-catalog-append.md) |
| — | OWNER-SHIFT-TIME-FILTER | /root | #3872 | Hosted LAB PASS · 3→1 | [Τεκμήριο](CHANGES/2026-11-10-owner-shift-time-filter.md) |
| 1 | Email delivery history | /root · feat/email-delivery-history | #3793 | IN REVIEW · SMTP evidence and store history | [Checkpoint](CHANGES/2026-11-12-email-delivery-history.md) |

## 27/11/2026 — Έξοδα ΝΕΤΛΙΝΚ / ΟΚΤΟ ανά βάρδια

[Checkpoint](CHANGES/2026-11-27-prepaid-expenses-by-shift.md). Εκκρεμεί LAB.

- 30/11/2026 · [Αποθήκευση ανανέωσης σύνδεσης Android Chat](CHANGES/2026-11-30-android-chat-session-write.md).
- [Android Chat 0.1.22 · Προετοιμασία έκδοσης](CHANGES/2026-11-30-android-chat-022-build.md).


## 24/11/2026 - Price catalog product card - LAB pending

- 28/11/2026 · [Σύγκριση αγορών ανά είδος](CHANGES/2026-11-28-comparable-supplier-list.md).

Price audit opens a pricing card with VAT-exclusive Margin and Markup, plus the full product card for a selected store. [Checkpoint](CHANGES/2026-11-24-price-catalog-product-card.md).

## Κεντρικός συντονισμός σελίδων — 13/11/2026

Η παρούσα σελίδα συντονισμού αναλαμβάνει τη συνέχεια του «Ελέγχου αναθέσεων εκκρεμοτήτων». Οι υπεύθυνοι των ήδη ανατεθειμένων εργασιών παραμένουν στις εγγραφές τους στο OPEN_WORK_TRACKER.

**Υποχρεωτικό για όλες τις ανατεθειμένες σελίδες:** Κάθε σελίδα καταγράφει την πρόοδο στο `CHECKPOINTS/ACTIVE_WORK_2026.md` στον κλάδο εργασίας της και τη συμπεριλαμβάνει στο PR της. Μετά από κάθε ουσιαστικό βήμα γράφει σύντομη ενημέρωση με ώρα Ελλάδας, όνομα σελίδας, εργασία, υπεύθυνο και branch, αποτέλεσμα ανά δοκιμή (PASS / FAIL / NOT TESTED), σύνδεσμο και ακριβές commit για CI ή LAB, εκκρεμότητα και επόμενο βήμα. Τα αναλυτικά τεκμήρια συνδέονται από `CHECKPOINTS/CHANGES/`. Ο συντονιστής διασταυρώνει τις ενημερώσεις και επιλύει επικαλύψεις. Αλλαγή υπευθύνου απαιτεί ονομασμένη παράδοση και ενημέρωση του OPEN_WORK_TRACKER. Ένα PASS καλύπτει το σενάριο που δοκιμάστηκε.

| Ομάδα από την προηγούμενη σελίδα | Επιβεβαιωμένη κατάσταση | Επόμενο βήμα |
| --- | --- | --- |
| Τιμολόγια και POS | [#3844](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3844) merged, 3/3 τοπικοί έλεγχοι αντιστοίχισης. [#3822](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3822) merged για κενά πρόχειρα myDATA. | Επιβεβαίωση του QR POS σε υπάρχον LAB με επαληθευμένο παραστατικό και τεκμήριο. |
| Απογραφή | [#3841](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3841) draft, CI 4/5 με αποτυχίες PostgreSQL restore. [#3771](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3771) CI PASS στο `81afd657`, εκκρεμεί συγχρονισμός με main. [#3858](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3858) draft με τεκμήριο LAB για κίνηση αγοράς +2. | Απομόνωση αποτυχιών, συγχρονισμός, δοκιμές στο υπάρχον LAB. Full Audit: επαλήθευση πρωτοτύπου myDATA και πραγματικής ώρας φυσικής παραλαβής. |
| Email και απόδοση | [#3793](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3793) και [#3834](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3834) merged. [#3827](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3827) ανοικτό για polling, SQL και μετρήσεις HTTP. | Τεκμήριο πραγματικής παραλαβής email και μετρήσεις πριν/μετά στο υπάρχον LAB. |

### Πρώτος έλεγχος συντονισμού — 13/11/2026 22:18 ώρα Ελλάδας

- Κεντρικός συντονισμός · [PR #3860](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3860): [CI #9823 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43499363517) στο `ee6627a0`. Εκκρεμεί ενσωμάτωση του κοινού κανόνα στο main και επιβεβαίωση ενημερώσεων από τους υπεύθυνους.
- Απογραφή · #3841: [CI #9770 FAIL](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43300522469) στο `3acf060c`, με αποτυχίες PostgreSQL restore. Το GitHub τώρα το δείχνει mergeable. #3771: [CI #9573 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/42631870100) στο `81afd657`, παραμένει μη mergeable. #3858: τεκμήριο LAB στο branch, εκκρεμεί CI στο `83619dd0`.
- Email και απόδοση · #3827: [CI #9735 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43104586861) στο `9fd6067e`, η εγγραφή του branch αναφέρει ακόμη CI PENDING. Παραμένει μη mergeable. Εκκρεμούν οι μετρήσεις LAB και το τεκμήριο παραλαβής email.
- Τιμολόγια και POS · Ο κλάδος του #3844 έχει το ενεργό μητρώο. Εκκρεμεί εγγραφή του ελέγχου QR POS με τεκμήριο LAB.

### Διασταύρωση νεότερων τεκμηρίων — 13/11/2026

- Τιμολόγια · Το [#3853](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3853) είναι merged. [CI #9805 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43485507790) στο `d815bee1`. Η διαγραφή του κωδικού προμηθευτή κατά την αποθήκευση barcode τεκμηριώνεται στο [checkpoint](CHANGES/2026-11-13-invoice-clear-supplier-code.md). Για τα τρία είδη χρειάζεται έλεγχος της πραγματικής αντιστοίχισης και του αποθηκευμένου barcode ανά γραμμή. Η συγχώνευση του κώδικα δεν τεκμηριώνει τις τρεις καταχωρίσεις.
- Συντονισμός · [CI #9824 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43500322685) στο `98ae7b95`. Ο έλεγχος ταξινόμησης και οι δύο έλεγχοι Windows πέρασαν. Τα `build-and-test` και `wholesale-isolated-lab` παραλείφθηκαν. Η καταγραφή στο main και οι ενημερώσεις από τις υπόλοιπες σελίδες παραμένουν προς επιβεβαίωση.

### Οριστικοποίηση τιμολογίου και διάγνωση CI — 13/11/2026

- Τιμολόγια · Ο ιδιοκτήτης επιβεβαίωσε από τη σελίδα «διορθώσεις τιμολογίων κτλπ» ότι οριστικοποίησε το τιμολόγιο και είναι ΟΚ. Η οριστικοποίηση κλείνει ως επιβεβαίωση χειριστή. Δεν υπάρχει ανεξάρτητο τεκμήριο για τις τρεις τιμές barcode ανά γραμμή.
- Απογραφή · Η διασταύρωση των workflow στο `3acf060c` (#3841) και στο `main` έδειξε διαφορά στο βήμα recovery: το branch χτίζει το image από το προεπιλεγμένο Dockerfile, ενώ το main περνά σταθερό digest PostgreSQL 18 και σταθερό digest για την υπηρεσία PostgreSQL 16. Ο επόμενος έλεγχος είναι CI με το workflow του main ώστε να διαπιστωθεί αν υποχωρούν οι αποτυχίες restore του #9770, πριν από την αποδοχή στο LAB. Η αιτία δεν έχει επιβεβαιωθεί με εκτέλεση.
- Συντονισμός · [CI #9825 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43500654258) στο `34896706` του #3860. Το PR έχει mergeable status και παραμένει draft.

- 27/11/2026 · [Android Chat: ανανέωση σύνδεσης στην επιστροφή](CHANGES/2026-11-27-chat-android-resume-session.md).

- 28/11/2026 · [Android Chat: ειδοποιήσεις μετά τη λήξη συνεδρίας](CHANGES/2026-11-28-android-chat-background-notice.md).

## Κανόνας ενημέρωσης

10/11/2026 — #3786 store-only editor and two-store POS catalog CI pass carried onto current main. New exact-head CI and complete LAB pending.

1. Κάθε βοηθός αλλάζει μόνο τη δική του γραμμή και προσθέτει μικρό checkpoint στο `CHECKPOINTS/CHANGES/`.
2. Διατηρείται το `docs/roadmap/OPEN_WORK_TRACKER.md` ως authoritative πηγή για ownership, acceptance και τελικό PASS, μέχρι ρητή και ελεγμένη αλλαγή των οδηγιών.
3. Το μεγάλο `KAT_ACTIVE_LIST_2026-09-05.md` **δεν διαγράφεται, δεν συμπτύσσεται και δεν αντικαθίσταται**.
4. Με το merge #3719 ενημερώθηκαν validator, tests και AGENTS.md: το CI απαιτεί πλέον το μικρό μητρώο και νέο checkpoint για αλλαγές κώδικα/ρυθμίσεων.
5. Όλοι οι έλεγχοι και τα τεκμήρια παραμένουν υποχρεωτικά· το μικρό μητρώο δεν αποτελεί παράκαμψη checkpoint gate.

Ενημέρωση: 2026-11-08 — αρχικό μικρό μητρώο / migration draft.

Τεκμήριο #28 / test-only PR #3749 (2026-11-08): απομονωμένη HTTP + PostgreSQL ακύρωση BackOffice εκτελέστηκε PASS στο CI #9526 (old SHA `2421d979`, 5/5 jobs, 5.978 serv…914 tokens truncated…ifts: reuse an existing company item when SKU and master barcode match. See CHECKPOINTS/CHANGES/2026-11-11-platform-promotion-existing-sku.md.

11/11/2026 — Inventory Archive duplicate scan by selected store. See CHECKPOINTS/CHANGES/2026-11-11-inventory-duplicate-check.md.

12/11/2026 — Inventory Archive: start product merge directly from duplicate results. See CHECKPOINTS/CHANGES/2026-11-12-inventory-merge-duplicates.md.

06/12/2026 — Συγχώνευση διπλοεγγραφών · /root/duplicates · [Αναφορές πρόχειρων, παραγγελιών και κωδικών προμηθευτή](CHANGES/2026-12-06-inventory-merge-blocker-details.md). Τοπικό PostgreSQL και React 8/8. Εκκρεμεί κεντρικός έλεγχος.

12/11/2026 — Πληρωμή POS με υπάρχον παραστατικό myDATA. CI και LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-12-pos-pay-existing-mydata.md).

12/11/2026 — Export active efood offers per store using the in-store euro discount. See CHECKPOINTS/CHANGES/2026-11-12-efood-offer-export.md.

13/11/2026 — Consolidated inventory valuation: report across selected stocktakes with 24-hour Greek timestamps. See CHECKPOINTS/CHANGES/2026-11-12-inventory-valuation.md.

13/11/2026 — POS: επιβεβαίωση πληρωμής με υπάρχον τιμολόγιο myDATA και επαληθευμένο προμηθευτή. [Checkpoint](CHANGES/2026-11-13-pos-mydata-existing-document-supplier.md).

13/11/2026 — Φωτογραφίες και βοηθός στο χειροκίνητο πρόχειρο παραγγελίας. [Checkpoint](CHANGES/2026-11-13-manual-purchase-invoice-photos.md).

13/11/2026 — Ρητή έναρξη ανάγνωσης φωτογραφιών στο χειροκίνητο πρόχειρο. [Checkpoint](CHANGES/2026-11-13-manual-order-photo-explicit-read.md).

13/11/2026 — Τυπωμένη καθαρή αξία στο χειροκίνητο πρόχειρο. [Checkpoint](CHANGES/2026-11-13-manual-invoice-printed-rounding.md).

13/11/2026 — CENTRAL-BACKOFFICE-ACCESS-01 / delegated bank transfer history. [Checkpoint](CHANGES/2026-11-13-manager-payment-history-implementation.md), PR #3851. CI passed before synchronization; hosted LAB pending.


- 26/11/2026 · Νο 7 · [Έλεγχος παραστατικών στο ημερήσιο email](CHANGES/2026-11-26-no7-cash-email-document-status.md).

## 19/11/2026 — Νο 16 · Chat καταστημάτων / #4028

- 29/11/2026 · [Ημερομηνία φωτογραφιών ταμείου στο Android](CHANGES/2026-11-29-android-cash-photo-date.md).
- [Υπογεγραμμένο Android Chat 0.1.21](CHANGES/2026-11-29-android-chat-021-publication.md).

21/11/2026 · Διαχείριση μελών και πρόσβασης μέσα στο Android Chat, με τα δικαιώματα του #4109 και ανανέωση ανοικτής συνομιλίας. [Checkpoint](CHANGES/2026-11-21-android-chat-moderation.md).

20/11/2026 · Συνέχεια No 16 με αφαίρεση μέλους ομάδας και ανάκληση/επαναφορά πρόσβασης στο Chat καταστήματος από ιδιοκτήτη ή Super Admin. Αναμένεται κοινός έλεγχος στο LAB. [Checkpoint](CHANGES/2026-11-20-chat-access-moderation.md).

Συνέχεια της ίδιας ανάθεσης στο `codex/store-chat-photo-read-swipe`. Στο `a12325ae` πέρασε το Chat browser probe 44406483121. Το πλήρες CI 44406483116 χρειάζεται την παρούσα ενεργή λίστα. Η νέα παρτίδα συγκεντρώνει γρήγορη απάντηση από ειδοποίηση, σίγαση ανά ενότητα, αναφορές προσωπικού και ομάδες, μαζί με την ανάγνωση ορατής φωτογραφίας και το σύρσιμο για απάντηση. Η αποδοχή χρήστη παραμένει μία συγκεντρωτική συνεδρία στο υπάρχον LAB.

Checkpoint: `CHECKPOINTS/CHANGES/2026-11-18-store-chat-photo-read-swipe.md`.

**20/11/2026 · #4087 Android:** προεπισκόπηση φωτογραφίας στη συνομιλία, αυτόματη ανάγνωση μετά την εμφάνιση και σύρσιμο πάνω στην εικόνα. Εκκρεμεί CI και κοινή δοκιμή LAB. Checkpoint: `CHECKPOINTS/CHANGES/2026-11-20-no16-android-inline-photo.md`.

## 2026-11-13 — Inventory audit purchase document links

PRs #3852 and #3856 merged. Scoped hosted LAB PASS on fbc7167: standalone OCR approval linked the purchase document to the +2 movement in inventory reconciliation (8 → 10, zero net difference). Physical receipt time and verified original remain open. [Checkpoint](CHANGES/2026-11-13-inventory-receipt-lab-pass.md).

13/11/2026 — Διόρθωση εκκαθάρισης κωδικού γραμμής τιμολογίου κατά την αποθήκευση barcode. [Checkpoint](CHANGES/2026-11-13-invoice-clear-supplier-code.md).


## 2026-11-13 — Standalone local OCR draft approval
Continues #3852 LAB acceptance. Expose the existing stock approval action for a standalone OCR draft in the selected store. See [checkpoint](CHANGES/2026-11-13-standalone-ocr-draft-approval.md).

13/11/2026 — CENTRAL-BACKOFFICE-ACCESS-01 / independent payment history right. [Checkpoint](CHANGES/2026-11-13-manager-payment-read-independent.md). CI and LAB pending.

13/11/2026 — CENTRAL-BACKOFFICE-ACCESS-01 / independent shift close. [Checkpoint](CHANGES/2026-11-13-manager-shift-close-context.md), PR #3855. LAB pending.

### Διασταύρωση CI και αλλαγών του main — 13/11/2026

- #3841 · Το workflow του main με σταθερές εκδόσεις PostgreSQL 16/18 πέρασε 5/5 στο [CI #9775 του #3838](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43374661572). Το #3841 είναι 23 commits πίσω και έχει κοινή αλλαγή με το main στο `inventory-reconciliation-source.js`. Εκκρεμούν έλεγχος συμβατότητας σε branch από main και CI με τις σταθερές εκδόσεις.
- #3858 και #3827 · Η κοινή αλλαγή με το main περιορίζεται σε αυτό το μητρώο. Στο #3771 έχουν αλλάξει και τα τέσσερα αρχεία υλοποίησης QR/PIN.
- #3860 · [CI #9826 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43500865390) στο `060e096a`. Ο κοινός κανόνας παραμένει στο draft.

### Δοκιμαστική εφαρμογή του #3841 στο main — 13/11/2026

Τα επτά αρχεία κώδικα και δοκιμών του #3841 εφαρμόστηκαν προσωρινά στο περιεχόμενο του main με μοναδική αντιστοίχιση ανά τμήμα diff. Διατηρήθηκαν οι νεότερες αλλαγές στο `inventory-reconciliation-source.js`. Πέρασαν 6/6 έλεγχοι σύνταξης JavaScript. Εκκρεμούν μεταγλώττιση JSX, συνδυασμένο CI και hosted LAB. Ο κλάδος του #3841 διατηρήθηκε στην τρέχουσα έκδοση.

### Δοκιμαστικός κλάδος CI για #3841 — 13/11/2026

Άνοιξε το [draft #3861](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3861) με commit `b4f57a3b` από το main `d8b278b2`. Επιβεβαιώθηκαν τα επτά αρχεία της αλλαγής και τα δύο checkpoints. Χρησιμοποιήθηκε το workflow του main με τις σταθερές εκδόσεις PostgreSQL. [CI #9828 PASS (5/5)](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43501988091), μαζί με το build-and-test. Εκκρεμεί δοκιμή του ίδιου commit στο υπάρχον LAB.

- Έλεγχος Render για #3861 · NOT TESTED στο LAB. Το `myworkstation-app` είναι live στο `d8b278b2`. Το `b4f57a3b` δεν βρέθηκε στους πρόσφατους ελέγχους deploy των διαθέσιμων υπηρεσιών. Τα ενεργά απομονωμένα LAB εξυπηρετούν POS UI και χονδρική. Για hosted αποδοχή χρειάζεται διαθέσιμη έκδοση `b4f57a3b` σε εγκεκριμένο μη παραγωγικό στόχο με δοκιμαστικά δεδομένα απογραφής.

- #3861 · Επανέλεγχος στο ακριβές `b4f57a3b`: `node --test server/test/inventory-reconciliation-reviews.test.js` με Zod 3.24.2, **11/11 PASS**. Επιβεβαιώθηκαν επαναχρησιμοποίηση σε επόμενη σύγκριση, ανάκληση και όρια καταστήματος/γενιάς. Το `render.yaml` του commit δηλώνει την παραγωγική εφαρμογή, όχι ξεχωριστό inventory LAB. Η λειτουργική δοκιμή στο φιλοξενούμενο LAB παραμένει NOT TESTED.

- 14/11/2026 · #3858 συγχρονίστηκε με main `d8b278b2`, με διατήρηση των έξι αρχείων τεκμηρίωσης και των νεότερων εγγραφών του μητρώου. [CI #9830 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43561772567) στο `32e69a07`. Hosted LAB PASS για standalone OCR και κίνηση αγοράς +2. Η πραγματική ώρα παραλαβής και το αποθηκευμένο πρωτότυπο myDATA παραμένουν ανοικτά.

- 14/11/2026 · #3827 συγχρονίστηκε με main `d8b278b2`. Διατηρήθηκαν τα οκτώ αρχεία του PR και οι εγγραφές του main. [CI #9832 PASS (5/5)](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43562848857) στο `afaa555b`. Εκκρεμούν μετρήσεις polling και καθυστέρησης HTTP στο υπάρχον LAB και έλεγχος SQL indexes. Τα indexes δεν εφαρμόστηκαν από αυτή την εργασία.

- 14/11/2026 · Οριστικοποίηση QR/PIN: το [#3774](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3774) αντικατέστησε το #3771 και συγχωνεύτηκε με `40aaf29f`. Επιβεβαιώθηκε ότι το commit περιλαμβάνεται στο τρέχον main και ότι το [CI #9579 πέρασε](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/42634405981) στο `fdb2cbec`. Οι σχετικές αλλαγές υπάρχουν στα τέσσερα αρχεία υλοποίησης του main. Η παλαιότερη εκκρεμότητα συγχρονισμού #3771 κλείνει ως αντικατασταθείσα. Παραμένει ανοικτή η τεκμηριωμένη δοκιμή στο υπάρχον LAB για ρητή εξουσιοδότηση όλων των ζωνών και συνδέσμους μόνο για καταμέτρηση.

- 14/11/2026 · #3774 hosted LAB: το Render είναι live στο `d8b278b2`, το οποίο περιλαμβάνει την οριστικοποίηση QR/PIN. Το MyWorkStation επέστρεψε «Η προβολή Backoffice διακόπηκε» λόγω ανενεργής συνεδρίας και το Άνοιγμα Backoffice επέστρεψε στην ίδια οθόνη. NOT TESTED για σύνδεσμο μόνο καταμέτρησης και σύνδεσμο με ρητή οριστικοποίηση. Επόμενο βήμα: επανασύνδεση στο δοκιμαστικό Backoffice και επιβεβαίωση των δύο περιπτώσεων αποκλειστικά στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ.

- 14/11/2026 · #3827: στοχευμένος επανέλεγχος στο `afaa555b`, **4/4 PASS**. Επιβεβαιώθηκαν η επιβράδυνση polling μόνο για το αναμενόμενο 503 κλειστού καταστήματος, οι συγκεντρωτικές μετρήσεις καθυστέρησης χωρίς IDs καταστημάτων και η συνέχιση του API σε αστοχία καταγραφής. Hosted LAB και μετρήσεις με SQL indexes παραμένουν ανοικτά.

- 14/11/2026 · Τιμολόγια POS #3844: επιβεβαιώθηκε [CI #9780 PASS 5/5](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43418378210) στο `ca93cab0` και συγχώνευση. Εκκρεμεί δοκιμή στο υπάρχον LAB για επιβεβαιωμένο myDATA, ελλιπή στοιχεία και αίτημα φωτογραφίας/PDF. Χρησιμοποιείται δοκιμαστικό παραστατικό.
- 14/11/2026 · Email #3834: επιβεβαιώθηκε [CI #9758 PASS 5/5](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43292527704) στο `14dabfa9` και συγχώνευση. Οι δοκιμές με συνθετικές εγγραφές καλύπτουν ιστορικό ανά κατάστημα και έλεγχο ρόλων. Εκκρεμεί λειτουργική δοκιμή στο LAB και τεκμήριο παραλαβής στο γραμματοκιβώτιο.

### Εκκρεμότητες για κλείσιμο συντονισμού — 14/11/2026

| Εργασία | Κριτήριο κλεισίματος | Κατάσταση |
| --- | --- | --- |
| Κοινός κανόνας #3860 | Ενσωμάτωση στο main και μία καταγραφή από κάθε ομάδα στο ενεργό μητρώο | Η αλλαγή αφορά μόνο το ενεργό μητρώο. CI PASS στο προηγούμενο commit. Εκκρεμεί έγκριση συγχώνευσης. |
| Παραλαβή OCR #3858 | Ενσωμάτωση τεκμηρίωσης για το συγκεκριμένο σενάριο | Hosted LAB PASS για 8 → 10, PURCHASE +2 και διαφορά 0. Χωριστές εκκρεμότητες Full Audit: πραγματική ώρα παραλαβής και επαλήθευση πρωτοτύπου myDATA. |
| Απογραφή #3861 / #3774 | Έλεγχος ομαδοποίησης και ανάκλησης στο LAB για #3861, καθώς και των δύο δικαιωμάτων συνδέσμου QR/PIN για #3774 | #3861 CI 5/5 και 11/11 στοχευμένες δοκιμές. Εκκρεμούν διαθέσιμο build #3861 στο υπάρχον LAB και ενεργή συνεδρία Backoffice για #3774. |
| POS #3844 / Email #3834 / Απόδοση #3827 | Δοκιμή POS myDATA, συσχέτιση δοκιμαστικού email με παραλαβή και μετρήσεις στο LAB | Τα CI πέρασαν. Στη στοχευμένη αναζήτηση του συνδεδεμένου Gmail δεν βρέθηκε σχετικό τεκμήριο παραλαβής. |

## 2026-11-14 — Markup σε πρόχειρα myDATA

Υπολογισμός markup κατά την προβολή αντιστοιχισμένων γραμμών. [Checkpoint](CHANGES/2026-11-14-mydata-draft-markup.md).

## 2026-11-14 — Φίλτρα και διπλοεγγραφές στην Αποθήκη POS

[Checkpoint](CHANGES/2026-11-14-pos-warehouse-duplicate-filters.md).

## 2026-11-14 — Συγχώνευση ειδών και φίλτρα στην Αποθήκη POS

[Checkpoint](CHANGES/2026-11-14-front-pos-warehouse-merge.md).

## 2026-11-14 — Κουμπί φίλτρων στην Αποθήκη POS

[Checkpoint](CHANGES/2026-11-14-front-pos-filter-button.md).

## 2026-11-14 — Τμήμα ΦΠΑ και Margin στην Αποθήκη POS

[Checkpoint](CHANGES/2026-11-14-pos-warehouse-vat-margin.md).

## 2026-11-14 — Καρτέλα είδους και πλοήγηση υπευθύνου

[Checkpoint](CHANGES/2026-11-14-staff-item-card.md).

## 13/11/2026 — Συνέχεια αναθέσεων απογραφής

Η συνέχεια της προηγούμενης σελίδας καταγράφεται εδώ, με σύντομα checkpoints και συνδέσμους στα τεκμήρια.

- #3858 · Η αρχική τεκμηρίωση παραλαβής (commit `2b16af97`) πέρασε το [CI #9820](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43494757215). Hosted LAB PASS μόνο για την έγκριση standalone OCR και την αντίστοιχη κίνηση αγοράς +2 (8 → 10, μηδενική διαφορά). Το PR είναι draft.

- #3841 · Η [επανεκτέλεση CI #9770](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43300522469) στο `3acf060c` ολοκληρώθηκε με 4/5 πράσινα jobs. Το `build-and-test` ανέφερε οκτώ αποτυχίες TAP, συμπεριλαμβανομένης μίας ένθετης δοκιμής, στον έλεγχο επαναφοράς PostgreSQL. Το GitHub αναφέρει ότι το draft δεν είναι mergeable. Επόμενο βήμα: σύγκριση με το τρέχον main και απομόνωση των αποτυχιών πριν από νέο CI και αποδοχή στο υπάρχον LAB.

- #3771 · [CI #9573](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/42631870100) PASS στο `81afd657`. Το GitHub αναφέρει ότι το PR δεν είναι mergeable. Εκκρεμούν συμβατότητα με το τρέχον main και δοκιμή οριστικοποίησης QR/PIN στο υπάρχον LAB.

- Full Audit · Εκκρεμούν η επαλήθευση του αποθηκευμένου πρωτοτύπου myDATA και η καταγραφή της πραγματικής ώρας παραλαβής. Η ώρα της κίνησης αποθήκης δεν τεκμηριώνει την ώρα φυσικής παραλαβής.

- 14/11/2026 · #3774, υπάρχον MYWORKSTATION LAB → ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ: στην πρόχειρη απογραφή LAB31-BACKOFFICE-20261111 εμφανίζεται η επιλογή «Δικαίωμα οριστικοποίησης (μόνο για όλες τις ζώνες)», ανενεργή από προεπιλογή. Η απογραφή έχει 1/205 είδη καταμετρημένα. Έγινε έλεγχος UI. Εκκρεμεί έκδοση των δύο προσωρινών συνδέσμων σε ξεχωριστή δοκιμαστική απογραφή και έλεγχος οριστικοποίησης από τον καταμετρητή. #3858 έτοιμο για ανασκόπηση, #3861 και #3827 παραμένουν draft με CI 5/5 στα συγχρονισμένα commits. Το #3860 έχει συγχωνευτεί στο main.

- 14/11/2026 · Τιμολόγια myDATA — Markup #3863: συγχωνεύτηκε στο `main` και το Render επιβεβαιώνει live το `bf6d3953` (dep-dbs11vui0phs73br33og). Ο ιδιοκτήτης ανέφερε «ΕΙΝΑΙ ΟΚ» στη σελίδα τιμολογίων. [CI #9845 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43571568773) στο `65ac53d6`. Η λειτουργική δοκιμή QR/PIN παραμένει σε αναμονή έγκρισης για έκδοση προσωρινής πρόσβασης με δικαίωμα οριστικοποίησης, μόνο στο υπάρχον ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ.

- #3774 · Με έγκριση ιδιοκτήτη δημιουργήθηκε στο υπάρχον LAB η `LAB-3774-QR-FINALIZE-20261114` (DRAFT, 0 είδη) και εκδόθηκαν δύο χωριστοί προσωρινοί σύνδεσμοι, μόνο καταμέτρηση και με οριστικοποίηση. Ο πρώτος άνοιξε την οθόνη εισόδου με εξαψήφιο PIN. Εκκρεμούν εξαργύρωση PIN, καταμέτρηση ενός δοκιμαστικού είδους και επαλήθευση οριστικοποίησης/κίνησης. Δεν καταχωρίστηκε ποσότητα.

- 14/11/2026 · #3774, `LAB-3774-QR-FINALIZE-20261114`: hosted LAB PASS για καταμέτρηση και οριστικοποίηση QR/PIN. Ο σύνδεσμος καταμέτρησης αποθήκευσε 11 τεμάχια στο συνθετικό `LAB-3645-ALIAS-A` και δεν εμφάνισε κουμπί οριστικοποίησης. Στον εξουσιοδοτημένο σύνδεσμο έγινε μία επιβεβαίωση γύρω στις 11:03 ώρα Ελλάδας. Η οθόνη καταμετρητή εμφάνισε επιτυχία και το Backoffice FINALIZED με αιτιολογία «Οριστικοποίηση από σύνδεσμο απογραφέα», αρχικό 10, καταμέτρηση 11, διαφορά +1. Νέα αναζήτηση στην Αποθήκη έδειξε τρέχον απόθεμα 11. Το Full Audit ανάμεσα στις καταμετρήσεις δεν εμφάνισε χωριστή γραμμή κίνησης οριστικοποίησης. Δεν επιβεβαιώθηκε ανεξάρτητα ο αριθμός εγγραφών κίνησης ούτε δοκιμάστηκε επανάληψη ή απευθείας αίτηση χωρίς δικαίωμα.

- 14/11/2026 · #3774, αιτία εμφάνισης στο Full Audit: για κάθε είδος το `inventory-reconciliation.js` κόβει τις κινήσεις στη νεότερη καταμέτρηση. Στο LAB αυτή έγινε περίπου στις 10:29, ενώ η οριστικοποίηση έγινε στις 11:03. Ο finalizer γράφει `STOCKTAKE_ADJUSTMENT` μόνο για μη μηδενική διαφορά, στην ίδια συναλλαγή με την ενημέρωση αποθέματος και την αλλαγή κατάστασης. Το υπόλοιπο 11 και το FINALIZED επιβεβαιώθηκαν στην εφαρμογή. Για ανεξάρτητο έλεγχο της μίας γραμμής χρειάζεται ανάγνωση ιστορικού αποθήκης ή `StockMovement` με πηγή τη συγκεκριμένη δοκιμαστική απογραφή. Ο έλεγχος δύο συνδέσμων ολοκληρώθηκε στο UI. #3858 έτοιμο για ανασκόπηση, #3861 και #3827 παραμένουν draft.

- 14/11/2026 · #3774: ανεξάρτητος έλεγχος μόνο για ανάγνωση στο `StockMovement` για τη δοκιμαστική απογραφή και το `LAB-3645-ALIAS-A`: ακριβώς 1 εγγραφή `STOCKTAKE_ADJUSTMENT / INVENTORY_V2`, ποσότητα +1, 11:03:24 ώρα Ελλάδας. Επιβεβαιώθηκε η κίνηση 10 → 11 για το σενάριο QR/PIN. Η επανυποβολή και απευθείας αίτηση χωρίς δικαίωμα παραμένουν εκτός των ελέγχων.
- 14/11/2026 · #3864, Αποθήκη μπροστά στο POS: merged. CI 9847 success. Το Render δείχνει live το `89acd047`. Εκκρεμεί hosted έλεγχος με ρόλο χειριστή.

- 14/11/2026 · Μπροστινό POS #3865: ξεχωριστό δικαίωμα χειριστή για συγχώνευση διπλοεγγραφών και προσαρμογή της διάταξης φίλτρων. Το `86b9cf56` ενημέρωσε τον έλεγχο από 27 σε 28 δικαιώματα. Στο [CI #9850](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43584315038) το απομονωμένο LAB απέτυχε αρχικά με Docker Hub 502 για `node:20-bookworm`. Διαπιστώθηκε επανεκτέλεση σε εξέλιξη. Εκκρεμούν τελικό αποτέλεσμα και δοκιμή με χειριστή.

- #3865 · Η επανεκτέλεση [CI #9850](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43584315038) ολοκληρώθηκε επιτυχώς (5/5) στο `86b9cf56`. Τα φίλτρα και η συγχώνευση με ξεχωριστό δικαίωμα χειριστή εκκρεμούν για δοκιμή στο μπροστινό POS. Το PR παραμένει draft.

- #3865 · Συγχωνεύτηκε στο main και το Render επιβεβαίωσε live την έκδοση `efc935c0` (deploy `dep-dbs3huafngtc73bkcmk0`, 14/11/2026 12:35 ώρα Ελλάδας). Διαθέσιμες οι αλλαγές για ορατά φίλτρα και συγχώνευση διπλοεγγραφών με ρητό δικαίωμα χειριστή. Η δοκιμή στην οθόνη με ρόλο χειριστή εκκρεμεί. Το υπάρχον POS UI LAB πριν από τη δημοσίευση έτρεχε `550df503`.

- 14/11/2026 · Συγχρονισμός με main `efc935c0`: [#3858 CI #9857 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43589694069), [#3861 CI #9856 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43589691895). [#3827 CI #9855 FAIL](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43589688891) στο `416f7f89`, στον έλεγχο καταγραφής άρνησης πρόσβασης FAST POS (`pos-fast-header-latency.test.js:451`). Ο έλεγχος απομονωμένου wholesale LAB πέρασε. Αιτία της αποτυχίας του ελέγχου FAST POS εκκρεμεί προς επιβεβαίωση.

- #3827 · Το CI #9855 έδωσε ψευδώς θετικό αποτέλεσμα: το τυχαίο UUID του διαγνωστικού περιείχε `fb-43`, που ταίριαξε με τον δοκιμαστικό αριθμό παραστατικού. Στο `bdcf7afd` ο έλεγχος UUIDv4, το ακριβές σχήμα και ο έλεγχος των λοιπών πεδίων παραμένουν. Πέρασαν 4 τοπικές διασταυρώσεις της αποτυχημένης εγγραφής και των αρνητικών περιπτώσεων. Το GitHub δεν έχει εμφανίσει νέα εκτέλεση CI για το commit. Hosted LAB εκκρεμεί.

- #3827 · Μετά τον συγχρονισμό στο `cab1e03d`, [CI #9861 PASS (5/5)](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43594705922) στο `d0c0312b`, μαζί με το `build-and-test` και τον διορθωμένο έλεγχο FAST POS. Εκκρεμούν οι μετρήσεις στο υπάρχον LAB και ο έλεγχος των προτεινόμενων SQL indexes.

- #3867 · Τα φίλτρα Τμήμα ΦΠΑ και όρια Margin % στο μπροστινό POS συγχωνεύτηκαν στο main. CI 9859: success. Η αποδοχή στην οθόνη χειριστή παραμένει προς επιβεβαίωση από την ομάδα POS.

- #3868 · Η ομάδα POS έχει αναλάβει την καρτέλα είδους του υπευθύνου, με πρόσβαση από το μολύβι της Αποθήκης όταν υπάρχει το δικαίωμα `products.edit`. Στο [CI #9863](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43596254970) πέρασαν 4/5 jobs. Δύο σενάρια μηνιαίας απογραφής στο `monthly-inventory-capture-routes-postgres.test.js:72` πήραν 24 αντί 23. Εκκρεμούν διόρθωση/επιβεβαίωση από τον υπεύθυνο του PR και δοκιμή με ρόλο υπευθύνου στο LAB.
- #3869 · [CI #9864 PASS](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43596310620) στην τεκμηρίωση της αποδοχής του κουμπιού «Φίλτρα» του #3866 από τον ιδιοκτήτη στη σελίδα POS. Η αποδοχή αφορά το κουμπί.

- 14/11/2026 · Συντονισμός απογραφής και απόδοσης: #3858 και #3861 συγχρονίστηκαν με το `cab1e03d`, νέα commits `13220b20` και `28a212b9`. Εκκρεμεί το CI των νέων commits. Το #3827 έχει CI 5/5 στο `d0c0312b` και εκκρεμούν μετρήσεις LAB. Η καρτέλα είδους #3868 ανήκει στην άλλη συνομιλία και δεν περιλαμβάνεται στην παρούσα ανάθεση.

- #3858: CI #9869 PASS στο `13220b20`. #3861: CI #9868 PASS στο `28a212b9` μετά από επανάληψη του Chromium job. Η λειτουργική αποδοχή του #3861 στο υπάρχον LAB εκκρεμεί.

- 2026-11-14 · Ημερήσια μεταβολή τζίρου Διαδόχου στον Βοηθό και στη μηνιαία αναφορά · branch `feat/monthly-turnover-report` · NOT TESTED στο LAB. [Checkpoint](CHANGES/2026-11-14-monthly-turnover-report.md)

13/11/2026 — #3841: δοκιμαστική εφαρμογή των αλλαγών απογραφής στο main `d8b278b2`, με τις σταθερές εκδόσεις PostgreSQL του main. CI και LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-12-inventory-reusable-identity-projection.md).

- #3861 · Στοχευμένος επανέλεγχος πηγής του `28a212b9`: 12/12 PASS. Περιλαμβάνει εκτέλεση του πραγματικού SQL επιλογής ιστορικού πάνω σε απομονωμένο PGlite με συνθετικό `WorkforceAuditLog`. Επιβεβαιώθηκαν η επαναχρησιμοποίηση, η ανάκληση, η εξαίρεση του αρχικού ζεύγους και η απομόνωση ανά κατάστημα και γενιά. Hosted LAB παραμένει ανοικτό μέχρι να είναι διαθέσιμη εκεί η δοκιμαστική έκδοση.

| 1 | SERVER-PERFORMANCE-01 / Polling, SQL, API latency | Συντονιστής | #3827 (draft) | [Candidate](CHANGES/2026-11-11-server-performance.md) · CI PENDING · LAB NOT TESTED · indexes NOT APPLIED | Πλήρες CI, υπάρχον LAB, έγκριση πριν merge/SQL παραγωγής |

- #3827 · Η διόρθωση του ελέγχου FAST POS για τυχαίο UUID επαληθεύτηκε με 4 στοχευμένους ελέγχους. Εκκρεμούν CI μετά τον συγχρονισμό και φιλοξενούμενη δοκιμή LAB.

- #3827 · Τοπικό SQL benchmark σε απομονωμένο PGlite με 100.000 συνθετικές γραμμές ανά πίνακα. Με ισοδύναμους indexes, CloudAudit και FTEXT πέρασαν από `Seq Scan + Sort` σε `Index Only Scan`. Ενδεικτικά μία εκτέλεση ανά query: CloudAudit 541 → 12 shared hit blocks (12,962 → 0,214 ms), FTEXT 690 → 1 (12,573 → 0,072 ms). Επιβεβαιώθηκε επιπλέον σε τοπικό PGlite ότι τα δύο ακριβή `CREATE INDEX CONCURRENTLY IF NOT EXISTS` του PR εκτελούνται χωριστά, μπορούν να επαναληφθούν και αφήνουν δύο έγκυρους indexes. Εκκρεμούν μετρήσεις και έλεγχος παράλληλου φορτίου στο υπάρχον LAB. Το #3861 περιμένει διαθέσιμο build στο LAB για έλεγχο επαναχρησιμοποίησης και ανάκλησης.

- 2026-11-14 · Ημερήσιος τζίρος στον Βοηθό Super Admin · LAB FAIL στο 5827d72, τοπική διόρθωση προς επανέλεγχο. [Checkpoint](CHANGES/2026-11-14-super-admin-daily-turnover.md)

- 2026-11-14 · Δοκιμαστικό SMTP τζίρου LAB · [Checkpoint](CHANGES/2026-11-14-lab-turnover-smtp.md)

- 2026-11-14 · #3861 · Hosted LAB PASS για επαναχρησιμοποίηση και ανάκληση. Στη σύγκριση `LAB-3645-LINK-02` με `LAB-3696-FREE-02` συνδέθηκαν συνθετικά ALIAS-A/B με κύριο A και επαναχρησιμοποίηση στο κατάστημα. Με προηγούμενη `LAB-3696-FREE-01` εμφανίστηκε μία κοινή γραμμή. Η ανάκληση της δοκιμαστικής σύνδεσης καταγράφηκε στην αρχική σύγκριση και στη δεύτερη επέστρεψαν δύο χωριστές γραμμές.

- 2026-11-14 · #3827 · Μερική επαλήθευση. Στο υπάρχον ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ φορτώθηκε η λίστα ιστορικών Online Παραγγελιών στο Backoffice. Η εφαρμογή καταγράφει `MWS_HTTP_LATENCY`: σε ένα κοινό παράθυρο περίπου ενός λεπτού FTEXT 43 επιτυχείς κλήσεις (μέσος 94 ms, άνω όριο p95 250 ms), επισκόπηση συναλλαγών 34 επιτυχείς κλήσεις (μέσος 23,1 ms, άνω όριο p95 50 ms). Τα συγκεντρωτικά στοιχεία του Render αφορούν την κοινή υπηρεσία και δεν αποδίδονται στο LAB. Εκκρεμούν μέτρηση 60 s/7 s στο POS του LAB, χειροκίνητη επανάληψη, νέα συνθετική παραγγελία και έλεγχος indexes σε επιβεβαιωμένη βάση LAB.

- 2026-11-14 · #3827 · 4/4 στοχευμένοι έλεγχοι στο merge `9a21cc90`: κανόνας αναμονής για το αναμενόμενο HTTP 503, σταθερές ετικέτες χωρίς αναγνωριστικά, συγκεντρωτικές μετρήσεις και απομόνωση σφάλματος καταγραφής. Η συνεδρία Backoffice στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ δίνει επισκόπηση της ενεργής βάρδιας, αλλά δεν παρέχει είσοδο στο POS χειριστή. Δεν ταυτοποιήθηκε ξεχωριστή βάση για το συγκεκριμένο LAB στο Render. Δεν εφαρμόστηκαν indexes.

- 2026-11-14 · #3827 · Hosted LAB POS 2: επιβεβαιώθηκε είσοδος χειριστή, άνοιγμα Online Παραγγελιών και χειροκίνητη ανανέωση με την υπάρχουσα `ONL-001` στη λίστα. Εκκρεμεί επαλήθευση διαστημάτων με timestamps από το POS και δοκιμή κατάστασης κλειστού καταστήματος. Αναζήτηση Render request logs για την ακριβή διαδρομή LAB: 0 εγγραφές.

- 2026-11-14 · #3827 · Η κοινή τηλεμετρία `kat_orders_poll` έδειξε 10 και 9 επιτυχείς αποκρίσεις σε δύο διαδοχικά παράθυρα περίπου 61 s με ενεργό LAB POS 2, συμβατό με polling 7 s. Οι μετρήσεις αθροίζουν καταστήματα, συνεπώς δεν αποτελούν απομονωμένη απόδειξη. Το Render επέστρεψε κενές μετρικές και κανένα request log για την ακριβή διαδρομή του LAB. Η μέτρηση 60 s χρειάζεται παρατήρηση Network στη συνεδρία του POS και προσωρινό κλείσιμο μόνο του Online καταστήματος LAB.

- 2026-11-14 · #3827 · Hosted LAB POS 2: με ρητή έγκριση τέθηκε προσωρινά εκτός λειτουργίας μόνο το δημόσιο Online Store του ΕΡΓΑΣΤΗΡΙΟΥ ΔΟΚΙΜΩΝ. Η χειροκίνητη ανανέωση έδειξε «Το Online κατάστημα είναι προσωρινά κλειστό» και 0 παραγγελίες. Η αρχική ενεργή ρύθμιση επαναφέρθηκε και επιβεβαιώθηκε με αποθήκευση και επανεμφάνιση `ONL-001` στο POS. Το διάστημα αυτόματης επανάληψης 60 s παραμένει ανεπιβεβαίωτο στο hosted POS.

- 2026-11-14 · #3827 · Hosted LAB POS 2: μετά την εμφάνιση προσωρινά κλειστού Online Store, η ενεργή ρύθμιση αποθηκεύτηκε ξανά σε 0,564 s. Χωρίς νέα χειροκίνητη ανανέωση, η `ONL-001` εμφανίστηκε στα 67,279 s από την ένδειξη κλειστού. Η παρατήρηση UI είναι συμβατή με backoff 60 s και έλεγχο ανά 7 s, και δεν αποδεικνύει ακριβή χρόνο αιτημάτων. Επιβεβαιώθηκε η επαναφορά του ενεργού LAB Online Store. Τα indexes παραμένουν ανεφάρμοστα χωρίς ταυτοποιημένη ξεχωριστή βάση LAB.

- #3827 · Έλεγχος PostgreSQL μόνο ανάγνωσης στο Render. Το ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ βρίσκεται στη `myworkstation-db` μαζί με 9 άλλα καταστήματα. Τα δύο προτεινόμενα indexes απουσιάζουν και αφορούν ολόκληρους πίνακες. Baseline με φίλτρο LAB: CloudAudit Seq Scan + Sort, 1 γραμμή, 91,839 ms και 2.705 shared hit blocks σε μία εκτέλεση. FTEXT REQUIRES_CHECK, terminalPos '2': 0 γραμμές, 0,180 ms, 7 shared hit blocks. Το κενό FTEXT δείγμα δεν επαρκεί για σύγκριση. Η λειτουργική δοκιμή POS ολοκληρώθηκε. Η δοκιμή εγκατάστασης indexes με αποκλειστικό scope LAB μπλοκάρεται από την κοινή βάση.

- #3827 · Τελικός έλεγχος δυνατότητας μέτρησης μόνο ανάγνωσης: η κοινή PostgreSQL δεν έχει εγκατεστημένο `hypopg` και το ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ έχει 0 εγγραφές FTEXT σε όλες τις καταστάσεις/τερματικά. Διατηρείται η ήδη καταγεγραμμένη συνθετική σύγκριση PGlite. Η εγκατάσταση των δύο ευρετηρίων στην κοινή βάση παραμένει χωριστή αλλαγή παραγωγής και εκκρεμεί ρητή έγκριση.

- #3827 · Ο χρήστης ενέκρινε διαδοχική εγκατάσταση των δύο ευρετηρίων στην κοινή PostgreSQL σε ώρα χαμηλής κίνησης. Σε ένα στιγμιότυπο προελέγχου, `pg_stat_activity` ανέφερε 0 άλλες ενεργές συνεδρίες και 0 συναλλαγές άνω των 30 s, ενώ δεν φάνηκε ενεργή κατασκευή ευρετηρίου. Και τα δύο ευρετήρια απουσιάζουν. Η εγκατάσταση δεν εκτελέστηκε: η σύνδεση Render εκτελεί SQL μόνο για ανάγνωση μέσα σε συναλλαγή. Χρειάζεται εξουσιοδοτημένη συνεδρία psql με δικαίωμα DDL και νέος προέλεγχος πριν την έναρξη.

- #3827 · Νεότερη οδηγία χρήστη: δοκιμές μόνο στο υπάρχον LAB, χωρίς άνοιγμα άλλου περιβάλλοντος ή σύνδεσης. Τρεις επαναλήψεις του ίδιου CloudAudit SELECT με φίλτρο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ: 13,374 / 12,003 / 11,126 ms, πάντα Seq Scan και μία γραμμή. Η μέτρηση 91,839 ms παραμένει μεμονωμένη παρατήρηση. Καμία εγκατάσταση indexes στην κοινή βάση στο πλαίσιο της δοκιμής LAB.

- #3827 · Επαλήθευση του ακριβούς CloudAudit SELECT της επισκόπησης `cloud-v1.js` (`SELECT *`, ταξινόμηση `createdAt DESC`, όριο 20), μόνο με φίλτρο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ. Τρεις εκτελέσεις: 12,482 / 11,421 / 11,594 ms. Κάθε πλάνο έκανε Seq Scan, απέρριψε 60.551 γραμμές με το φίλτρο και επέστρεψε μία. Αυτό ολοκληρώνει τη μέτρηση βάσης στο διαθέσιμο scope LAB. Η μέτρηση μετά από εγκατάσταση απαιτεί εγκατάσταση σε φυσική βάση και μένει εκτός της τρέχουσας δοκιμής LAB.

## Αποτέλεσμα δοκιμών στο υπάρχον LAB — #3861 και #3827

- #3861 · Hosted LAB PASS. Επιβεβαιώθηκαν η επαναχρησιμοποίηση της σύνδεσης δύο συνθετικών κωδικών σε άλλη σύγκριση και η επαναφορά δύο χωριστών γραμμών μετά την ανάκληση.
- #3827 · Ολοκληρώθηκαν οι εφικτοί έλεγχοι στο υπάρχον LAB. Στο LAB POS 2 επιβεβαιώθηκαν η χειροκίνητη ανανέωση και η αυτόματη επανεμφάνιση παραγγελίας στα 67,3 s από την ένδειξη κλειστού. Η μέτρηση αφορά την οθόνη και δεν απομονώνει τα διαστήματα HTTP 7/60 s. Το Online Store επανήλθε ενεργό.
- #3827 · CloudAudit: 11,4–12,5 ms για το ερώτημα του Backoffice με φίλτρο LAB, με Seq Scan. FTEXT: 0 εγγραφές LAB. Τα ευρετήρια παραμένουν ανεφάρμοστα στην κοινή βάση. Μέτρηση πριν/μετά την εγκατάσταση βρίσκεται εκτός της οδηγίας για δοκιμές μόνο στο υπάρχον LAB.

- 2026-11-14 · Κουμπί αποστολής τζίρου LAB · [Checkpoint](CHANGES/2026-11-14-lab-turnover-mail-ui.md)

- 2026-11-15 · #3827 · Συμπληρωματικός έλεγχος του κώδικα `9a21cc90` με εικονικό ρολόι και συνθετικές αποκρίσεις: για προσωρινό κλείσιμο η πρώτη αυτόματη επανάληψη έγινε στα 63 s, η χειροκίνητη ανανέωση έγινε αμέσως και μετά την επιτυχία επανήλθε ο έλεγχος ανά 7 s. Γενικό HTTP 503: επανάληψη στην επόμενη περίοδο 7 s. HTTP 403 λόγω απενεργοποιημένων Online Παραγγελιών: παύση αυτόματης ανανέωσης. Διπλή ανανέωση με αίτημα σε εξέλιξη: μία κλήση. Έλεγχος κώδικα, χωριστός από τη μέτρηση οθόνης στο υπάρχον LAB. Τα ευρετήρια παραμένουν ανεφάρμοστα.

- 2026-11-15 · Αναγνώριση συνεδρίας Super Admin για δοκιμή τζίρου LAB · [Checkpoint](CHANGES/2026-11-15-lab-turnover-session.md)

## Παράδοση «Λίστα για σελίδες 1» — 15/11/2026 14:51 ώρα Ελλάδας

- Νο 12 · Η υπάρχουσα εκτέλεση επαληθεύτηκε για 16/11 09:00. Παράδοση NOT TESTED. Επόμενο βήμα διασταύρωση Message-ID.
- INSTALL-SUPPORT · #3209, εξαγωγή καρτέλας PDF/XLSX OPEN, LAB NOT TESTED. Ελέγχθηκε η καρτέλα και εντοπίστηκαν οι υπάρχουσες βιβλιοθήκες PDFKit και XLSX. Επόμενο βήμα καταχώριση ανάθεσης στο main. [Checkpoint](CHANGES/2026-11-15-lista-selides-1-handoff.md).

- 2026-11-15 · Manual cash email opening day, follow-up to #3875 · [Checkpoint](CHANGES/2026-11-15-manual-cash-email-opening-day.md) · LAB pending.

## Νο 21 — Προμήθειες και εμπορικές αναλύσεις (15/11/2026)

- Νο 21 · 16/11/2026 · LAB PASS για σύγκριση διαφορετικών μονάδων και για τη διόρθωση αποθέματος του [#3952](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3952). Με τη live έκδοση `7fbdc333` το απόθεμα αυξήθηκε κατά 6 μία φορά, το διπλό πάτημα δεν πρόσθεσε κίνηση και η αρχική ποσότητα επανήλθε. [Τεκμήριο LAB](CHANGES/2026-11-16-no21-package-stock-lab-pass.md).


- Νο 21 · Εγκεκριμένη ανάθεση στη σελίδα Νο 21 για ένα συνθετικό είδος `LAB-NO21-COMPARE-01` με δύο δοκιμαστικές τιμές από διαφορετικούς προμηθευτές, αποκλειστικά στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ. Στόχος η κατάταξη, η διαφορά ανά τεμάχιο και η ταυτοποίηση των δύο παραστατικών στην οθόνη. Χωρίς πληρωμή, φορολογική έκδοση ή χρήση δεδομένων άλλου καταστήματος. Κατάσταση: εκκρεμεί δημιουργία και λειτουργική δοκιμή.

- Νο 21 · LAB, έλεγχος μόνο ανάγνωσης με τα ίδια κριτήρια εταιρείας, καταστήματος, εγκεκριμένου τιμολογίου, προϊόντος και προμηθευτή της σύγκρισης: 50 προϊόντα, 0 με δύο διαφορετικούς προμηθευτές. Επομένως η λειτουργική κατάταξη παραμένει εκκρεμής στο LAB. Η απομονωμένη δοκιμή React/DOM για δύο προμηθευτές πέρασε στον [έλεγχο της εγκατεστημένης έκδοσης](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43872431735).

- Νο 21 · 16/11/2026 · Υφιστάμενο LAB, Super Admin, μόνο ανάγνωση: η «Σύγκριση Προμηθευτών» φόρτωσε μετά την εγκατάσταση της έκδοσης `78017dd` ([deploy](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/43874533500)), η οποία περιλαμβάνει το [#3914](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3914). Εμφανίστηκαν 39 ενδείξεις «Αποθηκευμένη μετατροπή αγοράς». Παράδειγμα: παραστατικό B 1970, κόστος 1,250 €. Η δοκιμή PostgreSQL του #3914 κάλυψε `INVOICED` και `FINAL`. Στο ορατό δείγμα LAB δεν επιβεβαιώθηκε κατάταξη με δύο προμηθευτές ούτε η κατάσταση της συνδεδεμένης παραγγελίας για κάθε γραμμή. Μερικό LAB PASS για φόρτωση και προβολή κόστους, η κατάταξη παραμένει ανοικτή.

- Νο 21 · Η σύγκριση προμηθευτών περιλαμβάνει πλέον συνδεδεμένες παραγγελίες INVOICED στο branch υλοποίησης. Εκκρεμούν CI και LAB. [Checkpoint](CHANGES/2026-11-15-no21-invoiced-supplier-comparison.md)

**Στοχευμένη ανάθεση 15/11/2026:** Η σελίδα Νο 21 (/root, `fix/no21-invoiced-supplier-comparison`) αναλαμβάνει το φίλτρο κατάστασης της συνδεδεμένης παραγγελίας στο `GET /api/commerce/supplier-price-comparison`. Τα υπόλοιπα του Νο 29 παραμένουν στην υφιστάμενη ανάθεση. Για το KM483, η δοκιμή μόνο ανάγνωσης με FINAL/INVOICED ανέκτησε τον αποθηκευμένο συντελεστή 1 και έδωσε 0,90 / 0,95 / 0,95 €/τεμ. ([#3901](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3901)). Εκκρεμούν υλοποίηση, CI και επαλήθευση στο υπάρχον LAB.

Ανάθεση συντονισμού από τον χρήστη βάσει της γραμμής «Σελίδα εμπορικών λειτουργιών» της 13/11. Η εργασία αφορά χαρτογράφηση και επαλήθευση στο υπάρχον LAB. Διατηρούνται οι υφιστάμενες αναθέσεις των επιμέρους λειτουργιών.

| Πεδίο | Υπάρχουσα λειτουργία | Εκκρεμότητα |
| --- | --- | --- |
| Σύγκριση προμηθευτών | `SupplierPriceComparisonPanel.jsx`, `GET /api/commerce/supplier-price-comparison`. Εγκεκριμένες αγορές, καθαρές τιμές, αναγωγή σε μονάδα με τεκμηριωμένο συντελεστή. | LAB PASS για δύο προμηθευτές του ίδιου είδους, με διαφορετικές μονάδες αγοράς. [Τεκμήριο](CHANGES/2026-11-16-no21-package-stock-lab-pass.md). |
| Συσκευασίες | Invoice Learning: μονάδα τιμολογίου, συντελεστής και μονάδα αποθέματος ανά προμηθευτή και είδος. | LAB PASS για αναγωγή τιμής σε τεμάχιο και μία μεταβολή αποθέματος ανά οριστικοποίηση. [Τεκμήριο](CHANGES/2026-11-16-no21-package-stock-lab-pass.md). |
| Εκκρεμείς παραγγελίες | Υπάρχει ξεχωριστή αναφορά πραγματικών παραγγελιών `GET /api/purchase-orders/report`. | LAB PASS για τις καταστάσεις και το φίλτρο «Προς έλεγχο / Τιμολόγηση» ([#3939](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3939)). |
| Προτεινόμενες παραγγελίες | `GET /api/commerce/order-suggestions` και `/by-supplier`, με CSV για έλεγχο. Η ειδοποίηση χαμηλού αποθέματος έχει ξεχωριστό endpoint. | LAB PASS για πρόταση βάσει ελάχιστου ([#3944](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3944)) και βάσει ζήτησης ([#3948](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3948)). |
| Είδη χαμηλής απόδοσης | «Πωλήσεις / είδος» και `GET /api/commerce/sales/advanced-report` δίνουν ποσότητα, τζίρο και εκπτώσεις για την περίοδο. | LAB PASS για το «Χωρίς πωλήσεις». Το κριτήριο για είδη που πωλούνται αλλά έχουν χαμηλή απόδοση παραμένει στο Νο 31, στην υπάρχουσα ανάθεση. |

Πρώτος έλεγχος μόνο ανάγνωσης. Στη συνέχεια αναζήτηση κατάλληλων υφιστάμενων παραδειγμάτων στο LAB, χωρίς τεχνητή μεταβολή αποθέματος ή αποστολή παραγγελίας.

- Πρώτος έλεγχος LAB, μόνο ανάγνωση: 50 είδη σε εγκεκριμένα τιμολόγια, κανένα με δύο διαφορετικούς προμηθευτές ή δύο διαφορετικά παραστατικά. Δεν βρέθηκε είδος με θετικό ρυθμισμένο ελάχιστο και διαθέσιμο απόθεμα κάτω από αυτό. Το report παραγγελιών υποστηρίζει ALL/NEW/FINAL/INVOICED και χωριστή ένδειξη `awaitingInvoice`. Το συγκεντρωτικό κέντρο εκκρεμοτήτων δεν περιλαμβάνει ακόμη πηγή παραγγελιών προμηθευτών.

- Συμπληρωματική επαλήθευση Νο 21: η αναφορά «Πωλήσεις / είδος» ξεκινά από `SaleLine` και ομαδοποιεί περιγραφές, άρα παραλείπει είδη χωρίς γραμμή πώλησης. Στο υπάρχον LAB, 206 ενεργά είδη καταλόγου και 0 με γραμμή ολοκληρωμένης πώλησης στο κυλιόμενο δείγμα 30 ημερών. Στην απογραφή πραγματικών παραγγελιών LAB: 58 NEW, 8 FINAL, 1 CANCELLED, 0 με awaitingInvoice. Ο υπάρχων πίνακας παραγγελιών και το συγκεντρωτικό κέντρο είναι χωριστές ροές. Στον έλεγχο προτάσεων βάσει ζήτησης δεν βρέθηκε φυσικά θετικό δείγμα στα τρία εξετασμένα σύνολα παραμέτρων. Μόνο ανάγνωση.

- Νο 21 · LAB, μόνο ανάγνωση: ιστορικό δείγμα 07/09–13/10 ώρα Ελλάδας με ενεργό κατάλογο 206 ειδών. Με αντιστοίχιση `productId` και φίλτρο ολοκληρωμένων πωλήσεων του ίδιου καταστήματος, 11 είδη έχουν γραμμή πώλησης και 195 δεν έχουν. Υπάρχει μία επιπλέον εγγραφή με κοινή περιγραφή, άρα η ταυτότητα είδους πρέπει να βασίζεται σε ID, όχι σε όνομα. Για το κυλιόμενο διάστημα 30 ημερών: 206 χωρίς γραμμή πώλησης, 0 με πώληση. Η δοκιμή μετρά παρουσία ολοκληρωμένης γραμμής, όχι καθαρή ποσότητα μετά από επιστροφές.

- Ανάθεση επιμέρους αλλαγής: η παρούσα σελίδα αναλαμβάνει προβολή «Χωρίς πωλήσεις» για ενεργά είδη, μόνο με επιλεγμένο κατάστημα και διάστημα, με ταυτότητα προϊόντος και υφιστάμενα δικαιώματα SALES_ANALYTICS. Δοκιμή στο υπάρχον LAB με το μεικτό διάστημα και το διάστημα χωρίς πωλήσεις. Οι τρέχουσες αναφορές πωλήσεων διατηρούνται. Source και λειτουργική δοκιμή εκκρεμούν.

- Νο 21 · Υλοποίηση προβολής «Χωρίς πωλήσεις» ανά κατάστημα και διάστημα. Ενεργά είδη, αντιστοίχιση κατά ID, μέτρηση παρουσίας γραμμής ολοκληρωμένης πώλησης. Εκκρεμεί CI και έλεγχος UI στο υπάρχον LAB. [Checkpoint](CHANGES/2026-11-15-procurement-unsold-products.md)

- 15/11/26, 8:01 μ.μ. ώρα Ελλάδας · INSTALL-SUPPORT / «Λίστα για σελίδες 1» · Εξαγωγή PDF/XLSX καρτέλας επιλεγμένου καταστήματος · LAB NOT TESTED · [Ανάληψη](CHANGES/2026-11-15-install-support-export-claim.md).

- Νο 21 · #3895 · Hosted LAB PASS για την προβολή «Χωρίς πωλήσεις» ως Super Admin, στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ (Λοιπές εμπορικές λειτουργίες → Αναλυτική). 206 είδη για 01–15/11 και 195 με αλλαγή περιόδου σε 07/09–13/10, σε συμφωνία με το SQL. Κώδικας `32c5cdfd`, πλήρες CI και Render deploy επιτυχή. Η συνεδρία απογραφέα δεν εμφανίζει την προβολή. Άλλοι ρόλοι δεν δοκιμάστηκαν λειτουργικά. Μόνο ανάγνωση.

- Νο 21 · Υφιστάμενο LAB, Super Admin, μόνο ανάγνωση: «Αυτόματες Προτάσεις Παραγγελίας» και προβολή ανά προμηθευτή φορτώθηκαν. Προεπιλογή ιστορικού/κάλυψης/παράδοσης 30/7/3 ημέρες, 11 είδη για έλεγχο. Δείγμα ΝΕΡΟ 500ML: απόθεμα −71, ελάχιστο 0, καθαρή κίνηση 0, πρόταση 71 τεμ. με σήμανση «Χρειάζεται έλεγχος» και «Χωρίς προμηθευτή». Δεν επιβεβαιώθηκε θετική πρόταση βάσει ζήτησης ή κάτω από θετικό ελάχιστο. Η προβολή έκλεισε πριν επαληθευτούν διαδραστικά τα δύο φίλτρα.

- Νο 21 · 17/17 στοχευμένες δοκιμές του υπάρχοντος κώδικα προτάσεων και φίλτρου ελλείμματος πέρασαν (`order-suggestions.test.js`, `supplier-stock-shortfall-contract.test.js`). Καλύπτονται θετικό ελάχιστο, αναπλήρωση βάσει καθαρής ζήτησης, φίλτρο κατηγορίας και αρνητικό απόθεμα για έλεγχο. Η συνεδρία LAB επανήλθε ως απογραφέας μετά από αλλαγή σύνδεσης. Η διαδραστική επαλήθευση των φίλτρων ως Super Admin παραμένει ανοικτή.

- 2026-11-16 · INSTALL-SUPPORT · LAB PASS για εναλλαγή μεταξύ δύο καταστημάτων. Κάθε PDF και XLSX έδειξε το επιλεγμένο κατάστημα και συμφώνησε στις εννέα γραμμές. Τοπικός έλεγχος στον χειριστή HTTP με συνθετικά δεδομένα: μη έγκυρο ζεύγος εταιρείας–καταστήματος επέστρεψε 404 χωρίς παραγωγή αρχείου και στις δύο μορφές. Hosted LAB για αυτό το σενάριο: NOT TESTED. [Checkpoint](CHANGES/2026-11-15-install-support-profile-export.md).

- 2026-11-15 · Διόρθωση σύνδεσης τιμολογημένων στη μηνιαία αναφορά · [Checkpoint](CHANGES/2026-11-15-monthly-invoice-posting-links.md).
- 2026-11-15 · Τζίρος και μέσος όρος ανά βάρδια στον Βοηθό Super Admin · τοπική αλλαγή, εκκρεμεί LAB. [Checkpoint](CHANGES/2026-11-15-shift-turnover.md)

- 2026-11-16 · Τζίρος ανά βάρδια στο μηνιαίο email · LAB PASS για περιεχόμενο και παραλαβή συνθετικού δοκιμαστικού email. Η προγραμματισμένη παραγωγική αποστολή και η διασταύρωση ιστορικού παραμένουν NOT TESTED. [Checkpoint](CHANGES/2026-11-16-monthly-shift-turnover.md)

- 2026-11-16 · Μηνιαίο email LAB με ανάλυση βαρδιών · [Checkpoint](CHANGES/2026-11-16-lab-monthly-shifts.md).

- 2026-11-16 · Νο 34 · Μηνιαία σύγκριση προμηθευτών #3946 · CI στο main μπλοκαρισμένο στον έλεγχο καταγραφής. Εγκατάσταση και παραλαβή LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-16-monthly-supplier-report-release.md)

- Νο 34 · [Δοκιμή email προμηθευτών LAB](CHANGES/2026-11-16-supplier-lab-mail-test.md). Εκκρεμεί επιβεβαίωση παραλαβής.

- Νο 34 · [Επιβεβαίωση SMTP στο LAB](CHANGES/2026-11-16-lab-smtp-confirmation-fix.md). Εκκρεμεί πραγματική παραλαβή στο inbox.

## Νο 31 — Προϊόντα χαμηλής απόδοσης

- 17/11/2026 · [Διόρθωση προβολής κινητού](CHANGES/2026-11-17-no31-mobile-report.md). Φόρτωση Ιδιοκτήτη σε προβολή υπολογιστή επιβεβαιωμένη. Κύλιση και σταθερότητα στο Android εκκρεμούν.

- 17/11/2026 · [Δοκιμή Ιδιοκτήτη σε φυσική συσκευή](CHANGES/2026-11-17-no31-lab-owner-window.md). Προσωρινή πρόσβαση στο υπάρχον LAB. Λειτουργική αποδοχή εκκρεμεί.

- 16/11/2026 · Το [#3963](https://github.com/xrhstosmanis-design/myworkstation-app/pull/3963) ενσωματώθηκε και εγκαταστάθηκε ως `082d759`. Super Admin LAB PASS για φόρτωση, ιστορικό, σελιδοποίηση, αναζήτηση, φίλτρα και διασταύρωση δείγματος. [Τεκμήριο](CHANGES/2026-11-16-no31-hosted-lab-acceptance.md). Στο υπάρχον LAB δεν βρέθηκε ολοκληρωμένη πώληση ενεργού είδους με εγκεκριμένο προγενέστερο παραστατικό στο ίδιο κατάστημα σε δείγμα 365 ημερών. Γνωστό περιθώριο και κόστος συσκευασίας επαληθεύτηκαν στο CI. Ξεχωριστή αποδοχή Ιδιοκτήτη και φυσικής συσκευής παραμένει εκκρεμής.

- Νο 34 · [Περιορισμός ανάκλησης άδειας ταμείου](CHANGES/2026-11-16-automatic-report-grant-revocation-scope.md). Εκκρεμεί η ρύθμιση αυτόματης σύγκρισης προμηθευτών στο LAB.

- Νο 34 · [Ρύθμιση μηνιαίας σύγκρισης προμηθευτών LAB](CHANGES/2026-11-16-lab-monthly-supplier-authorization.md). Εκκρεμεί δοκιμή ρύθμισης και προγραμματισμένης παραλαβής.

17/11/2026 — Νο 7 · [Κοινός έλεγχος δικαιωμάτων](CHANGES/2026-11-16-no7-manager-invoice-cancel.md).

- Νο 7 · [Δοκιμή προσωπικού υπευθύνου LAB](CHANGES/2026-11-17-lab-manager-invoice-and-shift-report.md). Επαναφορά και ακύρωση επιβεβαιώθηκαν. Εκκρεμούν αναφορά βαρδιών και έλεγχος περιορισμού δικαιωμάτων.

17/11/2026 — Νο 7 · Διόρθωση πρόσβασης αναφοράς βαρδιών μετά τη δοκιμή LAB.

- 17/11/2026 — Νο 3: είσοδος στη Θυρίδα επιλεγμένου καταστήματος. [Checkpoint](CHANGES/2026-11-17-no3-invoice-entry-port.md).

- Νο 34 · [Έγκριση Super Admin στη μηνιαία αποστολή](CHANGES/2026-11-17-supplier-admin-eligibility.md). Τοπικοί έλεγχοι PASS. Παράδοση LAB εκκρεμεί.

- 17/11/2026 · Νο 2, Θυρίδα myDATA, POS και πληρωμές. [Συνέχεια και ενιαία δοκιμή LAB](CHANGES/2026-11-17-no2-mydata-pos-reconciliation.md).

- 17/11/2026 · Νο 2 · Άνοιγμα υπάρχοντος προχείρου από την ενσωματωμένη Θυρίδα. 36 τοπικοί έλεγχοι PASS. CI και στοχευμένος επανέλεγχος LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-17-no2-mydata-pos-reconciliation.md).

- Νο 3 — [Πληρωτέο φωτογραφιών OCR](CHANGES/2026-11-17-no3-ocr-photo-payable.md) · PR #3996.

- 17/11/2026 · Νο 2 · Συμβατότητα παλιών κοινών πληρωμών myDATA–POS. 39 τοπικοί έλεγχοι PASS και στοχευμένος SQL έλεγχος. Πλήρες CI και τελική κοινή συνεδρία LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-17-no2-mydata-pos-reconciliation.md).

## 18/11/2026 — NETLINK-STORE-CREDENTIALS-01 — retained handoff / SOURCE CANDIDATE, NOT RELEASED

Owner remains /root. Documentation claim #4015 merged before source. Source PR [#4016](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4016), branch `codex/netlink-store-connection-source-20261118`, current candidate `f073c815435e01c4e2a48409bd4b8c3599db0d58`, exact tree `5d712b5cb0a46490218a687622b2e6fb6f47e264`. No transfer/release of this scope or provider certification; other owners remain untouched.

Completed source: encrypted credentials and Station ID per selected store in existing integration storage; default-disabled configuration, explicit enable/disable, admin authentication/catalogue check; scoped provider resolution without global store credentials or cross-request token reuse. Existing selected-store integrations dialog contains the form. Preserve existing module/auth/demo/fiscal/execute/idempotency/commission/fee guards. Passwords are never returned or audited in plaintext. Authentication/read-only transport deadlines leave card execution transport semantics unchanged.

Validation already observed on unchanged runtime `bd0e268f27ea2c5d39a97397e3ad426130fff5cc`: full Node20 server suite **6178 tests / 6177 PASS / 0 FAIL / 1 optional PGlite SKIP**, including actual isolated PostgreSQL migration, credential/audit rollback, store/role HTTP checks and legacy EFOOD compatibility. Backup monitor **8/8 PASS**; Node20 client build, browser geometry, production invariants and isolated archive import passed. Current candidate differs only in documentation and retained E2E/browser fixture callers that now recognize the required selected-store status/menu URLs. The prior Netlink E2E missing-store400 is preserved as an explicit denial assertion; all original mock sale/fiscal/replay/commission/shift-close assertions remain.

Final exact-candidate CI is [run 44325741634](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/44325741634), job `134876754213`; it was in progress when this handoff was written. Its live conclusion and PR head/check metadata are authoritative: observe this run, do not restart transactions or full tests merely to update a checkpoint. This dated snapshot does not assert final CI success, LAB PASS or deployed availability. Earlier failed CI runs are documented in the source checkpoint, not erased.

No production source merge, deployment, migration, credential entry, connection check, transaction, PIN or charge occurred. New provider-store identity is explicitly NOT VERIFIED: catalogue access is not a Netlink statement. Actual credential entry/identity, printers and the owner's grouped acceptance remain separate. Existing destructive RESET kind guards remain unchanged and closed to unreviewed NETLINK credentials.

Single next sequence: observe exact-head final CI to completion and correct any actual failure; after green checks obtain the owner's separate production merge/deploy approval, use the existing guarded installation, verify the deployed revision, then perform the final grouped acceptance on the existing LAB. Do not ask the owner to switch POS/SuperAdmin/owner roles for partial tests. Keep this source assigned to /root until an explicit named handoff.

Source checkpoint: `CHECKPOINTS/CHANGES/2026-11-18-netlink-store-connection-source.md` on the source branch. Oversized historical trackers remain preserved; this record and the 18Nov Netlink continuations provide the bounded current scope.

## 18/11/2026 — NETLINK final exact-head CI SUCCESS / READY FOR RELEASE REVIEW, AWAITING OWNER AND LAB

Source PR [#4016](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4016) is ready for review (not draft), still unmerged. Exact head `f073c815435e01c4e2a48409bd4b8c3599db0d58`, tree `5d712b5cb0a46490218a687622b2e6fb6f47e264`. [CI 44325741634 attempt 2](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/44325741634/attempts/2): **all five jobs SUCCESS**, including build/test, isolated wholesale browser/offline, both Windows checks and change classification. Node20 full server suite **6178 tests / 6177 PASS / 0 FAIL / 1 optional PGlite SKIP**; actual isolated PostgreSQL migration, encrypted credentials, atomic audit rollback, company/store/role HTTP and legacy EFOOD checks all executed and passed. Backup monitor **8/8 PASS, 0 SKIP**. Node20 client build, actual browser geometry/pointer checks, production safety invariants, isolated archive import and complete real HTTP E2E batch passed. Retained Netlink E2E explicitly passed auth/licensing, selected-store catalogue, fiscal receipt, once-only POS/execute, commission, settlement and shift close.

The final failed-job retry was on the same source after a Chromium Target.createTarget startup timeout in the unchanged device-dialog test. No code, assertion, deadline or skip was changed for that retry. Earlier genuine label/caller compatibility failures remain documented in the source checkpoint. The final successful run supersedes the earlier CI-in-progress snapshot for this exact source head only.

Implementation and automated verification are complete for per-store connection configuration and non-issuing authentication/catalogue check. Owner stays /root. **No source merge, production installation, reviewed schema application, real credentials, provider check, transaction or financial action has been performed.** No LAB/LIVE/USER functional PASS or manual release is claimed. Existing provider certification and store identity by Netlink statement remain separate and unverified.

Single next action: owner's separate approval for production source merge/deploy, then the existing guarded installation and exact deployed revision check. Preserve the requested final grouped acceptance on the existing LAB; do not ask for partial role-switching or repeat real transactions. Source remains assigned to /root until an explicit named handoff.


## 18/11/2026 — Νο2 / #4019 — συγκεκριμένη μεταφορά οικονομικής ένδειξης

ΑΝΑΛΗΨΗ ΑΠΟ `feat/invoice-month-audit-20261028` / `/root/invoice_new` — ASSIGNED `/root`, branch `fix/no2-paid-monthly-status`, με ρητή έγκριση ιδιοκτήτη. Μόνο οικονομική κατάσταση συνδεδεμένης πληρωμής στη μηνιαία αναφορά, όχι υπόλοιπο C, snapshots/απογραφή ή email. Ο παλιός owner διατηρεί όλα τα άλλα scopes· καμία παράλληλη αλλαγή #4019. [Checkpoint](CHANGES/2026-11-18-no2-paid-monthly-status.md). CLAIM / source NOT STARTED / CI και LAB NOT TESTED. Υλοποίηση και τεχνικοί έλεγχοι πρώτα, μία τελική συνεδρία ανά ρόλο στο τέλος.

- 18/11/2026 · Νο2 #4019 · claim #4020 merged `61989ed5` μετά green docs checks. Source `fix/no2-paid-monthly-observation`: χωριστή οικονομική κατάσταση με κοινό settlement predicate, ακριβείς δόσεις και read-only scoped πηγές. Node20 build/στοχευμένοι έλεγχοι PASS· local Chromium launch ECONNRESET και native PG SKIP διατηρούνται, πλήρες CI/εγκατάσταση/LAB OPEN. [Checkpoint](CHANGES/2026-11-18-no2-paid-monthly-status.md). Καμία νέα πληρωμή ή αλλαγή αποθέματος.

- 18/11/2026 · Νο2 #4019 · source #4022 merged/installed `199916bc`, Render `dep-dbuva7mk1f9s73aq3gu0` LIVE και exact health επιβεβαιωμένα. PR/main CI SUCCESS, main 6.233 application PASS/0FAIL/2optionalWASM-SKIP +8backupPASS· actual PostgreSQL financial/allocation και Chromium μηνιαίας οθόνης PASS. Περιορισμένο LIVE Super Admin: υπάρχον πληρωμένο myDATA/POS παραστατικό εμφανίζεται Εξοφλημένο, με χωριστές workflow λεπτομέρειες. Όχι νέα πληρωμή ή αλλαγή αποθέματος. Υπόλοιπη ομαδική LAB αποδοχή/άλλοι ρόλοι και email παραμένουν εκτός αυτού του PASS. [Checkpoint](CHANGES/2026-11-18-no2-paid-monthly-status.md), [Manual](../docs/manual/monthly-invoice-audit/PASS.md).

## 18/11/2026 — Νο 15 · Χρεώσιμες επιλογές από κινητό

Συνέχεια TABLE_SERVICE /root, υποβοηθός /root/mobile, branch `feat/table-service-mobile-priced-options-20261118`. Η κινητή παραγγελιοληψία επιλέγει πραγματικές χρεώσιμες επιλογές και εμφανίζει γραμμή/σύνολο/επιβεβαίωση με την επιβάρυνση. Ο server επαληθεύει τιμές και προϊόντα. Εισφορά/SET διατηρούνται στο POS. Τοπικά Node20: 5/5 πραγματικές mounted React δοκιμές και production build PASS. CI, εγκατάσταση και κοινή δοκιμή LAB εκκρεμούν. [Checkpoint](CHANGES/2026-11-18-table-service-mobile-priced-options.md).

## 18/11/2026 — CENTRAL-WAREHOUSE-FILTER-PARITY-01 — PUBLICATION APPROVED / RECONCILED MAIN

Ο ιδιοκτήτης ενέκρινε τη συγχώνευση και δημοσίευση του #4029 και επανέλαβε «συνεχισε»/«ξεκινα». Η έγκριση ισχύει. Τοπική συμφιλίωση με main c88b7aad (διατηρούνται οι αλλαγές εστίασης #4023/#4024) επιλύει μόνο σύγκρουση προθέματος στην κοινή ενεργή καταγραφή. Οι δύο εγκεκριμένοι warehouse UI/CSS blobs παραμένουν ακριβώς ίδιοι με eee2f0e997140fc207f8d9d9575c295e2b401306. Καμία αλλαγή της ζητούμενης λειτουργίας, δικαιωμάτων ή δεδομένων. Το προηγούμενο PR CI 44383411469 παραμένει ιστορικό PASS της αρχικής έκδοσης· η νέα συνδυασμένη έκδοση απαιτεί δικό της πλήρες CI πριν από merge και κανονικό guarded deploy. Καμία νέα έγκριση ή επανάληψη δοκιμής χρήστη δεν ζητείται.

## 18/11/2026 — CENTRAL-WAREHOUSE-FILTER-PARITY-01 — SOURCE CANDIDATE / AWAITING CI AND LAB

Before-source claim #4027 merged `44ccf51976ba7baa03e37f582e260fd914bf9796`. Same /root owner, independent source scope retained. The Central/Owner archive now renders the existing VAT department and margin range controls already used by POS, with the same responsive filter panel and visible Filters focus/scroll action. Category/subcategory/status selections apply immediately like POS and reset pagination. Search, VAT, margin, selected-store read binding, capabilities, readOnly and staff edit boundaries retain their existing semantics. No backend/API, product/stock/price, permission, module, schema or financial/fiscal change.

Local validation on Node24.22.1: retained inventory-bulk-merge-mounted, inventory-archive-kiosk-v1 and product-card-vat-mounted suites 16/16 PASS, 0 FAIL/SKIP. An initial heading-only compatibility failure was corrected by retaining the existing Central heading. Separate temporary mounted actual-React verification with synthetic API responses passed for Central, POS and readOnly: VAT/margin combined with category/subcategory/status/text, first-page reset, selected-store replacement and header focus. 27 GET requests, zero writes. No permanent test mirroring this low-impact rendering change was added.

Final frontend build PASS (Vite30.18s), TABLE_SERVICE bundle verification PASS, diff --check PASS. Local Chromium visual execution was unavailable because the execution environment denied its process-singleton socket; no screenshot or visual/device PASS is claimed. The CSS reuses the existing POS filter layout and adds single-column narrow forms. Full exact-head Node20 CI and installed Central/physical-device acceptance remain outstanding.

Next: source PR/full CI; owner approval for source merge/publication; existing LAB/common final acceptance without changing stock, prices, permissions or stores. Do not repeat prior POS Filters USER PASS, and do not confuse the earlier PDF/shift-close acceptance with this independent warehouse request. Manual PASS is unchanged until genuine acceptance.


## 18/11/2026 — WAREHOUSE-INVOICE-REVIEW-UI-01 — ASSIGNED /root BEFORE SOURCE

Explicit owner request/start in same warehouse/invoice conversation. Bounded independent extension: compact archive filters/footer; draft line editor VAT department/category/dependent subcategory for existing/new items; display markup for previously matched lines without saving or changing retail. Owner /root, branch feat/warehouse-invoice-review-ui-20261118. Existing invoice/No2/OCR/report owners retained; no OCR, matching algorithm, financial posting, finalization, stock or production data tests. Current new requirements NOT TESTED; prior warehouse release #4029 and invoice/POS acceptance preserved. Checkpoint CHECKPOINTS/CHANGES/2026-11-18-warehouse-invoice-review-ui.md.

- 2026-11-18 · 13–14 · Κατάσταση τιμολογίων και αντιλογισμών στο CSV προμηθευτών · [Checkpoint](CHANGES/2026-11-18-no13-no14-supplier-csv-status.md) · 2 τοπικές δοκιμές PASS, CI και LAB εκκρεμούν.


## 18/11/2026 — WAREHOUSE-INVOICE-REVIEW-UI-01 — SOURCE RECONCILED / AWAITING CI AND COMMON LAB

Owner /root retained. Claim #4039 merged893e009c, docsCI44398751052 green. Compact warehouse chrome, draft VAT/category/subcategory and read-only linked markup implemented. Real isolated PostgreSQL taxonomy/control/rollback and staff regression passed in CI44400676745;6274PASS/1 old test-harness dependencyFAIL/3optionalSKIP. Dependency corrected without runtime change. Main a9639f31 reconciled: preserve No4 atomic assistant transfer and shared transaction helpers, No13–14 CSV status and No2 claim. Taxonomy hooks now use current shared patchPurchaseLine transaction; no hosted financial/stock action. Full exact combined CI and common LAB pending. See own checkpoint.


- 2026-11-18 · 13–14 · Μερικό LAB PASS κατάστασης CSV τιμολογίων και ενεργών πληρωμών ως Super Admin στο υπάρχον LAB. 16/8 και 3/7 γραμμές/στήλες, εγκεκριμένα 7,44 €, πληρωμές 3,00 €. [Τεκμήριο](CHANGES/2026-11-18-no13-no14-supplier-csv-lab-pass.md). Συνολικό 13–14 OPEN, PDF/εκτύπωση και πλήρης οικονομική συμφωνία εκκρεμούν. Ετήσιο CSV στην ίδια συνεδρία: 18 γραμμές / 7 στήλες, 17 ΕΝΕΡΓΗ 4.917,72 € και 1 ΑΝΤΙΛΟΓΙΣΜΟΣ 46,92 €, σε συμφωνία με την οθόνη· μερικό LAB PASS ένδειξης αντιλογισμού.


- 2026-11-19 · 13-SALES-STATS-REVERSAL-COST · /root σελίδας 13–14, βοηθός /root/cost · #4046 πριν από κώδικα, υλοποίηση #4050 εγκατεστημένη τεχνικά ως 03964fe3. PR CI44470735150 και main CI44472405243 SUCCESS5/5, κανονική εγκατάσταση44473751002 SUCCESS, Render dep-dbv9jdbl550s7394u910 LIVE 19/11 08:41:26 Ελλάδας. Αρχική αστοχία fixture χωρίς originalSaleId διορθώθηκε με σύνδεση basket και 18 γραμμές assertions αμετάβλητες. [Checkpoint](CHANGES/2026-11-19-no13-sales-reversal-cost.md). Κοινή πραγματική LAB αποδοχή/PDF/χαρτί και συνολικό 13 OPEN.


- 2026-11-19 · Νο 14 · ASSIGNED /root σελίδας13–14, helperssuppliers/cost/batch_review. Installer4105 and bounded central-session UI4123/mergebe74d9a includedLIVE3e34f1e; ownadapter/profile unchanged. Main44881589761SUCCESS7024/0/4skip+8recovery, guard44883647409actualTrigger+WaitSUCCESS/Renderdep-dc0l4bjm8hqs73es6le0LIVE21Nov10:16Athens/exacthealth. ActualLABpanel nowvisible, inspect/recheckrefused beforepacket/checkbox/POST. Readonlyconfirmed StoreChatAccessRevocation is V3unknownrelation;3own tablesABSENT/1V3fence54ceb…generation0/noactiveexecution. Requires No16Chat/No7lifecycle owner coordination preservingsecurityrows/oldhashes, no drop/allowall/No7takeover. Sharedschema, actualoutgoingorder-linebinding and overall14OPEN; backuprestoreanotherday. [Checkpoint](CHANGES/2026-11-20-no14-v3-installation-claim.md). New21NovownV2consumerdesign reserved, StageA4134alreadymerged04aed; No7StageB4138ownsV4/sharedcore/No5closure, no duplicate takeover. Batch future source-linebinding in newownversioneddefinition before first hostedinstall; runtime NOTSTARTED until frozenV4/hash/target-admission handoff and precise source amendment. [V2design](CHANGES/2026-11-21-no14-v2-integration-design.md).


## 19/11/2026 00:15 Athens — WAREHOUSE-INVOICE-REVIEW-UI-01 — TECHNICALLY LIVE / COMMON LAB PENDING

Owner /root retained. #4040 merged885f00f047cfe0a734cc0d526c68f01b4d7e279d. Exact candidateCI44403379025 and mainCI44405403976 all five jobs SUCCESS; main6279PASS/0FAIL/3optionalSKIP plus8backupPASS, native taxonomy/control/rollback and staff regression executed. Guarded release44408590060 SUCCESS; Render dep-dbv23qgu01pc73cj5cmg LIVE19/11 00:13:53 Athens exact885f00f0. Public health200/exactrevision, HTML200, delivered JS taxonomy marker and CSS compact filter markers independently verified00:15:32. No hosted business action; no new manual PASS. Compact archive, draft taxonomy and linked markup await grouped common LAB acceptance. Peer source/claims and prior PASS retained. Checkpoint CHANGES/2026-11-18-warehouse-invoice-review-ui.md.


## 19/11/2026 — INVOICE-REVIEW-LINKED-LINE-01 — ASSIGNED /root BEFORE SOURCE

Same warehouse/invoice conversation, owner-reported FINAL A71942 discrepancy113.11 versus106.91/6 rows. Read-only scoped database confirms7 linked lines/113.11/FINAL; omitted tissue line6.20 contains ΤΗΛ in ΜΑΝΤΗΛΙΑ, rejected by both UI description heuristics. Owner /root, fix/invoice-review-linked-lines-20261119. Only retain economically valid linked rows in existing display/reconciliation filters; no header tolerance, OCR extraction, writers, approval, posting, prices, stock or No2/No5 scope change. New UI correction NOT TESTED. Checkpoint CHANGES/2026-11-19-invoice-review-linked-lines.md.


## 19/11/2026 — INVOICE-REVIEW-LINKED-LINE-01 — SOURCE CANDIDATE / AWAITING CI

Owner /root retained. #4059 claim merged8396da191. Two UI filter-only changes retain linked tissue/product rows despite metadata substrings; server INFO/economic validation and unmatched metadata exclusion retained. Original actual DOM6/106.91/false6.20 reproduced; candidate7/113.11/0.00, true1.00 difference still warns.3 originalFAIL→3candidatePASS,19focusedPASS, buildPASS. Read-only FINAL A71942 untouched; no writer/status/stock/amount/permission change. Full CI, exact live revision and read-only final check pending; see own checkpoint.


## 19/11/2026 11:00 Athens — INVOICE-REVIEW-LINKED-LINE-01 — TECHNICALLY LIVE / READ-ONLY VERIFIED

Owner /root retained. #4061 merged05b5b350; candidateCI44488419061 and mainCI44490139724 all5SUCCESS, each6353PASS/0FAIL/3optionalSKIP+8backupPASS. Guardedrelease44492043448SUCCESS; Renderdep-dbvbk7jrjlhs73bfs0agLIVE10:59:38Athens exact05b5b350. Publichealth200/exactrevision/HTML200 and delivered main-Dt7Lq7S0.js linked-row guard verified11:00:38. Scoped realDB stillFINAL/7/113.11; actual server+client read-only replay old6/106.91→new7/113.11, raw unchanged. No approval/invoicing/payment/stock action. Legacy OCR panel remains disabled. Actual user-tab visual readback pending; no new manual USER PASS or broader Gate closure. Checkpoint CHANGES/2026-11-19-invoice-review-linked-lines.md.


## 20/11/2026 — Μενού είδους Αποθήκης — Τοπική υλοποίηση, LAB NOT TESTED

Διαδόχου KM3282. Δεδομένα προϊόντος και καταστήματος από την ανοιχτή Αποθήκη, σύνδεση υπομενού και έλεγχοι εκτυπώσεων, ιστορικών και εξαγωγών. 33 στοχευμένοι έλεγχοι και frontend build πέρασαν τοπικά. Εκκρεμούν δημοσίευση, CI και συγκεντρωτική δοκιμή LAB. [Checkpoint](CHANGES/2026-11-20-warehouse-product-menu.md).

## 20/11/2026 — Μενού Αποθήκης · Ενοποίηση χειριστών

Μετά το #4093, ο χρήστης επιβεβαίωσε λειτουργικές μόνο τις Κινήσεις είδους. Αφαιρέθηκαν οι δύο παλιοί χειριστές, διατηρήθηκε η συμφωνία αποθέματος και οι Παραγγελίες ανοίγουν για το επιλεγμένο είδος και κατάστημα. Έλεγχοι με προσομοιωμένο API πέρασαν. Εκκρεμεί λειτουργική δοκιμή στο LAB. [Λεπτομέρειες](CHANGES/2026-11-20-warehouse-menu-dispatch.md).

## 20/11/2026 07:19 EET — Warehouse/invoice review — compatibility checked / grouped LAB pending

Same /root owner and three existing warehouse/invoice task IDs retained. Main a020ce84 targeted Node20 suite:32PASS/0FAIL/1nativePostgreSQLSKIP. Compact CSS/taxonomy helpers and A71942 filter repair retained; changed surrounding No5 archive/store authority tested with actual mounted fixtures. No source change or hosted business/login action. Prior #4040/#4061 native/LIVE proofs reused, no transaction repeated. No5 deployment remains its owner's scope. One combined geometry/taxonomy/markup role session is specified in CHANGES/2026-11-20-warehouse-invoice-common-readiness.md; no new manual PASS.


## 2026-11-19 · Νο15 · Ενιαία τελική παρτίδα — AWAITING FULL CI / LAB

Ίδια ανάθεση /root TABLE_SERVICE, τρεις βοηθοί σε ξεχωριστά worktrees: ανάκτηση αβέβαιης κινητής αποστολής μετά refresh, ατομική ένταξη νέου KDS δελτίου στην υπάρχουσα ουρά εκτύπωσης, αναστρέψιμη fiscal mapping επιλογή χωρίς αλλαγή hostedρύθμισης. Το χρεώσιμο KDS READY έκλεισε πραγματικά19/11,00:04Ελλάδας με UIκαιSQL· παλιότερα pendingτου ίδιου δελτίου υπερκαλύπτονται. Οι υπάρχουσες PASSπράξεις δεν επαναλαμβάνονται. [Checkpoint](CHANGES/2026-11-19-table-service-final-batch.md). Πλήρες CI/deploy/κοινή φυσική αποδοχή εκκρεμούν· συνολικόOPEN.


### Νο15 · 20/11/2026 · επανεκκίνηση ακριβούς CI μετά διόρθωση fixture

Ίδιος υπεύθυνος /root TABLE_SERVICE, Draft4051. CI44411163560:6292PASS/1FAIL/3SKIP· μοναδικό FAIL mounted SET fixture χωρίς εταιρεία/χειριστή. Προστέθηκαν μόνο συνθετικές ταυτότητες, με SET/POS και noPOST assertions αμετάβλητα. Node20:27στοχευμέναPASS/0FAIL/0SKIP. Main4c25a5a27/No5δικαιώματα και readStatus διατηρήθηκαν μαζί με νέα printqueue. Νέο πλήρες CI/merge/deploy εκκρεμούν, χωρίς hosted μεταβολές ή επανάληψη παλιών PASS. [Συνέχεια checkpoint](CHANGES/2026-11-19-table-service-final-batch.md).


### Νο15 · 20/11/2026 · COMPANY binding και native print fixture

Draft4051/root ίδιο scope. CI44725877823:6894PASS/12FAIL/4SKIP, τέσσερα άλλα jobsSUCCESS. ΈντεκαFAILαπό ένα παλιό sourcehash και ένα από null nativefixture request. Ενημερώθηκε μόνο το ανασκοπημένο table-route digest στο ανενεργόCOMPANY packet· guards/profiles/activation αμετάβλητα.23στοχευμέναPASS/0FAIL/2υποδομήςSKIP, συν actualPG17.12 native print PASS1/0FAIL/0SKIP και έλεγχος middleware predicate. Main8e3d91905και No14handoff διατηρήθηκαν. Νέο πλήρες CI πριν merge/deploy· καμία hosted πράξη και καμία επανάληψη παλιών LABPASS. [Checkpoint](CHANGES/2026-11-19-table-service-final-batch.md).


## No02 — original identity OCR boundary claim20Nov2026

Retained /root; explicit user START. Independent same-byte local server identity-only fallback for verified169/cosmote22/telekom22, not No04 line/model/wallet or4048 bulk. Claim before source, NOT TESTED/NOT INSTALLED. See [bounded claim](CHANGES/2026-11-20-no2-identity-ocr-claim.md). Claim CI and main merge required before implementation.


### No02 identity OCR implementation after claim4101

Claim4101 green44779300097, merged00cf9603a before source. Local isolated same-byte server header OCR implemented only for169/cosmote22/telekom22, missingissuer-only gating, no expected IDs sent to OCR, existing strict verifier retained. Root47focusedPASS0FAIL0SKIP with actualPDF4/NAPI/WASM+cleanup. Actualcachedreplay/fullCI/release pending. No No04 line/model/wallet or4048 bulk takeover; no hosted business transaction. [Checkpoint](CHANGES/2026-11-20-no2-identity-ocr-claim.md).

Final No02 identity OCR source: root57PASS0FAIL0SKIP; three actual cached PDFs pass the default same-byte fetch/reader/OCR pipeline after bitmap cap, no external network. Fourteen protected cached profiles PASS with OCRcalls0; older six-suffix sample metadata unavailable in this replay, NOT TESTED here. Source/fullCI/release pending; see same checkpoint.


## Νο02 — bounded original identity OCR / TECHNICAL LIVE — GROUPED ACCEPTANCE OPEN (20/11/2026)

Source4103/headde7368170dd8324d3a79475b1df2e8c93bac857b passed exactCI44781073685ALL5SUCCESS:6963serverPASS/0FAIL/4optionalWASM-catalogueSKIP+8recoveryPASS. Mergedruntime613894fae8dc2ab8d43de920ddc1397c7113c323 retainsall8reviewedNo02source/test/packageblobs; peerwarehouse/No4documentationarepreserved, notawholemergedtreeidentityclaim. ExactmainCI44783947813ALL5SUCCESS:6964serverPASS/0FAIL/4optionalSKIP+8recoveryPASS; actualworker7/pipeline9/nativeordinary9/zero-note-nulljobPASS,noSKIPintheaddedchecks. Normalguard44788175656actual2SUCCESS, Renderdep-dc08k70m7kps73d8l0p0LIVE20/11/2026at20:03:30.108350Ελλάδας exact613894. Independentrootnonce/no-cachehealth20:04:15.527928Ελλάδας HTTP200/oktrue/exact613894. Earlierpending/notinstalledentriesforthissameOCRslicearehistorical. TechnicalinstallationONLY: no new hostedfeature/LAB/userPASSorpaid/uploadedreplay. Header-onlysame-byteOCRrestrictedto169/cosmote22/telekom22; noNo04line/model/walletor4048bulk/scheduleractivation. NewdiscountrequirementNOTIMPLEMENTED; No4baselinecoordination7046220114awaiting. Externalprovider/historyretrievalandgroupedfinalacceptanceremainOPEN. [Exact release and limits](CHANGES/2026-11-20-no2-identity-ocr-claim.md).


## No02 — printed discounts at initial myDATA prefill claim20Nov

Retained /root, branchfix/no2-printed-discounts-20261120. Before-source independent initial-insert adapter for explicitly printed PDF original price/discounts, first verified e-invoicing layout; source-text proof, precision-bound rows and clear UNKNOWN metadata/UI. No No4 transfer/writer/model/wallet changes or existing draft rewrite. [Claim](CHANGES/2026-11-20-no2-printed-discounts-claim.md). NOT IMPLEMENTED/NOT TESTED; source starts only after green merged claim.

## 21/11/2026 — Μενού Υπευθύνου ανά λειτουργία

Ομαδοποίηση των προβολών καταστήματος βάσει δικαιωμάτων. [Καταγραφή](CHANGES/2026-11-21-staff-functional-menu.md).

## 22/11/2026 — Εμφάνιση αναφορών Υπευθύνου

Ενιαία παρουσίαση φίλτρων, πινάκων και κουμπιών και στις 15 αναφορές καταστήματος. [Καταγραφή](CHANGES/2026-11-22-staff-report-presentation.md).

## 21/11/2026 — Λίστες και κουμπιά Υπευθύνου

Ενιαία εμφάνιση λιστών, φίλτρων και ενεργειών στο BackOffice καταστήματος. [Καταγραφή](CHANGES/2026-11-21-staff-list-styling.md).

## INVOICE-PAYMENT-RECOVERY-01 — ASSIGNED / CLAIM ONLY — 21/11/2026

Owner /root, docs/invoice-payment-recovery-claim-20261121. Explicit user expansion: owner/delegated responsible-person recovery, stored photos through assistant, one existing payment and editable draft, later reviewed warehouse receipt. Existing PLAIN_CAPTURE is intentionally not an AI draft; generic guard remains. No5 shared rights/installer, No04 lines and No02 acquisition retained. [Before-source boundary](CHANGES/2026-11-21-invoice-payment-recovery.md); [small pending continuation](../docs/roadmap/INVOICE_RECOVERY_PENDING_2026-11-21.md). Source NOT STARTED; combined LAB NOT TESTED; do not replay protected close/plain capture PASS.

Claim4115 merged170182a after3applicable CI successes/2docs-runtime skips. Source branch feat/invoice-payment-recovery-20261121 adds only isolated read-only recovery projection and14synthetic tests PASS/0FAIL/0SKIP; no route/UI/permission/assistant/provenance integration. Full feature NOT IMPLEMENTED / NOT INSTALLED / LAB NOT TESTED. Shared No5 grant/provenance and No04 assistant boundaries require coordination before edits; their owners remain retained. No real payment/upload/AI/stock/close action.

Newer21Nov: actual OWNER entry implemented in store payments, reusing existing owner-authorized endpoints with fixed-store/context/retry fences;25 distinct targeted PASS and frontend build PASS. Prior 'SA-only HTTP' diagnosis corrected: OWNER was already admitted. No server/No5 grant/No04 assistant/No02/No14/provenance changes. Draft4118 remains NOT INSTALLED/AWAITING full sourceCI and grouped owner acceptance; delegated recovery/allocation and PLAIN_CAPTURE promotion still pending coordination. No real financial/stock/AI action.

## No02 — recovered first-insert printed discounts implementation21Nov2026

Retained /root; originalclaim4112/67a8eb13 and reviewed single-hash provenance extension4117/8287c4b preceded source/packet edits. Branchfix/no2-printed-discounts-recovery-20261121 on8287c4b: exact original-cost/typed amount projection for the proven e-invoicing layout, actual SQL precision and persisted roundtrip, source/row fingerprint-bound read-only VERIFIED/UNKNOWN notice independent of description. Fresh acquisition/replay/native negatives39PASS/0FAIL/0SKIP on actual isolated PG18.7; focused46PASS, final18PASS, frontendbuildPASS. Company/inspection/supplier23PASS/2infraSKIP; broad local browserECONNRESET/stallexit130 recorded, no full localPASS. [Evidence and exact limits](CHANGES/2026-11-20-no2-printed-discounts-claim.md). SOURCE LOCAL / AWAITING FULL CI / NOT INSTALLED / groupedLABNOTTESTED. No No4 writers, old-draft rewrite, schema, payment, stock orbulk. OverallNo02/4019OPEN.


### No02 — first full sourceCI passed; preserve incoming No5 photo rights

4120/head8a96f6e exactCI44878203644ALL5SUCCESS:7014serverPASS/0FAIL/4optionalSKIP+8recoveryPASS, actual newnativechecks and HTTP/E2E executed. Currentmainb80/No5ec2+No14docs preserved in resolved integration; suite uses exactmain bytes plus separateNo02import/noticecall, peerlongline unchanged.13mounted/inspection/lockedUIchecksPASS and build13.80sPASS; server/parser/economicsblobs unchanged. Renewed combined-headCI/merge/exactmainCI/guardedLIVE stillOPEN, no installation/LABPASS asserted. [Receipt](CHANGES/2026-11-20-no2-printed-discounts-claim.md).

- 2026-11-21 · No13 purchase CREDIT_NOTE sign · ASSIGNED existing /root13–14; branchfix/no13-credit-note-sign-20261121. Before-source4124/merge3ea0ac4; bounded3SUMCASE+ownnativeSQL regression,20focusedPASS, independentreviewCLEAR. Source4125/CI44883264552attempt2SUCCESS7025/0/4skip+8recovery(initial2Chrome startupFAIL retained), merge3e34f1e. Main44885522389SUCCESS7026/0/4skip+8recovery, guard44886838212Trigger+WaitSUCCESS, Renderdep-dc0lnee1egvs738bcr4gLIVE21Nov10:54Athens/exacthealth200/oktrue3e34f1e. New authenticated financial/CSV/nativePDF/paper acceptance and overall13OPEN; no newtransactions. [Checkpoint](CHANGES/2026-11-21-no13-credit-note-sign.md).

## 21/11/2026 — OWNER-HISTORICAL-CASH-WITHDRAWAL-01 — SOURCE IN PROGRESS
Owner /root; feat/owner-cash-withdrawal-implementation-20261121. Before-source claim4129/91e8944, docsCI44888334995SUCCESS. Central owner cash withdrawal for original open/closed shift, explicit store grant for responsible users, preview/atomic ledger/closed snapshot/Events and durable same-packet replay. Native PostgreSQL18.7 focused tests and real mounted modal PASS; exact final counts in own checkpoint CHANGES/2026-11-21-owner-historical-cash-withdrawal.md. Full CI/release and actual correction pending; no production write or overall PASS. Other owner scopes preserved.


INVOICE-PAYMENT-RECOVERY-01 approved expansion21Nov: user explicitly authorizes this owner to integrate ONLY dedicated responsible-person recovery and same-original assistant promotion. General No5/No04/No02 ownership retained. New exact mapping/default-off action and canonical writer checks are in the existing recovery checkpoint. Before-source expansion; no new runtime or actual transactions.

## 22/11/2026 — Τελευταίος προμηθευτής είδους

Εμφάνιση προμηθευτή από καταχωρισμένη αγορά του επιλεγμένου καταστήματος. [Καταγραφή](CHANGES/2026-11-22-product-card-latest-supplier.md).

- 22/11/2026 · Νο 9: [Τιμή προσφοράς στο ανώνυμο καλάθι POS](CHANGES/2026-11-22-no9-pos-anonymous-promotion.md). Draft PR #4152, 12 στοχευμένοι τοπικοί έλεγχοι PASS. Εκκρεμούν πλήρες CI, δοκιμαστική πώληση στο LAB και διασταύρωση Message-ID.

- Νο 9 · [Μηνιαία ταμεία και τζίρος LAB](CHANGES/2026-11-22-lab-monthly-cash-turnover.md). Χωριστή ρύθμιση για τον υπολογισμό τζίρου στο LAB. Εκκρεμεί ανεξάρτητη έναρξη μηνιαίας εξουσιοδότησης.

- 22/11/2026 · Πανόρμου · myDATA Smart 9 / 217 και αναδρομική ανάκτηση από 1/1/2026 · CI και πραγματικό PDF σε εκκρεμότητα · [Checkpoint](CHANGES/2026-11-22-panormou-mydata-smart9-recovery.md).

- 24/11/2026 · Πανόρμου · Αυτόματη ανάκτηση προχείρων myDATA · [Checkpoint](CHANGES/2026-11-24-panormou-automatic-mydraft.md).

- 24/11/2026 · Νέες εγκαταστάσεις myDATA · Σταθερή ημερομηνία έναρξης από την πρώτη του μήνα της αρχικής ρύθμισης · [Checkpoint](CHANGES/2026-11-24-mydata-new-store-start-month.md).

- 23/11/2026 · Νο 5 · Πρόσβαση υπευθύνου στη διόρθωση προμηθευτή · [Καταγραφή](CHANGES/2026-11-23-no5-staff-supplier-correction-admission.md).

- 23/11/2026 · Νο 5 · [Εκχώρηση διοικητικού κλεισίματος](CHANGES/2026-11-23-no5-delegated-administrative-close.md).

- 23/11/2026 · Νο 5 · [myDATA ανά υποκατάστημα](CHANGES/2026-11-23-no5-mydata-recipient-branch.md).
- Πανόρμου · Ανάκτηση PDF Epsilon 72, 159, 172 και 209 · [Checkpoint](CHANGES/2026-11-22-panormou-epsilon-72-172.md).

- 24/11/2026 · Νο 5 · [Νέο είδος με barcode από πρόχειρο τιμολόγιο](CHANGES/2026-11-24-no5-draft-new-item-barcode.md).

- 24/11/2026 · Πανόρμου · Προφίλ ΦΠΑ RBS βάσει Kiosk · [Checkpoint](CHANGES/2026-11-24-panormou-rbs-vat-profile.md).

- 24/11/2026 · Νο 5 · [Εκχωρήσεις καταμέτρησης, διπλοεγγραφών και λιανικής](CHANGES/2026-11-24-no5-owner-delegation-store-actions.md).

- 24/11/2026 · Νο 5 · [Εταιρικές εκχωρήσεις ΦΠΑ και ονόματος χειριστή](CHANGES/2026-11-24-no5-company-vat-staff-delegation.md).

- 24/11/2026 · Νο 5 · [Εκχώρηση ενεργοποίησης τμημάτων ΦΠΑ και χειριστών](CHANGES/2026-11-24-no5-company-vat-activation-staff-status.md).

- 24/11/2026 · Νο 5 · [Όρια εκχώρησης δικαιωμάτων POS ανά κατάστημα](CHANGES/2026-11-24-no5-pos-permission-ceiling.md).

- 24/11/2026 · Νο 5 · [Όρια επανεκχώρησης προβολών BackOffice](CHANGES/2026-11-24-no5-backoffice-read-delegation.md).

- 25/11/2026 · Νο 5 · [Επανενεργοποίηση κατηγοριών και αναζήτηση barcode καταστήματος](CHANGES/2026-11-25-no5-catalog-rights.md).


25/11/2026 · ASSIGNED /root · POS proposal module admission, SOURCE LIVE7adad64f / FULL CI PASS / LABmodule explicitlyON, existingLAB POS2grantON / physical acceptance pending. CHECKPOINTS/CHANGES/2026-11-25-pos-order-proposal-module-admission.md. Existing owners retained; weekly alarm unaffected.


25/11/2026 · ASSIGNED /root · POS proposal supplier/coverage/sales dates/email/print combined package, LIVE669763de / FULL CI45598388164 all5PASS / LAB business hashes unchanged / common POS-print-inbox acceptance pending / existing4193owner retained. CHECKPOINTS/CHANGES/2026-11-25-pos-order-proposal-controls-output.md. Weeklyalarm separateblocked.
- 25/11/2026 · Νο 5 · [Πέντε επιπλέον προβολές για επανεκχώρηση BackOffice](CHANGES/2026-11-25-no5-more-read-delegation.md).

- 25/11/2026 · Νο 5 · [Επανεκχώρηση προβολών απογραφής και απούλητων ειδών](CHANGES/2026-11-25-no5-stock-report-delegation.md).

- 25/11/2026 · Νο 5 · [Επανεκχώρηση προβολών πωλήσεων, προσφορών και μεταφορών](CHANGES/2026-11-25-no5-more-store-reports.md).

25/11/2026 · Retained4194owner /root · weekly alarm continuation; bounded versioned admission extension, old profiles/defaults/No7-No14 owners retained. SOURCE NOT STARTED / PRODUCTION OFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-continuation.md.

25/11/2026 · Retained4194owner /root · weekly-only source READY, native102PASS + No7compat11PASS/3Docker-pending; explicit versioned security/existing-lab/schema admission; old plan/profile hashes preserved, code source bindings63. Full CI/install/LAB pending; runtime OFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-admission-source.md.

25/11/2026 · Weekly4194 same owner: actual299-table column reconciliation0mismatch, exact preserved No5/myDATA nullable/added columns included in optional versioned runtime metadata descriptor; production still OFF. New exact-head CI required. See weekly-stock-alarm-admission-source checkpoint.

25/11/2026 · Weekly4194: full CI found2failures of one Python non-string profile guard; fixed both selectors,27Python +10JS PASS. New full CI required. User requests Διαδόχου test: fresh baseline/preview then store-only opt-in after admission, production currently OFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-ci-type-guard.md.

25/11/2026 · Weekly4194 exact Netlink catalogue continuation after4236claim: incoming main retained,8nullable columns+1partial index preserved/verified, JS-Python profiles and native102PASS. Full newCI/release required; Diadochou module active0cost and preview only, weekly runtimeOFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-netlink-catalogue-source.md.

25/11/2026 · Weekly4194 after4240claim: exact existingcashDay preserved, all299table columnshapes0mismatch, native102PASS, newfullCI required. Clean isolatedrelease leaves unrelated uncommittedinvoice edits untouched. Diadochou preview only; weeklyOFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-cashday-catalogue-source.md.

25/11/2026 · Weekly4194 parent installer now actually rendered before policy/schema readiness; integrated central packet→verified install→policy reload test14UI PASS, production buildPASS. Full exact-headCI pending, alarmOFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-parent-installer.md.

25/11/2026 · Weekly4194 outage recovered;65d fullCI fullyGREEN after browserretry. CurrentNetlink4241/main6b3c retained, unchanged8column/index owner source witness refreshed, native103PASS and buildPASS. New exactheadCI needed, productionweeklyOFF. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-resume-numeric-netlink.md.
- 25/11/2026 · Νο 5 · [Επανεκχώρηση μηνιαίων ελέγχων και εκκρεμοτήτων](CHANGES/2026-11-25-no5-store-report-reads.md).

- 25/11/2026 · Νο 7 · Έκδοση Android με ημερομηνία ταμείου · [Checkpoint](CHANGES/2026-11-25-no7-chat-cash-day-android-release.md).

25/11/2026 · Weekly4194 retained /root: Διαδόχου module enabled0cost, actualsales calculation preview only; no minimum/runtime activation. Newhead4dbd6b16 fullCI45643643734/AIwallet45643643611 pending after exact Netlink catalogue preservation. Next: green CI→explicit installation→measured Διαδόχου STORE-only test. CHECKPOINTS/CHANGES/2026-11-25-weekly-stock-alarm-diadochou-handoff.md.

25/11/2026 · ASSIGNED retained4194 /root, before-source extension of4236: exact existing StoreChatMessage.cashDay DATE NULL from unchanged No7 store-chat.js is the only further mismatch in all299physical table shapes. Preserve via bounded metadata-only runtime descriptor and exact nullable/default-free column catalogue, native replay/tamper checks; no Chat writer/row/access/session changes, No7 owner retained. No generic unknown-column allowance. Operational test remains Διαδόχου, weekly OFF.

25/11/2026 · ASSIGNED retained4194 /root: bounded weekly-alarm preservation of newly deployed Netlink paid-issuance catalogue from7623888/4229. Before-source claim: verify the exact8nullable NetlinkTransaction columns and paid_checkout partial index against unchanged dedicated-owner DDL, version metadata-only source projection/target declaration, refresh source bindings and native both-order/tamper controls. No Netlink writer/row/fiscal/provider behavior ownership or changes, no generic unknown-column admission. Existing No7/No14/efood/Netlink owners retained. Operational test requested by user at Διαδόχου, preflight/module activation only so far; weekly runtime OFF. Source4194 still pending finalCI/release and new exact-catalogue integration.
- 25/11/2026 · Νο 5 · [Πρόσθετες προβολές λειτουργίας καταστήματος](CHANGES/2026-11-25-no5-store-operations-delegation.md).

- 25/11/2026 · Νο 5 · [Προβολές ραδιοφώνου, καμερών, χονδρικής και OCR](CHANGES/2026-11-25-no5-observation-reads.md).

- 25/11/2026 · Νο 5 · [Εταιρικό δικαίωμα πρόχειρου τιμοκαταλόγου χονδρικής](CHANGES/2026-11-25-no5-wholesale-drafts.md).

- 25/11/2026 · Νο 5 · [Εταιρικό δικαίωμα πρόχειρης προσφοράς](CHANGES/2026-11-25-no5-promotion-drafts.md).

- 26/11/2026 · Νο 5 · [Εταιρικό δικαίωμα μετονομασίας προϊόντος](CHANGES/2026-11-26-no5-product-rename.md).

- 26/11/2026 · Νο 5 · [Μετονομασία τιμοκαταλόγου χονδρικής](CHANGES/2026-11-26-no5-wholesale-rename.md).

- 26/11/2026 · Νο 5 · [Ενεργοποίηση πρόχειρης προσφοράς](CHANGES/2026-11-26-no5-promotion-activation.md).

- 26/11/2026 · Νο 5 · [Αλλαγή τιμής κλίμακας χονδρικής](CHANGES/2026-11-26-no5-wholesale-tier-price.md).

- 26/11/2026 · Νο 5 · [Επεξεργασία περιγραφής κοινού είδους](CHANGES/2026-11-26-no5-product-description.md).

- 26/11/2026 · [Ορατή ετικέτα ακύρωσης παραστατικού](CHANGES/2026-11-26-purchase-cancel-button-contrast.md) · Εκκρεμεί ο έλεγχος στο LAB.

- 27/11/2026 · Περιγραφή συμβάντων αλλαγής τιμής και έκπτωσης · [Checkpoint](CHANGES/2026-11-27-purchase-alert-event-description.md).

## 27/11/2026 — Κάρτες ΝΕΤΛΙΝΚ / ΟΚΤΟ με μετρητά

[Checkpoint](CHANGES/2026-11-27-prepaid-cash-expenses.md). Εκκρεμεί LAB.

- 27/11/2026 · [Android Chat 0.1.19](CHANGES/2026-11-27-chat-android-019.md).

- 27/11/2026: Supplier order quantities, scoped POS/Backoffice edits, supplier estimates and email. See CHECKPOINTS/CHANGES/2026-11-27-supplier-order-quantities.md. Operational acceptance pending.

- 27/11/2026 · [Επιστροφές εγγυοδοσίας προμηθευτών](CHANGES/2026-11-27-supplier-deposit-reminders.md) · Ελέγχθηκε σε απομονωμένη PostgreSQL. Εκκρεμεί LAB BackOffice.


## Source CI follow-up — 27/11/2026

PR #4311 source c1f373c8 / CI46066315571: Windows, classifier and wholesale jobs passed. Full server suite:7491PASS/1FAIL/4SKIP (7496tests); the sole failure was the old visible «Προεπισκόπηση Kiosk» expectation in owner-payments-kiosk-preview-v1.test.js. Updated only that expectation to «Προεπισκόπηση πληρωμών»; confirmation/cancel/read-only/tenant assertions are unchanged. Focused preview suite4PASS/0FAIL/0SKIP. Final frontend build passed13.69s and generated JS/HTML contains no «Kiosk Manager». Full source rerun / main CI / guarded release / user visual acceptance remain pending. NOT LAB PASS / NOT INSTALLED.

## 27/11/2026 — Μηδενισμός αποθέματος στο Αρχείο ειδών — LAB

Μηδενισμός επιλεγμένων, αρνητικών ή όλων από την Ομαδική διόρθωση του Αρχείου ειδών. [Checkpoint](CHANGES/2026-11-27-inventory-archive-stock-reset.md).

- 27/11/2026 · [Αντιστοιχίσεις συσκευασίας στο POS OCR](CHANGES/2026-11-27-pos-ocr-supplier-pack.md) · Εκκρεμεί δοκιμή ολοκληρωμένης ροής.

- 28/11/2026 · [Διόρθωση πληρωμής σε κλεισμένη βάρδια](CHANGES/2026-11-28-closed-shift-payment-correction.md).

- 27/11/2026: Proposal packaging cost, line removal and presentation. See CHECKPOINTS/CHANGES/2026-11-27-proposal-pack-cost.md. Operational acceptance pending.


## 28/11/2026 — Sales product search/context / LIVE / AWAITING USER VISUAL ONLY

Owner /root / feat/sales-product-search-actions-20261128 retained. Source #4324 head28f273cc passed CI46164107311; merge449b7489 passed exact-main CI46166166601 (7501PASS/0FAIL/4SKIP). Guarded release46168050751 successful; Render dep-dc5gh4m1egvs73bs5gl0 LIVE17:01:50Z, exact health449b7489 and actual entry-BektcMJG.js markers verified. Search all five tabs by description/SKU/barcode; genuine product context card/purchases stay store/period scoped. Browser sign-in wall prevented authenticated visual review; no financial LAB/USER PASS. No further source or data repair assigned. Single next action: owner full refresh and inspect selected-store Sales search/right-click during common final acceptance. [Checkpoint](CHANGES/2026-11-28-sales-product-search-actions.md).

- 28/11/2026 · [Πληρωμές προμηθευτών από ταμείο](CHANGES/2026-11-28-direct-supplier-payment-history.md).


## 28/11/2026 — Sales native warehouse card/purchases correction / ASSIGNED / BEFORE SOURCE

Owner /root / fix/sales-native-product-card-20261128, continuation of #4324. User screenshot rejects the summary dialog and explicitly requests the same complete card and purchases as Warehouse. Prior search/menu deployment449b7489 remains technically verified; summary presentation is rejected by user, native routing NOT TESTED. Reuse existing CommerceLauncher warehouse initialProduct bridge, selecting basic or purchases tab; remove the custom summary/history renderer. Preserve all five-tab search, product/store identity, keyboard/scope fences, existing Warehouse edit permissions and all other owners. No financial action, schema, API or grant change. Common visual acceptance later. [Checkpoint](CHANGES/2026-11-28-sales-native-product-card.md).


## 28/11/2026 21:48 Athens — Sales native card/purchases / TECHNICALLY INSTALLED / AWAITING USER VISUAL ONLY

Owner /root / fix/sales-native-product-card-20261128 retained. Claim4333 before source; source4334 head17114503 fully green, mergeda7ddceba. Main queue cancellation by docs4337 resolved with existing forced-full CI46180166981 on exact0b4a503b:7512tests /7508PASS /0FAIL /4SKIP, all five jobs successful. Guarded deployment46182865517 successful; Render dep-dc5iv6ou01pc738u6nig LIVE19:48:19Z. Independent exact health0b4a503b and served entry-CekfcM92.js native-card/shared-purchases/search markers verified, old summary removed. Concurrent request46182985772 safely skipped its trigger because the same revision was already healthy; no duplicate deploy. No source/grant/business/infrastructure mutation beyond the approved release. No financial LAB/USER PASS. Full Warehouse card and exact Warehouse purchase history/CSV reused; current native permissions retained. No further source assigned. Single next action: owner Ctrl+F5 and inspect selected-store Sales right-click during common acceptance. [Checkpoint](CHANGES/2026-11-28-sales-native-product-card.md).

- 29/11/2026 · [Συσκευασία ιστορικής αγοράς στη σύγκριση προμηθευτών](CHANGES/2026-11-29-supplier-comparison-pack-review.md) · ASSIGNED /root · NOT TESTED στο LAB.
- 28/11/2026 · POS και BackOffice · Αντιστοίχιση χωριστής συσκευασίας ανά κωδικό προμηθευτή. Τοπικές δοκιμές πέρασαν. LAB και εγκατάσταση εκκρεμούν. [Καταγραφή](CHANGES/2026-11-28-supplier-pack-mappings-followup.md) · PR #4341.


## 28/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / ASSIGNED / BEFORE SOURCE

Owner /root / feat/negative-margin-warnings-20261128. Explicit new request: POS operators see products with negative margin and can inspect them in authorized Warehouse; invoice matching and finalization visibly warn about negative-margin products. Current main/history, complete rules/ownership/active/historical/pending registries and relevant cost/stock/invoice readers inspected; no negative-margin warning assignment found. Purchase writers, supplier packaging aliases, role/delegation, reports and all other owners retain their scopes. NOT TESTED / NOT INSTALLED. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).

- Proposal supplier code and demand details: see CHECKPOINTS/CHANGES/2026-11-28-proposal-supplier-code.md.

- 29/11/2026 · [Κύλιση και εξαγωγές σύγκρισης](CHANGES/2026-11-29-supplier-comparison-export-scroll.md).

- Proposal packaging comparison: CHECKPOINTS/CHANGES/2026-11-29-proposal-pack-comparison.md.


## 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / EXPANDED CLAIM / BEFORE SOURCE

Owner /root retained, branch feat/negative-margin-expanded-20261129. Explicit user approval: «Εγκρίνω τη δημοσίευση κώδικα και τεχνικών καταγραφών στο δημόσιο GitHub xrhstosmanis-design/myworkstation-app και την εγκατάσταση μετά τους ελέγχους». Expand the original POS/invoice warnings with a selected-store Financial Reports button, SuperAdmin/Owner and explicitly granted Manager access, real Warehouse card/purchases handoff, and a monthly negative-margin supplement through existing eligible monthly store email and recipients. No duplicate scheduler, recipient expansion, financial transaction, production grant, migration, price/stock change or diagnostic email. Preserve peers' report, permission, packaging and invoice writer scopes. Previous unpushed source was lost after workspace reset; rebuild current main and verify afresh. NOT IMPLEMENTED/NOT INSTALLED. Owner retained; next action merge expanded claim before source, implement, validate and guarded release. Common grouped visual acceptance later.


## 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / SOURCE PREPARED / NOT INSTALLED

Owner /root retained. Expanded claim4360 merged d3be28d before source. POS/invoice warnings, Financial Reports button with explicit Manager read permission, native Warehouse card/purchases and immutable monthly email supplement implemented. Existing scopes/writers/grants and configured recipients preserved. Fresh focused89PASS/0FAIL/2optional skips, native PostgreSQL1PASS/0FAIL and additional mounted/handler2PASS; build/table-service and diff checks PASS. No business LAB/USER PASS. Next: publish source, full exact CI, guarded installation/health verification. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).


### 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / CI INTEGRATION FOLLOW-UP

Owner /root retained. Complete PR4361 CI logs reviewed; pending source refresh preserves inactive backup guards and updates exact existing source hash plus real helper/VAT/preflight fixtures. Focused follow-ups65PASS/41PASS/27nativePASS/1mountedPASS, zero failures; two existing local image skips. No source financial writer/grant/activation change. NOT INSTALLED / no LAB PASS. Next: full corrected-head CI and exact guarded release. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).


### 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / FINAL CATALOGUE CHECK

Owner /root retained. PR4361 CI46286486691:7537PASS/1review-catalogueFAIL/4existingSKIP. Added the separate STORE/read catalogue entry without granting rights; exact failed suite2PASS/0FAIL locally. No application writer change. Next full final-head CI/main CI/guarded release. NOT INSTALLED, no LAB PASS. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).


## 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / TECHNICALLY INSTALLED / USER ACCEPTANCE PENDING

Owner /root retained. Source PR4361 final head50ca9297d925d244d7a3ea70c9e9510d8bde6cbe merged main5e663ad5c622d367507b73764f751e63f49be46f. Full PR CI46288165666 and exact MAIN push CI46289651947 SUCCESS:7543server tests/7539PASS/0FAIL/4existing optionalSKIP;8backup tests/8PASS/0FAIL; all five jobs, build and browser checks green. Guarded Deploy workflow46293051420 selected validated source5e663ad (workflow context2e65618 is a subsequent docs-only commit), verified eligible full MAIN CI and freshness, preserved rollback checkpoint and pinned the existing hook. Deploy job141440805444 SUCCESS; Render dep-dc66i66i0phs73fvhtpg LIVE at2026-11-29T18:09:13Z. Independent public health ok=true/revision5e663ad5c622d367507b73764f751e63f49be46f; served bootstrap main-Dn27hmgi.js loads actual entry-IEDxnKCy.js (3173063 decoded characters), verified financial-negative-margin.read, margin-warnings and negative-margin markers in the actual served entry. Previous healthy revision01e23d1f6edc72edef28d2199d26a5d93dd98a2a retained by the workflow artifact.

POS/invoice warnings, Financial Reports negative-margin search/native Warehouse card and purchases, separate Manager read permission, and supplement through existing configured monthly CASH email are installed. No new scheduler/activation/grant/recipient/mail/financial transaction, and no USER/LAB PASS. Single next action: grouped visual acceptance after Ctrl+F5 and observe next configured monthly delivery. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).

- 29/11/2026 · [Έλεγχος τιμής συσκευασίας στη σύγκριση προμηθευτών](CHANGES/2026-11-29-supplier-pack-price-guard.md).


## 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / SUPER ADMIN ENTRY REGRESSION

Owner /root retained. User screenshot is newer real FAIL: main.jsx hard-coded support report modes to only destructions/self-consumption. Added only the installed negative-margin mode; no sales exposure or grant change. Actual App-to-report selected-store regression reproduced missing button before fix, now all OWNER-support/SUPER_ADMIN/OWNER entries pass. Focused7PASS/0FAIL; full exact CI/release pending. No financial/stock/mail mutation or LAB PASS. Next full CI and guarded release. [Checkpoint](CHANGES/2026-11-29-negative-margin-super-admin-entry.md).

- 30/11/2026 · [Χειροκίνητη προσθήκη είδους στην πρόταση](CHANGES/2026-11-30-manual-proposal-item.md).

- 30/11/2026 · [Εμφάνιση τιμών προς έλεγχο στη σύγκριση](CHANGES/2026-11-30-supplier-review-visibility.md).

- 30/11/2026 · Προστασία οριστικοποιημένης απογραφής κατά την επαναφορά αγοράς. CI και LAB εκκρεμούν. #4386.


## 30/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / REPORT CONTROL APPEARANCE

Owner /root retained. User requests existing buttons/search styled like Backoffice. Unified three-button row, report selector/search toolbar,44px consistent fields/actions, focus and responsive wrapping; no permissions/readers/writers/query/economics changed. Existing mounted actual entry/report2PASS/0FAIL and production build PASS. Localhost browser preview inaccessible; no visual/USER/LAB PASS claimed. Next exact PR/main CI and guarded installation. [Checkpoint](CHANGES/2026-11-30-financial-report-controls.md).


## 30/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / REPORT CONTROLS TECHNICALLY INSTALLED

Owner /root retained. PR4396/head81c91ec5fd1bca3e064fc0ac5d50c4d2345a9733 merged main2580289bdce59650746c7d9cc860c65248e594f6. Full PR CI46427866778 and exact MAIN push CI46430718042 SUCCESS:7551 server tests/7547PASS/0FAIL/4 existing optionalSKIP;8 backup tests/8PASS/0FAIL; all five jobs, client build and HTTP/browser checks green. Guarded Deploy46434160188/job141901673337 SUCCESS, existing hook pinned to exact validated main. Render dep-dc6o33mq1p3s73dermkg LIVE at2026-11-30T14:03:21Z. Independent public health at14:04:18UTC returned ok=true and exact2580289 revision. Actual served entry-BCxyYc5H.js references main-AsxaJINC.css and actual Backoffice main-CaJuemfx.js; verified new search/pagination/item-menu control selectors in the served stylesheet and filterControls/quick-report row in the served Backoffice bundle. Previous healthy revision4542a63b7794ee6c348384cb13033df8020df6ac preserved by the deployment rollback checkpoint.

Unified Backoffice report buttons, aligned report/search controls,44px targets, focus/mobile/pagination styles installed. Presentation only: no permissions, source economics, quantities, query or monthly-email behavior changed; no USER/financial LAB PASS. Single next action Ctrl+F5 and grouped visual acceptance of the signed-in store screen. [Checkpoint](CHANGES/2026-11-30-financial-report-controls.md).


30/11/2026 — Agent read-only production UI observation: reused existing signed-in SuperAdmin store session, opened the named store and Financial Reports using visible controls. Actual live screenshot and DOM-backed measurements confirm all three quick buttons on one row,44px height, blue active/white inactive state; report select and search are44px high on the same baseline with10px radius. No input edits, financial writes, grants or email. This is narrow desktop appearance evidence, not financial/report-data correctness or grouped USER acceptance; user acceptance remains pending. Tab preserved on the actual report for review.

- 30/11/2026 · [Καρτέλες και παραστατικό κόστους αρνητικού margin](CHANGES/2026-11-30-negative-margin-invoice-trace.md).

- 30/11/2026 · Κλείσιμο βάρδιας με εκκρεμή τιμολόγια · /root · fix/nonblocking-invoice-shift-close-20261130 · [Ανάληψη και έλεγχοι](CHANGES/2026-11-30-nonblocking-invoice-shift-close.md).

- 30/11/2026 · [Επανέναρξη καρτέλας αρνητικού margin](CHANGES/2026-11-30-negative-margin-reopen.md).

- 30/11/2026 · [Άνοιγμα τιμολογίου κόστους](CHANGES/2026-11-30-negative-margin-open-invoice.md).


## 30/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / FOLLOW-UP VERIFICATION

Owner /root retained. User confirmed appearance only. Exact live18613da bounded existing suites11PASS/0FAIL/0SKIP; no financial writes. Read-only Platform Admin confirms selected store MONTHLY allowed and two active recipients; no actual monthly delivery or Manager/POS business PASS claimed. POS is at existing personal card/PIN login; next action user sign-in then read-only inspection. Prisma CLI telemetry attempt was rejected by approval review and not retried; unaffected checks completed with existing dependencies. Preserve No19 cache/auth ownership. [Checkpoint](CHANGES/2026-11-30-negative-margin-followup-verification.md).
- 30/11/2026 · Διόρθωση μόνο ιστορικού κόστους καταμετρημένων αγορών · #4386. CI και LAB εκκρεμούν.


## 01/12/2026 — FINANCIAL-SLOW-STOCK-01 / ASSIGNED / BEFORE SOURCE

Owner /root, branch feat/financial-slow-stock-20261201, issue #4414. Explicit owner continuation 01/12. Independent extension inside StoreFinancialReports: read-only selected-store calendar period, current tracked stock >5, configurable maximum gross sold base units (provisional default2, pending preference), names/SKU/barcode search, full filtered print and explicit manual email, eligible immutable monthly CASH supplement through existing delivery authority/recipients. No auto stock transfer/supplier return, price or financial mutation. Preserve original No31 owner codex/task31-product-value-20261005 and LowValueProductsPanel/readLowValueProducts endpoints/behavior/PASS; no takeover of that scope. New service/router/UI and scoped integration only; existing monthly delivery owners retain their scope. No grants/recipients/settings changes. Source/CI/deploy/LAB NOT TESTED. Checkpoint CHECKPOINTS/CHANGES/2026-12-01-financial-slow-stock-claim.md. Acceptance: strict stock5/6 and sold threshold0/2/3, returns separate, units/package, calendar Athens/DST, current snapshot disclosure, unknown/cap fail closed, tenant/role/revocation, stale store responses, full print/email and immutable monthly dedup. Next: source after merged claim, tests/full CI/guarded deployment, grouped acceptance and installed-scope PDF.

## 01/12/2026 — FINANCIAL-SLOW-STOCK-01 / SOURCE CANDIDATE / NOT INSTALLED

/root, feat/financial-slow-stock-20261201, #4414; claim#4415 merged1c6f0aebe before code. New independent calendar high-stock/low-sales financial UI, explicit read/email grants, full filtered print, idempotent audited manual email and licensed immutable monthly CASH supplement; original No31 scope/owner/PASS unchanged. Local7PASS and frontend production build PASS; native SQL/fullCI/guarded install/real hosted roles and inbox NOT TESTED. No actual mail or financial/stock/settings/grant mutations. [Exact scope and next action](CHANGES/2026-12-01-financial-slow-stock-source.md).

01/12 FINANCIAL-SLOW-STOCK-01 review: source PR#4416, explicit package stock postings now normalize sale units without inferring current factors; partial sources fail closed. Local8focused+2catalogue PASS, final fullCI/nativeSQL/deploy/hosted acceptance pending. OriginalNo31 unchanged; owner/root retained. Prepared operator PDF is marked draft, not activation. See source checkpoint.

01/12 FINANCIAL-SLOW-STOCK-01 fullCI46592919458 found4integration failures (3legacy router-evaluation bindings,1explicit Greek24hour clock). New nativeSQL/pack snapshot, HTTP and UI cases passed. Corrected independent application composition before generic commerce with unchanged auth+tenant guards, restored legacy commerce source, explicit h23; assertions preserved. New fullCI required; not installed. Source checkpoint remains authoritative, owner/root retained.

## 01/12/2026 — FINANCIAL-SLOW-STOCK-01 · TECHNICALLY INSTALLED

/root, #4414 / #4416. Full main CI 46601875843 attempt 2 and guarded deploy 46608951609 succeeded. Independent health confirms exact b1b96fb48e9c83b06fa43a516687504cc4e8e01a. Updated operator PDF v1. Hosted LAB report/roles blocked by expired session, actual mail/inbox NOT TESTED. No manual PASS closure. [Deployment and acceptance evidence](CHANGES/2026-12-01-financial-slow-stock-live.md).

01/12/2026 · Netlink /root · Vodafone 15 € (153) retired by provider. Hide from POS catalogue and reject new or stale unpaid selections before collection. Source PR #4423 pending CI and release. CHECKPOINTS/CHANGES/2026-12-01-netlink-retired-vodafone-153.md.

01/12/2026 — Netlink Vodafone replacement #4425. Local tests pass. PostgreSQL and POS acceptance pending. See CHECKPOINTS/CHANGES/2026-12-01-netlink-vodafone-cash-source.md.

01/12/2026 · Netlink /root · PR #4428 recognizes the already issued Vodafone cash adjustment from the committed RBS checkout; no new collection. Production verification and release pending. See CHECKPOINTS/CHANGES/2026-12-01-netlink-rbs-vodafone-receipt-recovery.md.

## 01/12/2026 — FINANCIAL-SLOW-STOCK-01 · Τελευταία αγορά

Ίδια ανάθεση /root (#4414). Βελτίωση πίνακα και ημερομηνία τελευταίας εγκεκριμένης αγοράς στο επιλεγμένο κατάστημα. [Αλλαγή και έλεγχοι](CHANGES/2026-12-01-slow-stock-last-purchase.md).


## 02/12/2026 — FINANCIAL-SLOW-STOCK-01 · Τελευταία αγορά στο αυτόματο μηνιαίο email

Συνέχεια #4414. [Καταγραφή](CHANGES/2026-12-02-slow-stock-monthly-last-purchase.md).


### 02/12/2026 — Αυτόματη ενημέρωση υπολοίπων πληρωμών

[PR #4442](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4442) · Σημείο 13. Στη Διαδόχου ο υπολογισμός μόνο για ανάγνωση συμφώνησε με το CSV του Μαντζίλα (10 κινήσεις, 5.600,00 €). Εκκρεμούν CI, LAB και εγκατάσταση. [Checkpoint](CHANGES/2026-12-02-post-recorded-payments.md).


## 02/12/2026 — Νο 30 · Προηγμένες Αναλύσεις Προσφορών

Ανάθεση OFFERS_ADVANCED για υλοποίηση και δοκιμή στο LAB. [Πεδίο και δοκιμές](CHANGES/2026-12-02-optional-advanced-promotion-analysis-claim.md).

Πρώτη υλοποίηση προβολής και εξαγωγών. [Καταγραφή και εκκρεμής αποδοχή](CHANGES/2026-12-02-optional-advanced-promotion-analysis.md).
### 02/12/2026 — Αντιστοίχιση πληρωμών προμηθευτών στις αναφορές ταμείων

Σημείο 13. Οι κινήσεις βάρδιας, οι αναφορές ταμείων και η λογιστική καρτέλα δείχνουν τα συνδεδεμένα παραστατικά και τα επιμέρους ποσά. 51 στοχευμένοι έλεγχοι PASS. Εκκρεμούν GitHub CI, εγκατάσταση και έλεγχος πραγματικής αναφοράς. [Checkpoint](CHANGES/2026-12-02-show-payment-allocations.md).

## 03/12/2026 · Νο 30 — Πίνακας και αυτόματο email προσφοράς

[Ανάλυση ανά κατάστημα στη λήξη προσφοράς](CHANGES/2026-12-03-promotion-results-mail-table.md).

03/12/2026 · Netlink /root · PR #4480 adds a POS alert for a provider-reported limit. Payment, issuance and refund eligibility are unchanged. See CHECKPOINTS/CHANGES/2026-12-03-netlink-limit-operator-message.md.

- 03/12/2026 · Αχαρνών 309 · Αντιστοιχίσεις υπευθύνου και ΠΙΑ 4681 · [Τοπική υλοποίηση](CHANGES/2026-12-03-acharnon-invoice-mapping.md).

## 03/12/2026 — Νο 7 · Χειρόγραφα ημέρας από POS · AWAITING CI / LAB

[Υποβολή, ανάγνωση και προβολή στην αναφορά ταμείων](CHANGES/2026-12-03-no7-pos-cash-papers-reconstructed.md).

### 05/12/2026 — Νο 30 · Προηγμένες Αναλύσεις Προσφορών

Διαθεσιμότητα για ρητή ενεργοποίηση ανά εταιρεία στο PR #4510. [Checkpoint](CHANGES/2026-12-05-offers-advanced-catalog.md).

## 05/12/2026 — Αποθηκευμένες αντιστοιχίσεις σε παλιά πρόχειρα

[Υλοποίηση και τοπικοί έλεγχοι](CHANGES/2026-12-05-older-draft-saved-mappings.md).
### 2026-12-05 · Σημείο 13 · Πρόσημο πιστωτικών στο CSV παραγγελιών

Διόρθωση εξαγωγής για τα συνδεδεμένα πιστωτικά. [Checkpoint](CHANGES/2026-12-05-purchase-order-csv-credit-sign.md). Εκκρεμεί επαλήθευση στο LAB.

### 05/12/2026 — Νο 30 · Προβολή αναλύσεων στον ιδιοκτήτη

[Διόρθωση σημείου εισόδου και εκκρεμής επαλήθευση](CHANGES/2026-12-05-offers-advanced-owner-entry.md).

### 06/12/2026 — Νο 30 · Κύλιση αναλύσεων προσφορών

[Εξαγωγές ιδιοκτήτη και διόρθωση κύλισης](CHANGES/2026-12-06-offers-owner-scroll.md).

## 06/12/2026 — Διάθεση Android Chat 0.1.23

[Καταγραφή έκδοσης](CHANGES/2026-12-06-android-chat-023-publication.md).

## 06/12/2026 — Νο 14 / Επιλογή προμηθευτή πριν τον υπολογισμό στο POS / AWAITING CI

[Καταγραφή και δοκιμές](CHANGES/2026-12-06-pos-proposal-select-supplier.md).

### 06/12/2026 — Νο 7 · Κεντρική εγκατάσταση χειρογράφων POS

[Έλεγχος σχήματος και κριτήρια αποδοχής](CHANGES/2026-12-06-no7-pos-cash-papers-central-schema.md). LAB NOT TESTED.

### 06/12/2026 — Νο 7 · Κατάλογος παραγωγής για χειρόγραφα POS

[Διόρθωση #4550 και επαλήθευση καταλόγου](CHANGES/2026-12-06-no7-pos-cash-papers-central-schema.md). Εκκρεμεί ενεργοποίηση στη Διαδόχου.

### 06/12/2026 — Νο 7 · Υπογραφές triggers στη Διαδόχου

Ο έλεγχος παραγωγής βρήκε δύο παλιές υπογραφές στον κατάλογο. Οι τρέχουσες υπογραφές αντιστοιχούν στον κώδικα POS OCR και ανάλωσης παρασκευών. Η διόρθωση δεν αλλάζει τα triggers. Η παραγωγική βάση δεν δημιουργήθηκε ούτε τροποποιήθηκε από την απόπειρα και η ενεργοποίηση εκκρεμεί.

## 06/12/2026 — Εργασία 1 · Διαδόχου · ετοιμότητα myDATA για Δελτίο Αποστολής

ASSIGNED - feat/diadochou-aade-dispatch-readiness. [Πεδίο ελέγχου και όρια αποδοχής](CHANGES/2026-12-06-diadochou-aade-dispatch-readiness.md).

## 07/12/2026 — Εργασία 1 · Δομημένη προεπισκόπηση πρόχειρης επιστροφής Δ.Α.

ASSIGNED - feat/aade-draft-structured-preparation. [Ακριβές εύρος](CHANGES/2026-12-07-aade-draft-structured-preparation.md).

## 07/12/2026 — Νο 7 · Φωτογραφίες χειρογράφων στο BackOffice

[Προβολή ιδιοκτήτη και υπευθύνου](CHANGES/2026-12-07-no7-cash-photo-view.md) · CI / LAB εκκρεμούν.

## 07/12/2026 — Νο 7 · Πρόσβαση στις φωτογραφίες από την Εμπορική λειτουργία

[Καταγραφή](CHANGES/2026-12-07-no7-commerce-photo-entry.md) · CI και LAB εκκρεμούν.

## 08/12/2026 — Νο 7 · Πραγματικές βάρδιες στην ημερήσια αναφορά

[Καταγραφή](CHANGES/2026-12-08-no7-variable-cash-shifts.md) · CI και LAB εκκρεμούν.

## 2026-12-08 — Λυκόβρυση · Ποσό παραστατικού σε πρόχειρα myDATA

Το report αγορών προβάλλει το ποσό του συνδεδεμένου παραστατικού για πρόχειρα myDATA χωρίς γραμμές, με ένδειξη εκκρεμούς ελέγχου. Επαληθεύτηκαν με ανάγνωση βάσης 25/25 περιπτώσεις (14.606,62 €). [Καταγραφή](CHANGES/2026-12-08-lykovrysi-draft-amount.md).

## 08/12/2026 — POS · Αυτόματη συμπλήρωση από δύο φωτογραφίες

Δείγμα 16994 Διαδόχου. Τοπική αναπαραγωγή με στοιχεία από τις φωτογραφίες. Πλήρης δοκιμή POS εκκρεμεί. [Καταγραφή](CHANGES/2026-12-08-pos-photo-header-16994.md).

## 08/12/2026 — Platform backup temporary storage exhaustion

Cron streaming repair and readback verification. Render export available. Production acceptance pending.

Checkpoint: `CHECKPOINTS/CHANGES/2026-12-08-platform-backup-streaming.md`.

- 11/12 · Μαζική και ατομική εκτύπωση καρτών εργασίας. [Καταγραφή](CHANGES/2026-12-11-workforce-card-batch-print.md).

- 11/12 · Netlink prepayment balance validation. [Checkpoint](CHANGES/2026-12-11-netlink-limits-decimal-balances.md).

- 11/12 · Ενιαία είσοδος χειριστών στο Προσωπικό. [Καταγραφή](CHANGES/2026-12-11-unified-workforce-entry.md).

- 11/12 · Δημιουργία χειριστή και εκτύπωση από Υπεύθυνο BackOffice. [Καταγραφή](CHANGES/2026-12-11-delegated-workforce-card-actions.md).

### 13/12/2026 · Jumbo LAB POS 1 · εκκρεμεί δοκιμή

Επιλογή κάμερας στο Audit και δοκιμαστική εγγραφή Jumbo δέκα δευτερολέπτων χωρίς ήχο. [Checkpoint](CHANGES/2026-12-13-jumbo-lab-pos1-event-clips.md).

### 13/12/2026 · Jumbo LAB terminal ID

Recognize the registered LAB-POS-01 in capture and playback. Actual event playback remains pending. [Checkpoint](CHANGES/2026-12-13-jumbo-lab-terminal-id.md).

### 14/12/2026 · Jumbo LAB POS 1 returns

Capture the LAB POS 1 return at transaction creation for playback from the same Audit row. [Checkpoint](CHANGES/2026-12-14-jumbo-lab-pos-return.md).

## 14/12/2026 08:18 — Νο 7 · Προβολή φωτογραφιών χειρογράφων

/root · feat/cash-paper-viewer-20261214 · CashPosPaperReport.jsx · Μεγέθυνση και περιστροφή μόνο στην οθόνη. Διατήρηση αρχείου, ανάγνωσης, δικαιωμάτων και επιλογής καταστήματος/ημέρας. LAB NOT TESTED.

[Καταγραφή](CHANGES/2026-12-14-no7-photo-zoom.md)

## 14/12/2026 08:46 · Νο 7 · /root · fix/cash-paper-provider-selection-20261214

Χειρόγραφα Διαδόχου 12 και 13/12. HTTP 404 χωρίς αποθηκευμένο ειδικό κωδικό παρόχου. LAB NOT TESTED. Πεδίο εργασίας: ανεξάρτητη επιλογή μοντέλου μόνο για χειρόγραφα, περιορισμένη διάγνωση στο ιδιωτικό audit. Διατήρηση μίας αίτησης ανά αρχείο, ελέγχου τιμοκαταλόγου και δεσμεύσεων. Καμία αλλαγή σε παραγωγή, στοιχεία ταμείου ή χρεώσεις.

[Διάγνωση](CHANGES/2026-12-14-no7-provider-404.md)

## 14/12/2026 08:44 · Νο 7 · /root · test/cash-viewer-browser-4684

Δοκιμή Chromium για το #4684, μόνο με συνθετικά στοιχεία. CI #4684 PASS. LAB NOT TESTED. Προστατεύονται η αρχική εικόνα, η επιλογή ημέρας και τα δικαιώματα. Καμία αλλαγή σε παραγωγή, ανάγνωση ή χρεώσεις.

[Έλεγχος προβολής](CHANGES/2026-12-14-no7-browser-4684.md)

### 14/12/2026 · Jumbo LAB clip upload · #4702

Accept event-linked MP4 uploads for Jumbo in LAB. CI and playback verification pending. [Checkpoint](CHANGES/2026-12-14-jumbo-lab-clip-upload.md).

### 14/12/2026 · Jumbo LAB MP4 download

Download the available Jumbo recording from its Audit row. [Checkpoint](CHANGES/2026-12-14-jumbo-audit-mp4-download.md).

### Jumbo LAB pre-event recording

Draft recording window of 10 seconds before and 20 seconds after a POS event. [Checkpoint](CHANGES/2026-12-14-jumbo-lab-pre-event-buffer.md).

### Jumbo LAB Connector startup repair

Remove duplicate script sections introduced into the playlist parser. [Checkpoint](CHANGES/2026-12-15-jumbo-connector-parse-repair.md).

### Jumbo Audit row actions

Show Jumbo actions on eligible LAB POS 1 rows. [Checkpoint](CHANGES/2026-12-15-jumbo-audit-row-actions.md).

### Video Audit στο κινητό

Τα κουμπιά βίντεο εμφανίζονται κάτω από την ώρα στη γραμμή του συμβάντος. [Checkpoint](CHANGES/2026-12-15-mobile-audit-video-actions.md).


## 18/12/2026 — Κεντρικά φίλτρα κατάστασης πρόχειρων τιμολογίων

PR #4771, κοινή θυρίδα τιμολογίων για Super Admin, ιδιοκτήτες και υπευθύνους. Προστέθηκαν φίλτρα «Έχουν πρόχειρο», «Χωρίς πρόχειρο», «Έλεγχος σύνδεσης», «Καταχωρισμένα» και «Όλα», μαζί με χρωματική υπόμνηση ανά παραστατικό. Μόνο προβολή/αναζήτηση, χωρίς χρέωση, πληρωμή, οριστικοποίηση ή αλλαγή βάρδιας. Απαιτείται CI και δοκιμή στο υπάρχον LAB πριν από merge/deploy. Οδηγός PDF: `Odigies_Thyrida_Timologion.pdf`.
