# Netlink limits before payment

Owner /root, branch feat/netlink-pre-payment-limits-implementation. Claim #4640 merged at b7fd8ae.

The selected store's Netlink station supplies daily and weekly available balances in EUR. The POS checks the sum of server-stored card face values before cash confirmation or the sale checkout request. Missing or unusable provider balances block the new payment. Existing payment continuation, Vodafone replacement, and paid-card recovery retain their existing paths.

Local tests cover daily-only and weekly-only shortfalls, equality, invalid balances and provider failure. CI and LAB are pending. In LAB capture shift and payment baselines, verify zero payment for each blocked attempt, and verify exact balance, selected station and an ordinary basket without Netlink.
