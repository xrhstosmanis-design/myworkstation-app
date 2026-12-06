# Νέες ιδέες ν2 — Μέρος19 — Απομόνωση συνεδρίας / εγκατάσταση και LAB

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
