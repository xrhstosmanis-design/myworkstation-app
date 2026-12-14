# Ticket balance from completed POS sales · #4649

14 December 2026 · /root · feat/ticket-pos-balance-4649 · OPEN / AWAITING LAB

The owner now wants a monetary balance without print counts. At opening, include the value of previously counted paper once. New openings enter a combined amount. Add unreversed machine credits and monetary corrections. Subtract the signed totals of completed ticket lines since the selected store's opening, including overrides, discounts and refunds. Ignore print transfers and their reversals. The physical machine counter may differ. Historical events remain untouched. Existing APIs retain their physical counters. No new transaction, migration, POS writer or fiscal action.

The previous LAB run verified one external synthetic credit and 100 printed tickets. POS sign-in did not complete. This change requires separate live verification. Prior deployed health 20a13036. Local isolated SQL, access and UI tests cover variable line totals, scope, refunds, replay, refresh and opening paper. Confirm in existing LAB that 300 credited minus 24 sold displays 276, then check a line at 0.60 and another at 6.00 on the same SKU. Preserve the second shift as control and compare before/after. No real store writes. Supersedes manual print entry for the monetary view. No manual PASS yet.

Read-only reconciliation also found sales of a second fare code. Include same-company, same-store transport denominations sharing the enrolled fare subcategory in the read projection, excluding unrelated products. Seven matching codes verified. Live acceptance pending.
