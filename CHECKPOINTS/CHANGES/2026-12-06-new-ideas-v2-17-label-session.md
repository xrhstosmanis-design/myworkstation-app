# Νέες ιδέες ν2 — Μέρος17 — Έλεγχος ετικετών / legacy συνεδρία

Συνέχεια [Μέρους16](2026-12-05-new-ideas-v2-16-pos-return-result.md) και υπάρχουσας ανάθεσης ετικετών/barcode του /root. Owner παραμένει /root. Ο χρήστης ζήτησε συνέχεια του ελέγχου barcode και ετικετών. IN PROGRESS, καμία νέα business μεταβολή ή γενικό τελικό PASS.

## Πραγματικές read-only παρατηρήσεις 06/12/2026 11:19–11:22 Europe/Athens

Νέα ανεξάρτητη καρτέλα47 από κανονικό PlatformAdmin → MYWORKSTATION LAB → ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ/storecmtpopbgo000trhb5ng9ytiru. Επιτυχής ήδη ενεργή SuperAdmin συνεδρία, χωρίς νέα εισαγωγή/ανάγνωση μυστικών. MAIN6,90€/count3/τελευταία05/12 23:03 όπως προηγούμενη συνεδρία.

Στο ακριβές store και περίοδο01/09–06/12 εμφανίστηκαν4INVOICED δοκιμαστικά παραστατικά. Στο LAB-NO21-PACK-B-20261116 άνοιξε κανονικά Προτεινόμενα ταμπελάκια τιμών: Όλαταείδη1, Αλλαγέςλιανικής0/disabled, Νέαείδη0/disabled, σαφές μήνυμα απουσίας ιστορικούcapture. Το ένα είδος δεν έχει barcode/θετικήλιανική, οπότε επιλογή/αντίτυπα/προεπισκόπηση ήτανdisabled με αίτημα έγκυρουEAN13. Δεν επιχειρήθηκε παράκαμψη. Δεύτερο παλιόLAB31 δείγμα επίσης είχε μηEANbarcode/λιανική0. Καμία αλλαγή παλιού δοκιμαστικού είδους ή παραστατικού.

Κατά εναλλαγή φίλτρου FINAL, η διεύθυνση/εξωτερική προβολή παρέμεναν LAB αλλά η εμπορική φόρμα εμφάνισε προμηθευτές/κατάστημα Διαδόχου. Αμέσως διακόπηκαν οι ενέργειες. Κανένα POST/PATCH/DELETE/τιμολόγηση/stock/εκτύπωση από τη σελίδα. Εσωτερική αναφορά browser issue0e730ca7-880f-47b6-a96f-747400ae4f01, documentHTTP200/no failedrequests. Δεν αποδίδεται η αλλαγή σύνδεσης σε συγκεκριμένη άλλη σελίδα χωρίς τεκμήριο.

## Αιτία και οριοθετημένη διόρθωση πριν συνέχεια

Read-only διάγνωση root και βοηθού: legacy installPurchaseOrdersSuite ότανposContext=null διαβάζει τρέχον localStorage.token ανά fetch, έξω από το scopedApi/main sessionboundary. Το ανεξάρτητο commerce-root/imperative overlays δεν αποσύρονται από το main sessionProblem. Παρόμοια legacy transports δεν προστατεύονται μόνο με storageeventwatcher.

Αναλαμβάνεται το υπάρχον ανοικτό ζήτημα συνεδρίας Μέρους08 ως προϋπόθεση ασφαλούς ολοκλήρωσης labels: κοινό request fence μόνο στο κανονικό BackOffice document, πριν κάθε same-originAPI fetch και μετά ανάγνωση απάντησης, με immutable/renewal-aware context και απόσυρση ξεχωριστού commerce root/overlays μετά αλλαγή ταυτότητας. Καμία διεύρυνση δικαιωμάτων, παράκαμψη εταιρείας/store/fiscal, αλλαγή server auth ή παραγωγικής βάσης. Νέα κανονική είσοδος/νόμιμη αλλαγή εταιρείας και ισοδύναμη ανανέωση token πρέπει να διατηρούνται. PlatformAdmin/StoreMode/Chat/ειδικές route surfaces παραμένουν εκτός του νέου default-document fence.

Κλάδος υλοποίησης fix/legacy-backoffice-document-boundary-20261206. /root integration/entry/main, /root/waste_partner bounded transport helper+unit tests, /root/cash_transfer independent review/mounted regressions, /root/labels_barcode fixture σχέδιο και labels regression. Κώδικας μόνο μετά δημοσίευση αυτού του claim στοmain. Απαιτούνται before-request mutation χωρίςstorageevent, pendingresponse/parse αλλαγή, νόμιμη renewal, νέα κανονικήlogin/companyswitch και απόσυρση independentroot δοκιμές. Μετά πλήρεςCI/exactguardedinstall και νέο πραγματικόLABread-only retest. Καμία νέα business πράξη μέχρι αποκατάσταση συνεπούς προβολής.

Η ροή ετικετών παραμένει μετά τελική Τιμολόγηση όπως αποδέχτηκε ο χρήστης. Δεν προστίθεται εκτύπωση σε awaitingInvoice. Θετικήbarcode persistence/preview και φυσικόςZebra παραμένουνNOTTESTED. Η προηγούμενη πρόταση ξεχωριστού μηδενικού τιμολογίου αντικατάστασης δεν θεωρείται εγκεκριμένη από τη νέα εντολή labels και δεν εκτελείται.
