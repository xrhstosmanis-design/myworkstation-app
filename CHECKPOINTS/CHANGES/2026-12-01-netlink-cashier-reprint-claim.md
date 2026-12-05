# 01/12/2026 — Netlink cashier reprint

Retained Netlink owner /root. Branch `codex/netlink-cashier-reprint-20261201`. The owner approved allowing a cashier to reprint the same saved voucher for their own completed transactions in stores using Netlink.

Scope is POS, same authenticated operator, company and store, completed voucher only, with an audit identifying the reprint and actor. Preserve existing privileged reprint, paid recovery authorization and all financial/provider guards. No new issue, payment, receipt or dispatch is involved in reprint. The reported HTTP 400 stays review-required pending provider confirmation.

Before source: publish this claim. Then verify actual HTTP and POS behavior, including different cashier/store denial and unchanged issuance. Production release remains pending.
