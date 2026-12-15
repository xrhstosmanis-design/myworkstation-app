# MyWorkStation LAB — verified ChatGPT connection

Scoped LAB PASS:13/12/2026,23:36–23:37 Europe/Athens. Runtime586407587cb4fead6e9a8c5bd9a10a1d4f4c88d2. This manual covers only ordinary personal ChatGPT reconnect and three fictional preview tools. The commercial/business module remains OPEN.

## Who / boundaries
Verified with Χρήστος Μάνης's existing personal ChatGPT account and his own existing MyWorkStation Super Admin session with2FA. Access is bound to the configured actor, active session and fixed MYWORKSTATION LAB / ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ. It does not expose production Super Admin data or other stores. Partner and other owner accounts are not covered by this PASS. Only lab:preview; financialWritesEnabled=false. No real file/invoice/bank/sales/payment action.

## Verified steps
1. ChatGPT Settings → Plugins → MyWorkStation LAB → Reconnect on the existing Primary account.
2. Select Continue to MyWorkStation LAB. Keep the normal authorization request unchanged; ui_locales=en-US is now supported.
3. If first-party sign-in is required, use the existing safe /platform-admin entry with2FA and return to consent. Never paste passwords/codes into conversation text.
4. Select Έλεγχος λογαριασμού. Confirm the correct name and MYWORKSTATION LAB · ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ.
5. Select Επιτρέπω μόνο το LAB. ChatGPT confirms MyWorkStation LAB is connected.
6. In a conversation using MyWorkStation LAB, ask for connection status and fictional bank rows. The connected tools are lab_connection_status,lab_preview_bank_rows(fixtureId=synthetic-bank-v1),lab_get_preview(previewId returned by the preceding call).

Expected verified result: six fictional rows (one matched, one excluded, one pending, one invalid, two duplicate); readback equals preview. €250 is fictional and not paid. Missing amounts are not zero. Baseline status and exact after-readback were checked in the actual native conversation. Stock/cash/shift deltas are not tested financial acceptance.

## Limits / troubleshooting
Grant expires within15 minutes or service restart; previews within5 minutes and only within the same grant. Reconnect using the existing app when authentication update is required; do not create duplicate apps. If invalid_request appears, use a fresh reconnect rather than an old authorization link. Keep the exact error and timestamp; do not repeat consent or tool requests in a loop. A ChatGPT Too many requests warning is not evidence that a financial operation occurred; no causal connection to this adapter was established in this test. Real data, owner/partner permissions and full business use remain unavailable/unverified.

[Simple Greek operator guide](MyWorkStation_ChatGPT_LAB_Odigies_2026-12-13.pdf). Technical receipt: CHECKPOINTS/CHANGES/2026-12-13-chatgpt-normal-pass.md. Existing canonical owner-assistant sales/report features are separate and are not claimed as native MCP functionality by this manual.
