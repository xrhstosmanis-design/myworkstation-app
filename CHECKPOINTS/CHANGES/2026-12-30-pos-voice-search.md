# POS-VOICE-SEARCH-01 — φωνητική αναζήτηση προϊόντος στο POS (30/12/2026)

Owner: /root · branch `feat/pos-voice-search-20261230` · Status: AWAITING LAB (CI and LAB NOT TESTED).

Scope: προσθήκη του υπάρχοντος `VoiceInputControls` (Web Speech API, el-GR, χωρίς αυτόματη υποβολή) στο πεδίο «Barcode, SKU ή αναζήτηση προϊόντος» του POS (`client/src/components/store/StorePosPanel.jsx`). Η φωνή γράφεται στο πεδίο αναζήτησης· η αναζήτηση γίνεται με το υπάρχον φίλτρο.

Changed: `client/src/components/store/StorePosPanel.jsx` (1 import, 1 component έξοδος στο search slot).

Not changed: barcode scanner logic (`scanOrSearch`), fiscal/payment/stock paths, server, auth, licensing.

Preserved: scanner input και Enter-scan, κουμπί καθαρισμού, online search fallback.

Known limits: φωνητική εισαγωγή ποσότητας δεν περιλαμβάνεται σε αυτό το σκέλος (το πληκτρολόγιο ποσότητας του POS χρειάζεται χωριστή χαρτογράφηση). Ο browser (Chrome) στέλνει τον ήχο στην υπηρεσία αναγνώρισης· απαιτείται HTTPS και άδεια μικροφώνου.

LAB acceptance (NOT TESTED): σε Chrome στο POS, πάτημα «Μίλησε», εκφώνηση ονόματος προϊόντος, εμφάνιση αποτελεσμάτων χωρίς υποβολή· άρνηση μικροφώνου δείχνει μήνυμα χωρίς σφάλμα στη ροή πώλησης.
