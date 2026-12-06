# Νέες ιδέες ν2 — Μέρος18 — Default Backoffice document fence

Συνέχεια [Μέρους17](2026-12-06-new-ideas-v2-17-label-session.md). /root με υπάρχοντες βοηθούς, ίδιο ownership. Claim PR4525/maincf87bd545 πριν κάθε source edit. Υλοποίηση fix/legacy-backoffice-document-boundary-20261206. AWAITING CI / AWAITING LAB, όχι νέο functional PASS.

## Αιτία και οριοθετημένη αλλαγή

Το legacy purchase-orders API διάβαζε τρέχον global token και παρέκαμπτε scopedApi του main. Το commerce-root και imperative dialogs έμεναν ανεξάρτητα. Το πραγματικό LAB06/12 11:19–11:22 περιγράφεται στο Μέρος17: μετά νόμιμη read-only προβολή LAB εμφανίστηκαν άλλου store επιλογές κάτω από LAB header· καμία επιχειρησιακή μεταβολή και καμία απόδοση σε άλλη σελίδα.

Νέος client-only default-document guard πριν same-origin /api fetch, μετά response και body/json/text/blob/arrayBuffer/formData/clone/reader.read. Renewal-aware ταυτότητα επαναχρησιμοποιεί προηγούμενο readBackofficeContext, χωρίς να χρησιμοποιεί unverified claims ως authorization. Έλεγχος σε κάθε request δεν εξαρτάται από storageevent. Παλιές καθυστερημένες απαντήσεις δεν παραδίδονται μετά αλλαγή context. Εξωτερικά/static fetch μένουν ανέπαφα. Raw stream pipe/tee/asynciterator αρνούνται fail-closed· υπάρχοντες callers χρησιμοποιούν ordinary body methods/getReader.

Αλλαγή context/μη εξουσιοδοτημένη scoped συνεδρία αποσύρει όλο το παλιό document: ανεξάρτητο React commerce root unmount, host observer disconnect, root/dialogs hidden+inert, capture block παλιών ενεργειών, μόνο μήνυμα και νέα κανονική πλοήγηση. CSS καλύπτει και overlays που προσαρτώνται αργότερα. Δεν διαγράφει νέα credentials άλλης καρτέλας. Explicit verified login/companyswitch/exit/logout έχει συγχρονισμένο commit που αποσύρει πρώτα το παλιό document μέχρι υπάρχουσα navigation· δεν επαναχρησιμοποιεί legacy state με νέο token. Staff logout κρατά late-session protection.

Εγκατάσταση guard μόνο default Backoffice, πριν legacy installers. PlatformAdmin/POS/StoreMode/Chat/inspection/inventory/remoteassist/KAT/N40 routes αποκλείονται. Καμία αλλαγή backend, schema, production δεδομένων, stock/cash/payment/fiscal/provider ή permissions. Ταμπελάκια εξακολουθούν να απαιτούν τελική Τιμολόγηση, όπως αποδέχτηκε ο χρήστης.

## Έλεγχοι και ανοιχτά

Node20 targeted unit/mounted/session/staff regressions: 54PASS/0FAIL/0SKIP (26νέα unit/mounted). Client production build PASS, μόνο προϋπάρχουσα προειδοποίηση μεγάλωνchunks. git diff --check PASS. Ανεξάρτητο review waste_partner/cash_transfer χωρίς επιπλέον blocker. Πλήρες native CI και exact hosted αποδοχή εκκρεμούν. Περιλαμβάνονται αλλαγή token/user/support χωρίς storageevent, renewal, late response/error/body/clone/stream read, same-origin/cross-realmURL, atomic explicit commit, sticky retirement, δύο πραγματικά React roots και late imperative overlays. Τοπικά/CI δεν αποτελούν hosted αποδοχή.

