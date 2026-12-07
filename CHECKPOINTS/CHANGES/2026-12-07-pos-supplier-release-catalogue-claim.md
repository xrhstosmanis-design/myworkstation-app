# POS supplier release — bounded startup catalogue dependency claim

Date: 07/12/2026. Owner: /root. Source branch: `fix/pos-supplier-release-catalogue-20261207`.

Status: **ASSIGNED / BEFORE SOURCE — NOT LIVE / NOT LAB TESTED**. This document and the new, separate active-registry section must pass the applicable documentation CI and merge before implementation begins.

## Concrete release blocker and existing evidence

The supplier correction in [#4577](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4577) merged as `dafae077b53bd8c75bd551113ebd0c8c439d68c2` after exact PR CI 12138 and main CI 12139 passed all five jobs. The actual-schema authorization, session boundaries and native same-AFM concurrency cases passed. PR CI retained one documented Chromium target-creation timeout and one successful, unchanged-source retry; main CI passed on its first attempt. These results remain CI evidence, not ordinary POS acceptance.

The normal guarded release [4817](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47784829850) subsequently failed startup. Two separate errors were observed: structured PostgreSQL `55P03` while acquiring the existing `StoreLifecycleFence` EXCLUSIVE NOWAIT lock, followed on the platform's automatic restart by `Unreviewed database relation: PriceCheckerBackgroundPrice`. The latter is a persistent reviewed-catalogue mismatch, so a blind deployment retry is not justified. No manual retry, direct deployment or database mutation has been performed.

The earlier wording target `855800b7818d625b96317543d7936188af7e3599` also failed the retained startup lock boundary. The intermediate supplier target `588fdaebc951d0330bf759595ae6981a651c8eaa` was cancelled before deployment after the Employee schema mismatch was discovered. Those histories remain in their existing checkpoints.

Independent read-only health verification retained healthy revision `324c6514baf883adef17f0cc4801ddda91c1054d`. Neither the corrected supplier feature nor the pending wording source is declared LIVE. The startup script, executor and selected profile in the failed target were unchanged from the healthy revision. Read-only schema review identified only the seven source-defined Price Checker operational relations below as the compatibility dependency; it did not authorize enrollment, recovery execution or any business write.

## Ownership and protected scopes

This is a release prerequisite of the existing [supplier assignment](2026-12-07-pos-draft-supplier-permission-claim.md), not a takeover of Price Checker, No7 cash-paper behavior or No5 company lifecycle work.

- Price Checker business ownership and issue [#4546](https://github.com/xrhstosmanis-design/myworkstation-app/issues/4546), merged [#4547](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4547), remain unchanged.
- The reviewed No7 catalogue and trigger precedents [#4550](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4550) and [#4558](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4558) remain authoritative. Their immutable definitions and existing guard bodies are not rewritten.
- Open [#4569](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4569) owns the cash-paper image-format change. Its component, active entry and shared `2026-12-06-no7-pos-cash-papers-central-schema.md` checkpoint are outside this change.
- No5 provenance is included below only because the shared executor is already bound by its exact source package. All profile semantics, manifests, reviews and activation authority remain with their current owner.
- Existing invoice correction, posted/paid documents, fiscal execution, stock, payments and permission defaults remain unchanged. No production permission grant is included.

## A. Strict, versioned physical compatibility

Add a separate versioned definition and read-only inspector for exactly these source-defined relations:

1. `PriceCheckerBackgroundPrice`
2. `PriceCheckerCatalogCursor`
3. `PriceCheckerCatalogPrice`
4. `PriceCheckerDailyReport`
5. `PriceCheckerFridge`
6. `PriceCheckerFridgeTransfer`
7. `PriceCheckerShelfCheck`

Admission applies only to the exact reports-only POS target plan hash `439d93e4c83c79d332ea42b65bea8758182b553909812833035a798b9d50c43d` with `executionDisabled=true`. No table, any known present subset, or all seven may be present because the retained business schema creators are independent. Every present relation must match its complete reviewed physical contract. A name match alone is insufficient.

The inspector must reject wrong or extra columns, column order/type/nullability/default differences, unexpected keys/indexes/index attributes, owner/options differences, RLS or policies, foreign keys, user triggers, partitioning/inheritance/rewrite rules and other unsupported relation properties. The contract is grounded in the retained actual Price Checker schema creators and verified through native PostgreSQL tests.

Successful inspection yields only a validation-local known/preserved projection for the existing catalogue checks. It does not modify the source manifest, its serialized bytes or plan hash, the enrolled hash or generation, execution nodes, owned-table selectors, immutable guard definitions or recovery authority. Unsupported targets and any unknown relation remain fail-closed. COMPANY and legacy profiles do not acquire this operational catalogue.

## B. Bounded startup lock contention handling

Only the POS cash-paper startup caller may make at most **three complete transaction attempts** for the structured PostgreSQL lock-not-available code `55P03`, including its structured Prisma wrapper. Each failed transaction must have fully rolled back before a wait or another transaction begins.

The intended bounded backoffs are 5 seconds and 15 seconds, with a total wait budget of 20 seconds, tested with an injected clock/wait where appropriate. Final values must stay within the documented, tested startup budget. No lock is held during the waits. Every attempt retains the existing transaction timeout, NOWAIT lock, store/company scope, idle-state, catalogue, enrollment and hash checks. The final lock failure propagates; every non-`55P03` error fails immediately. Message-text matching, catch-all retries, infinite retry, lock weakening and a success guarantee under sustained contention or maintenance are excluded.

This is not a request to retry an old deployment. A new fully reviewed source descendant must pass the existing release gates normally.

## Prospective file scope

Only the following source, packaging and test paths are claimed:

| Path | Bounded purpose |
| --- | --- |
| `ops/backup/lifecycle/pos-cash-paper-price-checker-compatibility.v1.json` | New immutable versioned physical contract for the seven named relations and exact reports-only target. |
| `server/src/services/pos-cash-paper-price-checker-compatibility.js` | New read-only, strict inspector and validation-only projection. |
| `server/src/services/store-lifecycle-executor.js` | Small `validateDatabase` integration only; retain plan/guard/authority semantics and every other validation. |
| `ops/backup/Dockerfile` | Include the two reviewed new source artifacts in the existing package closure only. |
| `ops/backup/Dockerfile.dockerignore` | Permit those exact package artifacts in the existing backup image allowlist only; the root `.dockerignore` is outside scope. |
| `server/test/pos-cash-paper-price-checker-compatibility.test.js` | New pure exact-target, contract, rejection and preservation checks. |
| `server/test/pos-cash-paper-price-checker-compatibility-postgres.test.js` | New isolated native coverage using the real retained Price Checker schema creators. |
| `server/test/helpers/pos-cash-paper-compatibility-fixture.js` | New test-only shared fixture, owned by the UI reviewer, reusing the actual enrolled profile for native compatibility and retry suites: `createPosCashPaperCompatibilityFixture(t,{presentTables})` returns `{admin,db,schema,manifest,snapshot,close}`. No production scope; avoids importing a test suite. |
| `ops/backup/lifecycle/test_worker_reports_only.py` | Prove reports-only worker remains DISABLED before DB/archive/capability access and retains its exact selected manifest. |
| `server/scripts/ensure-pos-cash-paper-schema.js` | Startup-only bounded whole-transaction `55P03` handling described above. |
| `server/test/pos-cash-paper-startup-retry.test.js` | New exact retry count, rollback-before-wait, budget, final-failure and non-lock rejection checks. |
| `server/src/services/backoffice-company-compatibility.js` | `sourcePaths` only: bind the new helper and definition; no compatibility or profile behavior change. |
| `ops/backup/lifecycle/backoffice_company_readiness.py` | `SOURCE_PATHS` only: bind the same two artifacts; no readiness policy change. |
| `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json` | Reviewed provenance update described below only. |
| `server/test/backoffice-company-compatibility.test.js` | Exact package count 66 to 68 and both new dependency tamper/missing checks; preserve every existing refusal and profile assertion. |
| `server/test/backoffice-company-backup-package.test.js` | Exact count/description 66 to 68 for relocated and actual Docker package verification; preserve all path, byte-integrity, profile and isolation assertions. |

The concrete legacy import test `server/test/backoffice-company-legacy-import.test.js` was reviewed: it copies only company profile/compatibility modules and asserts independence from optional recovery sources, ops assets and database access. It remains unchanged and is a required regression check. No source-list extension there is justified.

The implementation and final technical outcome will be recorded in this lane's own checkpoint and active section. No shared No7 checkpoint or other owner's active text is claimed.

## Exact No5 provenance limits

The existing compatibility packet has 66 source bindings. The only existing digests permitted to change are:

- `server/src/services/store-lifecycle-executor.js`
- `ops/backup/lifecycle/backoffice_company_readiness.py`

Add exactly the new inspector and versioned definition bindings, resulting in 68. The other 64 existing bindings must remain byte-identical. Compute the permitted digests from reviewed final source, never from an unreviewed deployment or by disabling comparison.

Preserve packet identity, all BASE/CAPTURE/CURRENT variants and their source/target plan and review hashes, runtime profiles, rollback constraints, `executionEnabled=false` and `productionActivated=false`. The JS/Python path lists must agree on the new dependency. No Python profile builder, worker authority, enrollment, schema, backup or restore behavior is broadened.

## Required verification and delivery gates

1. Native PostgreSQL acceptance must call the actual retained Price Checker schema creators and cover none, known subsets and all seven relations. It must reject wrong/default/extra/RLS/FK/index/trigger shapes and unsupported targets rather than using a fixture that silently invents the schema.
2. Assert byte-identical source manifest, target hash, guard definitions, nodes/owned selectors and enrollment/generation. Prove unrelated data and all seven operational relations are preserved. Execution remains disabled.
3. Prove bounded startup transaction attempts, rollback-before-wait, no held lock across waits, final error propagation, and immediate failure for catalogue/hash/authority or any other non-`55P03` error.
4. Verify the exact 68-file JS/Python source closure, all 64 retained digest values, unchanged packet variants/flags, relocated package, actual recovery Docker image and legacy import without ops/DB dependencies.
5. Python worker must return DISABLED before database connection, archive access or capability publication. No worker/profile-builder behavior change is authorized.
6. Run the required full PR CI and all five jobs at the reviewed exact head. Recheck ownership, head and mergeability before a normal expected-head merge. Then require exact main full CI, existing guarded deployment and independently verified health on the intended revision.
7. No manual deployment, freshness bypass, guard override, production DDL/rows/grants/env changes or repeated old-target retry. A repeated concrete startup failure must be diagnosed before any further action.
8. Keep technical installation distinct from ordinary POS/LAB acceptance. After actual LIVE, the parent lane may verify read-only UI availability and deliver the existing Greek owner/operator guide; no blanket grant or ordinary operator acceptance is inferred from CI/admin UI.

Current disposition: **before-source claim only**. Required native tests, bounded retry implementation, source release and ordinary POS acceptance remain **NOT TESTED / NOT LIVE**. The store's independently resolved operating state is not reopened by this technical prerequisite.
