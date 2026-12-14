## 14/12/2026 14:26 Athens · No. 1 · ASSIGNED /root · fix/ci-chromium-role-startup-20261214

Independent test harness only. Investigate Chromium cold startup during the isolated wholesale role diagnostic (#4699 and #4700). No changes to wholesale features, assertions, access, CI workflow or deployment. Hosted LAB NOT TESTED. See CHECKPOINTS/CHANGES/2026-12-14-ci-chromium-role-startup.md.

Reproduced the timeout pattern in a synthetic pipe transport with 16 seconds of startup delay. The original first Target.createTarget failed at 15s. With the new bounded Browser.getVersion handshake the protocol reported ready at 16065ms. A deliberate sentinel error confirmed exactly one subsequent createTarget call. A second negative control delayed only target creation and correctly failed after 15000ms. Five DOM role checks passed. There was no operational database, payment, camera or store access. The browser executable is missing locally. This is diagnostic evidence only. The precise CI runner cause remains unconfirmed.

Runs 49282705496 and 49285010353 (#4699) and 49284279599 (#4700) had the same Target.createTarget timeout. Next verify actual Chromium on this independent draft. Keep all existing role checks, fresh-page re-entry, failure modes, screenshot and session assertions. No release, no deployment, no change to the CI workflow or any production code.
