# 01/12/2026 — Paid Netlink replacement after failed recovery

Retained Netlink owner /root. Branch `codex/netlink-paid-replacement-20261201`. Owner authorized a POS replacement linked to the original sale, payment and receipt. Independent of cashier reprints in #4420.

Allow a privileged review for the latest dispatched provider attempt after an uncertain recovery. Bind explicit provider non-execution confirmation to that attempt and a new durable unique attempt, retain complete audit history, and atomically claim each replacement once. Store operator completes and prints from the same POS store. Preserve native payment and receipt evidence, scope, role, connection and refund guards. No new customer collection, fiscal receipt or real provider dispatch during testing.

Acharnon: initial and recovery requests returned HTTP 400, with no saved voucher. Provider-specific cause and confirmation for the latest attempt remain pending. Publish claim before source. Verify concurrency, stale confirmations, failed recovery followed by successful replacement and POS visibility on isolated fixtures before release.
