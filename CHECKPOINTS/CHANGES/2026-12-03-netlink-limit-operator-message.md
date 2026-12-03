# Netlink limit notice — 03/12/2026

PR #4480. Netlink confirmed that its rejection reason is reported in errorResponse.reason. Map matching limit responses to a controlled POS notice without exposing raw provider content. Maintain UNKNOWN and the existing no-retry behavior. Automated regression covers limit, unrelated 400, and 502. Real staging evidence and CI pending. No refund is authorized by the notice.
