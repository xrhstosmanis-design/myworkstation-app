# Νέες ιδέες ν2 — Μέρος19 — Απομόνωση συνεδρίας / εγκατάσταση και LAB

## Τρέχον αποτέλεσμα — 06/12/2026 13:07 Europe/Athens

SCOPED LAB UI PASS μόνο για normal support-context αλλαγή με πραγματικό native-labeldialog ανοικτό, πλήρη απόσυρση και keyboard/manual επανάκτηση στο σωστόLAB. Barcodepersistence/positiveprinting/physicalZebra, λοιπάν2 και πλήρες κεντρικό BACKOFFICE-SESSION-01 παραμένουνOPEN. Δεν είναι γενικό session/fiscal/business PASS. Το αρχικό INSTALLED/AWAITINGLAB παρακάτω διατηρείται ως δημοσιευμένη πριν-τη-δοκιμήbaseline.

## Δημοσιευμένη baseline πριν τη δοκιμή

INSTALLED / AWAITING LAB. Συνέχεια [Μέρους18](2026-12-06-new-ideas-v2-18-document-boundary.md). Δεν είναι functional PASS. Πραγματικές read-only προϋποθέσεις παρακάτω πριν μία ελεγχόμενη αλλαγή σύνδεσης. /root παραμένει owner των ετικετών/barcode και της οριοθετημένης απομόνωσης παλιού Backoffice.

## Επιβεβαιωμένα μέχρι τώρα

- Claim PR4525/maincf87bd545 πριν source edit. Υλοποίηση PR4527 τελικόhead6140eab69e39fedf2112007df0983e06bd6acaec, merge70ca0821085eb166210096e34751f96191017367.
- Source CI11987/run47637198319: όλα5jobsSUCCESS, 7718tests/7714PASS/0FAIL/4optionalSKIP, recovery8/8PASS. Μεταξύ engineeringE2E: actuallabelisolation own200/same-company sibling403/foreign403, native N13barcode actualHTTP/SQL/POS/Audit με rollback/isolation/concurrency/stock-price-financialinvariants. Αυτά δεν είναι hostedLAB PASS.
- Τοπικά τελικά87targetedPASS/0FAIL/0SKIP, clientbuildPASS, independentreview, sourcecontracts observer διατηρήθηκαν. Κλείσιμο native dialogs πριν retirement και recoveryfocus μετά teardown. Καμία αλλαγή server auth/permissions/schema/stock/cash/fiscal/provider.
- Main CI11988/run47639369863 όλα5jobsSUCCESS. Κανονικό guardeddeploy4772/run47640733644,2/2SUCCESS. Renderdep-dcajstnlk1mc73ahokqg LIVE exact70ca0821085eb166210096e34751f96191017367, finished06/12 12:54:16Europe/Athens. Guardedhealthok/exact12:54:30. Ανεξάρτητο Renderlist_deploys συμφωνεί και normalbrowser tab52 /api/health εμφάνισεok=true/revision70ca0821085eb166210096e34751f96191017367. Κανένα manual/forceddeploy ή παράκαμψηCI.

## Read-only έλεγχος τιμολόγησης πριν πιθανή barcode fixture

06/12 PlatformAdmin στην ίδια ήδη έγκυρη SuperAdmin συνεδρία, δικό μας tab51 → Υπεύθυνος Εργαστηρίου → MYWORKSTATIONLAB → ΥπόλοιπαAIπελατών → MYWORKSTATIONLAB. Καμία αποθήκευση/εναλλαγήcheckbox/πίστωση/αγορά/AIκλήση. Η πραγματική οθόνη έδειξε χρέωσηAIπελάτηOFF και χρέωσητιμολογίωνOFF, πρόσθετηπροσαύξηση0, callfee0, invoicefee0. Η ίδια οθόνη εξηγεί ότι ο πάροχος παραμένει κόστοςMyWorkStation. Δεν χαρακτηρίζεται δωρεάν providerχρήση και δεν εκτίθεται πραγματικό υπόλοιπο παρόχου.

