# Ενεργό μητρώο εργασιών — από 18/12/2026

Συνέχεια του [`ACTIVE_WORK_2026.md`](ACTIVE_WORK_2026.md), που έφτασε τα ~460 KB και παραμένει **ανέπαφο ιστορικό** (358 εγγραφές έως 18/12/2026). Εφαρμογή του κοινού κανόνα συνέχειας στο [`COMMON_WORK_RULE.md`](../docs/roadmap/COMMON_WORK_RULE.md): όταν το Markdown μεγαλώσει, συνεχίζουμε σε νέο αρχείο με σύνδεσμο προς το προηγούμενο.

## 01/01/2027 — Κλείσιμο βάρδιας: κατάθεση τράπεζας στα έξοδα · ASSIGNED Claude · AWAITING CI

Branch `fix/shift-close-bank-deposit-20270101`. Αχαρνών 309, βάρδια 27/12, ψευδές έλλειμμα 6.000 €. [Checkpoint](CHANGES/2027-01-01-shift-close-bank-deposit.md)

## 31/12/2026 — Αναγνώστης ΑΑΔΕ «timologio»: PDF πολλών σελίδων — AWAITING LAB

- Owner: σελίδα αναγνωστών παρόχων. Αιτία: ΠΑΠΑΔΟΠΟΥΛΟΣ Α 277 (3 σελίδες, 20 γραμμές, 374,40 €) έμενε άδειο.
- Αλλαγή: ο αναγνώστης ΑΑΔΕ συνεχίζει γραμμές σε πολλές σελίδες με αυστηρό έλεγχο «Σελίδα k από N»· version `2026-12-31-aade-multipage`.
- Έλεγχοι: replay 20/20 γραμμές = myDATA· 12 παλιά PDF ΑΑΔΕ ίδια· tests 345/345. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-31-aade-timologio-multipage.md`.
- NOT TESTED: παραγωγή μετά το deploy, επιβεβαίωση χαρτιού.

## 30/12/2026 — Epsilon Digital μορφή 232 (epsilondigital29, ATHENS PRINTPACK) · ASSIGNED Claude · AWAITING LAB

Branch `claude/epsilon29-format232-1798662902`. [Checkpoint](CHANGES/2026-12-30-epsilon-232-lines.md)

## 30/12/2026 — γραμμές από τη σελίδα eskap.gr (BAZAAR EXPRESS / ΜΑΡΗΣ 046938415) · ASSIGNED Claude · AWAITING LAB

Branch `claude/eskap-viewer-lines-1798655219`. [Checkpoint](CHANGES/2026-12-30-eskap-viewer-lines.md)

## 31/12/2026 — myDATA ανά 15 λεπτά: ελαφρύτερα ερωτήματα · ASSIGNED Claude · AWAITING CI

Branch `fix/mydata-empty-drafts-first-20261231`. `commerce-mydata-inbox.js` (δύο ερωτήματα) και `supplier-expense-rule.js`. Merge μόνο με ναι του ιδιοκτήτη. [Checkpoint](CHANGES/2026-12-31-mydata-empty-drafts-first.md)

## 30/12/2026 — Claude: ειδοποίηση κατάχρησης, βίντεο με ενεργό module, επίσημος κανονισμός · ASSIGNED Claude · AWAITING CI

Branch `docs/claude-permissions-guide-20261230`, PR #5173. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-30-claude-misuse-alert.md)

## 30/12/2026 — Claude: διακόπτες ανά κατάστημα, όροι χρήσης, αναφορά χρήσης · ASSIGNED Claude · MERGED #5171, απλό PDF

Branch `feat/claude-store-permissions-20261230`. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-30-claude-store-permissions-usage.md)

## 30/12/2026 — Ευρετήρια για πλήρεις αναγνώσεις πινάκων · ASSIGNED Claude · AWAITING CI

Branch `fix/heavy-table-scans-20261230`. Μόνο `read-index-bootstrap.js` και το τεστ του. Merge μόνο με ναι του ιδιοκτήτη. [Checkpoint](CHANGES/2026-12-30-heavy-table-scans.md)

## 30/12/2026 — ΑΑΔΕ «timologio»: XML με μία γραμμή ανά προϊόν (0 3601) · ASSIGNED Claude · AWAITING LAB

Branch `claude/aade-timologio-rows-1798633164`. [Checkpoint](CHANGES/2026-12-30-aade-timologio-rows.md)

## 30/12/2026 — πρωτότυπα και γραμμές από την εφαρμογή «timologio» της ΑΑΔΕ (mydatapi.aade.gr) · ASSIGNED Claude · AWAITING LAB

Branch `claude/aade-timologio-original-1798625460`. [Checkpoint](CHANGES/2026-12-30-aade-timologio-original.md)

## 31/12/2026 — Μισθοδοσία: επίσημες αργίες · ASSIGNED Claude · AWAITING CI

Branch `feat/payroll-holidays-20261230`. Κεντρικά. [Checkpoint](CHANGES/2026-12-31-payroll-holidays.md)

## 30/12/2026 — σελίδα προβολής impact: κάθε γραμμή από το «ΑΑ Γραμμής» (ΠΤΠ1 8238) · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-viewer-line-start-1798623704`. [Checkpoint](CHANGES/2026-12-30-impact-viewer-line-start.md)

## 30/12/2026 — POS πληρωμή: πρόχειρο myDATA χωρίς προμηθευτή · ASSIGNED Claude · AWAITING CI

Branch `fix/mydata-draft-null-supplier-20261230`. Αχαρνών 309, DS MP CONSULTANTS ΤΔΑ 1566 (28/12/2026). Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-30-mydata-draft-null-supplier.md)

## 30/12/2026 — Μαζικό πέρασμα παλιών τιμολογίων · ASSIGNED Claude · AWAITING LAB

Branch `fix/expense-mydata-amounts-20261230`. ΠΑΝΟΡΜΟΥ Αύγουστος–Οκτώβριος. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-30-bulk-past-invoices.md)

## 31/12/2026 — Τεστ με ημερομηνία νέου έτους · ASSIGNED Claude · AWAITING CI

Branch `fix/new-year-test-dates-20261231`. [Checkpoint](CHANGES/2026-12-31-new-year-test-dates.md)

## 30/12/2026 — impact με μία στήλη έκπτωσης, TEM/KIB (ΚΑΛΑΜΑΙΑ) · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-one-discount-1798615028`. Κυλικείο ΚΑΤ, 099913190 1ΠΠΛ 86141. [Checkpoint](CHANGES/2026-12-30-impact-one-discount.md)

## 30/12/2026 — Βίντεο του Audit από τον σύνδεσμο Claude · USER PASS για απόσπασμα με ώρα (Διαδόχου)

Branch `claude/connector-video-audit-20261230`. `mws_video_events`, `mws_video_clip`. Απόσπασμα από συμβάν: NOT TESTED. [Checkpoint](CHANGES/2026-12-30-connector-video-audit.md)

## 30/12/2026 — Επιβεβαίωση ίδιας κάρτας προμηθευτή από το Claude · ASSIGNED Claude · AWAITING LAB

Branch `fix/mapping-confirm-same-card-20261230`. Συνέχεια του #5149 (ΠΑΝΟΡΜΟΥ, COSMOS). LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-30-mapping-confirm-same-card.md)

## 30/12/2026 — Κινήσεις βάρδιας και εκκρεμότητες από τον σύνδεσμο Claude · ASSIGNED Claude · AWAITING CI

Branch `claude/connector-activity-20261230`. `mws_store_activity`, `mws_store_pending`. Μόνο ανάγνωση. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-30-connector-activity.md)

## 29/12/2026 — Ανάλυση πωλήσεων και κέρδος: φίλτρο κατηγορίας/υποκατηγορίας · ASSIGNED Claude · AWAITING CI

Branch `feat/sales-analysis-category-filter-20261229`. Μόνο προβολή στο BackOffice (χωρίς αλλαγή API). LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-29-sales-analysis-category-filter.md)

## 29/12/2026 — CI: test concurrency 2 και όριο 60 λεπτά · ASSIGNED Claude · AWAITING CI

Branch `ci/test-concurrency-20261229`. Μόνο CI (runner shutdown στο PR #5135). [Checkpoint](CHANGES/2026-12-29-ci-test-concurrency.md)

## 29/12/2026 — e-invoicing με τέλος: ίδιες ομάδες ΦΠΑ στο γέμισμα (ΤΙΜ 20254) · ASSIGNED Claude · AWAITING LAB

Branch `claude/einvoicing-fee-callsite-1798577400`. Κυλικείο ΚΑΤ, 094173365. [Checkpoint](CHANGES/2026-12-29-einvoicing-fee-callsite.md)

## 29/12/2026 — Γραμμές σε κιλά από PDF impact/Softone · πολλές συγκεντρωτικές στο γέμισμα · ASSIGNED Claude · AWAITING LAB

Branch `claude/pdf-kg-lines-1798571389`. ΛΧ 7190, ΠΤ 31, ΠΤ 2416/2458, ΤΔΑ 129. [Checkpoint](CHANGES/2026-12-29-pdf-kg-lines.md)

## 29/12/2026 — impact: πολλές συγκεντρωτικές γραμμές myDATA (ΛΧ 7190) · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-multi-aggregate-1798568205`. Κυλικείο ΚΑΤ, 094537374. [Checkpoint](CHANGES/2026-12-29-impact-multi-aggregate.md)

## 29/12/2026 — Όνομα κάρτας από τη γραμμή τιμολογίου, με ερώτηση · ASSIGNED Claude · AWAITING CI

Branch `claude/invoice-line-card-name-1798566000`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-29-invoice-line-card-name.md)

## 29/12/2026 — Διπλό τιμολόγιο: χειροκίνητο και myDATA · ASSIGNED Claude · AWAITING CI

Branch `claude/manual-duplicate-guard-1798563000`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-29-manual-mydata-duplicate.md)
## 29/12/2026 — impact/Softone στήλες + e-invoicing τέλη σε σύνολα · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-credit-columns-1798526027`. ΛΧ 7190, ΠΤ 2431, 5ΠΤΔ 1225/1250, ΤΙΜ 20254. [Checkpoint](CHANGES/2026-12-29-impact-columns-fees.md)

## 28/12/2026 — Entersoft «Paperless» χωρίς μονάδα (036891430) · ASSIGNED Claude · AWAITING LAB

Branch `claude/entersoft-paperless-nounit-1798497081`. ΚΑΤ: 8 τιμολόγια 1.4 05–06/2026. [Checkpoint](CHANGES/2026-12-28-entersoft-paperless-nounit.md)

## 28/12/2026 — Softone απλή φόρμα s1ecos (ΚΩΣΤΑΡΟΓΛΟΥ) · ASSIGNED Claude · AWAITING LAB

Branch `claude/softone-simple-lines-1798484641`. ΚΑΤ: 30 τιμολόγια 082788067. [Checkpoint](CHANGES/2026-12-28-softone-simple-lines.md)

## 28/12/2026 — Entersoft λιανικής (JUMBO Κ 85421) · ASSIGNED Claude · AWAITING LAB

Branch `claude/entersoft-jumbo-1798481262`. Κυλικείο ΚΑΤ (094173365). [Checkpoint](CHANGES/2026-12-28-entersoft-retail-lines.md)
## 28/12/2026 — Αυτόματη επανάγνωση πρόχειρων: τα νεότερα πρώτα · ASSIGNED Claude · AWAITING LAB

Branch `claude/prefill-newest-first-1798481426`. ΚΑΤ: 211 παλιά άδεια πρόχειρα εμπόδιζαν τα πρόσφατα. [Checkpoint](CHANGES/2026-12-28-prefill-newest-first.md)

## 28/12/2026 — Πρόχειρα myDATA χωρίς προμηθευτή ή με κατεβασμένο PDF · ASSIGNED Claude · AWAITING CI

Branch `fix/mydata-owner-drafts-20261228`. Μόνο μετά από αίτημα ιδιοκτήτη· όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-28-mydata-owner-drafts.md)

## 28/12/2026 — Πιστωτικά impact: παραλλαγές φόρμας (GLYKAKI, ΠΡΑΤΤΕΙΝ, ΛΕΥΚΑΔΙΤΗΣ, ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ) · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-credit-variants-1798474223`. 10 πρόχειρα με αποθηκευμένο PDF. [Checkpoint](CHANGES/2026-12-28-impact-credit-variants.md)


## 28/12/2026 — Super Admin: άδειασμα καταλόγου καταστήματος · ASSIGNED Claude · AWAITING CI

Branch `feat/store-catalog-empty-20261228`. Για παράδοση κενού καταστήματος (ΠΑΝΟΡΜΟΥ). Η έκδοση δεν διαγράφει τίποτα μόνη της. [Checkpoint](CHANGES/2026-12-28-store-catalog-empty.md)

## 28/12/2026 — Αναγνώστης Entersoft «Paperless» (ΚΑΡΑΔΗΜΑΣ 1.4) · ASSIGNED Claude · AWAITING LAB

Branch `claude/entersoft-paperless-1798447536`. 0 52115239 ΠΑΝΟΡΜΟΥ (027001254). [Checkpoint](CHANGES/2026-12-28-entersoft-paperless-lines.md)
## 28/12/2026 — Κουμπί «Μοίρασε τον ΕΦΚ» · ASSIGNED Claude · AWAITING CI

Branch `feat/excise-line-allocate-20261228`. Η γραμμή ΕΦΚ μοιράζεται στα είδη από το κατάστημα, σε μία κίνηση. [Checkpoint](CHANGES/2026-12-28-excise-split-button.md)

## 28/12/2026 — Αναγνώστης Epsilon φόρμα 159 (Ε.Ι. ΠΑΠΑΔΟΠΟΥΛΟΣ) · ASSIGNED Claude · AWAITING LAB

Branch `claude/epsilon-tm-lines-1798445652`. 8 πρόχειρα ΠΑΝΟΡΜΟΥ (094031399). [Checkpoint](CHANGES/2026-12-28-epsilon-tm-lines.md)

## 29/12/2026 — Οριστική διαγραφή κρυμμένων κατηγοριών · ASSIGNED Claude · AWAITING LAB

Branch `claude/category-delete-empty`. Daily Bite. [Checkpoint](CHANGES/2026-12-29-category-delete-hidden.md)

## 29/12/2026 — Διάταξη κατηγοριών με σύντομους κωδικούς · ASSIGNED Claude · AWAITING LAB

Branch `feature/category-layout-short-ids`. Daily Bite: 8.432 είδη. [Checkpoint](CHANGES/2026-12-29-category-layout-short-ids.md)

## 29/12/2026 — Μετακίνηση κουμπιού κατηγορίας POS · ASSIGNED Claude · AWAITING LAB

Branch `feat/pos-category-order-20261229`. Αχαρνών 309: ΕΙΣΙΤΗΡΙΑ πρώτα. [Checkpoint](CHANGES/2026-12-29-pos-category-move.md)

## 29/12/2026 — Κουμπιά POS που ακολουθούν την κατηγορία · ASSIGNED Claude · AWAITING LAB

Branch `feature/pos-category-follow`. ΚΑΤ: 20 κουμπιά. [Checkpoint](CHANGES/2026-12-29-pos-category-follow.md)

## 28/12/2026 — Μαζική διάταξη κατηγοριών (Super Admin) · ASSIGNED Claude · AWAITING LAB

Branch `feat/category-layout-20261228`. Δημιουργία κατηγοριών και μετακίνηση καρτών ΚΑΤ και DAILY BITE· το seed εκκίνησης του ΚΑΤ δεν ξαναγράφει κατηγορία. [Checkpoint](CHANGES/2026-12-28-category-layout.md)

## 27/12/2026 — Αναγνώστης impact για τιμολόγια 1.1 (πακέτα/τεμάχια) · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-invoices-1798405776`. ΤΙΜ 1261 και ΤΙΜ 1485 (ΠΑΝΟΡΜΟΥ, 999802052). [Checkpoint](CHANGES/2026-12-27-impact-invoice-lines.md)

## 27/12/2026 — Σχεδιασμός ετικέτας ραφιού ανά κατάστημα · ASSIGNED Claude · AWAITING LAB

Branch `feat/label-designer-20261227`. Super Admin → Ρυθμίσεις ετικέτας. Χωρίς αποθηκευμένο σχέδιο η ετικέτα μένει όπως ήταν. [Checkpoint](CHANGES/2026-12-27-label-designer.md)

## 27/12/2026 — Αναγνώστης Softone (s1ecos) κιβώτια/τεμάχια · ASSIGNED Claude · AWAITING LAB

Branch `claude/softone-carton-1798396613`. ΤΙΜ 7523 PREMIUM BRANDS (Λυκόβρυση, 92,93 €). Το Γ 087887 μένει όπως είναι: οι γραμμές του σβήστηκαν από τον χειριστή. [Checkpoint](CHANGES/2026-12-27-softone-carton-lines.md)

## 28/12/2026 — Ευρετήρια για διορθώσεις κόστους αγοράς · ASSIGNED Claude · AWAITING CI

Branch `fix/cost-correction-index-20261228`. Δύο μερικά ευρετήρια (`StoreOperatorAudit`, `StockMovement`) με CONCURRENTLY μετά την εκκίνηση. Merge μόνο με ναι του ιδιοκτήτη. [Checkpoint](CHANGES/2026-12-28-cost-correction-indexes.md)

## 27/12/2026 — Καταχώρηση τιμολογίου: αργός έλεγχος διπλού έβγαζε εσωτερικό σφάλμα · ASSIGNED Claude · AWAITING CI

Branch `fix/invoice-duplicate-check-speed-20261227`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-27-invoice-duplicate-check-speed.md)

## 28/12/2026 — Λίστα ειδών: πρώτα η σελίδα, μία ανάγνωση ιστορικού · ASSIGNED Claude · AWAITING CI

Branch `fix/product-list-margin-speed-20261228`. `inventory-archive.js`, χωρίς αλλαγή σχήματος. [Checkpoint](CHANGES/2026-12-28-product-list-page-first.md)

## 27/12/2026 — Πιστωτικά impact: δύο ακόμη παραλλαγές φόρμας · ASSIGNED Claude · AWAITING LAB

Branch `claude/impact-credits-1798359434`. ΠΤΠ1 8392 και ΠΤ- 838 (Λυκόβρυση). Το ΠΕΚΠ- 326 είναι πιστωτικό τζίρου (αξίας) και σκόπιμα δεν διαβάζεται. [Checkpoint](CHANGES/2026-12-27-impact-credit-templates.md)

## 27/12/2026 — Γραμμές ZAGKAS (srv2.parochos.gr) από αναλυτικό XML παρόχου · ASSIGNED Claude · AWAITING LAB

Branch `claude/parochos-detail-1798352224`. 18 κενά πρόχειρα (DAILY BITE 4, Λυκόβρυση 3, ΠΑΝΟΡΜΟΥ 11) θα γεμίσουν αυτόματα στον συγχρονισμό myDATA. [Checkpoint](CHANGES/2026-12-27-parochos-detail-lines.md)
## 27/12/2026 — Συνταγές καφέ: αφαίρεση από τις κάρτες των τιμολογίων · ASSIGNED Claude · AWAITING CI

Branch `feat/coffee-material-links`. Όλα τα καταστήματα με καφέ, χωρίς αλλαγή μέχρι να ρυθμιστεί το καθένα. [Checkpoint](CHANGES/2026-12-27-coffee-purchase-cards.md)

## 27/12/2026 — Τελευταίες πωλήσεις: μία ανάγνωση κινήσεων · ASSIGNED Claude · AWAITING CI

Branch `fix/recent-sales-speed-20261227`. `store-pos-sale-display.js` (`/sales/recent`, `/sales/journal`), χωρίς αλλαγή σχήματος. [Checkpoint](CHANGES/2026-12-27-recent-sales-ledger-once.md)

## 27/12/2026 — Ενεργοποίηση είδους: ανοίγει και η κεντρική καρτέλα · ASSIGNED Claude · AWAITING CI

Branch `fix/product-activate-master`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-27-product-activate-central-card.md)

## 27/12/2026 — Αναγνώστης γραμμών invoiceportal.gr (DELI TERRA) κεντρικά · ASSIGNED Claude · AWAITING LAB

Branch `claude/invoiceportal-lines-1798346293`. Περιγραφή από το PDF, ποσότητα/μονάδα/αξίες από το XML. 3 πρόχειρα Λυκόβρυσης (40,23 / 92,89 / 126,22 €). [Checkpoint](CHANGES/2026-12-27-invoiceportal-lines.md)

## 27/12/2026 — Ψεύτικο διπλό σε σταθερές παραγγελίες · ASSIGNED Claude · AWAITING CI

Branch `fix/line-duplicate-distinct-mark-20261227`. [Checkpoint](CHANGES/2026-12-27-line-duplicate-distinct-mark.md)

## 27/12/2026 — Προτάσεις αντιστοίχισης: δικαίωμα Super Admin · ASSIGNED Claude · MERGED #5068

Branch `fix/mapping-suggest-superadmin-20261227`. [Checkpoint](CHANGES/2026-12-27-mapping-suggest-superadmin.md)

## 27/12/2026 — Τεμάχια ανά κιβώτιο: ισχύει η νεότερη διόρθωση · ASSIGNED Claude · AWAITING CI

Branch `fix/newest-pack-rule-20261227`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-27-newest-pack-rule.md)

## 26/12/2026 — Απλήρωτα τιμολόγια προμηθευτή: από ~30 δευτερόλεπτα σε ~1 · ASSIGNED Claude · AWAITING CI

Branch `fix/open-invoices-speed`. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-open-invoices-speed.md)

## 26/12/2026 — Μαζική εφαρμογή αντιστοιχίσεων σε πρόχειρα και προτάσεις από άλλα καταστήματα · ASSIGNED Claude · AWAITING CI

Branch `feat/bulk-saved-mappings-20261226`. Παίδων και κάθε κατάστημα· «Έτοιμα τιμολόγια» με τα νεότερα πρώτα. [Checkpoint](CHANGES/2026-12-26-bulk-saved-mappings.md)

## 27/12/2026 — Ταμείο: «Πληρωμή βάρδιας / ρεπό» · ASSIGNED Claude · AWAITING CI

Branch `feat/payroll-rest-label-20261227`. Κεντρικά. [Checkpoint](CHANGES/2026-12-27-payroll-rest-label.md)

## 26/12/2026 — Τιμολόγια που έκλεισαν με διόρθωση υπολοίπου δεν βγαίνουν απλήρωτα · ASSIGNED Claude · AWAITING CI

