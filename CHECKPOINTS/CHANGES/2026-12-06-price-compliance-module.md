# Price Compliance Module — #4546

Status: OPEN / specification started 2026-12-06. No production changes or billing.

## Commercial terms
150 EUR net, one-time, no recurring charge. At 24% VAT: 36 EUR tax, 186 EUR gross. Existing module catalog, entitlement and billing; idempotent purchases; store scope and Enterprise treatment pending explicit decision. Existing Price Checker and labels unaffected.

## Official regulation and customer handover
- Official current rules: https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/
- Official legal framework: https://gge.mindev.gov.gr/tomeas-emporiou/thesmiko-plaisio-organomeno-emporio/
- Base decision 91354/2017 (B 2983), amendments 35952/2023 (B 2542) and 36567/2024 (B 2983) per Ministry page, checked 2026-12-06. Check subsequent amendments before release.
- Provide official regulation PDF/source link plus clearly separate practical Greek guide, accessible in module and included at activation. Record source/date/version. Never claim official certification or substitute guide for law.

## Rule requirements
Articles 2 and 2A–2C and applicable unit measurement provisions: gross retail price, product name, unit price when required, bold prices with unit price font at least 70% of retail price in applicable packaged goods labels. Unit price exceptions for kiosks, shops under 50 m² not selling bakery products, specific food/product thresholds and other statutory exceptions. Unknown shop area or item data must remain unresolved. Price checker does not generally replace shelf labels; specific frozen variable-weight exception has barcode, distance and signage conditions. Above 300 m² check required device count. Separate rules for promotions and regulated prices; review legal edge cases before release.

## Delivery sequence
1. Inventory source paths, existing billing and price/label pipelines; coordinate active label and scanner work.
2. Implement versioned rules, store policy and label state, central price change queue, permissions and audit.
3. Native BackOffice module UI, POS notifications, batch print and physical confirmation, current price checker integration, regulation download and guide.
4. Billing catalog and server entitlement; no real charge in LAB.
5. CI, exact release and LAB acceptance, role/store isolation, no regression or duplicate charges. No final PASS before actual LAB acceptance.
