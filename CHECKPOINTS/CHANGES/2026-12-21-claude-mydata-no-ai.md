# Claude connector: myDATA χωρίς χρέωση βοηθού — 21/12/2026

Κατάσταση: **AWAITING LAB** (μόνο τοπικές δοκιμές connector· CI εκκρεμεί). Αναφορά: `2026-12-21-mydata-credit-original-lines.md` (#4880).

## Τι προστέθηκε
- `mws_prepare_mydata_prefill` (έως 50 orderIds): προεπισκόπηση ανά πρόχειρο (αριθμός, προμηθευτής, MARK, σύνολο myDATA, γραμμές, αν υπάρχει αποθηκευμένο PDF) από
  `GET /api/commerce/documents/mydata/orders/:orderId/local-prefill`· εκτέλεση με `POST …/local-prefill` → `prefillStoredMyDataDraft` (τοπικοί αναγνώστες).
  Κανένα AiReaderJob, καμία κλήση AI/wallet. Φρουροί του prefillStoredMyDataDraft αμετάβλητοι (NEW, POS_OCR_DRAFT, reopenVersion 0, κενό πρόχειρο, IN_REVIEW).
  Αποτέλεσμα: lineCount, prefillSource ή prefillReason, σύνολο προχείρου για σύγκριση με myDATA. Audit: PURCHASE_MYDATA_PREFILLED (υπάρχον).
- `mws_prepare_mydata_sync` (rounds 1–5): κάθε γύρος = `POST /api/commerce/documents/mydata/sync-originals {rounds:1}` → `syncMyDataStore`
  με `req.mydataNoAiJobs=true`: acquireOriginal(createAiJob=false) και καμία προετοιμασία προχείρου με βοηθό (όπως χωρίς AI_READER).
  Ίδια επιλογή εκκρεμών (έως 3/γύρο, μαζί με attempt 3→4). Επιστρέφει originalsDownloaded/Failed και ανά παραστατικό originalFailureStage.
  Audit: MYDATA_ORIGINALS_SYNC_NO_AI. Σταματά νωρίτερα όταν δεν μένει εκκρεμές.
- Και τα δύο μόνο Ιδιοκτήτης/Super Admin (server: όχι staff/POS· connector: όχι STAFF), έλεγχος εταιρείας/καταστήματος.
- Η κανονική ροή «Λήψη από myDATA» και το κουμπί prefill του BackOffice δεν αλλάζουν συμπεριφορά (το flag υπάρχει μόνο στη νέα διαδρομή).

## LAB αποδοχής (ΔΡΑΚΟΥ cmw86fj7h000uo6g35hfqox8s)
- (1) ΠΤΔ26391 1070, 0 2936, ΠΤ 4182, 00Ζ 4002, 00Ζ 4087 → 4, 1, 4, 1, 1 γραμμές, σύνολα = myDATA.
- (2) 00ΠΔΓ 5090, 5223, 5245, 00ΠΕΓ 1331 κατεβαίνουν (attempt 4) και μετά συμπληρώνονται με το (1).
- Μηδενική χρέωση wallet. NOT TESTED μέχρι να γίνει.
