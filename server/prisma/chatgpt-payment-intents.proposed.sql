-- PROPOSED ONLY: isolated-test/review input, not a production migration or startup DDL.
-- No native financial table/trigger/ACL/foreign key is created or modified here.
CREATE SCHEMA IF NOT EXISTS "mws_chatgpt_payments";
CREATE TABLE IF NOT EXISTS "mws_chatgpt_payments"."PaymentIntent" (
  "id" text PRIMARY KEY,
  "payload" jsonb NOT NULL,
  "confirmationDigest" text NOT NULL CHECK ("confirmationDigest" ~ '^[a-f0-9]{64}$'),
  "state" text NOT NULL DEFAULT 'PREPARED' CHECK ("state" IN ('PREPARED','EXECUTING','RECORDED','UNKNOWN','STALE')),
  "receipt" jsonb,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (("state"='RECORDED')=("receipt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "PaymentIntent_expiry_idx" ON "mws_chatgpt_payments"."PaymentIntent" ("expiresAt");
