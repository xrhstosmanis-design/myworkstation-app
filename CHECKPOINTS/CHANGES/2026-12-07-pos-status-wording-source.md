# POS status wording — source verification, 7 December 2026

Owner: /root, `fix/pos-status-wording-20261207`. Before-source claim [#4571](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4571), merged `8e99522ed7342e31f2c0877f10a5d7ef3268350e` after applicable documentation CI success. [Scope and protected behavior](2026-12-07-pos-status-wording.md).

## Change

Three literal replacements in two existing components. An unbound Store Mode login now states that this PC has no assigned terminal and points to the existing activation link. The existing bound-terminal name/position stays unchanged. The sales footer now starts with an issuance heading instead of a fixed pilot label; the existing offline/non-fiscal explanation and dynamic Writer ONLINE/OFFLINE message stay unchanged.

## Verification

Node 20.20.2 production client build PASS. The first local build lacked the shared directory in the isolated sparse checkout; including the unchanged existing directory resolved that environment-only error. No dependency manifest or lockfile change. Independent whole-file inverse comparison confirms the only runtime changes are the three declared text literals. All conditions, handlers, requests, auth/session/terminal resolution, licence checks, fiscal mapping, Writer freshness, payment and transaction behavior are byte-identical outside those literals. Whitespace validation PASS. No implementation-mirroring test added for a text-only correction.

## Status and operational boundary

**TECHNICAL RELEASE VERIFIED / UI AUTH PENDING / AWAITING LAB.** The three reviewed literals are installed through exact descendant `90ab563bf7079deadbe3fabdcbfb735849f64193`; the final technical receipt is recorded below. Fresh authenticated UI visibility remains pending. Physical terminal activation, Windows Writer communication, receipt and EFTPOS acceptance remain separate; no business or device operation is performed by this source change. No physical PASS is claimed. Private store diagnostic data and activation credentials are excluded from public artifacts. Existing catalog and other concurrent assignments remain preserved.

## CI follow-up — existing tests only

The initial PR head `7c3e5f66da6a5da75553d8d94831b15be03179c3` completed [CI 12126](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47760663426) with 7744 passing tests, two failures and four skips. Both failures are addressed without changing the reviewed runtime literals or any other production source.

The existing deleted-test-company chrome check still required the removed pilot heading. Its single positive text assertion now requires the issuance heading; all existing checks excluding the deleted test company and its redirects remain unchanged.

The existing Price Checker fixture fixed its report and quote time while its synthetic shelf observation used the host clock. After that fixed report time, the observation became newer than the quote, correctly producing REVIEW under the production freshness rule. The fixture now sets only its selected synthetic company/store/barcode observation to one minute before the report. The runtime condition `checkedAt >= observedAt`, expected PRINT_REQUIRED, later stale-quote REVIEW assertions and tenant-isolation assertions remain unchanged. This is a bounded test-clock correction, not a transfer of Price Checker ownership.

Node 20.20.2: existing platform test 5/5 PASS; existing fridge fixture with isolated in-memory PGlite 1/1 PASS, zero failures or skips. The isolated fixture had an empty DATABASE_URL and only a loopback HTTP listener. No production database, settings, dependencies or lockfiles changed. The new exact head still requires full PR CI, main CI and the existing guarded deployment; this follow-up does not claim release or physical acceptance.

## Release attempt — full CI PASS, rollout blocked

The final source [PR #4572](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4572), head `c95a2a16890420a659f8fa332513b98258b20e83`, passed [full PR CI 12127](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47764198246) with all five jobs successful. Merge `855800b7818d625b96317543d7936188af7e3599` then passed [exact main CI 12128](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47766468083), again all five jobs successful: 7746 server tests passed, zero failed, four skipped, plus eight backup checks passed.

The existing [guarded deployment 4812](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47769573238) passed its exact CI and freshness checks and triggered that source normally. The new instance failed during startup with PostgreSQL `55P03` (lock not available) at the existing `StoreLifecycleFence` / cash-paper catalogue transition. This was an `EXCLUSIVE NOWAIT` lock collision, not a client-build or wording failure. The rollout did not install the new revision; public health retained the previous healthy `324c6514baf883adef17f0cc4801ddda91c1054d`.

The startup script, lifecycle executor and cash-paper profile are byte-identical between the previous healthy revision and the failed target. Later read-only lock inspections found no persisting conflicting lock. This does not guarantee a later attempt cannot encounter contention. The retained No7/lifecycle ownership and all lock/catalogue checks remain unchanged. No database mutation, lock cancellation, direct deploy or guard bypass was performed for this diagnosis.

### Authorized next release

The fully validated supplier-permission descendant in [PR #4574](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4574) retains these wording changes. After the failed guarded run concludes, that descendant may proceed through its own complete PR CI, exact main CI and the existing guarded deployment; a separate successful rollout of intermediate `855800b7` is no longer a prerequisite. This matches the existing ancestor/freshness rules and does not waive any source or deployment gate. Do not retry the old target or change the retained startup path. A repeated lock failure on the new target requires a concrete bounded correction and owner coordination before further source work.

Status at that initial failed rollout: **FULL CI PASS / NOT YET INSTALLED**. The technical release could close only when an eventual descendant was independently healthy at its exact revision. The user's separately confirmed store operation remains recorded separately; this technical deployment failure does not reopen an operational test.

## Final installed descendant — technical closure

The exact retained wording source is included in `90ab563bf7079deadbe3fabdcbfb735849f64193`, following the corrected supplier source and separately claimed startup prerequisite. The three literal changes and their runtime conditions/handlers were preserved through these descendants. The intermediate `855800b7` rollout remains failed; it was not retried or relabeled LIVE.

Final [PR CI 12145](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47796103134) and [exact main CI 12146](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47799076607) passed all five jobs, with 7,788 server tests PASS, zero failures, five expected skips and eight backup checks PASS in each run. The additional applicable recovery gate and required actual native/Docker cases also passed.

The first guarded rollout of the final descendant failed on bounded startup `55P03` contention. A subsequent automatic process start passed catalogue readiness and reached listening, but public health remained on the healthy ancestor; that failed rollout remains in the history. Following the completed diagnosis and fresh unchanged-source/full-CI/health checks, exactly one normal guarded job rerun was authorized. All freshness, ancestor, rollback and pinned-hook checks remained intact.

[Guard 4819 attempt 2](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47802949855/attempts/2), job [146594386012](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47802949855/job/146594386012), completed SUCCESS. Render reported exact `90ab563b` LIVE at **13:22:32 Europe/Athens on 7 December 2026**. Independent public health at **13:23:26** confirmed HTTP 200, `ok=true` and exact revision `90ab563bf7079deadbe3fabdcbfb735849f64193`.

Current status: **TECHNICAL RELEASE VERIFIED / UI AUTH PENDING / AWAITING LAB**. Fresh authenticated visual verification is pending after session expiry; manual sign-in handoff remains outstanding. Source installation does not establish terminal activation, card acceptance or any new ordinary POS/operator test. The user's separately confirmed store operation remains resolved; it is not reopened because this technical wording release previously failed.

The adjacent supplier feature is available as a separate per-operator setting and remained ungranted in the final scoped read-only check; this wording release did not change permissions. A two-page Greek owner/operator guide was generated on 7 December 2026, visually checked and saved for separate delivery. No current UI acceptance or ordinary POS LAB result is claimed, and no private document identifiers are included.
