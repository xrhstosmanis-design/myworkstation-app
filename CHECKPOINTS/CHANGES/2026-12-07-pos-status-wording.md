# POS status wording — bounded continuation, 7 December 2026

Owner: /root, Drakou readiness continuation. Claim branch: `docs/drakou-pos-status-copy-claim-20261207`; source branch: `fix/pos-status-wording-20261207`.

## Problem and evidence

The Store Mode login fallback displays a fixed pilot label whenever browser terminal binding is absent. The sales panel independently displays a fixed pilot prefix. Neither string represents a server-controlled pilot/live flag. Browser terminal binding, operator terminal fallback and actual RBS writer availability are separate checks. Public source at `992f709c5dfbbf661920b21bfa1cafc55725a812` confirms the two strings in `client/src/components/store/StoreOperatorApp.jsx` and `client/src/components/store/StorePosPanel.jsx`.

## Authorized scope before source

Replace only the misleading static wording in those two existing UI locations. The login must accurately identify an unbound browser without claiming that receipts are enabled or disabled. The sales footer must retain the existing explanation of offline/non-fiscal sales and the existing dynamic RBS Writer ONLINE/OFFLINE indicator. Do not change rendering conditions, login/session/activation behavior, operator profiles, terminal resolution, permissions, licences, payment/fiscal execution, writer freshness, data or other store mappings. Existing independent owners and physical acceptance remain unchanged.

## Validation and release boundary

Read current ownership, public installation instructions and relevant terminal-binding evidence before source. Verify the inverse text-only diff, build the existing client and require the repository's full source CI and normal guarded release. A copy correction is not physical receipt/card acceptance. The actual local PC/Writer setup remains a separate operational step; its private diagnostics are not published in the public repository. No production transaction is part of this task. No new implementation-mirroring test is required for these literal-only changes.

Status: ASSIGNED / BEFORE SOURCE. Previous Drakou fiscal mapping release remains preserved; this task does not reopen or duplicate catalog import work. Next action: merge this bounded claim after applicable CI, then edit only the two literal UI messages.