Branch `fix/adjustment-settled-invoices`. Η διόρθωση υπολοίπου προμηθευτή δηλώνει ποια τιμολόγια κλείνει· δεν ξαναπληρώνονται. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-adjustment-settled-invoices.md)

## 26/12/2026 — Ανάλυση αποθέματος: τιμή ανά τεμάχιο, όχι ανά πακέτο · ASSIGNED Claude · DEPLOYED 22:29

Branch `fix/stock-analysis-unit-cost-20261226`. Κοινός κανόνας κόστους με την Αποθήκη, για όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-26-stock-analysis-unit-cost.md)

Συνέχεια, AWAITING CI: Καταστροφές και απόθεμα ημερομηνίας, branch `fix/waste-snapshot-unit-cost-20261226`. [Checkpoint](CHANGES/2026-12-26-waste-snapshot-unit-cost.md)

## 27/12/2026 — Μισθοδοσία: ημερομηνίες εργασίας και αμοιβής · ASSIGNED Claude · AWAITING CI

Branch `feat/payroll-prorata-20261227`. Κεντρικά. [Checkpoint](CHANGES/2026-12-27-payroll-dates.md)

## 26/12/2026 — Αυτόματη ΠΑΡΟΧΗ σε όλες τις κάρτες (κανόνας κατηγορίας) · ASSIGNED Claude · AWAITING CI

Ο μηχανισμός #5055 DEPLOYED. Ενεργοποίηση σε Διαδόχου, Δράκου, Ψυχικό: `fix/enable-card-fee-20261226`. Κάθε είδος μιας κατηγορίας φέρνει μόνο του στο ταμείο ένα συνοδευτικό είδος, ανά κατάστημα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-category-companion.md)

## 26/12/2026 — Email καταστήματος: εισερχόμενα διεύθυνσης καταστήματος + αντίγραφο αναφορών · ASSIGNED Claude · AWAITING CI

Branch `feat/store-email-alias-inbox-20261226`. Ο ιδιοκτήτης/υπεύθυνος βλέπει στο σύστημα τα email της διεύθυνσης του καταστήματος· κάθε αναφορά πηγαίνει και εκεί. [Checkpoint](CHANGES/2026-12-26-store-email-inbox-and-copies.md)

## 26/12/2026 — Διεύθυνση email καταστήματος: ψευδώνυμα Papaki (diadoxou@myworkstation.gr κ.λπ.) · ASSIGNED Claude · AWAITING CI

Branch `fix/store-alias-off-20261226`. Το «+» δεν παραδίδεται· δημιουργήθηκαν 10 ψευδώνυμα στο Papaki → support@. Διακόπτης `STORE_EMAIL_ALIASES_ENABLED=false`. [Checkpoint](CHANGES/2026-12-26-store-email-aliases.md)

## 26/12/2026 — Διεύθυνση email καταστήματος: support+<κατάστημα>@myworkstation.gr · ASSIGNED Claude · AWAITING CI

Branch `feat/store-plus-address-20261226`. Αντί για προωθήσεις, διευθύνσεις με «+» στο κεντρικό γραμματοκιβώτιο, ενεργές χωρίς ρύθμιση. [Checkpoint](CHANGES/2026-12-26-store-email-aliases.md)

## 26/12/2026 — Κλείδωμα εισόδου email και 2FA μετά από πολλά λάθη · ASSIGNED Claude · AWAITING CI

Branch `fix/login-attempt-lock-20261226`. 15 λεπτά κλείδωμα, χωρίς αλλαγή σχήματος. [Checkpoint](CHANGES/2026-12-26-login-attempt-lock.md)

## 26/12/2026 — Ενημέρωση βιβλιοθηκών email, εικόνας και PDF · ASSIGNED Claude · AWAITING CI

Branch `fix/library-updates-20261226`. nodemailer, sharp, pdfjs-dist. Το xlsx και το zod μένουν ανοιχτά. [Checkpoint](CHANGES/2026-12-26-library-updates.md)

## 26/12/2026 — Διεύθυνση email ανά κατάστημα (ψευδώνυμο) · ASSIGNED Claude · AWAITING CI

Branch `feat/store-mailboxes-20261226`. diadoxou@…, kat@… κ.λπ. ως Reply-To στα αιτήματα καρτέλας· ανενεργό μέχρι τις προωθήσεις στη φιλοξενία. [Checkpoint](CHANGES/2026-12-26-store-email-aliases.md)

## 26/12/2026 — Κανόνας προμηθευτή «πάντα έξοδο, όχι εμπόρευμα» κεντρικά · ASSIGNED Claude · AWAITING LAB

Branch `claude/supplier-expense-rule-1798282627`. Νέα πρόχειρα myDATA προμηθευτή με κανόνα (π.χ. ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ: κάρτες) γίνονται αυτόματα εγκεκριμένο έξοδο χωρίς είδη/απόθεμα και αρχειοθετούνται. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-supplier-expense-rule.md)

## 26/12/2026 — Ένα barcode ανά εγγραφή (κεντρικά) · παλιές πωλήσεις Δράκου · ASSIGNED Claude · AWAITING CI

Βήμα 1 #5038 DEPLOYED (152 από 156 παλιές γραμμές Δράκου συνδέθηκαν). Βήμα 2 #5040 DEPLOYED. Βήμα 3 #5045 DEPLOYED. Βήμα 4 #5050 DEPLOYED: υπόλοιπα κοινά barcode και κάρτα Veev One X Strawberry. [Checkpoint](CHANGES/2026-12-26-one-barcode-per-row.md)

## 26/12/2026 — rapidsign και αυτόματη «Συμπλήρωση»: PASS στην παραγωγή · Claude

Τα 3 πρόχειρα του ΚΕΝΤΡΟΥ ΚΙΝΗΤΗΣ στη Λυκόβρυση γέμισαν αυτόματα μετά το deploy (#5021, #5024) και συμφωνούν με το PDF του παρόχου γραμμή-γραμμή (κωδικός, ποσότητα) και με το myDATA στο σύνολο. Έλεγχος πρωτοτύπου από τον βοηθό κατ' εντολή ιδιοκτήτη. Manual: `docs/manual/invoices/PASS.md`, απλό PDF `MyWorkStation_Odigies_rapidsign_Grammes_2026-12-26.pdf`. Checkpoint: [`CHANGES/2026-12-25-rapidsign-lines.md`](CHANGES/2026-12-25-rapidsign-lines.md).

## 26/12/2026 — Απλό PDF: έλεγχος προμηθευτών και καρτέλα πελάτη · ASSIGNED Claude · AWAITING CI

Branch `docs/supplier-statements-guide-20261226`. PDF μίας σελίδας για #5027/#5033. [Checkpoint](CHANGES/2026-12-26-supplier-statements-guide.md)

## 26/12/2026 — Δράκου: ιστορικό συσκευασίας επανασυνδεδεμένων τιμολογίων · ASSIGNED Claude · AWAITING CI

Branch `fix/drakou-relink-pack-history-20261226`. [Checkpoint](CHANGES/2026-12-26-drakou-relink-pack-history.md)
## 26/12/2026 — Καρτέλα πελάτη: ανάγνωση απαντήσεων (IMAP) και σύγκριση · ASSIGNED Claude · AWAITING CI

Branch `feat/supplier-statement-replies-20261226`. Απαντήσεις προμηθευτών με κωδικό στο θέμα → ανάγνωση Excel/PDF → σύγκριση με τιμολόγια, πληρωμές, υπόλοιπο → email στον ιδιοκτήτη. Μόνο ανάγνωση. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-supplier-statement-replies.md)

## 26/12/2026 — Μισθοδοσία: έλεγχος μήνα · ASSIGNED Claude · AWAITING CI

Branch `feat/payroll-clear-view-20261226`. Κεντρικά. [Checkpoint](CHANGES/2026-12-26-payroll-month-check.md)

## 26/12/2026 — Ρυθμίσεις RBS: τμήματα ταμειακής ανά κατάστημα · `feat/rbs-store-departments` · ΠΡΟΧΕΙΡΟ

Ο Super Admin περνά και επιβεβαιώνει τα τμήματα από την οθόνη. Τα έξι καταστήματα με ελεγμένο προφίλ δεν αλλάζουν. AWAITING CI. [Checkpoint](CHANGES/2026-12-26-rbs-store-departments.md)


## 26/12/2026 — Έλεγχοι αγορών: σωστά σύνολα, πιστωτικά που λείπουν, διπλά, λάθος κάρτα, προσφορές · ASSIGNED Claude · AWAITING CI

Branch `fix/purchase-checks-20261226`. Πέντε διορθώσεις μαζί, κεντρικά για όλα τα καταστήματα, χωρίς αλλαγή σχήματος ή δεδομένων. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-purchase-checks-central.md)

## 26/12/2026 — Ακυρωμένη αγορά: ξαναπερνά από το myDATA · ASSIGNED Claude · AWAITING CI

Branch `fix/cancelled-purchase-reentry-20261226`. Οι ακυρωμένες αγορές δεν μετρούν ως «ήδη περασμένες». LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-cancelled-purchase-reentry.md)

## 26/12/2026 — Οριστική αγορά χωρίς προμηθευτή: συμπλήρωση από το myDATA · ASSIGNED Claude · AWAITING CI

Branch `fix/missing-supplier-correction-20261226`. Και μετά από επαναφορά ή σε πιστωτικό, μόνο όταν λείπει ο προμηθευτής. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-missing-supplier-correction.md)

## 25/12/2026 — Αυτόματη «Συμπλήρωση» για πρόχειρα με PDF μετά από νέο αναγνώστη · PASS 26/12 (βλ. κορυφή)

Με απαίτηση του ιδιοκτήτη, οι γραμμές δεν συμπληρώνονται πια με το χέρι. Κάθε αυτόματη λήψη myDATA (ανά 15′) ξαναδοκιμάζει μία φορά, ανά έκδοση αναγνωστών, τα κενά πρόχειρα με αποθηκευμένο PDF. Checkpoint: [`CHANGES/2026-12-25-auto-pdf-prefill-retry.md`](CHANGES/2026-12-25-auto-pdf-prefill-retry.md).

## 25/12/2026 — Αναγνώστης γραμμών rapidsign.gr (ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ ΤΗΛΕΦΩΝΙΑΣ) κεντρικά · PASS 26/12 (βλ. κορυφή)

Τα 3 τιμολόγια 1.1 της Λυκόβρυσης (3.763,91 / 4.401,27 / 4.103,13 €) διαβάζονται. Κωδικός, περιγραφή και ποσότητα έρχονται από το PDF, ενώ αξίες και ΦΠΑ από το XML. Checkpoint: [`CHANGES/2026-12-25-rapidsign-lines.md`](CHANGES/2026-12-25-rapidsign-lines.md).
## 26/12/2026 — Έλεγχος προμηθευτών και μηνιαία καρτέλα πελάτη (βήμα 1: σύγκριση MWS/myDATA) · ASSIGNED Claude · AWAITING CI

Branch `feat/supplier-statements-20261226`. Ανά μήνα και προμηθευτή: τι λείπει από MWS/myDATA, διαφορές ποσού, πληρωμές, υπόλοιπο. Μόνο ανάγνωση. Ακολουθούν αιτήματα καρτέλας και ανάγνωση απαντήσεων. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-supplier-reconciliation.md)

## 26/12/2026 — Φύλακας κέρδους: χωρίς «ύποπτα» από παλιά δώρα · ASSIGNED Claude · AWAITING CI

Branch `fix/profit-guard-ignore-gift-lines-20261226`. Γεγονότα αύξησης κόστους με προηγούμενο κόστος < 0,02 € (παλιά δώρα) δεν μετρούν. Κεντρικά. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-profit-guard-ignore-gift-previous-cost.md)

## 26/12/2026 — Απλό PDF: αυτοματισμοί «Σύνδεση με Claude» · ASSIGNED Claude · AWAITING CI

Branch `docs/claude-automations-store-guide-20261226`. Υποχρεωτικό PDF μίας σελίδας μετά την ενεργοποίηση στη Διαδόχου. [Checkpoint](CHANGES/2026-12-26-claude-automations-store-guide.md)

## 26/12/2026 — Δράκου: επανασύνδεση τιμολογίων μετά την αντικατάσταση καταλόγου · ASSIGNED Claude · AWAITING CI

Branch `fix/drakou-catalog-replace-purchase-relink-20261226`. [Checkpoint](CHANGES/2026-12-26-drakou-catalog-replace-purchase-relink.md)

## 26/12/2026 — Ταμείο: τύπος πληρωμής μισθοδοσίας και έλεγχος υπερωρίας · ASSIGNED Claude · AWAITING CI

Branch `feat/pos-payroll-overtime-check-20261226`. Κεντρικά. [Checkpoint](CHANGES/2026-12-26-pos-payroll-overtime-check.md)

## 25/12/2026 — Ασφάλεια ταμείου: χωρίς ψευδείς ειδοποιήσεις από διπλό barcode · ASSIGNED Claude · AWAITING CI

Branch `fix/cash-guard-ignore-double-scan-20261225`. Διόρθωση του ίδιου είδους μέσα σε 10″ από το χτύπημα δεν μετρά στις «πολλές αφαιρέσεις». Κεντρικά. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-cash-guard-ignore-double-scan.md)

## 25/12/2026 — Συσκευασία σε τιμολόγια χωρίς κίνηση αποθήκης · ASSIGNED Claude · AWAITING CI

Branch `fix/pack-repair-excluded-stock-20261225`. Η διόρθωση συσκευασίας δέχεται και τιμολόγια που τιμολογήθηκαν χωρίς αποθήκη (μόνο γραμμή, ποτέ απόθεμα), για όλα τα καταστήματα. Μία φορά: 17 γραμμές ΜΑΝΤΖΙΛΑΣ στη Διαδόχου. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-pack-repair-excluded-stock.md)

## 25/12/2026 — «Εικόνα Επιχειρήσεις»: εκτίμηση κέρδους και με επιστροφές χωρίς αρχική πώληση · ASSIGNED Claude · AWAITING CI

Branch `fix/owner-picture-orphan-return-estimate-20261225`. Μία επιστροφή χωρίς αρχική πώληση δεν κρύβει πλέον την εκτίμηση όλου του μήνα. Κεντρικά, για όλα τα καταστήματα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-owner-picture-orphan-return-estimate.md)

## 26/12/2026 — Προειδοποίηση ΦΠΑ καρτέλας διαφορετικού από το τιμολόγιο · ASSIGNED Claude · AWAITING CI

Branch `feat/invoice-card-vat-warning-20261226`. Στο τιμολόγιο, στην οριστικοποίηση και στα «Έτοιμα τιμολόγια», μαζί με καπνικά 0%. Κεντρικά. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-invoice-card-vat-warning.md)

## 25/12/2026 — Φθηνότερος προμηθευτής: χωρίς καπνικά (ΦΠΑ 0) · ASSIGNED Claude · AWAITING CI

Branch `fix/cheaper-supplier-skip-vat-zero-20261225`. Είδη με ΦΠΑ 0 (τσιγάρα, κάρτες, εισιτήρια) δεν εμφανίζονται ως ευκαιρία φθηνότερης αγοράς. Κεντρικά. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-cheaper-supplier-skip-vat-zero.md)

## 25/12/2026 — «Έτοιμα τιμολόγια»: έλεγχος διπλού και αλλαγής κάρτας πριν φανούν έτοιμα · ASSIGNED Claude · AWAITING CI

Branch `fix/invoice-readiness-duplicate-mapping-20261225`. Ό,τι φαίνεται έτοιμο περνά από τους ίδιους ελέγχους με την οριστικοποίηση (πιθανό διπλό, κωδικός που άλλαξε κάρτα), μόνο ανάγνωση. Κεντρικά. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-invoice-readiness-finalize-checks.md)

## 26/12/2026 — Υπερωρίες Αναστασίου Διαδόχου · ASSIGNED Claude · AWAITING CI

Branch `data/anastasiou-overtime-20261226`. [Checkpoint](CHANGES/2026-12-26-anastasiou-overtime.md)

## 25/12/2026 — «Εικόνα Επιχειρήσεις»: παραστατικά εξόδων στα έξοδα · ASSIGNED Claude · AWAITING CI

Branch `fix/owner-picture-expense-documents-20261225`. Τα παραστατικά εξόδων φεύγουν από τις Αγορές και μετρούν μία φορά στα Έξοδα. Μήνυμα ότι το καθαρό κέρδος αφαιρεί μόνο καταχωρισμένα έξοδα. Κεντρικά, για όλα τα καταστήματα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-owner-picture-expense-documents.md)

## 25/12/2026 — FTEXT: η ζεύξη δεν λήγει όσο δουλεύει το ταμείο · ASSIGNED Claude · AWAITING CI

Branch `fix/ftext-pairing-no-monthly-stop-20261225`. Το Ριζαρείου σταμάτησε στις 25/12 12:40, ακριβώς 30 ημέρες μετά τη ζεύξη. Τώρα λήγει μόνο μετά από 30 ημέρες χωρίς επικοινωνία. Κεντρικά, μόνο στον server. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-ftext-pairing-idle-limit.md)

## 25/12/2026 — Claude MCP: μετονομασία κουμπιού POS στη θέση του · ASSIGNED Claude · AWAITING CI

Branch `feat/mcp-pos-button-rename-20261225`. `replaceLabel` στο `mws_prepare_pos_category_buttons` (π.χ. ΚΑΡΤΕΣ → ΕΙΣΙΤΗΡΙΑ στην Αχαρνών). LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-mcp-pos-button-rename.md)
## 25/12/2026 — Απενεργοποίηση εργαζομένου και είσοδος ταμείου · ASSIGNED Claude · AWAITING CI

Branch `fix/deactivate-closes-till-login-20261225`. Κεντρικά. [Checkpoint](CHANGES/2026-12-25-deactivate-closes-till-login.md)

## 25/12/2026 — Αρχειοθέτηση πληρωμένων πρόχειρων πριν από την απογραφή · ASSIGNED Claude · AWAITING CI

Branch `feat/archive-paid-drafts-20261225`. Με ρητό `archivePaid`, μόνο Ιδιοκτήτης/Super Admin και μόνο πριν από οριστική απογραφή· η πληρωμή δεν αλλάζει. Κεντρικά, για όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-25-archive-paid-drafts.md) Εγκαταστάθηκε 25/12 10:23 (#4984). Συμπλήρωμα `fix/archive-paid-flag-text-20261225` (#4988): η επιλογή δεκτή και από παλιότερες συνομιλίες Claude · AWAITING CI.

## 25/12/2026 — Απενεργοποίηση Παπαδήμου Διαδόχου · ASSIGNED Claude · AWAITING CI

Branch `data/papadimos-deactivate-20261225`. [Checkpoint](CHANGES/2026-12-25-papadimos-deactivate.md)

## 25/12/2026 — Netlink: εκκρεμείς κάρτες πρώτες στη λίστα · `claude/netlink-pending-first-20261225` · NOT TESTED σε ταμείο
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-25-netlink-pending-first.md

## 24/12/2026 — Κιλά από PDF παρόχου για είδος σε τεμάχια (1 προς 1) · AWAITING LAB

Γραμμή «ΚΙΛ» από το PDF του παρόχου, με επιβεβαιωμένη αντιστοίχιση 1 προς 1 σε είδος τεμαχίων και ακέραια ποσότητα, γίνεται κανονική γραμμή τεμαχίων, όπως ήδη ισχύει για το XML. Αφορά τα ΜΑΝΕΤΑΣ 3318/3326 της Λυκόβρυσης. Τα 6 της Λυκόβρυσης και τα 7 του ΚΑΤ συμπληρώθηκαν με σύνολα ίσα με το myDATA. Checkpoint: [`CHANGES/2026-12-24-pdf-kg-one-to-one.md`](CHANGES/2026-12-24-pdf-kg-one-to-one.md).

## 24/12/2026 — Εισιτήρια ΟΑΣΑ: μηχάνημα έναντι POS στον έλεγχο ταμείων · ASSIGNED Claude · AWAITING CI

Branch `feat/paper-sheet-tickets-vs-pos-20261224`. Ο αναγνώστης χαρτιών διαβάζει αποδείξεις ΟΑΣΑ (ημερήσιο κλείσιμο, λήξη εργασίας, είδη)· νέο `GET /api/ticket-ledger/stores/:id/fare-sales`· `mws_cash_reconciliation` με `tickets` και ευρήματα διαφοράς. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-24-ticket-machine-vs-pos.md)

## 25/12/2026 — Αμοιβή Παπαδήμου Διαδόχου · ASSIGNED Claude · AWAITING CI

Branch `data/papadimos-daily-rate-20261225`. [Checkpoint](CHANGES/2026-12-25-papadimos-daily-rate.md)

## 24/12/2026 — Πιστωτικό σε κλειστή βάρδια · ASSIGNED Claude · AWAITING CI

Branch `feat/credit-offset-closed-shift-20261224`. Συμψηφισμός πιστωτικού στην κλειστή βάρδια της αρχικής πληρωμής, μόνο από ιδιοκτήτη. Κεντρικά, για όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-24-credit-closed-shift.md)

## 25/12/2026 — Νέα είδη χωρίς τμήμα ταμειακής · ASSIGNED Claude · AWAITING CI

Branch `fix/card-vat-department-20261225`. Αυτόματο τμήμα ταμειακής όπου είναι βέβαιο, υποχρεωτική επιλογή στο νέο είδος από τιμολόγιο όπου δεν είναι. Κεντρικά, για όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-25-card-vat-department.md)

## 25/12/2026 — Μικρές διορθώσεις από παλιά PR και κωδικός Super Admin · ASSIGNED Claude · AWAITING CI

Branch `fix/small-fixes-20261225`. Αντικαθιστά τα #4724, #4738, #4957, #4569, #4732. Κεντρικά, για όλα τα καταστήματα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-small-fixes-from-old-prs.md)

## 25/12/2026 — Παρασκευές, βήμα 1: η εκκίνηση δέχεται και τη διορθωμένη λειτουργία · ASSIGNED Claude · AWAITING CI

Branch `fix/preparation-guard-step1-20261225`. Καμία αλλαγή στη βάση. Προηγείται του βήματος 2. [Checkpoint](CHANGES/2026-12-25-preparation-guard-step1.md)

## 25/12/2026 — Παρασκευές, βήμα 2: σωστές κινήσεις για επαναλαμβανόμενο υλικό · ASSIGNED Claude · AWAITING CI

