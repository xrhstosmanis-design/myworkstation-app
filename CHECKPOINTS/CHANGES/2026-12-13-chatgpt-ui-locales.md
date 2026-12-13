# CHATGPT-PRO-LAB-02 — ChatGPT language-hint compatibility

13/12/2026 Europe/Athens. Retained /root, fix/chatgpt-lab-ui-locales-20261213. Existing OAuth scope/ownership preserved. Base25b4e8d0788f63913df0c5c45e62c04904d7fd05. Module OPEN, hosted authorization FAIL before this fix.

## Trigger / behavior
Actual personal ChatGPT Pro plugin creation/discovery succeeded. Continue sent the expected bound OAuth request plus ui_locales=en-US. The existing unknown-field allowlist returned invalid_request before consent. The client/callback/resource/scope/PKCE were correct. A credential-free stable-callback request without that hint returned the consent page200; this does not establish a real account connection.

The adapter now permits only this optional additional hint. A string of up to128 characters and eight space-separated language tags accepted by Intl is allowed and ignored. No locale is stored, reflected in a callback, used as an identity or to change the fixed Greek consent page. Other unknown fields still reject. Exact client/callback/resource/scope and S256 requirements, same-origin/CSRF checks, active actor/session/role/MFA/LAB/modules and grant lifetimes remain unchanged. No refresh token, OIDC claims, new dependency or financial capability.

## Verification
Node20.20.2:53 tests PASS/0 FAIL/0 SKIP across preview/OAuth/HTTP. Existing official SDK loopback authorize/consent/exchange/list/call/get/revoke now includes the exact observed en-US query. Added multi-locale/script-tag success, state/redirect isolation, non-string/control/malformed/oversize/excessive locale rejection and unchanged client/callback/resource/scope/PKCE/unknown-field denials with a valid hint. DB/session backing remains isolated fixtures, not hosted acceptance.

Official reference checked: OpenID Connect Core1.0 §3.1.2.1, https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest , describes ui_locales as an optional language preference. This OAuth adapter ignores supported-form hints; it does not implement/claim OIDC.

## Pending / next
Full exact source CI, merge/main fullCI and normal guarded rollout. Then fresh official personal connection, consent and three synthetic tools. Do not treat manual removal of ui_locales as normal product acceptance. Latest real attempt is FAIL; account/tool/mobile/real-data/partner/commercial acceptance NOT TESTED. Preserve current healthy0badb64 and all peer modules. No user secret inspected, code/token/grant issued, real file, schema, backup or financial write.
