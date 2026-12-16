# 16/12/2026 — RBS Writer offline / POS non-fiscal fallback · #4751

Owner /root · 05/POS, shared acceptance with 07/Device · draft #4751 · local synthetic implementation, hosted CI and full existing LAB pending.

## Scope

The independent operations report identified checkout HTTP 503 writer-offline responses. The affected store and actual writer state remain unverified; this source fix does not establish incident causality or restore the writer. No production retry. In baseline source the POS transport-failure path checked only writer _active_, not writer _configured_. This could queue a local NON_FISCAL cash sale while a configured writer was unavailable or its capability unknown. A concurrent disconnect also could turn an explicit HTTP refusal into a local sale.

The candidate admits the existing offline cash fallback only with explicit false RBS configured, false RBS active and false ftext configured, for the selected store's capability. An authoritative RBS writer-offline response retains the basket, supersedes stale no-fiscal catalog evidence and does not queue or automatically retry. Other explicit HTTP refusals do not enter transport fallback. Existing known non-fiscal cash flow remains available. No server, schema, fiscal command, provider, payment, stock or backup changes. Existing historical queued rows are untouched.

## Evidence and gate

Main base `8237192b7400384a90336411986ae64edc892a80`. Real mounted POS component in isolated synthetic JSDOM, mocked API/localStorage only, Node24. New suite baseline 2 PASS/6 FAIL; candidate 8/8 PASS, combined relevant suite 38/38 PASS. No real payment/order/fiscal action. The existing offline catalog and sale-queue preparation scripts preserve the candidate bytes. Exact source draft head `b05890554f53dacc43a4a2bdf149626c17903118`, tree `592ad68b991077cd0e236ce383c6ac6937caa6e2`.

Hosted run [49690074179](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/49690074179): four jobs succeeded, build-and-test job stopped at repository checkpoint policy because the active list and a new checkpoint were missing. Runtime tests and build were skipped by that failure; not a hosted CI PASS. This follow-up adds the two required documentation files without altering the previously tested runtime or tests. Exact-head hosted CI remains required.

## Remaining work

Node20 full hosted synthetic CI must pass on the corrected draft. Existing isolated LAB admission, original store/terminal binding evidence from 07/authorized owner, no provider egress and single shared 05 test must be confirmed before installation or functional acceptance. Check retained basket, zero queued fallback/duplicate ledger/fiscal writes, and safe isolated positive case with common run evidence. Any real release, activation or production change requires separate approval. Rollback before installation by discarding this draft. No activation of backup or independent backup rerun.