Branch `fix/preparation-stock-step2-20261225`. Αντικαθιστά το #4976. Ανεβαίνει μόνο αφού είναι ζωντανό το βήμα 1. [Checkpoint](CHANGES/2026-12-25-preparation-stock-step2.md)

## 25/12/2026 — Νυχτερινό backup: όρια αναμονής και σωστή αναφορά · ASSIGNED Claude · AWAITING CI

Branch `fix/backup-hardening-20261225`. Αντικαθιστά το #4722. Χωρίς αλλαγή σε σχήμα, πρόγραμμα ή ρυθμίσεις. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-backup-hardening.md)

## 25/12/2026 — Υπόλοιπο AI στην οθόνη του POS · ASSIGNED Claude · AWAITING CI

Branch `feat/pos-ai-balance-20261225`. Ποσό σε όλους τους χειριστές, ανάλυση με δικαίωμα. Κεντρικά, για όλα τα καταστήματα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-pos-ai-balance.md)

## 25/12/2026 — Κεντρικές προσφορές Excel: παράλειψη ίδιων, έλεγχος κελιών · ASSIGNED Claude · AWAITING CI

Branch `fix/central-excel-offers-20261225`. Μεταφορά του #4674. Κεντρικά, για όλα τα καταστήματα. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-25-central-excel-offers.md)

## 25/12/2026 — Email καταστήματος · ASSIGNED Claude · AWAITING CI

Branch `feat/store-email-20261225`. Αντικαθιστά το #4606. Κεντρικά, για όλα τα καταστήματα. Πραγματικό Gmail NOT TESTED. [Checkpoint](CHANGES/2026-12-25-store-email.md)

## 26/12/2026 — Chat: φωτογραφία από κινητό με QR (αντικαθιστά #4734)

Κατάσταση: OPEN, αναμονή έγκρισης ιδιοκτήτη για merge. Το κινητό στέλνει φωτογραφία χωρίς σύνδεση και το μήνυμα φεύγει μόνο από την οθόνη του Chat. Λεπτομέρειες: `CHECKPOINTS/CHANGES/chat-phone-photo-qr.md`.

## 26/12/2026 — Επιστροφές εκτός ταμειακής

Κατάσταση: OPEN, αναμονή έγκρισης ιδιοκτήτη για merge. Ανοιχτές επιστροφές, αναμενόμενη διαφορά Ζ και «Τακτοποιήθηκε» στο BackOffice. Λεπτομέρειες: `CHECKPOINTS/CHANGES/register-returns-outside-fiscal.md`.

## 26/12/2026 — myDATA: ένδειξη και προειδοποίηση όταν σταματά η λήψη

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-26-mydata-sync-health.md`.

## 26/12/2026 — Κλείδωμα εκδόσεων εξωτερικών πακέτων

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-26-lock-dependencies.md`.

## 27/12/2026 — Κλείσιμο βάρδιας την ώρα που ανεβαίνει νέα έκδοση

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-startup-hot-table-locks.md`.

## 27/12/2026 — Καρτέλες προμηθευτών από email: απομονωμένη ανάγνωση Excel

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-statement-spreadsheet-isolation.md`.

## 27/12/2026 — Αναβάθμιση του πακέτου Excel (SheetJS 0.20.3)

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-xlsx-0203.md`.

## 27/12/2026 — Αναβάθμιση σε Node 24

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-node24.md`.

## 27/12/2026 — Ταμείο: προειδοποίηση αρνητικού margin σε φορτωμένη βάση

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-margin-notice-busy-database.md`.

## 27/12/2026 — render.yaml: πραγματικά πακέτα και Node 24

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-render-yaml-real-plans.md`.


## 28/12/2026 — Υπόλοιπο AI στο POS: σύνδεση της ανάγνωσης

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-pos-ai-balance-connected.md`.

## 28/12/2026 — Τελευταίες πωλήσεις: μόνο οι πρόσφατες κινήσεις

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-recent-sales-bounded-ledger.md`.

## 28/12/2026 — Ελαφρύτερες περιοδικές αναγνώσεις (myDATA, αρνητικό margin)

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-lighter-periodic-reads.md`.

## 28/12/2026 — Αναφορά ταμείου: μία ανάγνωση κινήσεων

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-cash-report-single-read.md`.

## 28/12/2026 — Συνδέσεις προμηθευτών: η εκκίνηση προσθέτει μόνο ό,τι λείπει

Σε PR, περιμένει έγκριση. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-supplier-links-startup.md`.

## 28/12/2026 — Εκκίνηση: αφαιρέθηκαν οι ολοκληρωμένες διορθώσεις μίας χρήσης

Σε PR, περιμένει έγκριση. Σταματά και η αυτόματη αφαίρεση αποθέματος ΚΑΤ από παλιές online παραγγελίες. Εκκρεμεί απόφαση για τη διόρθωση των 20 κινήσεων της 27/12. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-startup-one-off-corrections.md`.

## 28/12/2026 — ΚΑΤ: οι συνταγές του καταστήματος μένουν μετά από επανεκκίνηση

Σε PR, περιμένει έγκριση. Επαναφέρει 44 συνταγές και το απόθεμα έξι ειδών. Μετά την εφαρμογή αφαιρείται το `restore-kat-recipes-stock-20261228.js`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-kat-recipes-restart.md`.

## 29/12/2026 — ΚΑΤ: η εκκίνηση δεν ξαναγράφει όσα άλλαξε το κατάστημα

Σε PR, περιμένει έγκριση. Εκκρεμεί απόφαση για 9 δοκιμαστικούς εργαζόμενους. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-kat-startup-store-choices.md`.

## 29/12/2026 — ΚΑΤ: κλείσιμο 9 δοκιμαστικών καρτελών προσωπικού

Σε PR, περιμένει έγκριση. Μετά την εφαρμογή αφαιρείται το `close-kat-example-staff-20261229.js`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-kat-example-staff.md`.


## 31/12/2026 — Σταθερότητα: βαριές αναφορές μία μία

Σε PR #5182, περιμένει έγκριση. Μετά το ανέβασμα: έλεγχος μνήμης. Τα ευρετήρια τιμολογίων πέρασαν με το #5181. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-heavy-reports-memory.md`.

## 31/12/2026 — Αντίγραφα ασφαλείας: αυτόματη διαγραφή των παλιών

Σε PR, περιμένει ρητή έγκριση διαγραφής. Μετά: έλεγχος της γραμμής BACKUP_RETENTION και του backup της επόμενης νύχτας. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-backup-retention.md`.

## 01/01/2027 — Ζωντανές κάμερες ζώνης στη δεύτερη οθόνη · ASSIGNED Claude · AWAITING CI

Branch `feat/zone-live-second-screen-20270101`. Αντικαθιστά το #5177. Έως 9 κάμερες μαζί, από το PC του καταστήματος. LAB NOT TESTED. [Checkpoint](CHANGES/2027-01-01-live-camera-second-screen.md)

## 24/12/2026 — POS: άσκοπες κλήσεις και σφάλματα που δεν φαίνονταν · ASSIGNED Claude · AWAITING CI

Branch `fix/pos-needless-calls-20261224`. Τραπέζια χωρίς 403, ελαφρύτερος έλεγχος αρνητικού περιθωρίου, καταμέτρηση απορρίψεων ανά λεπτό. Κεντρικά, για όλα τα καταστήματα. Καλύπτει το #4677. [Checkpoint](CHANGES/2026-12-24-pos-needless-calls.md)

## 24/12/2026 — POS: ειδοποιήσεις Price Checker σε κατάστημα χωρίς πρόσβαση · ASSIGNED Claude · AWAITING CI

Branch `fix/price-checker-alerts-403-20261224`. Μετά από άρνηση το POS ξαναρωτά σε 30 λεπτά αντί για 1. Κεντρικά, για όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-24-price-checker-alerts-retry.md)

## 24/12/2026 — POS: πληρωμή προμηθευτή σε μία οθόνη · ASSIGNED Claude · AWAITING CI

Branch `feat/pos-one-screen-supplier-payment-20261224`. Τιμολόγιο − κενά − πιστωτικό = μετρητά στον πωλητή. Περιέχει και το #4971. [Checkpoint](CHANGES/2026-12-24-one-screen-supplier-payment.md)

## 24/12/2026 — Συμψηφισμός πιστωτικού με αφαίρεση κενών · ASSIGNED Claude · AWAITING CI

Branch `fix/credit-offset-with-empties-20261224`. USER FAIL Ριζαρείου, COSMOS: η αφαίρεση κενών απέκλειε τον συμψηφισμό. [Checkpoint](CHANGES/2026-12-24-credit-offset-empties.md)

## 24/12/2026 — Κατάθεση τράπεζας: επιβεβαίωση μόνο με αναγνωσμένο ποσό · ASSIGNED Claude · AWAITING CI

Branch `fix/bank-deposit-proof-20261224`. Νέα κατάθεση με φωτογραφία πάει για έλεγχο, δεν επιβεβαιώνεται μόνη της. Κεντρικά, για όλα τα καταστήματα. Αντικαθιστά τα #4439 και #4462. [Checkpoint](CHANGES/2026-12-24-bank-deposit-proof.md)

## 24/12/2026 — Claude MCP: κουμπί κατηγορίας POS με υποκατηγορίες · ASSIGNED Claude · AWAITING CI

Branch `feat/mcp-pos-category-buttons-20261224`. Νέο εργαλείο `mws_prepare_pos_category_buttons` (προεπισκόπηση + `mws_confirm`) για κουμπί κατηγορίας με έως 12 υποκατηγορίες, π.χ. ΕΙΣΙΤΗΡΙΑ → ΟΛΟΚΛΗΡΑ / ΜΕΙΩΜΕΝΑ. Προαιρετικό `expectedVersion` στο PUT διάταξης. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-24-mcp-pos-category-buttons.md)
## 24/12/2026 — Τιμολόγια: κιλά σε είδη τεμαχίων και προμηθευτής σε επαναφορά · ASSIGNED Claude · AWAITING CI

Branch `fix/kilo-lines-and-reopened-supplier`. USER FAIL Λυκόβρυση, ΤΔΑ 18310 και ΔΕΑΤ 6861. Κεντρική διόρθωση. [Checkpoint](CHANGES/2026-12-24-kilo-lines-piece-items.md)

## 24/12/2026 — Βιβλίο εισιτηρίων: όλα τα εισιτήρια του τιμοκαταλόγου · ASSIGNED Claude · AWAITING CI

Branch `feat/ticket-ledger-all-fares-20261224`. Το ισοζύγιο εισιτηρίων αναγνωρίζει πλέον μειωμένα, 10+1, αεροδρόμιο, τουριστικό και κάρτες 30/90/180/365 ημερών της ίδιας υποκατηγορίας. Κεντρικά, για όλα τα καταστήματα. Αφορμή: Αχαρνών 309. [Checkpoint](CHANGES/2026-12-24-ticket-ledger-all-fares.md)

## 24/12/2026 — Τιμολόγια: τιμή τυπωμένη ήδη μετά την έκπτωση · ASSIGNED Claude · AWAITING CI

Branch `fix/invoice-net-price-discount-20261224`. USER FAIL Ριζαρείου, ΤΔΑ1555: η έκπτωση 20% αφαιρούνταν δεύτερη φορά. Κεντρική διόρθωση σε POS και BackOffice. [Checkpoint](CHANGES/2026-12-24-invoice-net-price-discount.md)

## 24/12/2026 — RBS ΨΥΧΙΚΟ: αντιστοίχιση τμημάτων και ΦΠΑ · `fix/rbs-psychiko-vat-profile` · ΠΡΟΧΕΙΡΟ

Η πρώτη δοκιμή απόδειξης σταμάτησε πριν την ταμειακή, γιατί έλειπε το προφίλ τμημάτων του καταστήματος. Αλλαγή μόνο για το ΨΥΧΙΚΟ. AWAITING CI. [Checkpoint](CHANGES/2026-12-24-rbs-psychiko-vat-profile.md)

## 24/12/2026 — Συγχώνευση διπλών ειδών από POS και σύγκρουση barcode · `fix/central-product-merge-20261224` · AWAITING CI

USER FAIL Διαδόχου: σφάλμα 500 λόγω αργού ελέγχου αποδείξεων, και καμία συγχώνευση από POS με διαφορετικό όνομα. [Checkpoint](CHANGES/2026-12-24-central-product-merge.md)

## 24/12/2026 — Κάμερες: αποθήκευση με κενό «Stream» · `feat/camera-zone-beep` · ΠΡΟΧΕΙΡΟ

Οι υπάρχουσες κάμερες χωρίς «Stream» εμπόδιζαν κάθε νέα αποθήκευση. Διόρθωση για όλα τα καταστήματα. AWAITING CI. [Checkpoint](CHANGES/2026-12-24-video-camera-save-null.md)

## 24/12/2026 — Σύνδεση καταγραφικού Hikvision με το Audit · `feat/hikvision-video-connector` · ΠΡΟΧΕΙΡΟ

Εικόνα και βίντεο συμβάντων POS από Hikvision, χωρίς ήχο, με εύκολη εγκατάσταση. Πιλοτικό ΨΥΧΙΚΟ, AWAITING LAB. [Checkpoint](CHANGES/2026-12-24-hikvision-video-connector.md)

Δοκιμή ΨΥΧΙΚΟ 24/12 08:17: σύνδεση και εικόνα PASS, βίντεο FAIL γιατί το καταγραφικό στέλνει όλο το αρχείο. Διόρθωση στο `fix/hikvision-clip-methods`. [Checkpoint](CHANGES/2026-12-24-hikvision-clip-methods.md)

## 24/12/2026 — Ήχος στο μήνυμα ζώνης κάμερας · `feat/camera-zone-beep` · ΠΡΟΧΕΙΡΟ

Ένα «μπιπ» με κάθε νέο μήνυμα ζώνης στο POS, με την υπάρχουσα σίγαση. AWAITING CI. [Checkpoint](CHANGES/2026-12-24-camera-zone-beep.md)

## 24/12/2026 — Βίντεο εξωτερικών καμερών από το POS · `feat/pos-camera-clips` · ΠΡΟΧΕΙΡΟ

Κουμπί «Κάμερες» για τους χειριστές, μόνο με κάμερες «Μήνυμα στο ταμείο». AWAITING CI. [Checkpoint](CHANGES/2026-12-24-pos-camera-clips.md)

## 24/12/2026 — Ζώνες κάμερας Hikvision με μήνυμα στο POS · `feat/hikvision-zones` · ΠΡΟΧΕΙΡΟ

Παρουσία σε ζώνη από το ίδιο το καταγραφικό, μήνυμα στο POS και εγγραφή στο Audit. Πιλοτικό ΨΥΧΙΚΟ, κάμερα 10. AWAITING LAB. [Checkpoint](CHANGES/2026-12-24-hikvision-camera-zones.md)

- 2026-12-21 · Χειρόγραφα: άθροισμα φύλαξη+κέρματα+συρτάρι όταν το «Άφησα» διαβάστηκε λάθος (Αχαρνών 20/12) · `CHECKPOINTS/CHANGES/2026-12-21-cash-paper-matching.md`
- 2026-12-21 · Χειρόγραφα: αντιστοίχιση με Βρήκα+έξοδα/POS, ίδιο χαρτί δύο φορές, LIVE PASS 20/12 · `CHECKPOINTS/CHANGES/2026-12-21-cash-paper-matching.md`
- 2026-12-21 · Μοντέλα OpenAI gpt-5/gpt-5-mini (404 model_not_found) → gpt-5.6-sol · `CHECKPOINTS/CHANGES/2026-12-21-openai-retired-models.md`
- Νέες εγγραφές μπαίνουν **στην κορυφή αυτού του αρχείου**, με την ίδια μορφή: `## ΗΗ/ΜΜ/ΕΕΕΕ — τίτλος · ΚΑΤΑΣΤΑΣΗ`, σύντομη περιγραφή και σύνδεσμο προς το checkpoint στο `CHANGES/`.
- Για αναθέσεις, υπόλοιπα και τεκμήρια πριν από 18/12/2026 διάβασε το [προηγούμενο αρχείο](ACTIVE_WORK_2026.md). Το `docs/roadmap/OPEN_WORK_TRACKER.md` παραμένει authoritative για ownership και PASS.
- Το CI (`tools/verify-checkpoint-policy.mjs`) δέχεται για αλλαγές κώδικα ενημέρωση αυτού του αρχείου μαζί με νέο `CHECKPOINTS/CHANGES/*.md`. Για τη μετάβαση δέχεται προσωρινά και το παλιό αρχείο με προειδοποίηση, ώστε να μη σπάσουν ήδη ανοιχτά PR άλλων σελίδων.
- Όταν και αυτό το αρχείο μεγαλώσει (ενδεικτικά πάνω από 256 KiB), συνεχίζουμε σε νέο αρχείο με τον ίδιο τρόπο.





## 22/12/2026 — Αναγνώστης γραμμών Entersoft «απλή μορφή» (ΜΑΝΕΤΑΣ) κεντρικά · AWAITING LAB

Αφορά 23 παραστατικά του ΜΑΝΕΤΑ χωρίς γραμμές, σε όλα τα καταστήματα. Ο νέος τοπικός αναγνώστης διάβασε και τα 23 πραγματικά PDF με σύνολα ίσα με το myDATA. Τα 4 METRO γεμίζουν από το XML και θέλουν νέα «Συμπλήρωση». Checkpoint: [`CHANGES/2026-12-22-entersoft-simple-lines.md`](CHANGES/2026-12-22-entersoft-simple-lines.md).

## 2026-12-23 — Παραγγελία της εβδομάδας (πρόταση ανά προμηθευτή, Κυριακή 20:00)
- Κατάσταση: PR ανοιχτό, AWAITING LAB.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-weekly-order.md
## 24/12/2026 — Ηχητικές ειδοποιήσεις POS για Chat, Barcode, ταμπελάκια · `claude/pos-alert-sounds-20261224` · NOT TESTED σε ταμείο
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-24-pos-alert-sounds.md
## 2026-12-23 — Φθηνότερος προμηθευτής (ίδιο είδος ακριβότερα → ετήσια διαφορά, Δευτέρα 09:00)
- Κατάσταση: PR ανοιχτό, AWAITING LAB.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-cheaper-supplier.md
## 2026-12-23 — Ασφάλεια ταμείου (άμεσο email μόνο όταν κάτι ξεφεύγει, με ένδειξη βίντεο)
- Κατάσταση: PR ανοιχτό, AWAITING LAB.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-cash-guard.md

## 24/12/2026 — Τρεις βάρδιες Διαδόχου στον Καλούδη · ASSIGNED Claude · AWAITING CI

Branch `data/kaloudis-shifts-20261224`. [Checkpoint](CHANGES/2026-12-24-kaloudis-shifts.md)

## 2026-12-23 — Φύλακας κέρδους (αύξηση κόστους → απώλεια/μήνα → προτεινόμενη λιανική)
- Κατάσταση: PR ανοιχτό, AWAITING LAB (ΕΡΓΑΣΤΗΡΙΟ με module Claude).
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-profit-guard.md
## 24/12/2026 — Αλλαγή καρτέλας είδους σε τιμολόγια: προειδοποίηση και διόρθωση γραμμής · `feat/supplier-card-change` · AWAITING CI

Αφορμή: KINDER BUENO μέσα στο KINDER ΕΚΠΛΗΞΗ. [Checkpoint](CHANGES/2026-12-24-supplier-card-change.md)

## 24/12/2026 — Δοκιμή εκκίνησης: τυχαία αποτυχία κλειδωμάτων · ASSIGNED Claude · AWAITING CI

Branch `fix/startup-retry-test-lock-poll-20261224`. Μόνο δοκιμή. [Checkpoint](CHANGES/2026-12-24-startup-retry-test-lock-poll.md)

## 24/12/2026 — Τέλος στα περιττά κλειδώματα βάσης στην εκκίνηση · `fix/central-noop-ddl` · LIVE 24/12 01:54

Ένας κεντρικός έλεγχος αντί για εννέα επιμέρους PR. Απορροφά τα #4678, #4689, #4694, #4714, #4722, #4728 και τις στήλες του #4699. [Checkpoint](CHANGES/2026-12-24-central-noop-ddl.md)

## 24/12/2026 — Δήλωση 8 πινάκων που δημιουργούνται αργότερα · `fix/declare-pending-tables` · LIVE 24/12 01:34

Προλαμβάνει το ίδιο μπλοκάρισμα από πίστωση AI, προσαρμογές παραστατικών, RFID και Invoice Learning Lab. [Checkpoint](CHANGES/2026-12-24-declare-lazy-tables.md)

## 24/12/2026 — Κάρτες μισθοδοσίας Τόνιας και Καλούδη · ASSIGNED Claude · AWAITING CI

Branch `data/payroll-cards-tonia-kaloudis-20261224`. [Checkpoint](CHANGES/2026-12-24-payroll-cards-tonia-kaloudis.md)

## 23/12/2026 — Deploy blocker: πίνακες efood LAB στον κατάλογο εκκίνησης · `fix/efood-tables-lifecycle` · AWAITING DEPLOY

Αποκλείει κάθε νέα εκκίνηση από τις 20:52. Αντικαθιστά το #4947. Περιλαμβάνει δοκιμή που το αποτρέπει στο μέλλον. [Checkpoint](CHANGES/2026-12-23-efood-tables-startup-catalogue.md)

## 23/12/2026 — Ταμεία: πέντε διορθώσεις (#4740 #4715 #4723 #4751 #4748) · `fix/registers-pack-20261223` · AWAITING CI

FTEXT έλεγχος σφαλμάτων 443 → 0,24 ms, ρωσικά ονόματα RBS, ένδειξη διπλής πώλησης, RBS εκτός σύνδεσης, αναζήτηση πωλήσεων βάρδιας. [Checkpoint](CHANGES/2026-12-23-registers-pack.md)
## 23/12/2026 — Σύνδεση εξόδου με μισθοδοσία και έκτακτη βάρδια · ASSIGNED Claude · AWAITING CI

Branch `feat/payroll-link-and-casual-shifts-20261223`. Σύνδεση εξόδων, «Άλλος δούλεψε», «Είμαι έκτακτος», υπερωρία σταθερού μισθού. [Checkpoint](CHANGES/2026-12-23-payroll-links-casual-shifts.md)

## 2026-12-23 — Έτοιμα τιμολόγια (πρόχειρα → έτοιμα / τι λείπει, email 08:00/16:00)
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-invoice-readiness.md

