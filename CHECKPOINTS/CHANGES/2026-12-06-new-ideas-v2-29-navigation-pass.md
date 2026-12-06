# Νέες ιδέες ν2 — Μέρος29 — Πλοήγηση scoped LAB PASS

Συνέχεια [Μέρους28](2026-12-06-new-ideas-v2-28-navigation-source.md), ίδιος owner/root και bounded dependency4/5. Νεότερο πραγματικό αποτέλεσμα06/12/2026,19:20–19:23 Europe/Athens. Κλείνει μόνο το συγκεκριμένο κενό περιεχόμενο μεταξύ Παραγγελιών/Προμηθευτών, όχι τις υπόλοιπες επτά εργασίες ή γενική πλοήγηση άλλων owners.

## Έκδοση και έλεγχοι

PR4545: head9b613841083d4cc39950a2f1e728f0d41b186d8d/fullCI12037/run47667787236 όλα5SUCCESS,7723tests/7719PASS/0FAIL/4optionalSKIP και8recoveryPASS. Main προχώρησε με ανεξάρτητα4535/4548. Συμφιλίωση244ce7f8c748d6f1ce3724b944cada5a0659d0ce με6e18ef09, μόνο σύγκρουση κορυφής ACTIVE και διατήρηση και των δύο αναθέσεων. Native10/10 ξανά. Full combinedCI12049/run47674103367 όλα5SUCCESS,7728tests/7724PASS/0FAIL/4optionalSKIP και8recoveryPASS. Οι actual OWNER/SUPER_ADMIN tests1894/1895 εκτελέστηκαν.

Merged0f4dd1f872bf802ee0442323f2f29e470176d384. FullmainCI12053/run47675721728 όλα5SUCCESS, ίδιες7728/7724/0/4 και8recoveryPASS, όχι αθροιστικά. Guard4791/run47677320118 όλα2SUCCESS: fullCI/freshness, rollback, trigger και exactproduction. Render dep-dcapdim8bjmc73av9h8g LIVE06Dec19:11:24. Ανεξάρτητη browserσελίδα /api/health:ok=true,version0.22.0+kat-test-pos,revision ακριβώς0f4dd1f872bf802ee0442323f2f29e470176d384.

Το προηγούμενο ανεξάρτητο docsdeploy6e18 update_failed δεν είναι η εγκατάσταση αυτής της διόρθωσης. Καμία force εγκατάσταση/cancel/rerun ή αλλαγή workflow. Το κανονικό release0f4dd ολοκληρώθηκε.

## Φρέσκια πρόσβαση και πριν

Η προηγούμενη BO14 αποσύρθηκε επειδή άλλαξε η σύνδεση. Το κανονικό Άνοιγμα Backoffice έδειξε προσωπικό Αχαρνών· δεν έγινε καμία ενέργεια σε εκείνο το κατάστημα. Με ασφαλή επανείσοδο SuperAdmin+2FA και ρητή επιλογή MYWORKSTATION LAB→ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ ανοίχτηκε φρέσκο πλήρες BO14. Θετικό banner SuperAdmin/LAB και selectedstore cmtpopbgo000trhb5ng9ytiru.

MAIN άνοιγμα06Dec16:35 LABPOS2, μία ενεργή βάρδια, cash/total4,75€, συναλλαγές1/κινήσεις1, τελευταία16:37. Έναρξη/cards/IRIS/expenses/inflows/outflows/owner0. Δεν συγκρίνεται με την παλιά βάρδια6,90€/3 του Μέρους26.

Barcode9906120600025 / SKU100028984 / product61f96ceb-e601-4fa0-bf04-e63937ac26f0: stock2,retail2,50€,lastpurchase06Dec15:55:50. ControlLAB-EXCEL-20260909-01/productb1466a68-c47b-47cc-9139-69e6f9f7f978:stock1,retail1,20€,lastdestruction05Dec23:19:47. SupplierLAB METER TEST/3b26251d-2ff6-45b2-99e7-a43964b62844:approved εταιρικό υπόλοιπο7,84€,αγορέςέτους10,85€. Εταιρικό σύνολο, όχι μέτρηση μόνο αυτού του terminal/store.