Απαιτείται πλήρες source CI, main CI και exact guarded Render installation, έπειτα νέα σωστή LAB συνεδρία και read-only αποδοχή του fence με normal UI. Θετική barcode persistence/labels preview και φυσικόςZebra παραμένουν NOT TESTED. Καμία νέα fixture ή οριστικοποίηση/τιμολόγηση δεν έγινε αυτή τη συνεδρία. Προηγούμενες3καταστροφές και POS επιστροφή δεν επαναλαμβάνονται. Ξεχωριστή πρόταση μηδενικού replacement invoice δεν είναι εγκεκριμένη.

## CI11984 συμβατότητα observer — 06/12/2026

PR4527/head a212b03f41714100c58bd538b1f5ca8c7655db0a/run47633874341: τέσσεραjobsSUCCESS, build-and-testFAIL στο npm test. 7717tests/7710PASS/3FAIL/4optionalSKIP. Και οι3αποτυχίες ήταν οι υπάρχοντες sourcecontracts pre-kat-bulk-price-preview-v1:90, pre-kat-leaflet-import-v1:90, pre-kat-promotion-store-guard-v1:84, που μετρούν ακριβώς const purchaseOrdersHostObserver=new MutationObserver. Η ενσωμάτωση το είχε μετατρέψει σε προδήλωσηlet για ασφαλή retirementcallback.

Επαναφέρθηκε η ακριβής υπάρχουσα const δήλωση και προστέθηκε ξεχωριστή συγχρονισμένη stop closure μετά το observe. Το callback πριν αρχικοποίηση είναι noop, μετά αρχικοποίηση αποσυνδέει τον ίδιο μοναδικό observer. Κανένα contract/test δεν αφαιρέθηκε ή αποδυναμώθηκε και δεν προστέθηκε observer. Node20 επανάληψη των προηγούμενων54 και των τριών πλήρων contractfiles:86PASS/0FAIL/0SKIP. Απαιτείται νέο πλήρες CI πριν merge/install. Δεν έγινε LAB επιχειρησιακή πράξη ή εγκατάσταση αποτυχημένουhead.

Συμφιλίωση με νεότερο main20cd94bfc/PR4526 PriceChecker camera: διατηρήθηκαν αυτούσια η ανεξάρτητη υλοποίηση/το checkpoint της άλλης σελίδας και αμφότερες οι νέες εγγραφές ενεργού μητρώου. Μοναδική σύγκρουση ήταν τα ταυτόχρονα prepend στο Markdown, όχι source. Το νέο πλήρες CI πρέπει να ελέγξει το συμφιλιωμένο tree.

## Προσβασιμότητα επαναφοράς / native dialogs

Η ανεξάρτητη επανεπιθεώρηση εντόπισε πραγματικό keyboard recovery blocker: το capturekeydown ακύρωνε Tab από το παλιό focus ή BODY, χωρίς focus στο νέο κουμπί. Επιπλέον native modal dialog πρέπει να βγει από top layer ώστε να μη μένει inert η οθόνη επαναφοράς. Προστέθηκε κλείσιμο των dialog[open] πριν απόσυρση (fallback removal μόνο όταν close δεν υποστηρίζεται) και focus στο κουμπί ΜΕΤΑ το commerce teardown. Το close διατηρεί React-owned DOM έως unmount.

Νέο mounted regression ξεκινά παλιό focus, δοκιμάζει native-close branch και unsupported-close fallback, αναγκάζει teardown να ξαναεστιάσει παλιό στοιχείο και επαληθεύει τελικό recoveryfocus, ελεύθερο Tab εντός fence και αποκλεισμό παλιού Tab. JSDOM δεν χαρακτηρίζεται πραγματική native top-layer αποδοχή. Τελικά27νέα unit/mounted,87συνολικά targetedPASS/0FAIL/0SKIP, νέο client buildPASS. Ο προηγούμενος head47c777/CI11986 δεν είναι υποψήφιος εγκατάστασης αυτής της ολοκληρωμένης αλλαγής. Απαιτείται πλήρες CI στο νέοhead και hosted επανέλεγχος με ανοιχτό πραγματικό dialog ετικετών. Κανένα LAB επιχειρησιακό submit ή runtime activation ως τώρα.