## 2026-12-23 — Γραμμή ΕΦΚ δεν γίνεται είδος (κεντρικά)
- Branch `excise-line-not-product`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-23-excise-line-not-product.md`. Αναφορά Λυκόβρυση ΝΙΟΜΑΣ ΤΔΑ_2_Α 31811.
## 23/12/2026 — Δικαιώματα ιδιοκτήτη που έλειπαν · ASSIGNED Claude · AWAITING CI

Branch `claude/staff-missing-rights-20261223` (μετά το #4937). Chat, εγκρίσεις, τραπέζια, κάμερες, RBS, συναγερμοί, απογραφή, παράμετροι, διακίνηση, Internet, πωλητές. [Checkpoint](CHANGES/2026-12-23-staff-missing-owner-rights.md).

## 23/12/2026 — Προειδοποίηση ταμείου χωρίς σύνδεση υπολογιστή · ASSIGNED Claude · AWAITING CI

Branch `claude/till-binding-warning-20261223`. Κεντρική, δεν μπλοκάρει τίποτα. [Checkpoint](CHANGES/2026-12-23-till-binding-warning.md).

## 23/12/2026 — Δικαιώματα ιδιοκτήτη σε κάθε ρόλο · ASSIGNED Claude · AWAITING CI

Branch `claude/staff-any-role-20261223`. Οι οθόνες εταιρείας δίνονται από τα κανονικά δικαιώματα χειριστή, χωρίς αλλαγή βάσης· τα όρια ανά ρόλο αφαιρούνται. [Checkpoint](CHANGES/2026-12-23-staff-rights-any-role.md). Ακολουθούν τα δικαιώματα που έλειπαν (Chat, εγκρίσεις, τραπέζια, παράμετροι, διακίνηση κ.ά.).
## 23/12/2026 — efood: δέκτης πολλών παραγγελιών μόνο στο LAB · `feat/efood-lab-receiver` · AWAITING CI

Δέχεται πολλές παραγγελίες Pelican σε χωριστή λίστα LAB, με καταγραφή απορρίψεων. Χωρίς πώληση, απόθεμα ή πληρωμή. [Checkpoint](CHANGES/2026-12-23-efood-lab-receiver.md)

## 2026-12-23 — Module Claude: εφάπαξ 1.500 € ή μηνιαία 100 € (όχι και τα δύο)
- Κατάσταση: PR ανοιχτό.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-23-claude-module-pricing-plan.md

## 25/12/2026 — Νέος προμηθευτής: ΑΦΜ σε καρτέλα ίδιας επωνυμίας χωρίς ΑΦΜ · ASSIGNED Claude · AWAITING CI

Branch `fix/supplier-fill-vat-same-name-20261225`. [Checkpoint](CHANGES/2026-12-25-supplier-fill-vat-same-name.md)

## 26/12/2026 — Μοντέλο βοηθών: `gpt-6.1-terra` · ASSIGNED Claude · AWAITING CI

Branches `fix/platform-assistant-terra-20261226`, `fix/owner-assistant-terra-20261226`. [Checkpoint](CHANGES/2026-12-26-assistant-model-terra.md)

## 26/12/2026 — Βοηθός Ιδιοκτήτη και AI πρόγραμμα: τιμή και δέσμευση · ASSIGNED Claude · CI PASS · DEPLOYED 26/12 · LIVE PASS

Branch `fix/ai-assistant-price-and-hold-20261226`. [Checkpoint](CHANGES/2026-12-26-ai-assistant-price-and-hold.md)

## 25/12/2026 — Τιμή πελάτη για το `gpt-5.6-sol` · ASSIGNED Claude · CI PASS · DEPLOYED 26/12 · LIVE NOT TESTED

Branch `fix/ai-sol-current-price-20261225`. [Checkpoint](CHANGES/2026-12-25-ai-sol-price.md)

## 25/12/2026 — Παλιά κουμπιά POS σε συγχωνευμένες κάρτες · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · LIVE PASS

Branch `fix/stale-merged-pos-buttons-20261225`. [Checkpoint](CHANGES/2026-12-25-merge-pos-buttons.md)

## 25/12/2026 — Συγχώνευση ειδών: τα πλήκτρα του POS ακολουθούν · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · LIVE PASS

Branch `fix/merge-pos-buttons-20261225`. [Checkpoint](CHANGES/2026-12-25-merge-pos-buttons.md)

## 25/12/2026 — Συγχώνευση ειδών με διαφορετικούς κωδικούς προμηθευτή · ASSIGNED Claude · CI PASS · DEPLOYED 25/12

Branch `fix/merge-supplier-codes-20261225`. [Checkpoint](CHANGES/2026-12-25-merge-supplier-codes.md)

## 25/12/2026 — Διπλή μετατροπή κιβωτίου στο απόθεμα της Ριζαρείου · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · LIVE PASS

Branch `fix/rizareiou-double-pack-stock-20261225`. [Checkpoint](CHANGES/2026-12-25-double-pack-stock.md)

## 25/12/2026 — Κόστος κιβωτίου στο τεμάχιο · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · 8 είδη LIVE PASS

Branch `fix/pack-cost-diadoxou-drakou-20261225`. Οκτώ είδη και έλεγχος στην Οριστικοποίηση. [Checkpoint](CHANGES/2026-12-25-carton-cost-on-piece.md)

## 25/12/2026 — «ΤΣΙΧΛΑ 0,10» Αχαρνών 309: σετ 500 τεμαχίων · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · LIVE PASS

Branch `fix/acharnon-loose-gum-pack-20261225`. [Checkpoint](CHANGES/2026-12-25-acharnon-gum-pack.md)

## 25/12/2026 — Barcode χύμα τσίχλας Ριζαρείου · ASSIGNED Claude · CI PASS · DEPLOYED 25/12 · LIVE PASS

Branch `fix/rizareiou-loose-gum-barcodes-20261225`. [Checkpoint](CHANGES/2026-12-25-loose-gum-barcodes.md)

## 24/12/2026 — Τεμάχια που πέρασαν ως κιβώτια · ASSIGNED Claude · CI PASS · DEPLOYED 24/12 · διόρθωση ειδών LIVE PASS

Branch `fix/lykovrysi-piece-units-20261224`. Διόρθωση τριών γραμμών Λυκόβρυσης και κεντρικός έλεγχος. [Checkpoint](CHANGES/2026-12-24-pieces-not-cartons.md)

## 24/12/2026 — Δώρα με συμβολική αξία δεν αλλάζουν το κόστος · ASSIGNED Claude · CI PASS · DEPLOYED 24/12 · κόστη LIVE PASS

Branch `fix/token-price-gifts-20261224`. Κεντρικός κανόνας και διόρθωση κόστους εννέα ειδών. [Checkpoint](CHANGES/2026-12-24-token-price-gifts.md)

## 24/12/2026 — Κόστος πέντε ειδών που είχε γίνει 0 από δώρα · ASSIGNED Claude · LIVE PASS 24/12

Branch `fix/zero-cost-free-goods-20261224`. Διόρθωση μία φορά, από πληρωμένες αγορές. [Checkpoint](CHANGES/2026-12-24-free-goods-costs.md)

## 24/12/2026 — Γραμμές δώρων 100% στα τιμολόγια · ASSIGNED Claude · CI PASS · DEPLOYED 24/12 · LIVE NOT TESTED

Branch `fix/invoice-gift-lines-20261224`. Τα δώρα περνούν με μηδενική αξία, χωρίς να μηδενίζουν το κόστος του είδους ή να μαθαίνονται ως έκπτωση 100%. [Checkpoint](CHANGES/2026-12-24-invoice-gift-lines.md)

## 24/12/2026 — Ανάγνωση τιμολογίων με `gpt-6.1-terra`, τιμή πελατών και διπλή τυπωμένη έκπτωση · ASSIGNED Claude · CI PASS · LIVE PASS (πρώτες 3 αναγνώσεις)

Branch `fix/ai-model-terra-discount-20261224`. Νέα προεπιλογή μετά τη δοκιμή 20 τιμολογίων, τιμή κόστος + 50%, και η ίδια έκπτωση σε % και € αφαιρείται μία φορά. [Checkpoint](CHANGES/2026-12-24-invoice-model-terra-discount.md)

## 23/12/2026 — Super Admin: «Δοκιμή μοντέλου AI» για ανάγνωση τιμολογίων · ASSIGNED Claude · CI PASS · LIVE PASS 24/12

Branch `feat/ai-model-test-20261223`. Σύγκριση έως 3 μοντέλων σε 5/10/20 υπαρκτά τιμολόγια, μόνο ανάγνωση, χωρίς χρέωση πελατών και χωρίς αλλαγή μοντέλου παραγωγής. [Checkpoint](CHANGES/2026-12-23-ai-model-test.md)

## 23/12/2026 — «Εσωτερικό σφάλμα» στην τιμολόγηση από PoS με κιβώτια · ASSIGNED `fix/pos-pack-correction-operator-20261223` · AWAITING CI

Η κίνηση ΚΒ→ΤΜΧ έγραφε χειριστή PoS ως χρήστη BackOffice και απορριπτόταν. Κεντρική διόρθωση, μαζί με το νέο είδος από online αναζήτηση PoS. Μερική μεταφορά από #4725. [Checkpoint](CHANGES/2026-12-23-pos-stock-movement-operator.md)

## 2026-12-23 — Προσωπικό BackOffice: «Δεν υπάρχει δικαίωμα» στην καταχώριση με νέες λιανικές
- Branch `staff-invoice-retail-selections`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-23-staff-invoice-retail-selections.md`. Αναφορά Αχαρνών (theo, ΤΔΑ 3445).
## 30/12/2026 — Ακυρωμένο τιμολόγιο: επιστροφή στα πρόχειρα · ASSIGNED Claude · AWAITING CI

Branch `claude/restore-cancelled-invoice-20261230`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-30-restore-cancelled-invoice.md)

## 2026-12-23 — Κιβώτια δηλωμένα «τεμάχιο» στο myDATA → ΚΒ × N από την αντιστοίχιση
- Branch `pack-mapping-piece-lines`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-23-piece-declared-boxes.md`. Αναφορά Αχαρνών (ΠΡΑΤΤΕΙΝ ΤΔΑ 116557, ΝΤΑΒΟΥ 03ΤΔΑ 132820).

## 2026-12-22 — Ετικέτες ραφιού μόνο με Price Checker + αυτόματη έναρξη
- Branch `shelf-labels-price-checker`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-22-shelf-labels-price-checker-only.md`. LAB: εκκρεμεί.
## 30/12/2026 — Αυτόματος κωδικός είδους αγνοεί τα barcode · ASSIGNED Claude · AWAITING CI

Branch `claude/sku-ignore-barcodes-20261230`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-30-auto-sku-ignores-barcodes.md)

## 22/12/2026 — «Χωρίς φορολογικό παραστατικό» και αρίθμηση αποδείξεων · ASSIGNED `fix/fiscal-indicator-receipt-gaps-20261222` · AWAITING CI

Η σύνοψη ταμείων έβγαζε κάθε πώληση «χωρίς παραστατικό». Τώρα διαβάζει αν η πώληση εκδόθηκε και δείχνει χωριστά τους αριθμούς απόδειξης που λείπουν από το POS (FTEXT). [Checkpoint](CHANGES/2026-12-22-fiscal-indicator-receipt-numbering.md)

## 2026-12-22 — Σύνδεσμος Claude: απαγόρευση κώδικα/επέκτασης του MyWorkStation
- Κατάσταση: PR ανοιχτό.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-22-claude-connector-no-software-changes.md
## 22/12/2026 — Αλλαγή λιανικής μέσα από το τιμολόγιο · ASSIGNED `fix/invoice-retail-price-choice-20261222` · AWAITING CI

Οι νέες λιανικές έμεναν ατσεκάριστες και χάνονταν σιωπηρά. Τσεκάρονται όσα είδη έχουν τιμή 0, για τα υπόλοιπα υπάρχει προειδοποίηση. Μόνο με δικαίωμα καταχώρισης τιμολογίου (BackOffice και PoS). Κεντρική ενεργοποίηση με εντολή ιδιοκτήτη 22/12/2026· AWAITING LAB. [Checkpoint](CHANGES/2026-12-22-invoice-retail-price-choice.md)

## 22/12/2026 — Αναγνώστης γραμμών alphapsifiaki.gr · USER PASS

Β 6363 (8 γραμμές, 173,97 €) και Β 6173 (4 γραμμές, 47,86 €) της Λυκόβρυσης: τα σύνολα ισούνται με το myDATA και ο χρήστης επιβεβαίωσε ότι είναι σωστά. Αντικαθιστά το AWAITING LAB της ίδιας ροής. Manual: `docs/manual/invoices/PASS.md`. PDF: `MyWorkStation_Odigies_alphapsifiaki_Grammes_2026-12-22.pdf`. Checkpoint: [`CHANGES/2026-12-22-alphapsifiaki-viewer-lines.md`](CHANGES/2026-12-22-alphapsifiaki-viewer-lines.md).

## 22/12/2026 — Η εκκίνηση δεν ανταγωνίζεται τα ταμεία για κλειδώματα (αποτυχία deploy #4911) · ASSIGNED `fix/startup-lifecycle-fence-lock-20261222` · AWAITING CI

Έλεγχος καταλόγου με `SHARE` αντί για `EXCLUSIVE` και Workforce χωρίς DDL όταν όλα υπάρχουν. [Checkpoint](CHANGES/2026-12-22-startup-locks-during-sales.md)


## 30/12/2026 — Λιανική σε είδος με συμβολική χρέωση (0,01 €) · ASSIGNED Claude · AWAITING LAB

Branch `claude/markup-near-gift-1798615000`. Όλα τα καταστήματα. [Checkpoint](CHANGES/2026-12-30-token-price-markup.md)

## 22/12/2026 — Αναγνώστης γραμμών alphapsifiaki.gr κεντρικά · AWAITING LAB

Το alphapsifiaki δίνει σελίδα HTML αντί για PDF. Ο νέος τοπικός αναγνώστης διαβάζει τις γραμμές από τη σελίδα και τις δέχεται μόνο αν κάθε γραμμή ταιριάζει με το XML του myDATA. Αφορά τα Β 6363 και Β 6173 της Λυκόβρυσης. Το #4923 επιτρέπει τη «Συμπλήρωση» και σε πρόχειρα alphapsifiaki χωρίς PDF. Checkpoint: [`CHANGES/2026-12-22-alphapsifiaki-viewer-lines.md`](CHANGES/2026-12-22-alphapsifiaki-viewer-lines.md).

## 22/12/2026 — Κεντρικός έλεγχος «τεμάχια ανά κιβώτιο» · AWAITING CI

Η Λυκόβρυση είχε σύνολο τεμαχίων αντί για τεμάχια ανά κιβώτιο (13 τιμολόγια διορθώθηκαν). Νέος έλεγχος σε κάθε αποθήκευση γραμμής, και οι λάθος κανόνες κωδικού δεν ξαναεφαρμόζονται. [Checkpoint](CHANGES/2026-12-22-pack-factor-guard.md)

## 22/12/2026 — Ο έλεγχος deploy δεν «λιμοκτονεί» με συχνά merges · AWAITING CI

Η παραγωγή έμεινε >1,5 ώρα στο #4908 γιατί κάθε ελεγμένη έκδοση περίμενε μια νεότερη χωρίς CI. Πλέον παραλείπεται μόνο αν η νεότερη έχει ήδη επιτυχές CI. [Checkpoint](CHANGES/2026-12-22-deploy-guard-starvation.md)

## 22/12/2026 — Σήμα τερματικού POS και παλιές εκκρεμείς offline πωλήσεις · ASSIGNED `fix/terminal-heartbeat-offline-evidence-20261222` · AWAITING CI

Το online/offline ενημερωνόταν μόνο στη σύνδεση χειριστή. Τώρα ενημερώνεται από τον υπάρχοντα έλεγχο δικαιωμάτων του POS (30″). Εκκρεμείς offline πωλήσεις χωρίς νέα αναφορά για 24 ώρες εμφανίζονται ως «πιθανώς χαμένη πώληση». [Checkpoint](CHANGES/2026-12-22-terminal-heartbeat-offline-evidence.md)

## 21/12/2026 — ΚΑΠΝΟΠΟΛΙΣ χειρόγραφα ΤΔΑ-ΕΧ3 στον αναγνώστη Entersoft · AWAITING LAB

Η σφραγίδα «ΧΕΙΡΟΓΡΑΦΟ» πριν από το τέλος των γραμμών μπλόκαρε 3 κενά πρόχειρα (Αχαρνών 1, ΠΑΝΟΡΜΟΥ 2). Τώρα γίνεται δεκτή μόνο η ακριβής σφραγίδα και μόνο στο τέλος. Checkpoint: [`CHANGES/2026-12-21-entersoft-handwritten-stamp.md`](CHANGES/2026-12-21-entersoft-handwritten-stamp.md).




## 22/12/2026 — Ιστορικό χειριστών: μία γραμμή ανά τιμολόγιο · ASSIGNED `claude/operator-history-grouping-20261222` · AWAITING CI

Στα πραγματικά δεδομένα 1.215 διορθώσεις γραμμών την εβδομάδα έκρυβαν τα υπόλοιπα. Ομαδοποίηση ανά τιμολόγιο, οριστικοποιήσεις, χωρίς αυτόματα γεγονότα. [Checkpoint](CHANGES/2026-12-22-operator-history-grouping.md)

## 22/12/2026 — Παράθυρο «Εμπορική λειτουργία» χειριστών και Ιστορικό χειριστών · ASSIGNED `claude/operator-actions-history-20261222` · AWAITING CI

Ο χειριστής ανοίγει το ίδιο παράθυρο με τον ιδιοκτήτη, μόνο με όσα έχουν δοθεί. Ο ιδιοκτήτης βλέπει «Ποιος έκανε τι» από το μενού. [Checkpoint](CHANGES/2026-12-22-operator-commerce-window-and-history.md)

## 22/12/2026 — Δικαιώματα ιδιοκτήτη σε χειριστές · Ομάδες 5 και 6/6 (εργαλεία, πληρωμές) · ASSIGNED `claude/owner-actions-settings-payments-20261222` · AWAITING CI

Επτά δικαιώματα ανά κατάστημα: συνταγές, Price Checker, Barcode/Ράδιο, παραστατικό εξόδου, εικόνα επιχείρησης, αρχείο τράπεζας, έλεγχος καρτών. Ίδια πλακίδια πληρωμών με τον ιδιοκτήτη. [Checkpoint](CHANGES/2026-12-22-owner-actions-delegation-tools-payments.md)

## 22/12/2026 — Δικαιώματα ιδιοκτήτη σε χειριστές · Ομάδα 4/6 (προσφορές, χονδρική) · ASSIGNED `claude/owner-actions-promotions-wholesale-20261222` · AWAITING CI

Έξι πλήρεις οθόνες ιδιοκτήτη με ξεχωριστή εταιρική επιλογή (προσφορές, κατάλογος/τιμές, πελάτες, τιμοκατάλογοι, παραγγελίες και site χονδρικής) και τιμή χονδρικής ανά πελάτη. [Checkpoint](CHANGES/2026-12-22-owner-actions-delegation-promotions-wholesale.md)

## 22/12/2026 — Δικαιώματα ιδιοκτήτη σε χειριστές · Ομάδα 3/6 (είδη και απόθεμα) · ASSIGNED `claude/owner-actions-products-20261222` · AWAITING CI

Δέκα ξεχωριστά δικαιώματα ανά κατάστημα στην ίδια οθόνη αποθήκης: ομαδική διόρθωση, συγχώνευση, Excel, φύρα, επιστροφή, μεταφορά, μηδενισμός, e-Delivery, συσκευασία, ιστορικό. [Checkpoint](CHANGES/2026-12-22-owner-actions-delegation-products-stock.md)

## 22/12/2026 — Δικαιώματα ιδιοκτήτη σε χειριστές · Ομάδα 2/6 (τιμολόγια, πελάτες, βασικές ρυθμίσεις) · ASSIGNED `claude/owner-actions-invoices-20261222` · AWAITING CI

Συνέχεια CENTRAL-BACKOFFICE-ACCESS-01. Αρχειοθέτηση και διαγραφή προχείρων ανά κατάστημα, και 11 πλήρεις οθόνες ιδιοκτήτη που δίνονται με ξεχωριστή εταιρική επιλογή. [Checkpoint](CHANGES/2026-12-22-owner-actions-delegation-invoices-customers-settings.md)

## 22/12/2026 — Ό,τι κάνει ο ιδιοκτήτης να δίνεται και σε χειριστή · ίδια οθόνη BackOffice · Ομάδα 1/6 (πληρωμές, ταμείο) · ASSIGNED `claude/owner-actions-delegation-20261222` · AWAITING CI

CENTRAL-BACKOFFICE-ACCESS-01, ρητό αίτημα ιδιοκτήτη. Τέσσερα νέα δικαιώματα ανά κατάστημα και ο χειριστής ανοίγει το κατάστημα στο ίδιο πλαίσιο με τον ιδιοκτήτη. Επόμενες ομάδες: τιμολόγια, είδη/απόθεμα, πελάτες, προσφορές/χονδρική, ρυθμίσεις. Η μισθοδοσία μένει στο #4910. [Checkpoint](CHANGES/2026-12-22-owner-actions-delegation-payments.md)

## 22/12/2026 — Προσφορές εταιρειών μέσω Claude · e2e wholesale-lab · μία συνεδρία ανά θέμα · AWAITING CI

Εργαλεία `mws_promotions`/`mws_prepare_promotions` + native batch (όλα ή τίποτα). Το e2e περιμένει το Chromium πριν από το πρώτο tab. Νέος κανόνας στο AGENTS.md. Πραγματική χρήση: NOT TESTED. [Checkpoint](CHANGES/2026-12-22-claude-company-offers.md)
## 2026-12-22 — Γραμμές myDATA από XML κεντρικά (όλα τα καταστήματα, αυτόματη λήψη 15′)
- Κατάσταση: PR ανοιχτό.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-22-mydata-xml-lines-central.md


## 22/12/2026 — Λήψη πρωτοτύπων invoiceportal / iview / rapidsign κεντρικά · AWAITING LAB

