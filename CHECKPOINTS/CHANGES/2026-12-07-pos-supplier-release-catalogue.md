# POS supplier release — strict startup catalogue compatibility

Date: 07/12/2026. Owner: /root. Source branch: `fix/pos-supplier-release-catalogue-20261207`.

Status: **FIXTURE CORRECTED / AWAITING FRESH FULL CI — NOT LIVE / AWAITING POS ACCEPTANCE**.

Authority: the [bounded before-source claim](2026-12-07-pos-supplier-release-catalogue-claim.md), merged in [#4578](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4578) at `be4b4edb30d7cd9649533f19e65cb268122e0d3d`. Exact final claim head `69ab1852049457115de0f08ae5a922fe3c6b769a` passed docs CI 12142; exact main docs CI 12143 passed, and guarded deployment 4818 skipped deployment. Source work began only after that merge.

## Why this prerequisite exists

The corrected supplier feature [#4577](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4577), merged as `dafae077b53bd8c75bd551113ebd0c8c439d68c2`, passed full PR CI 12138 and exact main CI 12139. Actual Employee schema, session binding, same-AFM native concurrency and HTTP route checks passed. The PR's one Chromium target-creation timeout and one successful unchanged-source retry remain historical evidence; main CI passed on its first attempt.

The normal [guarded release 4817](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47784829850) failed startup at the unchanged Fence EXCLUSIVE NOWAIT boundary with structured PostgreSQL `55P03`. On the platform's automatic restart, startup then rejected `PriceCheckerBackgroundPrice` as an unreviewed relation. A new compatibility contract is required; retrying the old target would not resolve that persistent catalogue mismatch.

The earlier wording target `855800b7818d625b96317543d7936188af7e3599` failed the same retained lock boundary. The intermediate supplier target `588fdaebc951d0330bf759595ae6981a651c8eaa` was cancelled before deployment after its real Employee schema mismatch was discovered. These failures and cancellations remain intact in their respective checkpoints.

Healthy revision `324c6514baf883adef17f0cc4801ddda91c1054d` remained installed in the last independent read-only health check. None of the failed or cancelled source targets is relabeled LIVE. No manual deployment retry, direct deployment or production database mutation has been performed.

## Implemented behavior

### Exact physical compatibility, without a new enrolled plan

A separate immutable V1 definition and inspector cover only the seven operational relations already created by the retained Price Checker modules: BackgroundPrice, CatalogCursor, CatalogPrice, DailyReport, Fridge, FridgeTransfer and ShelfCheck, each with its existing `PriceChecker` prefix.

Admission is limited to the exact reports-only POS profile and plan hash `439d93e4c83c79d332ea42b65bea8758182b553909812833035a798b9d50c43d`, with execution disabled. The existing independent lazy creators may leave none, a known subset or all seven tables present. Every present table must satisfy the complete physical definition.

The inspector reads PostgreSQL catalogue metadata only. It checks ordered columns, type/nullability/default, relation kind/persistence/owner/ACL/options, tablespace, RLS/policies, TOAST properties, primary and unique constraints, complete indexes and their attributes, incoming and outgoing foreign keys, user triggers, inheritance/partitioning and rewrite rules. Any unexpected structure fails with `POS_CASH_PAPER_PRICE_CHECKER_CATALOGUE_CHANGED`. Merely having a reviewed name is insufficient.

The executor adds only an import and a `validateDatabase` hook. The hook builds a local validation projection containing the verified present names/columns as preserved, non-owning operational tables. The ordinary validator then continues to reject unknown relations and missing or changed base relations. The source manifest, enrolled hash, generation, execution nodes, owned-table selectors and existing guard bodies remain unchanged. Other profiles are not given this catalogue, and reports-only execution stays disabled.

### Bounded retries after a completed rollback

The POS cash-paper startup caller now allows at most three complete serializable transactions for native `55P03`, or Prisma `P2010` with structured `meta.code=55P03`. Backoffs are exactly 5 seconds and 15 seconds, after the rejected transaction has finished and rolled back. No lock is held during either wait.

Each attempt retains the original 60-second transaction timeout and all NOWAIT, scope, idle-state, catalogue, enrollment and hash checks. Exhaustion propagates the final original lock error. Non-lock errors fail immediately; text-only lookalikes, catalogue drift, stale enrollment, invalid authority, connection and timeout failures do not enter the retry path.

The existing SKIP/VERIFY/INSTALL modes are retained. SKIP opens no database connection; VERIFY does not install absent tables; INSTALL retains its existing migration boundary. Readiness is logged only after successful commit, and disconnect remains guaranteed. This bounded handling does not promise success under sustained contention or maintenance.

## Package and No5 provenance

The existing backup Dockerfile and its own `ops/backup/Dockerfile.dockerignore` now include the exact new inspector and definition. The root `.dockerignore` remains unchanged.

The compatibility package moves from 66 to 68 bindings. Exactly two existing digests change, for the reviewed executor and Python readiness path-list edit. Exactly two bindings are added, for the new inspector and definition. All other 64 prior digests remain identical. An independent comparison also confirmed equality of the complete packet apart from those source-hash entries.

The JS `sourcePaths` and Python `SOURCE_PATHS` include the same new artifacts. No compatibility decision, profile builder or readiness policy changes. All BASE/CAPTURE/CURRENT variants, source/target plan and review hashes, runtime profiles, rollback constraints and packet identity remain unchanged. `executionEnabled=false` and `productionActivated=false` remain false.

Frozen source evidence at this checkpoint:

| Artifact | SHA-256 |
| --- | --- |
| Inspector | `ae32124529b24b3b777f6cc8424a774d1d5ae72ecb03af8a5fe32930578a3262` |
| V1 definition | `81c635077494d78bc4f570bc18bc6c59e4529636b54eae2d700e5cfd7e543971` |
| Compatibility packet | `a888f711a8666b1e9866582f32baab2bf9144fdafc1c98390239bb4ab92d7845` |

These bytes were checked against the reviewed freeze. The protected original POS definition/profile, selected-manifest and Python profile-builder sources, existing supplier implementation/test, and wording components remain outside the implementation scope.

## Verification so far

| Check | Observed result and limit |
| --- | --- |
| Root runtime review plus independent evidence review | No findings at the reviewed runtime freeze. |
| Source-hash comparison | 68 entries; only executor/readiness existing hashes changed; two intended bindings added; other 64 retained; packet outside `sourceHashes` unchanged; both activation flags false. |
| Startup retry plus existing No7 profile tests | 14 tests: 13 PASS, 0 FAIL, 1 explicit native PostgreSQL SKIP locally. Native lock/retry proof is still required in full CI. |
| Python reports-only worker tests | 9/9 PASS. Exact target remains disabled before configuration/database/archive/capability access and retains its original manifest hash. |
| Four No5 package, compatibility, worker and legacy regression suites | 11 tests: 9 PASS, 0 FAIL, 2 explicit local SKIP. Relocated 68-file package, missing/tampered dependencies, CURRENT cross-language parity and ops-free legacy import passed. Actual recovery Docker and native company-schema cases await full CI. |
| Inspector pure plus retained No7 profile checks | 9 PASS, 0 FAIL, 0 SKIP. Exact target, immutable definition/hash, known lazy subsets and metadata drift refusals passed. |
| Actual Price Checker creators and SQL catalogue inspection in isolated PGlite | 1 PASS, 0 FAIL, 1 explicit native PostgreSQL SKIP. Actual creator DDL and 14 rolled-back physical drift cases passed in the emulator. Native full transition and lock behavior are still required in CI. |
| Final source/test review | Root reviewed inspector, definition, startup, native/retry suites and the shared fixture; independent evidence review reported no findings. The explicit payload is frozen for publication review. |
| First full source PR CI 12144, exact head `9253b70f0f224f8fae0e5d9d64367a1ae1027fe0` | FAILURE: 7,792 tests, 7,785 PASS, 2 FAIL, 5 SKIP. Both failures occurred during shared native fixture construction, before the new compatibility/retry assertions. The other four full workflow jobs passed. |
| Actual Docker and retained worker checks in CI 12144 | Required actual production recovery package test #776 PASS and CURRENT/worker test #797 PASS. These scoped passes do not override the failed native cases. |
| Existing additional AI wallet recovery gate 124 | 9 PASS, 0 FAIL, 0 SKIP, including native schema/archive and recovery-image checks. |
| Reviewed shared-fixture correction and combined local regressions | 21 tests: 19 PASS, 0 FAIL, 2 explicit native SKIP. Actual inherited loader chain reaches its unchanged native-isolation guard; both native scenarios still require a fresh CI PASS. |
| Exact main full CI, guarded deployment and independent health | Pending. Source is NOT LIVE. |
| Ordinary POS/operator LAB acceptance | NOT TESTED. Admin visibility, synthetic SQL and CI do not substitute for this acceptance. |

Local native/Docker skips are explicit environment limits, not passes. The first full CI actually built and verified the recovery Docker package and ran the retained worker checks, but both new native scenarios failed before their assertions. Existing CI provisions PostgreSQL 16, discovers the new Node suites, and runs the Python reports-only suite through its retained worker test wrapper. No workflow weakening or additional permission is included.

## First full CI failure and reviewed fixture correction

Source [PR #4579](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4579) published exactly the 18 frozen files. Root independently verified every remote Git blob, parent and tree against the reviewed local payload. [CI 12144](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47792317043), build job 146537484013 at exact head `9253b70f0f224f8fae0e5d9d64367a1ae1027fe0`, completed with exactly two failures:

- Native installed-target compatibility/preservation, case #4456.
- Native transient-Fence-lock retry/preservation, case #4469.

Both reported `TypeError: Invalid URL` / `ERR_INVALID_URL` during `createPosCashPaperCompatibilityFixture`. The inherited fixture's metadata expression `new URL('./fixtures/ftext-full-schema-metadata-20261024.json', import.meta.url)` was evaluated inside an encoded data-URL module. The outer loader transformation had also changed an inner replacement literal, leaving that nested relative URL unresolved. Both cases stopped during shared fixture construction, before their native compatibility, rollback/lock or preservation assertions.

The complete server run recorded 7,792 tests, 7,785 PASS, 2 FAIL and 5 SKIP. Actual recovery Docker/package test #776 and worker test #797 passed; the four other full CI jobs and the additional AI wallet recovery workflow passed. These are bounded positive observations, not a native PASS for either failed scenario. No merge or deployment followed the failed run.

The reviewed follow-up changes only the shared test helper and its owned pure regression. The loader preserves the nested replacement literal, with source assertions covering that contract. A child process loads the actual inherited weekly fixture, chat fixture and metadata, then calls the genuine `v3Fixture`; it reaches the unchanged native-isolation guard before SQL access. This specifically reproduces and checks the formerly failing loader path without pretending to execute native PostgreSQL.

Combined local checks after the fixture correction: 21 tests, 19 PASS, 0 FAIL, 2 explicit native SKIP. Root and independent evidence review passed the corrected files. Helper SHA-256: `14cd71c866625a6ef190789489ff76ddefb522734cc58293b5299883ac2f411e`; pure test SHA-256: `8dbe032b9f698cf6d03dfe332d67febc2338e1141416da747ceda00c58576161`.

Runtime inspector, physical definition, startup logic and the 68-entry provenance packet remain byte-identical. Native assertions, skips, authority and guards were not edited. This first failure is retained. A fresh exact source head and complete CI are required; there is no retry of the old head, production write or release bypass.

## Protected ownership and remaining gates

The change is the bounded release prerequisite claimed in #4578. Price Checker business behavior and issue #4546, No7 ownership and open image-format PR #4569, No5 company lifecycle authority and all other active entries remain intact. The shared No7 checkpoint is not edited. Existing supplier and wording histories remain in [the supplier checkpoint](2026-12-07-pos-draft-supplier-permission.md) and [the wording checkpoint](2026-12-07-pos-status-wording-source.md).

Next required steps:

1. Confirm the frozen four-file amendment: shared helper, owned pure regression, this checkpoint and only this lane's ACTIVE section. Runtime/definition/packet bytes stay unchanged; exclude local dependency links and cache artifacts.
2. Publish a new exact reviewed PR head; require fresh full CI with all five jobs and the existing AI wallet gate SUCCESS. Both new native schema/lock scenarios and actual Docker/package cases must actually PASS, never be skipped or relabeled from the first failure.
3. Recheck exact head, current main and ownership before a normal expected-head merge. Require exact main full CI, then the existing pinned guarded deployment and independently verified health on its intended revision.
4. If the new target fails, retain the healthy revision and diagnose the exact failure before any further action. No old-target retry or bypass is authorized.
5. After actual LIVE, coordinate only the owned technical closure sections. Ordinary POS/LAB acceptance remains separate; no grant, business write or receipt test is inferred or performed by this release task. The parent lane owns read-only UI confirmation and the plain Greek owner/operator guide.

Current result: the first full CI failure is diagnosed and the shared native loader correction is reviewed with focused local evidence. **Both new native assertions, successful fresh full CI, source release and ordinary POS acceptance remain pending.**
