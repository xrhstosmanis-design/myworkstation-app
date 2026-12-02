# Sales right-click → native Warehouse product card and purchases



## 28/11/2026 — Sales native warehouse card/purchases correction / ASSIGNED / BEFORE SOURCE

Owner /root / fix/sales-native-product-card-20261128, continuation of #4324. User screenshot rejects the summary dialog and explicitly requests the same complete card and purchases as Warehouse. Prior search/menu deployment449b7489 remains technically verified; summary presentation is rejected by user, native routing NOT TESTED. Reuse existing CommerceLauncher warehouse initialProduct bridge, selecting basic or purchases tab; remove the custom summary/history renderer. Preserve all five-tab search, product/store identity, keyboard/scope fences, existing Warehouse edit permissions and all other owners. No financial action, schema, API or grant change. Common visual acceptance later. [Checkpoint](CHANGES/2026-11-28-sales-native-product-card.md).

Before-source evidence: read current rules, full active/historical/ownership registries, source history and related price-catalog/search checkpoints. Existing native full card supports initialProduct and openEdit(row,tab). CommerceLauncher already has a store-validated full-card event bridge. Implement one bounded route correction and actual DOM event regression, preserving current default basic tab and native permissions. Full CI, exact-main CI, guarded deployment and shared user acceptance required. NOT TESTED / NOT INSTALLED.

## Source prepared

Claim #4333 green CI46175339582 merged990278262 before source. Removed custom summary/history renderer. Card now dispatches the already-supported full Warehouse card event with actual product/store IDs, leaving CommerceLauncher and InventoryArchivePanel unchanged. Purchases reuse the actual Warehouse purchasesModal through a shared exported entry, with the same supplier/invoice/discount columns,365-day history and CSV. Native API calls remain pinned to current product/store/token and reject delayed results; changing report scope closes only the history opened by this feature. Existing price-catalog routing and native edit permissions stay unchanged. No new API/grant/business writer.

First prepared revision forwarded an initial purchases card tab; final source instead shares the exact Warehouse context-menu purchase-history implementation to meet both parts of the user's request. No production version of the intermediate change was released. Focused final tests/build recorded below. Full PR/main CI, exact guarded release and shared visual acceptance pending. NOT INSTALLED / NOT LAB PASS.

Final focused20PASS/0FAIL/0SKIP, including immediate stale-export rejection. Final frontend build PASS10.84s / entry-BHNK20K_.js (TABLE_SERVICE verified); exact served bundle and revision will be recorded after guarded release.

## Final technical installation — 28/11/2026 21:48 Athens

Source #4334 final head17114503ea96ef94f432d90ed51e54800e5375a9 passed all five CI jobs in46176047488 attempt2:7511tests /7507PASS /0FAIL /4SKIP. Attempt1's sole unrelated monthly invoice Chromium20s timeout passed unchanged on retry; no assertion/timeout/skip weakening. Own focused20/0/0 and build10.84s remain valid. Claim #4333 merged990278262 before source. Documentation-only reconciliation #4336 merged0fbb0109, preserving all peer bytes/order while moving only this page's claim; source merged #4334 a7ddceba59a8598cd9ab17970975c2005041170b. Both runtime and both test blob hashes were confirmed unchanged in current main.

The pending exact-main CI46179284658 was cancelled by the subsequent docs-only #4337 merge0b4a503b80b87337115f9eef27f1c772e2dd280c. It had no jobs and GitHub rejected failed-job retry (service response, not an approval rejection). Requested existing MyWorkStation CI workflow_dispatch on main through the signed-in UI:46180166981, forcing full validation without code changes. All five jobs SUCCESS;7512tests /7508PASS /0FAIL /4SKIP. No CI configuration or release gate was changed.

The final head is documentation-only, so the existing automatic deployment classifier skips its HEAD-parent diff. Existing guarded deploy-render workflow_dispatch was used after full CI. Validated deployment workflow46182865517 completed successfully; Render dep-dc5iv6ou01pc738u6nig is LIVE, finished19:48:19Z, exact commit0b4a503b80b87337115f9eef27f1c772e2dd280c. Our simultaneous request46182985772 waited behind that same target and completed as the guard's already-healthy no-op: Trigger Render and Wait steps SKIPPED. Exactly one Render deployment; safeguards/rollback/full-CI/freshness checks retained. No paid scaling/configuration or business data mutation.

Independent production /api/health returns ok:true, revision0b4a503b80b87337115f9eef27f1c772e2dd280c. Served entry-CekfcM92.js contains the native-card route and shared openInventoryPurchases entry, retains product search and contains no old summary caption. Technical implementation, full CI and installation COMPLETE. NOT financial LAB PASS / NOT USER PASS; no live financial or stock action performed.

Final behavior: right click an actual product in any of the five Sales tabs → complete existing Warehouse card, with its normal controls/permissions, or the exact shared Warehouse purchase history with discount/invoice columns and CSV. Purchase history keeps the Warehouse365-day behavior; no separate summary renderer remains. Category aggregates require expanding their genuine product rows first. Search, identity, selected-store boundaries and stale-result/export rejection remain protected.

Owner /root / fix/sales-native-product-card-20261128 retained until common visual acceptance. No further implementation or business replay assigned. Single next action: owner full refresh (Ctrl+F5) and inspect the two right-click choices for an item in the selected-store Sales page during the common final session.
