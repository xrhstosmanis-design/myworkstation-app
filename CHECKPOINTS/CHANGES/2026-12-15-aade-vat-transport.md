## 15/12/2026 12:22 EET — AADE-VAT-TRANSPORT-01 · ASSIGNED - /root · hosted LAB NOT TESTED

Branch `codex/aade-vat-lookup-timeout-20261215` from e8347851. Official VAT lookup leaked an upstream connect timeout into the generic HTTP 500 handler. Classify network failures without retrying SOAP or bypassing identity checks. Synthetic local HTTP and PG17/18 verified. CI, hosted acceptance and approved release pending. See CHECKPOINTS/CHANGES/2026-12-15-aade-vat-transport.md.

## Evidence

The production VAT lookup timed out connecting to the registry at 12:18:59 Athens (UND_ERR_CONNECT_TIMEOUT, 10 s). The supplier creation path at 12:19:19 returned its existing safe 502 before creating a supplier. No evidence ties the two failures to one store or VAT number. Upstream availability is unknown.

## Scope and verification

Keep the existing request deadline. Normalize fetch and response-body network failures to an explicit 502 with a Greek message. No upstream error body, credentials, additional lookup, VIES fallback, automatic retry or new write. Keep input validation, identity matching, grants and the existing supplier caller's independent handling.

Three new regression tests failed on the old adapter. All five pass with node --test server/test/aade-basic-registry-transport.test.js. An additional loopback check on each of PostgreSQL 17 and 18 used the actual GET handler and final error middleware with a synthetic owner, stubbed permission middleware, store/company context, credential decoding and transport. Local Supplier and StoreIntegrationCredential tables, no customer data. Forced connect timeout returned generic 500 before and explicit 502 after, with one call and zero suppliers. This does not establish success of an actual registry request.

Next verify hosted LAB with simulated transport, confirm staff rights and no unintended creation. Production release requires separate approval. Check subsequent official lookup and supplier flow in the affected environment. No production changes, schema change or backup actions. Rollback via reviewed code revert.