Η πηγή δείχνει πιθανό αυτόματο AI recheck μετάuploadOCR<65% και auto-preview σε νέο POS-sourceassistantwindow· ήδη ελαχιστοποιημένο connected ίδιοπαράθυρο αποκαθίσταται χωρίςνέακλήση, όχι γενικάκάθεreviewedjob. Δεν παρακάμπτονται χρεώσεις και δεν αλλάζουνρυθμίσεις. Οι πραγματικές τιμές/κατάσταση πρέπει να επιβεβαιωθούν ξανά πριν τέτοιακλήση.

## Επόμενο οριοθετημένο LAB βήμα μετά exact εγκατάσταση

Κανονικό PlatformAdmin → MYWORKSTATIONLAB → ΕΡΓΑΣΤΗΡΙΟΔΟΚΙΜΩΝ/storecmtpopbgo000trhb5ng9ytiru → ΠλήρεςBackoffice. Ιδιοκτήτης/χειριστήςUI: SuperAdmin. Τερματικό: remoteChrome, όχι φυσικόPOS. Session-test χωρίς είδος/ποσότητα/πληρωμή/stockpost.

Φρέσκια read-only παραγγελία με γνωστό INVOICED LAB-NO21-PACK-B-20261116 και native dialog ετικετών ανοικτό σε δεύτερη δική μας καρτέλα. Μία normalUI αλλαγή σύνδεσης από τη δική μας controllerκαρτέλα. Αναμενόμενο: πλήρης απόσυρση παλιούcommerce/modal, μόνοfence, διαθέσιμο/focusedΆνοιγμαBackoffice, καμία επαναφοράπαλιάςφόρμας όταν ξαναγυρίσει LABcontext. Με normalUI νέα σωστή LABπρόσβαση και ΆνοιγμαBackoffice ανακτάται φρέσκιασυνεπήςπροβολή. Δεν γράφεται/διαβάζεται χειροκίνηταtoken, δεν χρησιμοποιείται hiddenstate/storage/networkinjection.

Πριν εκτέλεση καταγράφονται πραγματικήέκδοση/ώρα/καρτέλες/ακριβήκατάσταση και σχετικάfreshreadmetrics. Μετά καταγράφεται μόνο ό,τι πραγματικάπαρατηρήθηκε. No-storage-event race παραμένει engineeringcoverage εάν δεν αναπαραχθεί φυσικά· δεν αποδίδεται ο αρχικός εξωτερικός sessionactor. Barcodepersistence/positivepreview/physicalZebra δεν κλείνουν από αυτή τη δοκιμή.

## Πραγματική baseline 06/12 12:56–12:58 Europe/Athens

Δικές μας καρτέλες51(controller) και53(viewer), κανονική PlatformAdmin πρόσβαση υφιστάμενου SuperAdmin ΧρήστοςΜάνης → MYWORKSTATIONLAB → σωστό ΕΡΓΑΣΤΗΡΙΟΔΟΚΙΜΩΝ/storecmtpopbgo000trhb5ng9ytiru → ΠλήρεςBackoffice. Καμία νέα εισαγωγή/ανάγνωση μυστικών. Δεν αγγίζονται άλλες καρτέλες/άλλα stores.

Controller51 επισκόπηση: μόνο1ενεργόταμείοMAIN, άνοιγμα22/11 11:51απόLABPOS2, cash/total/available6,90€, count3, κινήσεις3, τελευταία05/12 23:03. Έναρξη0, cards0, IRIS0, πληρωμές0, εισροές0, εκροές0, έξοδα0, μεταφορέςιδιοκτήτη0. Δεν δημιουργείται/κλείνει βάρδια ή δεύτεροterminal.

Viewer53 Παραγγελίες&Αγορές: ρητόinnerstoreΕΡΓΑΣΤΗΡΙΟΔΟΚΙΜΩΝ, περίοδος01/09–06/12, INVOICED4, net8,05/gross9,98. Ανοικτό γνωστό τελικό LAB-NO21-PACK-B-20261116 / LABNO21TESTB,1γραμμή, net4,80/gross5,95. SKU LAB-NO21-COMPARE-01, stock2, λιανική0, barcodeκενό. Όλαοικονομικάheader/ποσότητες/τιμές/αντιστοιχίσειςαμετάβλητα· δεν πατήθηκε αποθήκευση/επιστροφήγιαδιόρθωση/ακύρωση/email/οριστικοποίηση/τιμολόγηση/print.

