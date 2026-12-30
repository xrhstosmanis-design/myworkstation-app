# POS-VOICE-SEARCH-01 — φωνητική αναζήτηση προϊόντος στο POS (30/12/2026)

Owner: /root · branch `feat/pos-voice-search-20261230` · Status: AWAITING LAB (CI and LAB NOT TESTED).

Scope: προσθήκη του υπάρχοντος `VoiceInputControls` (Web Speech API, el-GR, χωρίς αυτόματη υποβολή) στο πεδίο «Barcode, SKU ή αναζήτηση προϊόντος» του POS (`client/src/components/store/StorePosPanel.jsx`). Η φωνή γράφεται στο πεδίο αναζήτησης· η αναζήτηση γίνεται με το υπάρχον φίλτρο.

Changed: `client/src/components/store/StorePosPanel.jsx` (1 import, 1 component έξοδος στο search slot).

Not changed: barcode scanner logic (`scanOrSearch`), fiscal/payment/stock paths, server, auth, licensing.

Preserved: scanner input και Enter-scan, κουμπί καθαρισμού, online search fallback.

Known limits: φωνητική εισαγωγή ποσότητας δεν περιλαμβάνεται σε αυτό το σκέλος (το πληκτρολόγιο ποσότητας του POS χρειάζεται χωριστή χαρτογράφηση). Ο browser (Chrome) στέλνει τον ήχο στην υπηρεσία αναγνώρισης· απαιτείται HTTPS και άδεια μικροφώνου.

LAB acceptance (NOT TESTED): σε Chrome στο POS, πάτημα «Μίλησε», εκφώνηση ονόματος προϊόντος, εμφάνιση αποτελεσμάτων χωρίς υποβολή· άρνηση μικροφώνου δείχνει μήνυμα χωρίς σφάλμα στη ροή πώλησης.

## Τοπικά τεστ (30/12/2026)
- `server/test/voice-input.test.js` και `voice-input-ui.test.js`: 9/9 PASS.
- 38 αρχεία τεστ που διαβάζουν το `StorePosPanel.jsx`: 154/154 PASS.
- `npm run build`: PASS.
- Δεν έγινε δοκιμή στο πραγματικό ταμείο· LAB: NOT TESTED μέχρι το deploy και δοκιμή σε Chrome.

## CI και διόρθωση διάταξης (30/12/2026)
- Το CI στο `038c097` απέτυχε στο `server/test/pos-modern-text-size.test.js` (682x512, FONT_20, «quick hit»)· το main είχε πράσινο CI.
- Το μικρόφωνο έγινε συμπαγές κουμπί μέσα στο πεδίο αναζήτησης (`compact`), για να μην αλλάζει το κείμενο της σελίδας.
- Τοπικά, το ίδιο τεστ αποτυγχάνει και χωρίς τις αλλαγές μου, με διαφορετικό σημείο αποτυχίας· το τεστ είναι ευαίσθητο στη διάταξη και δεν είναι αξιόπιστο για αυτή τη σύγκριση. Άρα το CI δεν έχει ακόμη πράσινη ένδειξη για αυτό το commit.
- Δεν γίνεται merge χωρίς πράσινο CI. LAB: NOT TESTED.
- Η θέση του μικροφώνου είναι inline στο κουτί αναζήτησης· το CSS-only overlay άφηνε το πεδίο σκάνερ κάτω από 150px στα 682px. Με inline θέση, το πλάτος του σκάνερ ταιριάζει με το main (`pos-modern-text-size` και τα 3 μεγέθη: PASS τοπικά, 12/12 μαζί με τα voice τεστ).