Τα πρωτότυπα αυτών των παρόχων δεν κατέβαιναν γιατί οι σύνδεσμοί τους δεν υποστηρίζονταν. Τώρα κατεβαίνουν, με έλεγχο ταυτότητας στο PDF και μία επιπλέον προσπάθεια για τα παλιά (~12 παραστατικά). Το alphapsifiaki (Β 6363) δίνει σελίδα HTML και μένει ανοιχτό. Checkpoint: [`CHANGES/2026-12-22-direct-pdf-providers.md`](CHANGES/2026-12-22-direct-pdf-providers.md).

## 2026-12-22 — Κάλυψη myDATA: επόμενη ενέργεια μετά την 3η προσπάθεια
- Κατάσταση: PR ανοιχτό. Η κάλυψη πρότεινε λήψη για πρωτότυπα που η λήψη δεν ξαναδοκιμάζει.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-22-mydata-coverage-final-attempts.md
## 22/12/2026 — Μισθοδοσία από υπευθύνους με ρητά δικαιώματα · ASSIGNED `feat/payroll-manager-permissions-20261222` · AWAITING CI

Τέσσερα νέα δικαιώματα ανά κατάστημα: δημιουργία, ορισμός αμοιβής, πληρωμή, κλείδωμα. [Checkpoint](CHANGES/2026-12-22-payroll-manager-permissions.md)

## 22/12/2026 — Μισθοδοσία με ακριβή χρόνο βάρδιας και υπόλοιπο μετά από προκαταβολές/ρεπό · ASSIGNED `feat/payroll-exact-shift-time-20261222` · AWAITING CI

Κεντρικά για όλα τα καταστήματα: δευτερόλεπτα × ποσό ώρας, μείον όσα έχει ήδη πάρει ο εργαζόμενος. [Checkpoint](CHANGES/2026-12-22-payroll-exact-shift-time.md)

## 22/12/2026 — jszip στα dependencies του server · AWAITING CI

Το deploy μετά το #4901 σταματά στο ERR_MODULE_NOT_FOUND jszip, γιατί ήταν devDependency και με NODE_ENV=production δεν εγκαθίσταται. [Checkpoint](CHANGES/2026-12-22-jszip-runtime-dependency.md)

## 22/12/2026 — Συμπλήρωση από myDATA με γραμμές σε κιλά/λίτρα · `feat/mydata-prefill-weight-lines-20261222` · AWAITING LIVE

Μία γραμμή βάρους απέρριπτε όλο το τιμολόγιο (ΔΑΤ 56280). [Checkpoint](CHANGES/2026-12-22-mydata-prefill-weight-lines.md)

## 22/12/2026 — Πρόχειρο τιμολογίου από φωτογραφίες για χειριστές με δικαίωμα · `fix/staff-invoice-photo-draft-20261222` · AWAITING LIVE

Ο φρουρός των αγορών απέρριπτε το `invoices.create` του προσωπικού. [Checkpoint](CHANGES/2026-12-22-staff-invoice-photo-draft.md)

## 26/12/2026 — «Σύνδεση συνεργατών με Claude» στο σωστό μενού · ASSIGNED Claude · AWAITING LAB

Branch `fix/claude-connect-visible`. [Checkpoint](CHANGES/2026-12-26-claude-connect-visible.md)

## 26/12/2026 — Super Admin: παλιός πελάτης μετά από νέα σύνδεση · ASSIGNED Claude · AWAITING LAB

Branch `fix/stale-support-context`. Κάθε είσοδος/έξοδος Platform Admin σβήνει την προηγούμενη πρόσβαση υποστήριξης. [Checkpoint](CHANGES/2026-12-26-stale-support-context.md)

## 26/12/2026 — Εβδομαδιαία αναφορά BackOffice στον ιδιοκτήτη · ASSIGNED Claude · AWAITING LAB

