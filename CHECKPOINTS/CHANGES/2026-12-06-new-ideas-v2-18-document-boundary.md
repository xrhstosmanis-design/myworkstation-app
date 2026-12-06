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