NativeHTMLdialog ετικετών ανοικτό: πραγματικόDOM dialog.open=true καιmatches(':modal')=true, titleΠροτεινόμεναταμπελάκιατιμών. All1/RetailChanged0disabled/New0disabled, 1επιλογή/1είδος, σαφέςNO_CAPTUREμήνυμα, invalidEAN/price refusal: επιλογή/copies/previewdisabled. Αυτό παραμένει μόνο scopednegative/legacyobservation, όχιpositiveprintingPASS.

Η μία επόμενη ελεγχόμενη πράξη μετά δημοσίευσηbaseline είναι το normalUI ΕπιστροφήστοSuperAdmin στη δική μας51. Δεν υπάρχει item/qty/paymentmethod στη sessiontest. Μόνοauthauditμετάβαση, χωρίς καταχώριση businessdata. Ο πραγματικόςcaller/time/αντίδρασηdialogκαιrecovery θα γραφτούν στο επόμενο αποτέλεσμα. RawStockMovement/dbcounts/physicalprintδεν μετρήθηκαν από αυτήν τη read-onlybaseline και δεν συμπεραίνονται.

## Πραγματική εκτέλεση και αποτέλεσμα 13:02–13:07 Europe/Athens

Baseline PR4528 / head934ce0356772820747962860b0c62ebcff7ac1a0 / docsCI11989, run47641467242 (3SUCCESS / 2 documentation skips), merged86268a03c83df8c313c2372a12e7931fd580afe6 ΠΡΙΝ τη μία κανονική επιστροφή στο Super Admin. Runtime παρέμεινε exact70ca0821085eb166210096e34751f96191017367. Το νεότερο main είχε μόνο documentation.

1. Αμέσως πριν: δικό μας viewer53 ακόμη στον ανοικτό native διάλογο ετικετών, focus στο All1. Controller51, fresh refresh13:02, LAB / MAIN6,90 € / count3 / όλα τα λοιπά0 όπως στη baseline. Πάτημα «Επιστροφή στο Super Admin» ΜΙΑ φορά στο51, χωρίς επιχειρησιακό κουμπί ή επιθεώρηση credentials.
2. Viewer53 αμέσως μετά: AX μόνο «Η προβολή Backoffice διακόπηκε», μήνυμα απόσυρσης προηγούμενων δεδομένων και «Άνοιγμα Backoffice». Πραγματικό DOM: fenced=true, dialog[open]0, dialog:modal0, focusedLabel=ΆνοιγμαBackoffice. Το τιμολόγιο και οι εμπορικές φόρμες δεν ήταν πλέον διαθέσιμα στο AX. Controller51 επέστρεψε κανονικά στο Platform Admin με τον υφιστάμενο Super Admin, χωρίς νέα είσοδο ή παραχώρηση δικαιωμάτων.
3. Controller51: νέα κανονική πρόσβαση MYWORKSTATION LAB → σωστό ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ → Πλήρες Backoffice. Fresh13:04, MAIN ίδιο6,90 € / count3 / last05/12 23:03. Viewer53 παρέμεινε στο μήνυμα απόσυρσης ακόμη και με νέα LAB πρόσβαση: καμία αυτόματη αναβίωση παλιάς φόρμας.
4. Viewer53: Enter στο ήδη εστιασμένο «Άνοιγμα Backoffice», κανονική πλοήγηση στο /. Φρέσκια προβολή MYWORKSTATION LAB και σωστό support store. Καταστήματα → ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ → Άνοιγμα καταστήματος. Fresh13:05: MAIN count3 / κινήσεις3 / cash-total-available6,90 €, cards/IRIS/έξοδα/λοιπά0, τελευταία05/12 23:03. Δεν εμφανίστηκαν δεδομένα άλλης εταιρείας.
5. Επανανοιγμένη legacy Παραγγελίες & Αγορές με ρητό store LAB / 01Sep–06Dec / INVOICED: πάλι4 / net8,05 / gross9,98. Ίδιο LAB-NO21-PACK-B-20261116,1 γραμμή / net4,80 / gross5,95 / SKU LAB-NO21-COMPARE-01 / stock2 / λιανική0 / barcode κενό. Ο διάλογος ετικετών ανοίγει ξανά, με ίδιο All1 / Retail0 / New0 / NO_CAPTURE και ασφαλή άρνηση προεπισκόπησης λόγω EAN/τιμής. Κανένα save, stock post, ακύρωση, email, τιμολόγηση, print ή AI κλήση.

