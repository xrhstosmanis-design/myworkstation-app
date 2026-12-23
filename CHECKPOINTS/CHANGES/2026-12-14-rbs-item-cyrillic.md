# Serialize Russian item descriptions for RBS Windows-1253 checkout

Owner /root · fix/rbs-item-cyrillic-20261214 · 14/12/2026 20:03 Athens · No 1 · PARTIAL

Three checkout attempts were rejected with RBS_CAPDRIVER_V1_MAPPING_REQUIRED at 19:52 Athens. The serializer threw before the fiscal request insert. The cancelled cart contained a Russian-language item description. Later sales of other items cannot validate this path.

Romanize Russian letters only in the outgoing SL description. Keep strict encoding elsewhere, validate expanded length and preserve slash handling, checkout data, payment routing, totals, VAT, barcode and retry gates. Never replay a payment. Review the printed spelling before deployment.

Before the change the regression failed with Character М is not supported by Windows-1253. After the change local RBS tests passed including rejection of unsupported characters, oversized expansions and invalid fields. A separate local PostgreSQL 18 synthetic fixture verified unchanged source text, stable cash and card command bytes and one CR. No fiscal device or provider was contacted. Pending CI, isolated fiscal LAB validation and production observation after authorized release.

No production writes, deployments, cron changes or backup runs. Rollback before release by discarding this branch.