Branch `feature/backoffice-activity-report` (#5029). Χρόνος και εργασίες ανά χρήστη BackOffice, κάθε Δευτέρα, μόνο σε καταστήματα με «Σύνδεση με Claude». Κλειστή αρχικά, με ενημέρωση εργαζομένων. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-backoffice-activity-report.md) LAB 26/12: η ρύθμιση δεν φαινόταν στο μενού· διόρθωση `fix/backoffice-activity-settings-visible`. [Checkpoint διόρθωσης](CHANGES/2026-12-26-backoffice-activity-settings-visible.md)

## 2026-12-22 — Αποκατάσταση εκκίνησης production (mws_preserve_online_transaction_actor)
- Κατάσταση: PR ανοιχτό. Τα deploys μετά το ba0a8f9 αποτύγχαναν στον έλεγχο reviewed database guard.
- Αρχείο: CHECKPOINTS/CHANGES/2026-12-22-online-actor-function-reviewed-body.md

## 2026-12-22 — myDATA: κάλυψη γραμμών (Claude) + γραμμές από XML χωρίς PDF (AWAITING LAB)

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-22-mydata-coverage-xml-lines.md`.

## 21/12/2026 — Αφαίρεση package-lock.json/.pyc από το #4895 (απέτυχε το deploy, χωρίς διακοπή) · AWAITING CI

[Checkpoint](CHANGES/2026-12-21-remove-stray-lockfile.md)

## 21/12/2026 — Ενιαία παρτίδα εκκρεμοτήτων (αντικαθιστά #4849, #4894) · AWAITING CI

Περιλαμβάνει: προστασία DDL εκκίνησης και 5 ακόμα σημεία με triggers, κουμπί BackOffice «Διόρθωση τρόπου πληρωμής» με PDF, ανοιχτά τιμολόγια που ήρθαν μόνο από το myDATA, και κανόνα χρονικού ορίου για χειροκίνητα ερωτήματα στην παραγωγή. [Checkpoint](CHANGES/2026-12-21-pending-batch.md)

## 20/12/2026 — Διακοπή POS 21:43–21:49 · DDL εκκίνησης χωρίς lock_timeout · AWAITING CI

Ένα χειροκίνητο ερώτημα ανάγνωσης 71 λεπτών στο `AiReaderJob` κράτησε το `DROP TRIGGER` του deploy #4847. Η ουρά των locks γέμισε το pool και τα POS σταμάτησαν. Επαναφορά με ακύρωση του ερωτήματος (έγκριση ιδιοκτήτη). Διόρθωση: `runSchemaBootstrap` (παράλειψη ίδιου trigger, `lock_timeout` σε DDL εκκίνησης/routes του `StoreTransaction`). [Checkpoint](CHANGES/2026-12-20-startup-ddl-lock-guard.md)


## 21/12/2026 — Κουμπί BackOffice «Διόρθωση τρόπου πληρωμής» + PDF · AWAITING CI

Το κουμπί βρίσκεται στο BackOffice → Πληρωμές, για ιδιοκτήτη, διαχειριστή ή υπεύθυνο, μαζί με απλό PDF. USER PASS της λειτουργίας μέσω Claude (COSMOS 230 €, Ριζαρείου, διαφορά −229,54 → +0,46). [Checkpoint](CHANGES/2026-12-21-payment-method-correction-ui.md)

## 2026-12-21 — Σύνδεση με Claude: λίστα «Μόνο με το module Claude» (χωρίς χειροκίνητα κουμπιά)

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-connector-manual.md`.

## 2026-12-21 — Ετικέτες ραφιού: LAB PASS ροής POS/Claude + διόρθωση μη έγκυρων barcode

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-shelf-labels-invalid-barcode.md`.

## 21/12/2026 — Διόρθωση τρόπου πληρωμής και σε κλειστή βάρδια (ιδιοκτήτης) · AWAITING CI

Η πληρωμή μετρητών 230 € (COSMOS, Ριζαρείου) καταχωρίστηκε ως τραπεζική και η βάρδια έκλεισε με −229,54 €. Ο ιδιοκτήτης μπορεί πλέον να μεταφέρει την ίδια κίνηση στην κλειστή βάρδια που ήταν ανοιχτή τη στιγμή της πληρωμής. Αναμενόμενα μετρητά και διαφορά ξαναϋπολογίζονται, τα μετρημένα μένουν ίδια. [Checkpoint](CHANGES/2026-12-21-payment-method-correction-closed-shift.md)

## 2026-12-21 — §4β Συγχώνευση διπλού προμηθευτή (AWAITING LAB)

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-supplier-merge.md`.

## 2026-12-21 — Claude myDATA λήψη: γύροι μόνο με πρόοδο (LAB FAIL → διόρθωση)

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-mydata-sync-rounds.md`.

## 21/12/2026 — ΚΑΠΝΟΠΟΛΙΣ γραμμές (#4847) και ορφανές γραμμές προχείρου (#4858) · USER PASS (ΤΔΑ0 1578259)

ΤΔΑ0 1578259 (Λυκόβρυση): 62 γραμμές, 2.820,82 € όσο και το myDATA, 0 ορφανές, με επιβεβαίωση του χρήστη. Για τη #4858 αντικαθιστά την AWAITING LAB εγγραφή της ίδιας ημέρας. Για τη #4847, τα υπόλοιπα πρόχειρα της ΚΑΠΝΟΠΟΛΙΣ μένουν χωρίς επιβεβαίωση. Γ 087887 καθάρισε αλλά μένει κενό για χειροκίνητο έλεγχο. Manual και απλό PDF: `docs/manual/invoices/`. Checkpoint: [`CHANGES/2026-12-21-purchase-draft-orphan-document-lines.md`](CHANGES/2026-12-21-purchase-draft-orphan-document-lines.md).

## 2026-12-21 — Γραμμές από τη σελίδα impact όταν λείπει το PDF (ΜΑΝΤΖΙΛΑΣ/SoftOne) · AWAITING LAB
- Branch `feat/mydata-impact-viewer-lines-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-mydata-impact-viewer-lines.md`.

## 21/12/2026 — Διόρθωση τρόπου πληρωμής: τραπεζική/κάρτα → μετρητά βάρδιας (Ριζαρείου, COSMOS 113766) · AWAITING CI

Πληρωμή 230 € που δόθηκε μετρητά καταχωρίστηκε ως τραπεζική μεταφορά: δεν φαινόταν στη βάρδια και δεν μπορούσε ούτε να ακυρωθεί ούτε να ξαναπεραστεί. Νέα διόρθωση της ίδιας κίνησης σε «μετρητά από ενεργή βάρδια», μόνο για ιδιοκτήτη, διαχειριστή ή υπεύθυνο, με καταγραφή. Διατίθεται μέσω API και Claude. [Checkpoint](CHANGES/2026-12-21-payment-method-correction.md)


## 2026-12-21 — Σύνδεση με Claude: PASS.md + απλό PDF (LAB PASS της ημέρας)

- Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-connector-manual.md`.

## 21/12/2026 — POS: «πιθανό διπλό» για τιμολόγιο ήδη στο myDATA (λατινικό B στη σειρά) · AWAITING CI

Το Β 9605 της THE LOVE COMPANY (Ριζαρείου) διαβαζόταν «B9605» με λατινικό B και δεν ταυτιζόταν με τη σειρά «Β» του myDATA. Το POS σταματούσε με «πιθανό διπλό». Διόρθωση: σύγκριση σειράς με ενιαίο αλφάβητο, πρόταση επιβεβαίωσης αντί για αδιέξοδο όταν το «διπλό» είναι το ίδιο πρόχειρο myDATA, και log. [Checkpoint](CHANGES/2026-12-21-pos-mydata-latin-series.md)

## 2026-12-21 — Συμπλήρωση myDATA: καθαρή/ΦΠΑ επικεφαλίδας από myDATA · AWAITING LAB
- Branch `fix/mydata-prefill-header-totals-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-mydata-prefill-header-totals.md`.
## 2026-12-21 — Claude: τιμολόγηση χωρίς κίνηση αποθήκης (AWAITING LAB)

- postStock:false + stockReason στην οριστικοποίηση/τιμολόγηση. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-invoice-no-stock.md`.

## 2026-12-21 — Επανάληψη impact/SoftOne και για πρόχειρα XML (inbox IN_REVIEW) · AWAITING LAB
- Branch `fix/mydata-impact-recheck-xml-drafts-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-mydata-impact-recheck-xml-drafts.md`. Τα πιστωτικά του #4880 πήραν γραμμές στο ΔΡΑΚΟΥ (4/1/4/1/1).

## 2026-12-21 — Claude: myDATA χωρίς χρέωση βοηθού (AWAITING LAB)

- `mws_prepare_mydata_prefill` (τοπικοί αναγνώστες, ≤50) και `mws_prepare_mydata_sync` (rounds 1–5, χωρίς AI jobs). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-mydata-no-ai.md`.

## 2026-12-21 — Claude: ονομασία / κατηγορία / barcode ειδών (§5)
- Branch `feat/shelf-label-tracker-20261221` (#4878). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-product-card-basic.md`. LAB: εκκρεμεί.

## 2026-12-21 — Πρωτότυπα τιμολογίου σε κάθε κατάσταση (§8 PDF / §10)
- Branch `feat/shelf-label-tracker-20261221` (#4878). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-purchase-originals-any-status.md`. LAB: εκκρεμεί.

## 2026-12-21 — Εκκρεμείς ετικέτες ραφιού (νέα είδη / αλλαγές τιμών) + κουμπί POS + Claude
- Branch `feat/shelf-label-tracker-20261221` (πάνω στο #4877). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-shelf-label-tracker.md`. LAB: εκκρεμεί.

## 2026-12-21 — Claude: διαχείριση Price Checker
- Branch `feat/claude-price-checker-20261221` (πάνω στο #4876). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-price-checker.md`. LAB: εκκρεμεί.

## 2026-12-21 — Claude ανά χρήστη (δικαίωμα «claude.use» από τον ιδιοκτήτη) + οδηγίες σύνδεσης
- Branch `feat/claude-owner-list2-20261221` (#4876). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-per-user-access.md`. LAB: εκκρεμεί.

## 2026-12-21 — Claude: λίστα ιδιοκτήτη 2 (σύνολο επικεφαλίδας, παράκαμψη διπλού με MARK, αρχειοθέτηση οριστικών, έξοδα/πιστωτικά με κατηγορία, ανάθεση προμηθευτή)
- Branch `feat/claude-owner-list2-20261221` (πάνω στο #4875). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-owner-list2.md`. LAB: εκκρεμεί.

## 2026-12-21 — «Σύνδεση με Claude» module ανά κατάστημα (1.500 € + 100 €/μήνα)
- Branch `feat/claude-module-per-store-20261221` (πάνω στο #4872). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-module-per-store.md`. LAB: εκκρεμεί.

## 21/12/2026 — CLAUDE-MWS-01 · Πληρωμή μέσω Claude με πραγματική ώρα · AWAITING CI

Μια σημερινή πληρωμή παίρνει την ώρα εκτέλεσης, όχι πάντα 12:00. Η LAB πληρωμή από ταμείο βάρδιας (21/12 06:18) πέρασε. [Checkpoint](CHANGES/2026-12-21-claude-payment-actual-time.md)
## 21/12/2026 — Λίστα ιδιοκτήτη §7β: «δεν είναι διπλό» με αιτιολογία (Ιδιοκτήτης/Super Admin) · AWAITING CI

Ρητή επιβεβαίωση για ένα συγκεκριμένο ζεύγος παραστατικών. Καταγράφεται στο StoreOperatorAudit και οι έλεγχοι διπλοεγγραφής παραλείπουν μόνο αυτό το ζεύγος. Νέα GET duplicate-check και POST not-duplicate, και εργαλεία Claude. [Checkpoint](CHANGES/2026-12-21-invoice-confirm-not-duplicate.md)

## 21/12/2026 — Λίστα ιδιοκτήτη §7α: το «πιθανό διπλό POS/myDATA» λέει ποιο παραστατικό · AWAITING CI

Το μήνυμα αναφέρει σειρά/αριθμό, ημερομηνία, ποσό και ΜΑΡΚ του παραστατικού myDATA που θεωρείται διπλό. Ο έλεγχος δεν αλλάζει. [Checkpoint](CHANGES/2026-12-21-invoice-duplicate-message-details.md)
## 2026-12-21 — Πιστωτικά με γραμμές από το πρωτότυπο (Entersoft, vs.gr, Epsilon :8, impact χωρίς στήλη μονάδας) + πρωτότυπα impact/SoftOne · AWAITING LAB
- Branch `fix/mydata-credit-original-lines-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-mydata-credit-original-lines.md`. Χωρίς AI. LAB: εκκρεμεί (ΔΡΑΚΟΥ 1070/2936/4182/4002/4087, ΜΑΝΤΖΙΛΑΣ).

## 2026-12-21 — Claude ανά χρήστη (δικαίωμα «claude.use» από τον ιδιοκτήτη) + οδηγίες σύνδεσης
- Branch `feat/claude-owner-list2-20261221` (#4876). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-per-user-access.md`. LAB: εκκρεμεί.

## 2026-12-21 — Claude: λίστα ιδιοκτήτη 2 (σύνολο επικεφαλίδας, παράκαμψη διπλού με MARK, αρχειοθέτηση οριστικών, έξοδα/πιστωτικά με κατηγορία, ανάθεση προμηθευτή)
- Branch `feat/claude-owner-list2-20261221` (πάνω στο #4875). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-owner-list2.md`. LAB: εκκρεμεί.

## 2026-12-21 — «Σύνδεση με Claude» module ανά κατάστημα (1.500 € + 100 €/μήνα)
- Branch `feat/claude-module-per-store-20261221` (πάνω στο #4872). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-module-per-store.md`. LAB: εκκρεμεί.

## 21/12/2026 — CLAUDE-MWS-01 · Πληρωμή μέσω Claude με πραγματική ώρα · AWAITING CI

Μια σημερινή πληρωμή παίρνει την ώρα εκτέλεσης, όχι πάντα 12:00. Η LAB πληρωμή από ταμείο βάρδιας (21/12 06:18) πέρασε. [Checkpoint](CHANGES/2026-12-21-claude-payment-actual-time.md)
## 21/12/2026 — Λίστα ιδιοκτήτη §7β: «δεν είναι διπλό» με αιτιολογία (Ιδιοκτήτης/Super Admin) · AWAITING CI

Ρητή επιβεβαίωση για ένα συγκεκριμένο ζεύγος παραστατικών. Καταγράφεται στο StoreOperatorAudit και οι έλεγχοι διπλοεγγραφής παραλείπουν μόνο αυτό το ζεύγος. Νέα GET duplicate-check και POST not-duplicate, και εργαλεία Claude. [Checkpoint](CHANGES/2026-12-21-invoice-confirm-not-duplicate.md)

## 21/12/2026 — Λίστα ιδιοκτήτη §7α: το «πιθανό διπλό POS/myDATA» λέει ποιο παραστατικό · AWAITING CI

Το μήνυμα αναφέρει σειρά/αριθμό, ημερομηνία, ποσό και ΜΑΡΚ του παραστατικού myDATA που θεωρείται διπλό. Ο έλεγχος δεν αλλάζει. [Checkpoint](CHANGES/2026-12-21-invoice-duplicate-message-details.md)


## 21/12/2026 — PACK-REPAIR-01 · Διορθώσεις συσκευασίας και απογραφές · AWAITING CI

Πρόληψη (χωρίς αλλαγή αποθέματος όταν υπάρχει μεταγενέστερη απογραφή) και αντιστροφή 48 γραμμών / 716 τεμαχίων (Διαδόχου, ΚΑΤ) με προεπισκόπηση. Checkpoint: [`CHANGES/2026-12-21-pack-repair-stocktake.md`](CHANGES/2026-12-21-pack-repair-stocktake.md).
## 21/12/2026 — PACK-REPAIR-01 · Πρόληψη: συσκευασία από περιγραφή + ισχυρότερος έλεγχος margin · AWAITING CI

Ένδειξη «ΠΡΟΣ ΕΛΕΓΧΟ» συσκευασίας, σύγκριση με προηγούμενη αγορά για είδη χωρίς λιανική, διόρθωση με ένα OK σε NEW και υποχρεωτικό «ΣΩΣΤΟ» για παράκαμψη. Checkpoint: [`CHANGES/2026-12-21-invoice-pack-margin-guard.md`](CHANGES/2026-12-21-invoice-pack-margin-guard.md).
## 21/12/2026 — Email υπολοίπου AI πλατφόρμας · ΑΝΑΜΟΝΗ CI

Email στον Super Admin όταν το εκτιμώμενο υπόλοιπο OpenAI πέσει κάτω από τα όρια ή μηδενιστεί. Η ένδειξη γίνεται «εξαντλημένο» όταν η OpenAI απαντά ότι δεν υπάρχει υπόλοιπο. Καταγράφεται και το 404 `model_not_found` για `gpt-5-mini`/`gpt-5`. [Checkpoint](CHANGES/2026-12-21-ai-credit-warnings.md).
## 2026-12-21 — Claude: πιστωτικά «μόνο αξίας» (§3 Α)
- Branch `feat/value-only-credit-20261221` (στοιβάζεται πάνω στο #4862). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-value-only-credit.md`. LAB: εκκρεμεί.

## 21/12/2026 — Λίστα ιδιοκτήτη §1: μαζική αρχειοθέτηση με αιτιολογία και επαναφορά · AWAITING CI

Νέα archive-batch και unarchive-batch (έως 50, με αιτιολογία στο audit, όχι μόνο myDATA) και εργαλείο Claude. [Checkpoint](CHANGES/2026-12-21-purchase-archive-batch.md)
## 2026-12-21 — Claude: νέος προμηθευτής από ΑΦΜ (§4α)
- Branch `feat/claude-new-supplier-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-new-supplier.md`. LAB: εκκρεμεί.
## 2026-12-21 — Claude: ΤΜΧ→τεμάχιο, προειδοποίηση ποσότητας (§9)
- Branch `feat/claude-units-qty-warning-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-units-qty-warning.md`. LAB: εκκρεμεί.
## 2026-12-21 — Claude: αλλαγή τιμής/ΦΠΑ/κατάστασης ειδών (§5)
- Branch `feat/claude-product-price-update-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-product-update.md`. LAB: εκκρεμεί.
## 2026-12-21 — Αντιστοιχίσεις κωδικών προμηθευτή μέσω Claude (§6)
- Branch `feat/claude-set-supplier-mappings-20261221`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-21-claude-set-supplier-mappings.md`. LAB: εκκρεμεί.

## 21/12/2026 — REMOTE-RESILIENCE-01 / REMOTE-TOUCHPAD-01 · USER PASS (σύνδεση/σταθερότητα/διακοπή)

ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ · Ταμείο 1, 06:09–06:13, από κινητό, Agent 2.0.4, LIVE 2998ffa. Οι κινήσεις touchpad αναφέρθηκαν «οκ» χωρίς επιβεβαίωση ανά κίνηση. Το κενό δικτύου και η εναλλαγή εφαρμογής: NOT TESTED. Manual: [`docs/manual/remote-support/PASS.md`](../docs/manual/remote-support/PASS.md).

## 21/12/2026 — CLAUDE-MWS-01 · Λίστα ιδιοκτήτη μέρος 1 (μαζικό confirm, 30′, 200 γραμμές, αντιστοιχίσεις) · AWAITING CI

Μία έγκριση για πολλές προετοιμασίες. Λήξη επιβεβαίωσης 30′. Έως 200 γραμμές ανά τιμολόγιο. Αναζήτηση ειδών με σελίδες και με κωδικό προμηθευτή. Λίστα μόνιμων αντιστοιχίσεων. [Checkpoint](CHANGES/2026-12-21-claude-workstation-bulk-mappings.md)

## 21/12/2026 — Deploy blocker `PurchasePackRepair` (σελίδα Claude, ανάθεση ιδιοκτήτη) · AWAITING CI

## 21/12/2026 — Ορφανές γραμμές εγγράφου σε πρόχειρα αγοράς (1578259, 087887) · AWAITING LAB

Η διαγραφή γραμμής προχείρου έσβηνε μόνο τη γραμμή παραγγελίας και άφηνε ορφανό το συγχρονισμένο αντίγραφο στο έγγραφο. Η συμπλήρωση myDATA σταματούσε σιωπηλά. Τώρα η διαγραφή σβήνει και το αντίγραφο, και η συμπλήρωση καθαρίζει μόνο τα ορφανά αντίγραφα κενού προχείρου. Checkpoint: [`CHANGES/2026-12-21-purchase-draft-orphan-document-lines.md`](CHANGES/2026-12-21-purchase-draft-orphan-document-lines.md).

Από τις 22:22 UTC 20/12 κάθε deploy αποτυγχάνει: η runtime σχέση `PurchasePackRepair` δεν περιέχεται στον reviewed κατάλογο. Οι δείκτες επισκευής πάνε πλέον στο `StoreOperatorAudit`, και ένα βήμα εκκίνησης μεταφέρει τις 129 γραμμές με επαλήθευση πριν διαγράψει τον πίνακα. [Checkpoint](CHANGES/2026-12-21-pack-repair-unreviewed-relation.md)



## 21/12/2026 — PACK-REPAIR-01 · Deploy blocker (β): σημάδι pg_attver του Render · AWAITING CI

Το #4855 πέρασε τον έλεγχο σχέσης αλλά η σύγκριση στηλών απέρριψε το `pg_attver` που βάζει το Render. Δεκτό μόνο αυτό το ακριβές σημάδι. Checkpoint: [`CHANGES/2026-12-21-pack-repair-startup-catalogue.md`](CHANGES/2026-12-21-pack-repair-startup-catalogue.md).
## 21/12/2026 — PACK-REPAIR-01 · Deploy blocker: PurchasePackRepair στον ελεγμένο κατάλογο εκκίνησης · AWAITING CI

Τα deploy μετά τις 23:44 αποτυγχάνουν στην εκκίνηση επειδή ο νέος πίνακας δεν ήταν ελεγμένος· η παραγωγή μένει στο 53ead7e. Checkpoint: [`CHANGES/2026-12-21-pack-repair-startup-catalogue.md`](CHANGES/2026-12-21-pack-repair-startup-catalogue.md).
## 21/12/2026 — CLAUDE-MWS-01 · Νέα είδη και συγχωνεύσεις ειδών μέσω Claude · AWAITING CI

Ο Claude ανοίγει νέες καρτέλες ειδών (π.χ. για γραμμές τιμολογίου που δεν υπάρχουν στο κατάστημα) και συγχωνεύει 2–4 είδη. Χρησιμοποιεί τις native διαδρομές της Αποθήκης, με προεπισκόπηση και ρητό ναι. [Checkpoint](CHANGES/2026-12-21-claude-workstation-products.md)


## 20/12/2026 — PACK-REPAIR-01 · LIVE: 129 διορθώσεις συσκευασίας · αναμονή τιμολογίου AWAITING CI

129 γραμμές διορθώθηκαν LIVE (+2.103 τεμ., 37 κόστη, κεντρική γνώση). Επέκταση για αγορές σε αναμονή τιμολογίου (μόνο συσκευασία γραμμής). Checkpoint: [`CHANGES/2026-12-20-pack-repair-awaiting.md`](CHANGES/2026-12-20-pack-repair-awaiting.md).
## 20/12/2026 — Περιστατικό deploy 21:42–21:48 και σύντομη αναμονή κλειδώματος για αλλαγές σχήματος · ΑΝΑΜΟΝΗ CI

Ένα μακρύ χειροκίνητο SELECT κράτησε κλειδωμένους πίνακες στους οποίους η εκκίνηση της νέας έκδοσης ήθελε να κάνει αλλαγές σχήματος. Αυτό μπλόκαρε για 6 λεπτά τα αιτήματα της ενεργής έκδοσης. Οι εντολές σχήματος περιμένουν πλέον έως 5 s και ξαναδοκιμάζουν. [Checkpoint](CHANGES/2026-12-20-startup-ddl-lock-timeout.md).


## 20/12/2026 — CLAUDE-MWS-01 · Πληρωμή από ταμείο βάρδιας: βάρδια ανοιχτή για μέρες · AWAITING CI

Η αναζήτηση ανοιχτής βάρδιας κοίταζε μόνο 3 ημέρες πίσω. Πλέον κοιτάζει 31 και προειδοποιεί όταν μια βάρδια είναι ανοιχτή πάνω από 24 ώρες. [Checkpoint](CHANGES/2026-12-20-claude-workstation-cash-shift-lookback.md)

## 20/12/2026 — REMOTE-TOUCHPAD-01 · Απομακρυσμένη υποστήριξη: ποντίκι με το δάχτυλο όπως στο AnyDesk · AWAITING CI

Λειτουργία touchpad στο κινητό: το δάχτυλο κινεί ορατό δείκτη, πάτημα = κλικ, 2 δάχτυλα = δεξί κλικ ή κύλιση, διπλό πάτημα και κράτημα = σύρσιμο. Agent 2.0.4. Η διακοπή του LAB στις 23:22 οφειλόταν στο deploy του #4848 (οι συνεδρίες κρατιούνται στη μνήμη), όχι στο #4845. Checkpoint: [`CHANGES/2026-12-20-remote-touchpad-mode.md`](CHANGES/2026-12-20-remote-touchpad-mode.md).

## 20/12/2026 — PACK-REPAIR-01 · Διόρθωση φραγής εισόδου Platform Super Admin · AWAITING CI

Η προεπισκόπηση απορρίφθηκε για τον πραγματικό Super Admin (role OWNER). Checkpoint: [`CHANGES/2026-12-20-pack-repair-guard.md`](CHANGES/2026-12-20-pack-repair-guard.md).
## 20/12/2026 — CLAUDE-MWS-01 · Αποδείξεις παραγωγής (email αναφορών, εργάσιμη μέρα) · PRODUCTION EVIDENCE

Τα email αναφορών στάλθηκαν σε 3 καταστήματα χωρίς αποτυχίες. Η εργάσιμη μέρα επιβεβαιώθηκε στη Διαδόχου 19/12 (2.216,80 €, +25,49%). Το εργαλείο 11 (online/efood) αναβάλλεται, γιατί δεν υπάρχουν πραγματικά δεδομένα. Δοκιμές εγγραφών σε LAB: 7 PASS. Η πληρωμή από ταμείο βάρδιας απέτυχε και διορθώνεται στο #4841. [Checkpoint](CHANGES/2026-12-20-claude-workstation-prod-evidence.md)


## 20/12/2026 — REMOTE-RESILIENCE-01 · Απομακρυσμένη υποστήριξη: σταθερή σύνδεση και κινητό · AWAITING CI

Οι συνεδρίες έκλειναν από ένα μόνο κενό δικτύου (Agent χωρίς retry, `DEVICE_STOP`) ή όταν έκλεινε στιγμιαία η ροή του διαχειριστή. Agent 2.0.3 με επανασύνδεση έως 40″, server με περιθώριο 45″/60″, αυτόματη επανασύνδεση στην οθόνη ελέγχου και χρήση από κινητό (πληκτρολόγιο, μεγέθυνση, δεξί κλικ, κύλιση). Φυσική δοκιμή NOT TESTED. Checkpoint: [`CHANGES/2026-12-20-remote-resilience-mobile.md`](CHANGES/2026-12-20-remote-resilience-mobile.md).

## 20/12/2026 — CLAUDE-MWS-01 · Διόρθωση τιμολογημένων αγορών μέσω Claude · AWAITING CI

Μετά από αίτημα του ιδιοκτήτη, το Claude διορθώνει και τιμολογημένα τιμολόγια: ελεγχόμενη επαναφορά, διόρθωση, νέα οριστικοποίηση και επαναφορά σε «Τιμολογημένο». [Checkpoint](CHANGES/2026-12-20-claude-workstation-invoiced-correction.md)

## 20/12/2026 — CLAUDE-MWS-01 · Πληρωμή από ταμείο βάρδιας μέσω Claude · AWAITING CI

Η δοκιμή LAB έδειξε ότι η πληρωμή από ταμείο βάρδιας αποτύγχανε, γιατί το Claude δεν έστελνε το POS της ανοιχτής βάρδιας. Πλέον το βρίσκει, το δείχνει στην προεπισκόπηση και το στέλνει. [Checkpoint](CHANGES/2026-12-20-claude-workstation-cash-shift-payment.md)

## 20/12/2026 — ΚΑΠΝΟΠΟΛΙΣ (Entersoft μέσω e-invoicing): γραμμές από το πρωτότυπο · AWAITING LAB

Τα 29 κενά πρόχειρα της ΚΑΠΝΟΠΟΛΙΣ από 01/12 (περίπου 27.050 €) είχαν πρωτότυπο αλλά άγνωστη μορφή στηλών, σε 1–3 σελίδες. Νέος κεντρικός αναγνώστης Entersoft, που γράφει γραμμές μόνο αν συμφωνούν οι γραμμές, οι ομάδες ΦΠΑ, τα τυπωμένα σύνολα και το myDATA. Μία κεντρική επανάληψη για κενά πρόχειρα 1.1 από e-invoicing.gr. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-entersoft-einvoicing-lines.md`.


## 20/12/2026 — PACK-REPAIR-01 · Πάνελ διόρθωσης συσκευασίας στα Εργαλεία Platform Admin · AWAITING CI

Κουμπί/πάνελ για τα routes του #4840: προεπισκόπηση και εφαρμογή με hash. Checkpoint: [`CHANGES/2026-12-20-purchase-pack-repair-panel.md`](CHANGES/2026-12-20-purchase-pack-repair-panel.md).
## 20/12/2026 — PACK-REPAIR-01 · Κεντρική διόρθωση συσκευασίας εγκεκριμένων αγορών · ASSIGNED Claude · AWAITING CI

Κούτες γραμμένες ως 1 τεμάχιο σε 190 εγκεκριμένες γραμμές (5 καταστήματα): λάθος απόθεμα και κόστος. Νέα διόρθωση Super Admin με προεπισκόπηση, μία φορά ανά γραμμή, που γράφει και την κεντρική γνώση προμηθευτή. Checkpoint: [`CHANGES/2026-12-20-purchase-pack-repair.md`](CHANGES/2026-12-20-purchase-pack-repair.md).
## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ 59782 και πιστωτικό impact ΠΤΠ1 8592 · USER PASS

Συμπληρώνει το USER PASS των ΤΠΥ: το 59782 του ΚΑΤ γέμισε με «Συμπλήρωση από myDATA» (3 γρ., 82,55 € = myDATA), οπότε και τα 8 ΤΠΥ του ΜΟΥΧΑΛΗ από 01/12 είναι PASS. Επίσης USER PASS για το #4808: το ΠΤΠ1 8592 της Διαδόχου έχει 5 γρ., 22,22 € = myDATA. Οι εγγραφές AWAITING LAB για το #4808 κλείνουν. Manual: `docs/manual/invoices/PASS.md`. Checkpoints: `CHECKPOINTS/CHANGES/2026-12-20-epsilon-airtime-price-width.md`, `CHECKPOINTS/CHANGES/2026-12-19-impact-credit-alphanumeric-codes.md`.

## 20/12/2026 — Τελικό αποτέλεσμα: live έλεγχος και εμφάνιση κινητού

LIVE PASS για την προβολή χωρίς χειρόγραφα: Διαδόχου 19/12, +6,81 €. Ίδιο με τη χειροκίνητη συμφωνία. Διόρθωση διάταξης στο κινητό. [Checkpoint](CHANGES/2026-12-20-cash-final-result-layout.md).

## 20/12/2026 — CLAUDE-MWS-01 · Μαζική οριστικοποίηση προχείρων τιμολογίων αγοράς μέσω Claude · AWAITING CI

Έως 50 πρόχειρα ανά προεπισκόπηση, χωρίς αλλαγή γραμμών, μέσω του ίδιου native PATCH. Για τα 145 πρόχειρα της Αχαρνών 309. [Checkpoint](CHANGES/2026-12-20-claude-bulk-finalize-drafts.md)

## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ: γραμμές από το πρωτότυπο PDF · USER PASS

Τα ΤΠΥ καρτών χρόνου ομιλίας της ΜΟΥΧΑΛΗΣ (Epsilon, 2.1, ΦΠΑ 0) αποκτούν αυτόματα τις γραμμές του πρωτότυπου στο ίδιο πρόχειρο. Παραγωγή `9d25606` (#4809/#4815/#4820/#4828/#4833). Επιβεβαιώθηκαν 7 πρόχειρα (ΔΡΑΚΟΥ 59835/62067/62178, Διαδόχου 62218, ΚΑΤ 60873/62104/62194), με αθροίσματα ίσα με το myDATA. Ο χρήστης επιβεβαίωσε ότι οι γραμμές είναι σωστές. NOT TESTED: 59782 ΚΑΤ (δεν έχει περάσει ακόμη από τον συγχρονισμό) και η έγκριση των προχείρων. Οι προηγούμενες εγγραφές AWAITING LAB αυτής της ροής κλείνουν. Manual: `docs/manual/invoices/PASS.md`. Απλό PDF: `docs/manual/invoices/MyWorkStation_Odigies_TPY_Kartes_Xronou_2026-12-20.pdf`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-epsilon-airtime-price-width.md`.

## 20/12/2026 — Είσοδος Backoffice χωρίς προσυμπληρωμένο κωδικό · σύνδεσμος υποστήριξης σε ξένο κατάστημα · AWAITING CI

Κενά πεδία email/κωδικού στην είσοδο Backoffice (αφαιρέθηκε το `ChangeMe123!`) και σαφές μήνυμα όταν ο σύνδεσμος υποστήριξης δείχνει κατάστημα εκτός της τρέχουσας πρόσβασης. Checkpoint: [`CHANGES/2026-12-20-backoffice-login-support-link.md`](CHANGES/2026-12-20-backoffice-login-support-link.md).
## 20/12/2026 — CLAUDE-MWS-01 · `finalizeOnly` + LIVE αποτελέσματα τιμολόγησης Διαδόχου · AWAITING CI

45 τιμολόγια αγοράς Διαδόχου τιμολογήθηκαν μέσω Claude (LIVE PASS τιμολόγησης/διόρθωσης). Νέα επιλογή οριστικοποίησης χωρίς αλλαγή γραμμής, ώστε να μη ξαναϋπολογίζονται σύνολα (+0,01€ στο ΔΑΤ 36239). [Checkpoint](CHANGES/2026-12-20-claude-purchase-finalize-only.md)

## 20/12/2026 — Αναλυτική TORA/OKTO έναντι πωλήσεων POS · ΑΝΑΜΟΝΗ CI

Η αναλυτική συναλλαγών TORA/OKTO διαβάζεται γραμμή-γραμμή με ώρα και μοιράζεται στις βάρδιες. Κάθε συναλλαγή ταιριάζει με πώληση POS της ίδιας βάρδιας με όνομα κάρτας και ποσό. Όσες δεν βρίσκουν πώληση εμφανίζονται για έλεγχο στο τελικό αποτέλεσμα. [Checkpoint](CHANGES/2026-12-20-cash-tora-okto-analytic.md).
## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ: τιμή κάρτας 100 € · AWAITING LAB

Μετά το #4828 γέμισε το 62178 της ΔΡΑΚΟΥ (6 γρ., 232,14 €) και τα ΤΠΥ του ΚΑΤ 60873/62104/62194. Τα 62067 και 59835 έμειναν κενά, γιατί η τιμή της κάρτας 100 € τυπώνεται `100,00000` (στήλη 9 χαρακτήρων). Ο αναγνώστης τη δέχεται πλέον. Μία ακόμα κεντρική επανάληψη (V6, μόνο 2.1). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-epsilon-airtime-price-width.md`.

## 20/12/2026 — Δράκου: απενεργοποίηση 10 ειδών εισιτηρίων/ξυστών · CI PASS / εγκρίθηκε

## 20/12/2026 — Super Admin: πλωτά κουμπιά σε στενή οθόνη · #4829 LIVE PASS · Claude · AWAITING CI

[Checkpoint](CHANGES/2026-12-20-platform-launchers-narrow.md).## 20/12/2026 — Δράκου: απενεργοποίηση 10 ειδών εισιτηρίων/ξυστών · CI PASS / εγκρίθηκε

Η Δράκου δεν πουλά εισιτήρια ή ξυστά. Ένα one-shot startup script απενεργοποιεί τα 10 είδη που ήρθαν στα τμήματα 62/63 με την αντικατάσταση. Δεν διαγράφει τίποτα, τα τμήματα μένουν. [Καταγραφή](CHANGES/2026-12-20-drakou-deactivate-tickets-scratch.md)

## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ: έλεγχος καλούντος για πολλές γραμμές XML · AWAITING LAB

LIVE FAIL μετά το #4820: τα 3 ΤΠΥ της ΔΡΑΚΟΥ έμειναν κενά. Ο καλών κώδικας είχε δικό του έλεγχο για μία μόνο γραμμή XML, οπότε ο αναγνώστης δεν κλήθηκε. Τώρα ο καλών και ο αναγνώστης εφαρμόζουν τον ίδιο κανόνα. Μία ακόμα κεντρική επανάληψη (V5, μόνο 2.1). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-epsilon-airtime-caller-gate.md`.

## 20/12/2026 — Super Admin: λίστα καταστημάτων χωρίς επικάλυψη από τα πλωτά κουμπιά · Claude · AWAITING CI

#4825 LIVE PASS· νέο padding ανά αριθμό καταστημάτων. [Checkpoint](CHANGES/2026-12-20-platform-launchers-overlap.md).## 20/12/2026 — CLAUDE-MWS-01 · Εργάσιμη μέρα σε όλες τις αναφορές του Claude · AWAITING CI

Κανόνας ιδιοκτήτη: η μέρα ξεκινάει με την πρώτη πρωινή βάρδια και κλείνει με τη νυχτερινή του επόμενου πρωινού. Εφαρμόζεται σε ταμεία, συμφωνία, έξοδα και πωλήσεις του Claude. [Checkpoint](CHANGES/2026-12-20-claude-workstation-business-day.md)

## 20/12/2026 — CLAUDE-MWS-01 · Διόρθωση ορίων εργαλείων τιμολογίων (πρωτότυπα, βοηθός, διαγραφή γραμμής) · AWAITING CI

LIVE FAIL στο Διαδόχου (Μαντζίλας 17341): πρωτότυπα «πολύ μεγάλο», βοηθός διακοπή 30 s. Διόρθωση: timeout ανά κλήση, μεγαλύτερο όριο για πρωτότυπα, DELETE μόνο για γραμμή προχείρου. [Checkpoint](CHANGES/2026-12-20-claude-purchase-tools-limits.md)

## 20/12/2026 — CLAUDE-MWS-01 · Αποστολή αναφοράς PDF με email μέσω Claude · AWAITING CI

Το Claude ετοιμάζει αναφορά PDF και, μετά από «στείλε» του ιδιοκτήτη, τη στέλνει σε όλους τους καταχωρημένους παραλήπτες αναφορών, εκτός όσων έχουν ανακληθεί (απόφαση ιδιοκτήτη: χωρίς επιβεβαίωση παραλήπτη). Ξεχωριστό email ανά παραλήπτη. [Checkpoint](CHANGES/2026-12-20-claude-workstation-report-email.md)
## 20/12/2026 — Κουμπιά καταλόγου στη γραμμή εργαλείων · ένδειξη ολοκλήρωσης αντικατάστασης · CI PASS

Τα κουμπιά «Μεταφορά/Αντικατάσταση καταλόγου» μπαίνουν με portal στη γραμμή εργαλείων του Platform Admin. Όσο τρέχει η αντικατάσταση, η οθόνη ελέγχει την κατάσταση μέσω audit, ώστε να εμφανίζεται το αποτέλεσμα ακόμη κι αν χαθεί η απάντηση στο κινητό. [Καταγραφή](CHANGES/2026-12-20-catalog-tools-toolbar-status.md)

## 20/12/2026 — CLAUDE-MWS-01 · Τιμολόγηση και διόρθωση τιμολογίων αγοράς μέσω Claude · AWAITING CI · LAB NOT TESTED

Νέα εργαλεία: λεπτομέρειες τιμολογίου, μαζική Τιμολόγηση οριστικών (έως 50) και διόρθωση προβληματικών (προμηθευτής, γραμμές) με επιστροφή σε πρόχειρο ή ελεγχόμενη επαναφορά και νέα οριστικοποίηση. Επίσης πρωτότυπα τιμολογίου ως εικόνες και εκτέλεση του βοηθού τιμολογίων (προτάσεις μόνο). Πάντα prepare → `mws_confirm`, μέσω των ίδιων native routes. [Checkpoint](CHANGES/2026-12-20-claude-workstation-purchase-invoicing.md)

## 20/12/2026 — Super Admin «Χρεώσιμα modules» LIVE PASS (άνοιγμα/αποθήκευση LAB) + διόρθωση επικάλυψης κουμπιών · Claude · AWAITING CI

[Checkpoint](CHANGES/2026-12-20-store-paid-modules-ui-live.md).## 20/12/2026 — Επανάληψη ανάγνωσης μετά από αποτυχία λογαριασμού AI · ΑΝΑΜΟΝΗ CI

Όταν η ανάγνωση χειρογράφου αποτυγχάνει επειδή ο λογαριασμός AI της πλατφόρμας δεν έχει υπόλοιπο, καταγράφεται η αιτία και ο ιδιοκτήτης ή ο Super Admin μπορεί να ζητήσει μία νέα ανάγνωση με το κανονικό μοντέλο. [Checkpoint](CHANGES/2026-12-20-cash-paper-provider-account-retry.md).
## 20/12/2026 — Όνομα ταμία χαρτιού έναντι συστήματος · ΑΝΑΜΟΝΗ CI

Το τελικό αποτέλεσμα σημειώνει όταν το όνομα στο χειρόγραφο δεν ταιριάζει με τον χειριστή της βάρδιας στο σύστημα (πιθανή χρήση κωδικού άλλου υπαλλήλου). [Checkpoint](CHANGES/2026-12-20-cash-operator-name-check.md).

## 20/12/2026 — OPERATOR-ANOMALIES-01 email LIVE PASS · #4801/#4813 LIVE NOT TESTED · Claude

Ημερήσιο email Διαδόχου 19/12 με πραγματική ένδειξη = βάση. [Checkpoint](CHANGES/2026-12-20-operator-anomalies-email-pass.md).

## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ: XML με πολλές γραμμές συνόλου · AWAITING LAB

Μετά το #4815 γέμισε το 62218 της Διαδόχου (LIVE PASS, 4 γραμμές, 93,78 €). Τα 3 της ΔΡΑΚΟΥ και το 59782 του ΚΑΤ έμειναν κενά, γιατί το XML του myDATA έχει μία γραμμή συνόλου ανά κατηγορία εξαίρεσης ΦΠΑ. Ο αναγνώστης τις δέχεται πλέον όλες, αν το άθροισμά τους ισούται με το καθαρό. Μία ακόμα κεντρική επανάληψη (V4, μόνο 2.1). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-epsilon-airtime-multi-aggregate-xml.md`.

## 20/12/2026 — CLAUDE-MWS-01 · Προσωπικό μέσω Claude (ώρες, κόστος, % τζίρου) · AWAITING CI

Νέο εργαλείο `mws_workforce`: ώρες/υπερωρίες/ημέρες ανά εργαζόμενο από την προεπισκόπηση μισθοδοσίας του Workforce (χωρίς δημιουργία περιόδου), κόστος μισθοδοσίας, κόστος προσωπικού ως % του τζίρου και τζίρος ανά ώρα. [Checkpoint](CHANGES/2026-12-20-claude-workstation-workforce.md)

## 20/12/2026 — Λάθος γραφής στο χαρτί στο τελικό αποτέλεσμα · ΑΝΑΜΟΝΗ CI

Όταν τα έξοδα του χαρτιού διαφέρουν από το σύστημα αλλά τα μετρητά της βάρδιας συμφωνούν, η διαφορά εμφανίζεται ως λάθος γραφής και όχι ως έλεγχος. [Checkpoint](CHANGES/2026-12-20-cash-paper-writing-error.md).
## 20/12/2026 — CLAUDE-MWS-01 · Απόφαση ελέγχου βάρδιας μέσω Claude · AWAITING CI
## 20/12/2026 — Κάρτες έναντι τράπεζας (προεπισκόπηση, CASH_CONTROL) · ASSIGNED Claude · AWAITING CI

Ανέβασμα κίνησης τράπεζας → αντιστοίχιση πιστώσεων καρτών με EFTPOS βαρδιών ανά ημέρα. [Checkpoint](CHANGES/2026-12-20-card-vs-bank.md).## 19/12/2026 — Τελικό αποτέλεσμα συμφωνίας ταμείων · ΑΝΑΜΟΝΗ CI → AWAITING LAB

Το ημερήσιο email και το BackOffice δείχνουν το τελικό αποτέλεσμα ημέρας και ανά βάρδια. Λάθος μέτρημα ±10% σε οποιεσδήποτε βάρδιες της ημέρας. Η διαφορά παράδοσης χρεώνεται στη βάρδια που μέτρησε λάθος. Έλεγχοι για χειρόγραφο, EFTPOS, Netlink, OKTO, έξοδα και συμβάντα. Χειρόγραφα με λάθος ανάγνωση μήνα δεν απορρίπτονται. [Checkpoint](CHANGES/2026-12-19-cash-final-result.md).## 20/12/2026 — CLAUDE-MWS-01 · Απόφαση ελέγχου βάρδιας μέσω Claude · AWAITING CI

Νέο εργαλείο: το Claude ετοιμάζει απόφαση ελέγχου βάρδιας (αποδεκτό / λάθος μέτρησης / χρέωση χειριστή) και την καταχωρεί μέσω της native διαδρομής μόνο μετά από επιβεβαίωση του Ιδιοκτήτη, χωρίς διπλή εγγραφή. [Checkpoint](CHANGES/2026-12-20-claude-workstation-cash-review.md)

## 20/12/2026 — CLAUDE-MWS-01 · Αναφορά πωλήσεων Claude σε ώρα Ελλάδας · AWAITING CI

Η σύγκριση πωλήσεων απέτυχε στην παραγωγή γιατί δεν στέλναμε ζώνη ώρας Ελλάδας. Διορθώθηκε: πάντα `timeZone=Europe/Athens` και ωριαία κίνηση. Έξοδα και myDATA επιβεβαιώθηκαν στην παραγωγή. Απόφαση ιδιοκτήτη: η τράπεζα μένει εκτός. [Checkpoint](CHANGES/2026-12-20-claude-workstation-sales-athens.md)

## 20/12/2026 — ΤΠΥ ΜΟΥΧΑΛΗ: ταυτότητα από OCR κεφαλίδας · AWAITING LAB

Μετά το #4809 τα ΤΠΥ έμειναν κενά, γιατί το ΑΦΜ του εκδότη υπάρχει μόνο στην εικόνα. Ο αναγνώστης δέχεται πλέον την ταυτότητα που επιβεβαίωσε η λήψη (OCR των ίδιων bytes). Γίνεται ακόμα μία κεντρική επανάληψη (V3). Το ΠΤΠ1 8592 (#4808) γέμισε σωστά (5 γραμμές, 22,22 €). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-epsilon-airtime-tpy-lines.md`.

## 20/12/2026 — «Ανάλυση παράδοσης και χειρόγραφων»: σφάλμα regclass · AWAITING USER PASS

Το `existingAuditTables()` επέστρεφε στήλες τύπου `regclass` που το Prisma δεν διαβάζει, οπότε η ανάλυση βάρδιας αποτύγχανε σε όλα τα καταστήματα. Μετατροπή σε text. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-cash-investigation-regclass.md`.

## 20/12/2026 — Μετονομασία εργαζομένου φτάνει στις αναφορές πωλήσεων · AWAITING USER PASS

Το PUT της καρτέλας Workforce ενημερώνει πλέον και το συνδεδεμένο παλιό `Employee` και το όνομα χειριστή POS του καταστήματος βάσης. Αφορμή: η Ελένη (Διαδόχου) εμφανιζόταν ως «ΑΝΤΡΕΑΣ ΑΧΤΥΠΗΣ» στην Ανάλυση πωλήσεων. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-20-workforce-legacy-name-sync.md`.

## 19/12/2026 — Τελικό αποτέλεσμα συμφωνίας ταμείων · ΑΝΑΜΟΝΗ CI → AWAITING LAB

Το ημερήσιο email και το BackOffice δείχνουν το τελικό αποτέλεσμα ημέρας και ανά βάρδια. Λάθος μέτρημα ±10% σε οποιεσδήποτε βάρδιες της ημέρας. Η διαφορά παράδοσης χρεώνεται στη βάρδια που μέτρησε λάθος. Έλεγχοι για χειρόγραφο, EFTPOS, Netlink, OKTO, έξοδα και συμβάντα. Χειρόγραφα με λάθος ανάγνωση μήνα δεν απορρίπτονται. [Checkpoint](CHANGES/2026-12-19-cash-final-result.md).
## 20/12/2026 — CLAUDE-MWS-01 · Φάση 3β: έξοδα, προμηθευτές, myDATA · AWAITING CI

Νέα εργαλεία Claude `mws_expenses` (έξοδα ταμείου ανά προμηθευτή/χειριστή/ημέρα με ένδειξη κάλυψης), `mws_supplier_reports` (υπόλοιπα, πληρωμές, τιμολόγια, αγορές) και `mws_mydata_status`. Η μόνιμη σύνδεση επιβεβαιώθηκε σε πραγματικό deploy (19/12 23:52). [Checkpoint](CHANGES/2026-12-20-claude-workstation-phase3b.md)

## 19/12/2026 — ΤΠΥ καρτών χρόνου ομιλίας ΜΟΥΧΑΛΗ · AWAITING LAB

Τα 2.1 ΤΠΥ της ΜΟΥΧΑΛΗΣ (Epsilon) έμεναν με 0 είδη. Νέος κεντρικός αναγνώστης από το αποθηκευμένο PDF (ΦΠΑ 0, συμφωνία με σύνολο myDATA) και μία αυτόματη επανάληψη συμπλήρωσης στον συγχρονισμό για τα ήδη κενά πρόχειρα. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-epsilon-airtime-tpy-lines.md`.

## 19/12/2026 — CLAUDE-MWS-01 · Φάση 3α: αναφορά πωλήσεων με σύγκριση, αναφορές αποθήκης · AWAITING CI

Νέα εργαλεία Claude `mws_sales_report` (σύγκριση με προηγούμενη περίοδο, προηγούμενη εβδομάδα, πέρυσι) και `mws_inventory_report` (απόθεμα, κινήσεις, φθορές, αλλαγές τιμών, απογραφές, δελτία, παραστατικά). Διορθώθηκε η ψευδής ειδοποίηση «τερματικό offline» (όριο 60′, όχι για μη ενεργοποιημένα). [Checkpoint](CHANGES/2026-12-19-claude-workstation-phase3a.md)

## 19/12/2026 — Πιστωτικό impact με αλφαριθμητικούς κωδικούς · AWAITING LAB

Το ΠΤΠ1 8592 (Διαδόχου) δεν γέμιζε γραμμές, γιατί ο αναγνώστης δεχόταν μόνο αριθμητικούς κωδικούς (π.χ. απέρριπτε το `AR20101486`). Τώρα δέχεται πρόθεμα έως 4 γραμμάτων· οι υπόλοιποι έλεγχοι συμφωνίας μένουν ίδιοι. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-impact-credit-alphanumeric-codes.md`.

## 19/12/2026 — CLAUDE-MWS-01 · Φάση 2: ασυνήθιστες κινήσεις και υγεία καταστημάτων · AWAITING CI

## 19/12/2026 — Ασυνήθιστες κινήσεις χειριστών στο ημερήσιο email · ASSIGNED Claude · AWAITING CI

Προαιρετική ενότητα στην ημερήσια αναφορά μόνο για καταστήματα με ενεργό module. [Checkpoint](CHANGES/2026-12-19-operator-anomalies-daily-email.md).## 19/12/2026 — Πληρωμή POS σε πρόχειρο XML myDATA — USER PASS (Διαδόχου)

ΠΛΑΤΩΝ Α 73777/73727 συνδέθηκαν στο ίδιο πρόχειρο με την αρχική πληρωμή και φωτογραφία, χωρίς νέα χρέωση ή αγορά (παραγωγή `65c8923`). Κλείνει τα AWAITING των #4792/#4796. Manual + απλό PDF στο `docs/manual/invoices/`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-xml-draft-pos-payment.md`.## 19/12/2026 — Super Admin: οθόνη χρεώσιμων modules ανά κατάστημα · ASSIGNED Claude · AWAITING CI

Client-only οθόνη πάνω στο υπάρχον StorePaidModule API (ενεργοποίηση/τιμή/ημερομηνίες ανά κατάστημα). [Checkpoint](CHANGES/2026-12-19-store-paid-modules-ui.md).## 19/12/2026 — Πληρωμή POS σε πρόχειρο XML myDATA — USER PASS (Διαδόχου)

ΠΛΑΤΩΝ Α 73777/73727 συνδέθηκαν στο ίδιο πρόχειρο με την αρχική πληρωμή και φωτογραφία, χωρίς νέα χρέωση ή αγορά (παραγωγή `65c8923`). Κλείνει τα AWAITING των #4792/#4796. Manual + απλό PDF στο `docs/manual/invoices/`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-xml-draft-pos-payment.md`.## 19/12/2026 — CLAUDE-MWS-01 · Φάση 2: ασυνήθιστες κινήσεις και υγεία καταστημάτων · AWAITING CI

Νέα εργαλεία Claude: `mws_operator_anomalies` (διαβάζει το module της OPERATOR-ANOMALIES-01, χωρίς δεύτερη υλοποίηση) και `mws_store_health` (0 πωλήσεις/σιωπή, ανοιχτές βάρδιες >14 ώρες, εκκρεμείς πωλήσεις offline, τερματικά offline για Super Admin). [Checkpoint](CHANGES/2026-12-19-claude-workstation-phase2.md)

## 19/12/2026 — Πληρωμή POS σε πρόχειρο XML myDATA — USER PASS (Διαδόχου)

ΠΛΑΤΩΝ Α 73777/73727 συνδέθηκαν στο ίδιο πρόχειρο με την αρχική πληρωμή και φωτογραφία, χωρίς νέα χρέωση ή αγορά (παραγωγή `65c8923`). Κλείνει τα AWAITING των #4792/#4796. Manual + απλό PDF στο `docs/manual/invoices/`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-xml-draft-pos-payment.md`.

## 19/12/2026 — CLAUDE-MWS-01 · Μόνιμη σύνδεση Claude · AWAITING CI

Τα tokens του connector σφραγίζονται κρυπτογραφημένα (AES-GCM, κλειδί από το server secret) αντί να κρατιούνται στη μνήμη, οπότε τα deploys δεν αποσυνδέουν. Για Ιδιοκτήτη/Super Admin η native συνεδρία ανανεώνεται στο refresh. Κάθε κλήση επανελέγχει τη native συνεδρία. [Checkpoint](CHANGES/2026-12-19-claude-workstation-durable-tokens.md)

## 19/12/2026 — Ειδοποιήσεις διακοπής AI · ΑΝΑΜΟΝΗ CI

Το email προς τον Super Admin φεύγει όταν ο λογαριασμός OpenAI της πλατφόρμας μείνει χωρίς υπόλοιπο ή απορριφθεί το κλειδί. Στα logs καταγράφεται η αιτία της αποτυχημένης ανάγνωσης χειρογράφων. Οι ειδοποιήσεις LOW/EMPTY προς ιδιοκτήτες απαριθμούν τις λειτουργίες που διακόπτονται. Η επανάληψη χωρίς χρέωση μένει για χωριστή αλλαγή. [Checkpoint](CHANGES/2026-12-19-ai-unavailable-notices.md).
## 19/12/2026 — myDATA πρωτότυπα μόνο από την έναρξη καταστήματος · πρόχειρο XML μετά από 2 ημέρες — AWAITING CI/LAB

Branch `claude/mydata-originals-from-store-start-20261219`. Η ουρά περίμενε πίσω από ~37.000 παλιά (ΚΑΤ/ΠΑΝΟΡΜΟΥ/Ριζαρείου). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-originals-store-start.md`.

## 19/12/2026 — CLAUDE-MWS-01 · Φάση 1 ταμείων (βάρδιες, χειρόγραφα, συμφωνία) · AWAITING CI

Νέα εργαλεία Claude `mws_cash_shifts`, `mws_cash_paper_sheets` (με εικόνες) και `mws_cash_reconciliation` για ένα, πολλά ή όλα τα καταστήματα. Κανόνες: λάθος μέτρησης ≤10%, συνέχεια έναρξης, λάθος πρόσθεσης χειρογράφου, πωλήσεις με λογαριασμό άλλου χειριστή, χειρόγραφα που λείπουν. Tests με δεδομένα 18/12 Αχαρνών/Διαδόχου. [Checkpoint](CHANGES/2026-12-19-claude-workstation-cash-phase1.md)

## 19/12/2026 — Ανάλυση πωλήσεων: ημέρες/ώρες σε ώρα Ελλάδας · AWAITING CI

Το `Sale.occurredAt` είναι naive UTC. Η ομαδοποίηση ημέρας/ώρας στην Ανάλυση πωλήσεων μετέφερε τις πωλήσεις 00:00–02:00 στην προηγούμενη μέρα (79/1.270 στις 18/12) και έδειχνε ώρες UTC. Διορθώθηκε σε UTC→Europe/Athens. [Checkpoint](CHANGES/2026-12-19-sales-report-athens-day-grouping.md)

## 19/12/2026 — CLAUDE-MWS-01 · Βήμα 2: πρόχειρο τιμολογίου και πληρωμή προμηθευτή μέσω Claude · AWAITING CI / LAB NOT TESTED

Αναζήτηση προμηθευτή, ειδών και ανοιχτών τιμολογίων. Πρόχειρο τιμολογίου αγοράς από φωτογραφία και καταχώρηση πληρωμής προμηθευτή, πάντα σε δύο φάσεις (προεπισκόπηση → `mws_confirm` με έγκριση χρήστη), μία εκτέλεση χωρίς διπλή εγγραφή, χωρίς απόθεμα και χωρίς οριστικοποίηση. Ίδια native δικαιώματα. [Checkpoint](CHANGES/2026-12-19-claude-workstation-drafts-step2.md)

## 19/12/2026 — OPERATOR-ANOMALIES-01 · USER PASS Διαδόχου Παύλου (πραγματικό κατάστημα)

Module ενεργό στο ΠΕΡΙΠΤΕΡΟ ΔΙΑΔΟΧΟΥ ΠΑΥΛΟΥ ΕΕ (0 €, απόφαση ιδιοκτήτη). Χωρίς module → μήνυμα· με module → αριθμοί 5 χειριστών ίδιοι με βάση. NOT TESTED: άρνηση χειριστή, πραγματική ένδειξη, daily email. [Manual](../docs/manual/operator-anomalies/PASS.md).

## 19/12/2026 — Πληρωμή POS σε πρόχειρο XML: χειριστής POS — USER FAIL → AWAITING CI/LAB

Branch `claude/xml-draft-pos-receipt-operator-20261219`. Μετά το #4792 οι πληρωμές Α 73727/73777 (Διαδόχου) καταγράφηκαν, αλλά η σύνδεση με το πρόχειρο απέτυχε (FK requestedByUserId για STORE_OPERATOR). Διόρθωση null για χειριστή. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-xml-draft-pos-payment.md`.

## 19/12/2026 — OPERATOR-ANOMALIES-01 · LAB PASS (περιορισμένο) · αποθήκευση συνδρομής LIVE PASS

Καρτέλα στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ: αριθμοί ίδιοι με τη βάση. NOT TESTED: άρνηση χειριστή, κατάστημα χωρίς module, ένδειξη με ≥2 χειριστές, daily email. Η αποθήκευση συνδρομής Super Admin (#4794) δουλεύει. [Manual](../docs/manual/operator-anomalies/PASS.md).

## 19/12/2026 — CLAUDE-MWS-01 · Διόρθωση ανακάλυψης connector Claude · PR CI PASS / AWAITING DEPLOY

Το Claude απέρριψε τη διεύθυνση με «Couldn't find an MCP server» (USER 15:49). Τα μη πιστοποιημένα probes στο `/claude-workstation/mcp` (GET/HEAD/POST, και με κάθετο στο τέλος) δίνουν πλέον 401 με OAuth challenge αντί για 405. [Checkpoint](CHANGES/2026-12-19-claude-workstation-discovery-fix.md)

## 19/12/2026 — Αποθήκευση συνδρομής Super Admin: όριο χρόνου συναλλαγής · LIVE FAIL → fix AWAITING CI

Η αποθήκευση συνδρομής απέτυχε (Prisma 5.124 ms > 5.000 ms) μετά την προσθήκη του module `OPERATOR_ANOMALIES` στον κατάλογο. Fix: timeout 30 s στη συγκεκριμένη συναλλαγή. [Checkpoint](CHANGES/2026-12-19-commercial-license-save-timeout.md).

## 19/12/2026 — Μεταφορά καταλόγου: ΦΠΑ με κωδικό Kiosk, χωρίς override καταστήματος · CI PASS

Η παλιά μεταφορά διάλεγε τμήμα μόνο από το ποσοστό και έγραφε override καταστήματος. Τώρα χρησιμοποιεί την ίδια αντιστοίχιση με την αντικατάσταση, δείχνει όσα είδη δεν αντιστοιχίζονται και δεν τα μεταφέρει, και δεν γράφει override. [Καταγραφή](CHANGES/2026-12-19-catalog-transfer-kiosk-vat.md)

## 19/12/2026 — Πληρωμή POS σε πρόχειρο XML myDATA — AWAITING CI/LAB

Branch `claude/mydata-xml-draft-pos-payment-20261219`. USER FAIL Διαδόχου ΠΛΑΤΩΝ Α 73727 (409 «δεν συμφωνούν»): τα πρόχειρα XML δεν έχουν job. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-xml-draft-pos-payment.md`.

## 19/12/2026 — Δράκου ← Διαδόχου · αντικατάσταση καταλόγου ΕΚΤΕΛΕΣΤΗΚΕ · DB VERIFIED / ταμειακή NOT TESTED

Owner σελίδα Claude, `STORE-CATALOG-REPLACE-01`. Η εκτέλεση έγινε στις 07:14: τα είδη έγιναν από 8.085 σε 6.835, δημιουργήθηκαν τα τμήματα 62/8 και 63/9, το απόθεμα είναι 0 και δεν υπάρχει καμία ασυμφωνία ΦΠΑ. Το audit snapshot κρατά τα 8.085 παλιά είδη. Με το #4788 (live `3cf642b`, 08:37) καθαρίστηκαν μία φορά τα 6.835 πλεονάζοντα overrides ΦΠΑ καταστήματος, ώστε οι διορθώσεις τμήματος στο BackOffice να φτάνουν στο POS. Το MYBLU GOLDEN είναι πλέον 15/24% στο POS, ενώ η Διαδόχου έμεινε ανέγγιχτη. Οι εγγραφές των #4777/#4788 μπήκαν κατά λάθος στο παλιό `ACTIVE_WORK_2026.md`. Εκκρεμούν επί τόπου: POS refresh, δοκιμή ταμειακής (MYBLU 24%, 62, 63), απογραφή. [Εκτέλεση](CHANGES/2026-12-19-catalog-replace-drakou-executed.md) · [Overrides](CHANGES/2026-12-19-catalog-replace-store-vat-override.md)

## 19/12/2026 — myDATA ταυτοποίηση impact / e-invoicing — AWAITING CI/LAB

Branch `claude/mydata-identity-impact-einvoicing-20261219`. Αριθμός impact με πρόθεμα σειράς, OCR κεφαλίδας για e-invoicing, ένας επανέλεγχος (33 υποψήφια). Checkpoint: `CHECKPOINTS/CHANGES/2026-12-19-mydata-identity-impact-einvoicing.md`.

## 19/12/2026 — OPERATOR-ANOMALIES-01 · Ασυνήθιστες κινήσεις χειριστών (χρεώσιμο module) · ASSIGNED Claude · CI PASS · DEPLOYED `963f72d` · AWAITING LAB

Branch `feat/operator-anomalies-module-20261219` (PR #4789, `654e3a7`). Νέο module `OPERATOR_ANOMALIES` ανά κατάστημα, καρτέλα BackOffice, read-only endpoint πάνω στο `PosSaleActionAudit`. Daily email σε επόμενο PR. LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-19-operator-anomalies-module.md).

## 19/12/2026 — Epsilon Digital μορφή 8: κεντρική ταυτοποίηση κεφαλίδας · AWAITING CI

Branch `claude/epsilon-digital8-identity-central-20261219`. Η ανάγνωση κεφαλίδας πρώτης σελίδας (πριν μόνο Πανόρμου/Νοέμβριος, 31 PDF επιτυχώς) γίνεται κεντρική για τον εκδότη 999211633 / μορφή 8, με μία επανεξέταση των 61 αποτυχιών ταυτοποίησης. [Checkpoint](CHANGES/2026-12-19-epsilon-digital8-identity-central.md).

## 19/12/2026 — Νο 1 · Πρώτο νυχτερινό backup 03:00 · BACKUP PASS / RESTORE NOT TESTED

Το cron backup επανενεργοποιήθηκε στις 18/12 22:55 με έγκριση ιδιοκτήτη. Το backup των 03:00 Αθήνας ολοκληρώθηκε σε 6 λεπτά (2,7 GB), χωρίς 5xx και χωρίς σφάλματα κλειδώματος στα ταμεία. Εκκρεμεί η δοκιμαστική επαναφορά. [Checkpoint](CHANGES/2026-12-19-backup-first-nightly-pass.md).

## 19/12/2026 — Κεντρικό πρόχειρο XML myDATA όταν δεν κατεβαίνει πρωτότυπο (τιμολόγια + πιστωτικά) · AWAITING CI

Branch `claude/mydata-xml-draft-fallback-20261219`. Γενίκευση της εφεδρείας Epsilon σε κάθε τελική αποτυχία εκτός ταυτοποίησης, σε παραστατικά χωρίς link (μετά από 2 ημέρες) και στα πιστωτικά 5.1/5.2. Από 01/12/2026, έως 10 ανά κατάστημα ανά συγχρονισμό, όλα τα καταστήματα. Χωρίς έγκριση/αποθήκη/φορολογικά. [Checkpoint](CHANGES/2026-12-19-mydata-xml-draft-fallback-credits.md).
## 19/12/2026 — Epsilon σελίδα προβολής → πρόχειρο από XML myDATA · USER PASS (Λυκόβρυση)

Έκδοση παραγωγής `23294bb` (#4780). Ο αυτόματος συγχρονισμός δημιούργησε πρόχειρα για ΤΔΑ 8452, Ζ10-ΤΔ 33029, Λ 669 και τρία παλαιότερα Epsilon· ο ιδιοκτήτης επιβεβαίωσε ότι είναι σωστά. NOT TESTED: προμηθευτής/είδη μέσα στο πρόχειρο, έγκριση. Πιστωτικά 5.x χωρίς πρόχειρο (σκόπιμα). Manual + απλό PDF. [Checkpoint](CHANGES/2026-12-18-mydata-epsilon-viewer-xml-draft.md).

## 18/12/2026 — Νέο ενεργό μητρώο · DOCS + CI POLICY / AWAITING CI

Branch `claude/active-work-2026-12-split`. Νέο `ACTIVE_WORK_2026-12.md` με σύνδεσμο προς το προηγούμενο. Ο έλεγχος checkpoint του CI, το test του, το `AGENTS.md` και τα δύο pilot workflows δείχνουν πλέον εδώ. Καμία αλλαγή εφαρμογής. [Checkpoint](CHANGES/2026-12-18-active-work-new-file.md).

## 26/12/2026 — Δώρα με 0,01 €: κλείνει και το δεύτερο σημείο κόστους · ASSIGNED Claude · AWAITING CI

Branch `fix/token-gifts-posting-cost-20261226`. Η προστασία της 24/12 (#4969) έλειπε από την κύρια εγγραφή κόστους στην καταχώριση αγοράς. Κεντρικά, για όλα τα καταστήματα. Μία φορά: κόστος 5 καρτελών (Δράκου 2, Ριζαρείου 1, Αχαρνών 2). LAB NOT TESTED. [Checkpoint](CHANGES/2026-12-26-token-gifts-posting-cost.md)

## 26/12/2026 — Πρόχειρα από τα στοιχεία myDATA μέσω Claude · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/claude-mydata-xml-drafts-20261226`. Έγκριση Χρήστου 26/12/2026.

### Πρόβλημα

Παραστατικά πριν από 01/12/2026 που δεν κατεβαίνει το πρωτότυπό τους έμεναν στη Θυρίδα χωρίς πρόχειρο. Το κουμπί «Πρόχειρο από στοιχεία myDATA» υπήρχε μόνο στο BackOffice. Η «κάλυψη myDATA» πρότεινε λήψη που δεν μπορούσε να βοηθήσει και έδειχνε ως ελλείποντα και όσα είχε ήδη περάσει το ταμείο.

### Αλλαγή

- Νέο εργαλείο `mws_prepare_mydata_xml_drafts`: έως 20 παραστατικά ανά φορά, με προεπισκόπηση και `mws_confirm`. Καλεί την ίδια ενέργεια με το κουμπί· κρατά ημερομηνία, αριθμό και ΜΑΡΚ, και συμπληρώνει γραμμές όπου τις έχει το XML. Και πιστωτικά, μόνο με ρητό `includeCredits`.
- `lib/mydata-entered-purchases.js`: εντοπίζει αγορά που έχει ήδη περαστεί με άλλον τρόπο (ψηφία αριθμού με ΑΦΜ ή ποσό, ή ΑΦΜ με ίδιο ποσό και κοντινή ημερομηνία). Η κάλυψη τη δείχνει και το εργαλείο την εξαιρεί, και ξανά τη στιγμή της εκτέλεσης.
- Η κάλυψη προτείνει το νέο εργαλείο όταν οι λήψεις του πρωτοτύπου έχουν εξαντληθεί.

### Όρια

- Καμία αυτόματη εισαγωγή παλιών παραστατικών· ο κανόνας από 01/12/2026 μένει όπως είναι.
- Κανένα AI, καμία χρέωση, κανένα απόθεμα, καμία οριστικοποίηση. Το κουμπί στο BackOffice δεν αλλάζει.
- Χωρίς αλλαγή στη χρήση για τα καταστήματα, άρα χωρίς νέο οδηγό PDF.

### Tests

`claude-workstation-originals.test.js`, `mydata-entered-purchases-postgres.test.js`.

## 26/12/2026 — Παλιό τιμολόγιο δεν αλλάζει το τρέχον κόστος · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/older-invoice-cost-20261226`. Έγκριση Χρήστου 26/12/2026.

### Πρόβλημα

Έξι τιμολόγια Οκτωβρίου–Νοεμβρίου 2026 της Διαδόχου πέρασαν στις 26/12 χωρίς κίνηση αποθήκης. Η οριστικοποίηση έγραψε τα παλιά κόστη πάνω στα τρέχοντα (51 καρτέλες). Επιπλέον το οριστικό παραστατικό πήρε την ημερομηνία καταχώρησης, άρα οι αναφορές θα έβλεπαν τις παλιές τιμές ως τελευταία αγορά.

### Αλλαγή (κεντρικά, όλα τα καταστήματα)

- Τιμολόγιο με ημερομηνία παλιότερη από άλλη καταχωρισμένη αγορά του ίδιου είδους δεν αλλάζει το κόστος. Ισχύει στην κύρια εγγραφή και στη διόρθωση συσκευασίας. Το κόστος είναι ανά εταιρεία, άρα μετρούν οι αγορές όλων των καταστημάτων της. Την ίδια ημέρα ισχύει η σειρά καταχώρησης· λάθος μελλοντική ημερομηνία αγνοείται.
- Τιμολόγηση ολόκληρου τιμολογίου χωρίς αποθήκη, με αιτιολογία: δεν αλλάζει γνωστό κόστος και το παραστατικό κρατά την ημερομηνία του τιμολογίου.
- Μία φορά (`diadoxou-old-invoice-costs-20261226`): 49 κόστη στην προηγούμενη τιμή τους, μόνο αν έχουν ακόμη ακριβώς την τιμή των έξι τιμολογίων, και σωστή ημερομηνία στα έξι παραστατικά. Οι προηγούμενες τιμές επαληθεύτηκαν με αποτύπωμα που είχε κρατηθεί πριν από την καταχώρηση.

### Όρια

- LE COQ LEMON SPRITZ (0 €) και ΒΕΡΓΙΝΑ ΚΟΥΤΙ 500ML (0,3938 €) κρατούν το νέο κόστος, γιατί το παλιό ήταν λάθος.
- Επιλεκτική εξαίρεση γραμμών από την αποθήκη: το κόστος ενημερώνεται όπως πριν. Κανονικές καταχωρήσεις: η ημερομηνία του οριστικού παραστατικού μένει όπως ήταν.
- Απόθεμα, τιμές πώλησης και ποσά τιμολογίων δεν αλλάζουν. Χωρίς νέο οδηγό PDF.

### Tests

`purchase-order-reopen.test.js` (έξι περιπτώσεις με πραγματική οριστικοποίηση), `owner-diadoxou-costs-postgres.test.js`.

## 26/12/2026 — Ακυρωμένη αγορά δεν μένει στα απλήρωτα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/cancelled-purchase-not-payable-20261226`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-26-cancelled-purchase-not-payable.md`.

## 27/12/2026 — Πολλά τιμολόγια φωτογραφημένα σαν ένα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/combined-invoices-duplicate-20261227`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-combined-invoices-duplicate.md`.

## 27/12/2026 — Έναντι σε τιμολόγιο μόνο από myDATA · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/advance-mydata-invoice-20261227`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-advance-mydata-invoice.md`.

## 27/12/2026 — Διπλή πληρωμή σε κλειστή βάρδια · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/duplicate-payment-closed-shift-20261227`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-27-duplicate-payment-closed-shift.md`.
## 2026-12-27 — Ταμπελάκια προσφορών (POS ετικέτες)
- Branch `promo-shelf-tags`. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-27-promo-shelf-tags.md`. Μόνο ανάγνωση· PDF για καταστήματα.

## 28/12/2026 — InvoicePass: σύνδεση προγράμματος καταστήματος (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-link-20261228`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-link.md`.

## 28/12/2026 — InvoicePass: αυτόματη ενημέρωση προγράμματος (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-update-20261228`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-update.md`.

## 28/12/2026 — InvoicePass: διάβασμα ειδών και αγορών από το Kiosk Manager (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-read-20261228`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-read.md`.

## 28/12/2026 — InvoicePass 1.4: Τιμοκατάλογος και παρτίδες από τα τιμολόγια του MyWorkStation (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/invoicepass-items-20261228`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-orders.md`.

## 28/12/2026 — InvoicePass 1.5: καρτέλα «Ακρίβυναν» και αλλαγή λιανικής (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-prices-20261228`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-prices.md`.

## 29/12/2026 — InvoicePass 1.6: παράθυρο τιμής που ανοίγει μόνο του (μόνο ΚΑΤ) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/invoicepass-price-window-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-28-invoicepass-prices.md`.

## 29/12/2026 — InvoicePass 1.7: πολλά καταστήματα και διάβασμα myDATA από το Kiosk Manager · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-stores-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-stores.md`.

## 29/12/2026 — InvoicePass: πελάτες χωρίς κατάστημα στο MyWorkStation · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-clients-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-clients.md`.

## 29/12/2026 — InvoicePass 1.8: μήνυμα για την ομαδική μετά την αλλαγή τιμών · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-message-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-message.md`.

## 29/12/2026 — InvoicePass 1.9: τιμολόγια από φωτογραφία, Viber και κινητό με QR · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-photos-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-photos.md`.

## 29/12/2026 — InvoicePass 1.10: λήψη από το myDATA πριν διαβάσει · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-mydata-fetch-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-mydata-fetch.md`.

## 29/12/2026 — InvoicePass 1.11: οι φωτογραφίες εμφανίζονται μόνες τους · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-photo-refresh-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-photo-refresh.md`.

## 29/12/2026 — InvoicePass 1.12: επιλογή κάρτας και μνήμη ανά προμηθευτή · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-match-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-choices.md`.

## 29/12/2026 — InvoicePass 1.13: πέρασμα τιμολογίου από φωτογραφία · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-photo-pass-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-photo-pass.md`.

## 29/12/2026 — Νέα είδη χωρίς barcode από τα πρόχειρα τιμολόγια · ASSIGNED Claude · AWAITING LAB

Branch `feat/products-from-drafts-20261229`. ΠΑΝΟΡΜΟΥ: 660 πρόχειρα, άδεια αποθήκη. [Checkpoint](CHANGES/2026-12-29-products-from-drafts.md)

## 29/12/2026 — InvoicePass 1.14: άνοιγμα νέου είδους στο Kiosk Manager και τιμολόγια κατευθείαν από το myDATA · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-new-item-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-new-item.md`.

## 29/12/2026 — InvoicePass 1.15: αυτόματα κάθε 4 ώρες, myDATA και φωτογραφίες Viber · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-auto-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-auto.md`.

## 29/12/2026 — InvoicePass 1.16: τιμολόγια του MyWorkStation χωρίς φωτογραφία, και ένωση σελίδων · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-central-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-central.md`.

## 30/12/2026 — Πιστωτικά χωρίς ανάλυση ΦΠΑ και επιβεβαίωση κάρτας · ASSIGNED Claude · AWAITING LAB

Branch `fix/panormou-credits-cards-20261230`. ΠΑΝΟΡΜΟΥ: 64 πιστωτικά. [Checkpoint](CHANGES/2026-12-30-value-credit-mydata-amounts.md)

## 29/12/2026 — InvoicePass 1.17: κάρτες από τον κωδικό του προμηθευτή, φάκελος φωτογραφιών ανά κατάστημα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-codes-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-codes.md`.

## 29/12/2026 — InvoicePass: διάβασμα φωτογραφιών με το Claude API, μόνο αν μπει κλειδί · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `feat/invoicepass-claude-reader-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-claude-reader.md`.

## 29/12/2026 — InvoicePass 1.18: το είδος βρίσκεται με το όνομα από τον φακό · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-find-by-name-20261229`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-29-invoicepass-find-by-name.md`.

## 30/12/2026 — InvoicePass 1.19: πέρασμα χωρίς επιλογή κάρτας όταν τα ξέρει το Kiosk Manager · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-trust-kiosk-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-trust-kiosk.md`.

## 30/12/2026 — InvoicePass: τα τεμάχια από τη συσχέτιση του Kiosk Manager · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/invoicepass-kiosk-pieces-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-trust-kiosk.md`.

## 30/12/2026 — InvoicePass 1.20: πέρασμα χωρίς «Ναι» (κλειστό από την αρχή) · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/invoicepass-kiosk-pieces-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-auto-pass.md`.

## 30/12/2026 — InvoicePass: όσα διαλέγει ο χρήστης μαζεύονται σε μία λίστα · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/invoicepass-one-list-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-one-list.md`.

## 30/12/2026 — Chat καταστήματος από τον σύνδεσμο Claude · USER PASS για ανάγνωση και αποστολή (Διαδόχου)

Branch `claude/connector-store-chat-20261230`. `mws_store_chat`, `mws_prepare_chat_message`. Απάντηση και PDF: NOT TESTED. [Checkpoint](CHANGES/2026-12-30-connector-store-chat.md)

## 30/12/2026 — InvoicePass 1.21: τιμή μονάδας, μήνυμα για πρόχειρα, μνήμη τεμαχίων · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-memory-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-memory.md`.

## 30/12/2026 — InvoicePass 1.22: διορθώνει μόνο του τα τεμάχια στο πρόχειρο · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-edit-line-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-edit-line.md`.

## 30/12/2026 — Κόστος από τη συνταγή για κάθε είδος με συνταγή · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/recipe-cost-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-recipe-cost.md`.

## 30/12/2026 — InvoicePass 1.23: δύο κάρτες με το ίδιο barcode · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/recipe-cost-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-twin-cards.md`.

## 30/12/2026 — myDATA: ευρετήριο προχείρων και ίσα τιμολόγια ίδιου προμηθευτή · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `fix/mydata-draft-index-same-amount-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-mydata-draft-index-same-amount.md`.

## 30/12/2026 — InvoicePass: όσα πέρασαν σε παρτίδα που έμεινε στη μέση δείχνουν «Πέρασε» · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/invoicepass-passed-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-twin-cards.md`.

## 30/12/2026 — Κενό πρόχειρο myDATA: κατεβαίνει μόνο του το πρωτότυπο · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/mydata-prefill-download-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-mydata-prefill-download-original.md`.

## 30/12/2026 — Κόστος από συνταγή: γράφεται σε κάθε παλιά τιμή · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/recipe-cost-round-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-recipe-cost.md`.

## 30/12/2026 — InvoicePass: τεμάχια πακέτου χωρίς ερώτηση · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-auto-pieces-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-auto-pieces.md`.

## 30/12/2026 — InvoicePass 1.25: λιανική ενός ποτηριού · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-cup-retail-20261230`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-30-invoicepass-cup-retail.md`.

## 30/12/2026 — POS-VOICE-SEARCH-01 · ανάληψη · /root

Ανάληψη για φωνητική αναζήτηση προϊόντος στο POS· ολοκληρώνεται με PASS μόνο μετά από LAB σε Chrome. Checkpoint: CHECKPOINTS/CHANGES/2026-12-30-pos-voice-search.md.

## 31/12/2026 — Claude: PUT κανόνα συνοδευτικού κατηγορίας · ολοκληρώθηκε

Branch `fix/native-put-category-companion`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-native-put-category-companion.md`.

## 31/12/2026 — InvoicePass 1.26: νέα προσπάθεια όταν δεν έρχεται μπροστά το Kiosk Manager · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-front-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-front-retry.md`.

## 31/12/2026 — InvoicePass: δεν ρωτά για τεμάχια που έβαλε το ίδιο · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-no-ask-auto-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-no-ask-auto.md`.

## 31/12/2026 — Claude module: τα 0 € δεν γίνονται ξανά 1.500 € · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude (module). Branch `fix/claude-setup-fee-prefill`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-claude-setup-fee-prefill.md`.

## 31/12/2026 — InvoicePass 1.27: κατάστημα χωρίς πρόσφατα τιμολόγια, φακός είδους · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-search-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-first-store.md`.

## 31/12/2026 — myDATA: παρόμοιο παραστατικό με άλλο ΜΑΡΚ δεν σταματά το πρόχειρο · MERGED #5191

Owner: σελίδα Claude (Πανόρμου). Η εγγραφή έλειπε από το #5191. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-mydata-different-mark.md`.

## 31/12/2026 — Ακύρωση εφάπαξ module ανά κατάστημα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude (module). Branch `feat/claude-setup-fee-cancel`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-claude-setup-fee-cancel.md`.

## 31/12/2026 — InvoicePass 1.28: ο φακός βάζει την κάρτα χωρίς λίστα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-lens-direct-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-lens-direct.md`.

## 31/12/2026 — InvoicePass 1.29: πεδίο που το σκεπάζει ξένο παράθυρο · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-focus-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-covered-field.md`.

## 31/12/2026 — InvoicePass 1.30: ημερομηνία που τη σκεπάζει άλλο παράθυρο · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-date-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-covered-date.md`.

## 31/12/2026 — InvoicePass 1.31: λίστα ειδών με πολλά αποτελέσματα · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-list-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-item-list.md`.

## 31/12/2026 — InvoicePass 1.32: η ίδια κάρτα πολλές φορές στη λίστα ειδών · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/invoicepass-samecard-20261231`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-same-card.md`.

## 31/12/2026 — POS-VOICE-QUANTITY-01 · ASSIGNED /root · AWAITING LAB
Φωνητική ποσότητα ανά γραμμή καλαθιού στο POS (branch `feat/pos-voice-quantity-20261231`). Checkpoint: CHECKPOINTS/CHANGES/2026-12-31-pos-voice-quantity.md.

## 31/12/2026 — InvoicePass 1.33: ο ίδιος προμηθευτής σε δύο κάρτες · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `claude/invoicepass-133`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-two-supplier-cards.md`.

## 31/12/2026 — InvoicePass 1.34: η μία παρτίδα μετά την άλλη · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `claude/invoicepass-134`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-chain.md`.

## 31/12/2026 — InvoicePass 1.35: δύο κάρτες προμηθευτή χωρίς πρόσφατα τιμολόγια · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `claude/invoicepass-135`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2026-12-31-invoicepass-supplier-code.md`.

## 31/12/2026 — POS-VOICE-QUANTITY-01 · ένδειξη φωνής και ψηφία χωρίς κενά · ASSIGNED /root · AWAITING LAB
Έγκριση ιδιοκτήτη για συγχώνευση του PR #5203· η ένδειξη «άκουσα …» και τα ψηφία χωρίς κενά. Checkpoint: CHECKPOINTS/CHANGES/2026-12-31-pos-voice-quantity.md.

## 01/01/2027 — Claude: εβδομαδιαίο πρόγραμμα βαρδιών · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude (module). Branch `feat/claude-shift-schedule`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2027-01-01-claude-shift-schedule.md`.

## 01/01/2027 — Βοηθός: ημερομηνία χωρίς έτος στην αλλαγή του χρόνου · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude (module). Branch `feat/claude-shift-schedule`. Λεπτομέρειες: `CHECKPOINTS/CHANGES/2027-01-01-assistant-new-year-period.md`.
