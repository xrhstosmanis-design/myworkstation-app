# Netlink pre-payment limits — claim

**Ανάληψη 10/12/2026, /root, feat/netlink-pre-payment-limits — NOT TESTED.** Έλεγχος του ημερήσιου και εβδομαδιαίου διαθέσιμου υπολοίπου του επιλεγμένου σταθμού Netlink πριν από νέα πληρωμή στο POS. Ποσά σε ευρώ, όπως επιβεβαίωσε ο ιδιοκτήτης. Checkpoint: `CHECKPOINTS/CHANGES/2026-12-10-netlink-pre-payment-limits-claim.md`.

Provider contract: GET /client/limits, data.dayLimitBalance and data.weekLimitBalance in EUR. Compare the sum of card face values for the active checkout with both balances before the cash confirmation or EFTPOS charge. Preserve the existing continuation, recovery and issuance paths.

LAB pending: verify day-only and week-only insufficiency independently, equal balance, selected station and ordinary non-Netlink checkout. Capture payment and shift baselines and verify zero charge for blocked attempts.
