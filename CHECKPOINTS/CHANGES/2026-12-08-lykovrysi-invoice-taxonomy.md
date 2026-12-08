# Lykovrysi BackOffice invoice product classification

The final barcode check can report no catalog match again before creating a product. Repeated selection of the same product identity, including no identity, now retains pending category, subcategory and VAT department. An actual identity change still reloads taxonomy.

Local editor checks and full CI passed. PR #4605 was shipped with the Render startup repair in #4608. Production health confirmed revision `bb8cc5f58b1eacd70f6a0129e7cb1012e8e91cbd`.

Functional acceptance: user-confirmed on 2026-12-08 in the shared pending-work review. The reported test passed for category, subcategory and VAT department on first registration and reopening the item. The user supplied the acceptance result.
