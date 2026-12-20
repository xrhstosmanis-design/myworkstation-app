# 20/12/2026 — PACK-REPAIR-01 · Πάνελ στο Platform Admin → Εργαλεία · AWAITING CI

Branch `feat/pack-repair-panel-20261220`. Συνέχεια του #4840 (routes `purchase-pack-repair/preview|apply`, LIVE αλλά χωρίς κουμπί).
Νέο `client/src/components/platform/PurchasePackRepairPanel.jsx` στα «Εργαλεία»: επικόλληση γραμμών (`lineId,συσκευασία` ή JSON),
προεπισκόπηση (σύνολο τεμαχίων, κόστη, γραμμές εκτός με λόγο) και «Εφαρμογή» μόνο με το hash της προεπισκόπησης. Καμία αλλαγή server.
Δοκιμή: `server/test/purchase-pack-repair-panel.test.mjs` PASS τοπικά. LIVE NOT TESTED.
