-- PROPOSAL ONLY: never run by an HTTP request, startup, or this feature flag.
-- Lifecycle/backup ownership review and isolated native acceptance are required
-- before installation. No existing business/auth tables are altered or locked.
-- Keep auth-only relations outside the reviewed public store lifecycle catalogue.
-- No foreign key, trigger or dependency may cross into the business schema.
CREATE SCHEMA "mws_chatgpt_auth";

CREATE TABLE "mws_chatgpt_auth"."ChatgptOAuthActor" (
  "actorId" TEXT NOT NULL PRIMARY KEY,
  "epoch" INTEGER NOT NULL DEFAULT 0 CHECK ("epoch" >= 0)
);
CREATE TABLE "mws_chatgpt_auth"."ChatgptOAuthGrant" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "actorId" TEXT NOT NULL REFERENCES "mws_chatgpt_auth"."ChatgptOAuthActor"("actorId"),
  "epoch" INTEGER NOT NULL,
  "binding" TEXT NOT NULL,
  "identityEnc" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ChatgptOAuthGrant_actor" ON "mws_chatgpt_auth"."ChatgptOAuthGrant"("actorId");
CREATE TABLE "mws_chatgpt_auth"."ChatgptOAuthToken" (
  "hash" TEXT NOT NULL PRIMARY KEY,
  "grantId" TEXT NOT NULL REFERENCES "mws_chatgpt_auth"."ChatgptOAuthGrant"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ACCESS', 'REFRESH', 'CODE')),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "usedAt" TIMESTAMPTZ
);
CREATE INDEX "ChatgptOAuthToken_grant" ON "mws_chatgpt_auth"."ChatgptOAuthToken"("grantId");

CREATE TABLE "mws_chatgpt_auth"."ChatgptOAuthRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "binding" TEXT NOT NULL,
  "csrfHash" TEXT NOT NULL,
  "cookieHash" TEXT NOT NULL,
  "payloadEnc" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL
);
CREATE INDEX "ChatgptOAuthRequest_binding" ON "mws_chatgpt_auth"."ChatgptOAuthRequest"("binding");