Αποδεικνύεται μόνο η συγκεκριμένη πραγματική ροή αλλαγής support context, απόσυρσης native διαλόγου, διατήρησης της απόσυρσης, επαναφοράς με Enter και επιτυχούς επανάνοιξης. No-storage-event pre-request race, late body/stream και same-identity renewal είναι engineering coverage, όχι πρόσθετα hosted βήματα. Raw network stop, DB counts, άλλοι λογαριασμοί ή χειριστές, Owner password login, χειροκίνητος αγώνας χρονισμού διαφορετικών εταιρειών και φυσικός εξοπλισμός δεν δοκιμάστηκαν εδώ. Οι τρεις παλιές καταστροφές και η τοπική επιστροφή POS δεν επαναλήφθηκαν.

Το ownership παραμένει στο περιορισμένο legacy invoice/document integration του /root όπως στο Μέρος17. Το κεντρικό BACKOFFICE-SESSION-01 και τα υπόλοιπά του παραμένουν OPEN με τον υφιστάμενο codex/backoffice-session-boundary-20261010. Το owned backofficeSessionBoundary.mjs έμεινε ανέπαφο. Δεν κλείνει αριθμημένη εργασία ή κεντρική λίστα και δεν μεταφέρονται άλλες αναθέσεις. Το manual docs/manual/backoffice-session/PASS.md ενημερώνει μόνο τη νέα επαληθευμένη χρήση και διατηρεί το ιστορικό10Oct.

## Οδηγίες χειριστών

Μονοσέλιδο ελληνικό PDF, οπτικά ελεγμένο: MyWorkStation_BackOffice_Allagi_Syndesis_2026-12-06.pdf,77000 bytes, SHA256116aa5514d00a81990967dc212d48cf81656a20ebad4612987fb929dbb601638, version0.
[Απλές οδηγίες](https://chatgpt.com/library?file_id=libfile_fde3_f-e827f99a2b008191b28bd1d6d2c406bd_4e0a05e3c33c819199604feb05d97bde&account_id=personal).

Περιγράφει το κανονικό Backoffice, τον έλεγχο λογαριασμού/καταστήματος, το «Άνοιγμα Backoffice» και Enter, την επανάνοιξη ήδη αποθηκευμένου παραστατικού και την αποφυγή τυφλής επανάληψης save/post. Οι παλιές καρτέλες χρειάζονται κανονική ανανέωση μετά από έλεγχο της κατάστασης.

## Ανεξάρτητη ένδειξη κόστους AI

Μετά την κανονική επιστροφή στο Platform Admin εμφανίστηκε «Υπόλοιπο AI μη διαθέσιμο Η πηγή κόστους δεν είναι διαθέσιμη. Έλεγξε τον λογαριασμό χρέωσης.» Αφορούσε μόνο το widget κόστους, όχι αποτυχία σύνδεσης. Η διαχείριση και η LAB πρόσβαση λειτούργησαν. Εσωτερική αναφορά cf2397f8-82a5-47ec-b8a2-d2b96af21ad1, document200 / no observed failed requests. Δεν έγινε provider cost check, AI κλήση, αλλαγή ρύθμισης, πίστωση ή αγορά για διάγνωση και δεν συμπεραίνεται δωρεάν χρήση. Οι ήδη παρατηρημένες LAB ρυθμίσεις invoice/customer billing OFF είναι ξεχωριστό read-only τεκμήριο, όχι αιτία ή διόρθωση του widget.

Επόμενο scope: υπάρχουσα ανάθεση barcode/labels, με φρέσκια πραγματική baseline και μοναδικά εικονικά δείγματα. Δεν έχει δημιουργηθεί ακόμη νέο τιμολόγιο, καρτέλα, κίνηση stock ή πληρωμή από τη σελίδα αυτή.