## Μία δοκιμή πλοήγησης και μετά

Ανοίχτηκαν πρώτα Προμηθευτές, ώστε να υπάρχει ο ίδιος ήδη δημιουργημένος πίνακας που προκαλούσε το παλιό FAIL. Τέσσερις κύκλοι Παραγγελίες→Προμηθευτές, χωρίς reload ανάμεσα στα βήματα. Σε κάθε ένα από τα8 βήματα διαβάστηκε φρέσκια renderedUI και DOMvisibility: Orders poVisible=true/scVisible=false, Suppliers poVisible=false/scVisible=true. Κανένα κενό περιεχόμενο. Ρητό selected LAB διατηρήθηκε. Δεν χρησιμοποιήθηκε χειροκίνητη αφαίρεση CSS ή appstate.

Μετά, φρέσκια αναζήτηση προμηθευτή κράτησε7,84€/10,85€. Νέα ανεξάρτητη αναζήτηση barcode κράτησεstock2/retail2,50€/lastpurchase15:55:50 και controlstock1/retail1,20€/ίδια timestamps. Το φρέσκο Ανανέωση βαρδιών κράτησε ίδιαMAIN4,75€/count1/movements1/last16:37 και όλα λοιπά0. Παρατηρημένες διαφορές των συγκεκριμένων πεδίων0.

Δεν έγινε posting, αλλαγή λιανικής, payment, stockmovement, upload, AIrequest, permission/config ή provider/fiscal πράξη. Δεν επαναλήφθηκαν τα ήδη τιμολογημένα01/02. Το υφιστάμενο άνοιγμα Orders μπορεί να καλεί fast-recoverPOST· δεν ισχυριζόμαστε απουσία όλων των POST. Δεν μετρήθηκε rawDB/ledgercount ή φυσικό scanner/εκτυπωτής. OWNER μόνο nativeintegration, hosted μόνοSuperAdmin. Δεν υπάρχει δεύτερη ενεργή βάρδια για terminalcontrol.

**Αποτέλεσμα: scoped πραγματικό LAB UI PASS της συγκεκριμένης πλοήγησης.** Τα προηγούμενα label/barcodePASS και όλα υπόλοιπα όρια των Μερών24/26 διατηρούνται. Backend/session άλλων owners δεν κλείνει.

## Οδηγίες και υπόλοιπα

Το docs/manual/invoices/PASS.md ενημερώνεται στο ίδιο PR με ακριβή διαδρομή/βήματα/όρια. Ο απλός δίσελιδος MyWorkStation_Barcode_Timologion_2026-12-06.pdf ενημερώθηκε και ελέγχθηκε οπτικά. Ίδια ταυτότητα libfile_fde3_f-163d55263c2c8191a9a6c65912a34ed7_4e0a05e3c33c819199604feb05d97bde,version2/backingfile_000000002a54821082d753810f4f3ac4. Local104908bytes/SHA2564a64bb27acf8e132cfa45a2ffbcdc94ae29c48102d9cb21ec07f5e212bcd7548,2pages και xattrsID/version2 verified. Η αποθηκευμένη enrichedεκδοχή129777bytes διαφέρει κανονικά από το localPDF.

Έγινε πλήρης στοχευμένη αναζήτηση τρεχόντων OPEN_WORK_TRACKER/PENDING_WORK: κανένα αντίστοιχο new-ideas-v2/po-native-hidden/συγκεκριμένης μετάβασης item. Δεν κλείνονται ευρύτερες αναθέσεις ούτε αναγεννώνται τα PDF τους χωρίς σχετική αλλαγή. Νεότερο authoritative status εδώ και στην κορυφή ACTIVE. Το ιστορικό KAT παραμένει ανέπαφο βάσει νεότερης πολιτικής. Υπόλοιπα: φυσική εκτύπωση/scanner, πραγματικόςPARTNER, μεταφορά δύο ενεργών ταμείων, πραγματικόςπάροχος και κατάλληλο zero-line exchange, όπως ήδη καταγεγραμμένα· καμία νέα ανάληψη.
