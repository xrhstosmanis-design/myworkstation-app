# 25/11/2026 — REMOTE-RIZAREIO-INPUT-4248 / OWNER-DIRECTED CONTINUATION / BEFORE SOURCE

- Owner request: «ξεκίνα» after observed Remote Agent V2.0.2 Rizareiou live image OK but mouse/typing not working, terminated after ~5m58s.
- Existing retained owner of POS-ATTENDED-REMOTE-02 remains `feat/pos-attended-remote-20261103`; this branch is bounded continuation for #4248, not a reassignment of all remote features. Branch `fix/remote-rizareio-frame-freshness-20261125`, base main.
- Read-only prod AuthAudit: INVITED 19:42:34Z, POS_CONSENT 19:42:40Z, CONNECTED 19:42:40Z, STOP_DEVICE_STOP 19:48:38Z; no proof of manual STOP or fixed expiry. Attended `ttl:null`; short 15s heartbeat dead-connection safety must remain.
- Identified candidate source defect: Controller uses browser `Date.now()` against server `frame.at` to gate input `<5000ms`; cross-host clock skew can silently block commands. Need local frame-receipt freshness, bound to sequence changes; do not refresh stale frame just because SSE repeats unchanged frame. No retry of uncertain input.
- Related candidate: Windows RemoteCommandChannel exception cancels session -> DEVICE_STOP during finally; reason indistinguishable in audit. Needs separate scoped diagnostic/telemetry and tests; do not weaken stop / heartbeat.
- Scope: client Controller + narrow pure helper/tests for cross-clock skew, stale same-sequence, fresh update, fail closed. No production config, agent installation or live session, payments, FTEXT or fiscal changes.
- BEFORE-SOURCE status: no source edit yet; all PR/CI/Windows/physical acceptance NOT TESTED. Required full exact-head CI and owner-only Notepad physical test before production activation. Active work entry only, preserve other assignments.

## 02/12/2026 — continuation / main reconciliation / AWAITING LAB

Owner requested completion after reporting existing remote control unusable. Exact previous source b1f70b2361a4d0fb439aab25e088bf2db091233c has completed successful full MyWorkStation CI 45706820418 and Windows build 45706820479. Earlier in-progress reports are superseded for those runs only.

Reconciled current main 92a6608ab978fde31b269731966be5c9eb3610c9 into the existing PR #4250 branch. Only conflict was ACTIVE_WORK; retained complete main content and the four-line remote prefix. All eleven runtime/test source blobs remain identical to b1f70b2; new main source is preserved. Fresh full CI and Windows build are required for the combined revision before merge/release. Existing owner and original physical USER FAIL #4248 remain unchanged. No production deployment, Windows installation, invitation, desktop input or business operation occurred. Next: review combined exact-head checks, normal guarded release, then owner-installed matching Windows package and owner-only harmless Notepad acceptance.

### Review correction: frame age budget

A new concrete regression proves the candidate renewed a full five seconds at receipt even when the frame already spent 4990ms on the server (RED: isFresh remained true at the 5000ms total boundary). Subtract serverAgeMs from the local monotonic budget and observe at SSE receipt before awaiting the heartbeat, so heartbeat delay cannot renew eligibility. Same original five-second limit, invalid/repeated sequence behavior and no input replay retained. Physical USER FAIL remains OPEN. Earlier green b1f70b2 and combined 19acb5d CI cannot validate this additional change; require fresh full and Windows CI again.
