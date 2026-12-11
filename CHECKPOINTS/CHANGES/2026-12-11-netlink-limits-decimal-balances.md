# Netlink limits decimal balances

Production logs at 09:58 Athens show that the provider call returned and the prepayment check rejected the balances at the validation step, before comparison. The raw provider response was not available.

Accept documented balance fields with extra decimal precision and unambiguous comma decimals. Compare available credit in whole cents without rounding it up. Missing or ambiguous values and genuine shortfalls still block payment.

Seven focused tests passed. Production confirmation against the affected station is pending.
