# RBS duplicate confirmation audit

15/12/2026 Europe/Athens · No 1 · ASSIGNED - /root · fix/rbs-duplicate-confirmation-audit-20261215

The checkout endpoint can reject a recent matching basket with HTTP 409, then accept the same request after confirmation. The RBS snapshot discarded the decision, and both automatic finalizers always wrote FALSE. This made a confirmed repeat indistinguishable from an ordinary sale in the final audit. It does not establish that the operator collected money twice.

- Save the match selected by the server and the confirmation from the parsed checkout. Record the flag and linked DUPLICATE_CONFIRMED audit row inside the locked sale transaction, using the existing tenant, store, actor, transaction and fingerprint. Requests without that evidence retain the legacy behavior.
- No changes to the duplicate window, payment or dispatch controls, fiscal command, schema, production records or backup cron. No historical inference or backfill.
- Reproduced on local PostgreSQL 17.12 with synthetic requests. Before patch, CASH and CARD both failed the true flag assertion. After patch, 15/15 focused tests passed including concurrent finalizers and replay. Four unique synthetic sales produced four payments, four ledger entries and exactly two linked confirmations. Separately simulated client cancel and accept with mocked fetch. Cancel stopped at 409 and accept retried once with the same transaction key.
- Pending CI, hosted LAB verification with a synthetic writer, review and separately approved release. Verify a natural repeat in the affected environment before closing. Physical receipts and cash reconciliation are separate from audit correctness. Reverting the patch would lose evidence on future auto-finalizations.
