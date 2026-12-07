# POS status wording — source verification, 7 December 2026

Owner: /root, `fix/pos-status-wording-20261207`. Before-source claim [#4571](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4571), merged `8e99522ed7342e31f2c0877f10a5d7ef3268350e` after applicable documentation CI success. [Scope and protected behavior](2026-12-07-pos-status-wording.md).

## Change

Three literal replacements in two existing components. An unbound Store Mode login now states that this PC has no assigned terminal and points to the existing activation link. The existing bound-terminal name/position stays unchanged. The sales footer now starts with an issuance heading instead of a fixed pilot label; the existing offline/non-fiscal explanation and dynamic Writer ONLINE/OFFLINE message stay unchanged.

## Verification

Node 20.20.2 production client build PASS. The first local build lacked the shared directory in the isolated sparse checkout; including the unchanged existing directory resolved that environment-only error. No dependency manifest or lockfile change. Independent whole-file inverse comparison confirms the only runtime changes are the three declared text literals. All conditions, handlers, requests, auth/session/terminal resolution, licence checks, fiscal mapping, Writer freshness, payment and transaction behavior are byte-identical outside those literals. Whitespace validation PASS. No implementation-mirroring test added for a text-only correction.

## Status and operational boundary

LOCAL BUILD / INDEPENDENT REVIEW PASS. Full source CI, main CI, guarded release and served wording verification pending at this source checkpoint. Physical terminal activation, Windows Writer communication, receipt and EFTPOS acceptance remain separate; no business or device operation is performed by this source change. No physical PASS is claimed. Private store diagnostic data and activation credentials are excluded from public artifacts. Existing catalog and other concurrent assignments remain preserved.
