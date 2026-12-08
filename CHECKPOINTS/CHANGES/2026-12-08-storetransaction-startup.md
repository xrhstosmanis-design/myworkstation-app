# StoreTransaction catalogue and Render startup

Deploy #48032372137 rejected StoreTransaction at POS cash paper readiness. A read-only production catalogue comparison showed an exact match plus the trailing nullable numeric(12,2) `returnablePackagingOffset`. The existing reports-only cash paper profile now accepts that exact column during validation, preserving the enrolled manifest, existing guards and strict checks on other columns. No manual production schema write.

Focused local run: 17 passed and 35 native cases skipped. Existing native test now checks the new column through the real startup transaction and rejects a default or an unrelated ledger column. Full CI, release verification and LAB manager receipt for invoice PR #4605 pending.
