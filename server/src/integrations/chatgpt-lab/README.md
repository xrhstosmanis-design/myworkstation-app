# Synthetic LAB preview core

This is the first unmounted component of the owner-requested ChatGPT integration.
It is **not a connectable ChatGPT app**, OAuth implementation, MCP transport or
bank importer. No user account has been connected by running this module.

Run the local fictional demonstration from the repository root:

```sh
node server/scripts/run-chatgpt-lab-preview.mjs
node --test server/test/chatgpt-lab-preview-core.test.js
```

The runner uses an explicitly fictional authorizer and fixed sample data. Never
mount the runner as a service or use its authorizer for authentication.

`createLabPreviewCore` requires an injected host authorizer and a fixed LAB company,
store and user binding. The future host must authenticate credentials, verify token
issuer/signature/audience and expiration, check current revocation, actual LAB
identity, role, module and store permissions, and return a trusted scoped principal.
An environment label in this module is a configured boundary, not database proof
that a store is LAB. Do not construct principals from unverified model input.

The component checks that principal on every call. It supports only connection
status, preview of a built-in synthetic fixture and retrieval of the same grant's
unexpired preview. Arguments cannot supply arbitrary rows, a company/store, files
or URLs. Caller-returned results are independent copies. A bounded in-memory cache
expires entries within five minutes and at grant expiration. It is not durable.

The fixture exercises outgoing/incoming direction, ambiguous suppliers, invalid
dates and repeated transaction IDs. Matching is exact and fictional; it does not
allocate invoice balances. Repeated IDs within a preview stay unresolved. This
does not implement persistent financial idempotency across imports or restarts.

No HTTP route, database client, financial writer, file downloader, provider AI API,
schema migration, existing authentication change or production mount is included.
Actual OAuth, MCP connection, personal Pro eligibility, Excel/PDF workflows and
LAB financial acceptance remain unimplemented/unverified.
