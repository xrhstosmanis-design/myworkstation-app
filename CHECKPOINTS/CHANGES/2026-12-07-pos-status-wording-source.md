# POS status wording — source verification, 7 December 2026

Owner: /root, `fix/pos-status-wording-20261207`. Before-source claim [#4571](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4571), merged `8e99522ed7342e31f2c0877f10a5d7ef3268350e` after applicable documentation CI success. [Scope and protected behavior](2026-12-07-pos-status-wording.md).

## Change

Three literal replacements in two existing components. An unbound Store Mode login now states that this PC has no assigned terminal and points to the existing activation link. The existing bound-terminal name/position stays unchanged. The sales footer now starts with an issuance heading instead of a fixed pilot label; the existing offline/non-fiscal explanation and dynamic Writer ONLINE/OFFLINE message stay unchanged.

## Verification

Node 20.20.2 production client build PASS. The first local build lacked the shared directory in the isolated sparse checkout; including the unchanged existing directory resolved that environment-only error. No dependency manifest or lockfile change. Independent whole-file inverse comparison confirms the only runtime changes are the three declared text literals. All conditions, handlers, requests, auth/session/terminal resolution, licence checks, fiscal mapping, Writer freshness, payment and transaction behavior are byte-identical outside those literals. Whitespace validation PASS. No implementation-mirroring test added for a text-only correction.

## Status and operational boundary

LOCAL BUILD / INDEPENDENT REVIEW PASS. Full source CI, main CI, guarded release and served wording verification pending at this source checkpoint. Physical terminal activation, Windows Writer communication, receipt and EFTPOS acceptance remain separate; no business or device operation is performed by this source change. No physical PASS is claimed. Private store diagnostic data and activation credentials are excluded from public artifacts. Existing catalog and other concurrent assignments remain preserved.

## CI follow-up — existing tests only

The initial PR head `7c3e5f66da6a5da75553d8d94831b15be03179c3` completed [CI 12126](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47760663426) with 7744 passing tests, two failures and four skips. Both failures are addressed without changing the reviewed runtime literals or any other production source.

The existing deleted-test-company chrome check still required the removed pilot heading. Its single positive text assertion now requires the issuance heading; all existing checks excluding the deleted test company and its redirects remain unchanged.

The existing Price Checker fixture fixed its report and quote time while its synthetic shelf observation used the host clock. After that fixed report time, the observation became newer than the quote, correctly producing REVIEW under the production freshness rule. The fixture now sets only its selected synthetic company/store/barcode observation to one minute before the report. The runtime condition `checkedAt >= observedAt`, expected PRINT_REQUIRED, later stale-quote REVIEW assertions and tenant-isolation assertions remain unchanged. This is a bounded test-clock correction, not a transfer of Price Checker ownership.

Node 20.20.2: existing platform test 5/5 PASS; existing fridge fixture with isolated in-memory PGlite 1/1 PASS, zero failures or skips. The isolated fixture had an empty DATABASE_URL and only a loopback HTTP listener. No production database, settings, dependencies or lockfiles changed. The new exact head still requires full PR CI, main CI and the existing guarded deployment; this follow-up does not claim release or physical acceptance.
