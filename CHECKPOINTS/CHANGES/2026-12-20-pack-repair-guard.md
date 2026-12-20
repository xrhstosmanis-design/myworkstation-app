# 20/12/2026 — PACK-REPAIR-01 · Διόρθωση φραγής εισόδου · AWAITING CI

LIVE FAIL 20/12/2026 21:58: η προεπισκόπηση από το Platform Admin απάντησε «Απαιτείται η είσοδος Platform Super Admin». Αιτία: η φραγή απέρριπτε κάθε token με role OWNER, αλλά ο λογαριασμός Platform Super Admin έχει role OWNER με isSuperAdmin. Τώρα απορρίπτεται μόνο η πρόσβαση υποστήριξης (`supportContext`). Δοκιμή `purchase-pack-repair.test.js` 5/5. Καμία εγγραφή δεν έγινε στο LIVE FAIL.
