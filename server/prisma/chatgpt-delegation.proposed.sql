-- PROPOSAL ONLY: never run by an HTTP request, startup, or this feature flag.
-- Lifecycle/backup ownership review and isolated native acceptance are required
-- before installation. No existing business/auth tables are altered or locked.
CREATE TABLE "ChatgptOAuthActor" (
  "actorId" TEXT NOT NULL PRIMARY KEY,
  "epoch" INTEGER NOT NULL DEFAULT 0 CHECK ("epoch" >= 0)
);
CREATE TABLE "ChatgptOAuthGrant" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "actorId" TEXT NOT NULL REFERENCES "ChatgptOAuthActor"("actorId"),
  "epoch" INTEGER NOT NULL,
  "binding" TEXT NOT NULL,
  "identityEnc" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ChatgptOAuthGrant_actor" ON "ChatgptOAuthGrant"("actorId");
CREATE TABLE "ChatgptOAuthToken" (
  "hash" TEXT NOT NULL PRIMARY KEY,
  "grantId" TEXT NOT NULL REFERENCES "ChatgptOAuthGrant"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ACCESS', 'REFRESH', 'CODE')),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "usedAt" TIMESTAMPTZ
);
CREATE INDEX "ChatgptOAuthToken_grant" ON "ChatgptOAuthToken"("grantId");

CREATE TABLE "ChatgptOAuthRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "binding" TEXT NOT NULL,
  "csrfHash" TEXT NOT NULL,
  "cookieHash" TEXT NOT NULL,
  "payloadEnc" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL
);
CREATE INDEX "ChatgptOAuthRequest_binding" ON "ChatgptOAuthRequest"("binding");
