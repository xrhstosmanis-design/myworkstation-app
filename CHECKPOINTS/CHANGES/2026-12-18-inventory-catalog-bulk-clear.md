# 2026-12-18 — Inventory catalog bulk clear

Status: IMPLEMENTED ON BRANCH · AWAITING LAB · NOT DEPLOYED

The Inventory Archive now has a guarded store-scoped catalog-clear operation. It previews the selected store count, requires explicit confirmation, rejects a changed count, removes only that store's StoreProduct rows, preserves products still used by another store, and deactivates/releases barcodes only for orphaned products.

No production database action, import, deletion, migration or deployment was performed. Next step is the existing MYWORKSTATION LAB behavior test before any activation.
