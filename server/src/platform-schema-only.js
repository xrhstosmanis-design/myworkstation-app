// Schema-only portion of the historical platform bootstrap. No seed, accounts or workers.
// Deliberately accepts an explicit DB client/transaction; it has no connection of its own.
// Even a no-op ADD COLUMN IF NOT EXISTS queues an exclusive table lock.
// Resolve the same relation as the unqualified ALTER, including the search path.
async function installedPlatformColumns(client, relation) {
  const columns = await client.$queryRaw`
    SELECT attname::text AS name
    FROM pg_catalog.pg_attribute
    WHERE attrelid = pg_catalog.to_regclass(${relation})
      AND attnum > 0 AND NOT attisdropped
  `;
  return new Set(columns.map(column => column.name));
}

export async function ensurePlatformCompanyColumns(client) {
  const installed = await installedPlatformColumns(client, '"Company"');
  const definitions = [
    ["active", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true`],
    ["plan", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "plan" TEXT NOT NULL DEFAULT 'TRIAL'`],
    ["trialEndsAt", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3)`],
    ["licenseStatus", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "licenseStatus" TEXT NOT NULL DEFAULT 'TRIAL'`],
    ["subscriptionStartsAt", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "subscriptionStartsAt" TIMESTAMP(3)`],
    ["subscriptionEndsAt", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "subscriptionEndsAt" TIMESTAMP(3)`],
    ["autoRenew", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "autoRenew" BOOLEAN NOT NULL DEFAULT false`],
    ["commercialNotes", `ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "commercialNotes" TEXT`],
  ];
  for (const [name, sql] of definitions) {
    if (!installed.has(name)) await client.$executeRawUnsafe(sql);
  }
}

export async function ensurePlatformAccessColumns(client) {
  const storeColumns = await installedPlatformColumns(client, '"Store"');
  if (!storeColumns.has("responsibleEmail")) {
    await client.$executeRawUnsafe(`ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "responsibleEmail" TEXT`);
  }
  await client.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "OwnerCompanyAccess" ("ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE, "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("ownerId","companyId"))`);
  await client.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "OwnerCompanyAccess_company_idx" ON "OwnerCompanyAccess" ("companyId")`);
  if (!storeColumns.has("cashCloseEmailEnabled")) {
    await client.$executeRawUnsafe(`ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "cashCloseEmailEnabled" BOOLEAN NOT NULL DEFAULT true`);
  }
  const userColumns = await installedPlatformColumns(client, '"User"');
  if (!userColumns.has("mustChangePassword")) {
    await client.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false`);
  }
  if (!userColumns.has("totpSecret")) {
    await client.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "totpSecret" TEXT`);
  }
  if (!userColumns.has("totpEnabled")) {
    await client.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false`);
  }
  if (!userColumns.has("totpRecoveryCodes")) {
    await client.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "totpRecoveryCodes" TEXT`);
  }
  if (!userColumns.has("sessionVersion")) {
    await client.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0`);
  }
}

export async function ensurePlatformPilotColumns(client) {
  const pilotStoreProfileColumns = await installedPlatformColumns(client, '"PilotStoreProfile"');
  if (!pilotStoreProfileColumns.has("loginTestedAt")) {
    await client.$executeRawUnsafe(`ALTER TABLE "PilotStoreProfile" ADD COLUMN IF NOT EXISTS "loginTestedAt" TIMESTAMPTZ`);
  }
  if (!pilotStoreProfileColumns.has("shiftOpenTestedAt")) {
    await client.$executeRawUnsafe(`ALTER TABLE "PilotStoreProfile" ADD COLUMN IF NOT EXISTS "shiftOpenTestedAt" TIMESTAMPTZ`);
  }
  if (!pilotStoreProfileColumns.has("shiftCloseTestedAt")) {
    await client.$executeRawUnsafe(`ALTER TABLE "PilotStoreProfile" ADD COLUMN IF NOT EXISTS "shiftCloseTestedAt" TIMESTAMPTZ`);
  }
  if (!pilotStoreProfileColumns.has("kioskUnaffectedAt")) {
    await client.$executeRawUnsafe(`ALTER TABLE "PilotStoreProfile" ADD COLUMN IF NOT EXISTS "kioskUnaffectedAt" TIMESTAMPTZ`);
  }
}

export async function ensurePlatformSchemaOnly(db) {
  // Existing Render databases predate Platform Admin. These idempotent changes
  // add only missing fields/tables and preserve all operational data.
  await db.$executeRawUnsafe(`ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN'`);
  await ensurePlatformCompanyColumns(db);
  await ensurePlatformAccessColumns(db);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CompanyModule" (
      "id" TEXT NOT NULL,
      "companyId" TEXT NOT NULL,
      "moduleKey" TEXT NOT NULL,
      "active" BOOLEAN NOT NULL DEFAULT true,
      "startsAt" TIMESTAMP(3),
      "endsAt" TIMESTAMP(3),
      "notes" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CompanyModule_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "CompanyModule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "CompanyModule_companyId_moduleKey_key" ON "CompanyModule"("companyId","moduleKey")`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "CompanyModule_companyId_idx" ON "CompanyModule"("companyId")`);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CompanyManagedControlTerms" (
      "companyId" TEXT PRIMARY KEY,
      "controlPlan" TEXT NOT NULL DEFAULT 'NONE',
      "monthlyPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
      "notes" TEXT,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CompanyManagedControlTerms_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PlatformPosDraft" ("id" TEXT PRIMARY KEY,"layoutJson" JSONB NOT NULL,"version" INTEGER NOT NULL DEFAULT 1,"updatedBy" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StorePosLayout" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"layoutJson" JSONB NOT NULL,"version" INTEGER NOT NULL DEFAULT 1,"publishedBy" TEXT,"publishedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StorePosLayout_company_idx" ON "StorePosLayout"("companyId")`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PilotStoreProfile" (
    "storeId" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "pcName" TEXT,
    "operatingHours" TEXT,
    "responsibleName" TEXT,
    "notes" TEXT,
    "backupConfirmedAt" TIMESTAMPTZ,
    "designFrozenAt" TIMESTAMPTZ,
    "databaseFrozenAt" TIMESTAMPTZ,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PilotStoreProfile_company_idx" ON "PilotStoreProfile"("companyId")`);
  await ensurePlatformPilotColumns(db);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "UserSession" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "deviceName" TEXT,
      "userAgent" TEXT,
      "ipAddress" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expiresAt" TIMESTAMP(3) NOT NULL,
      "revokedAt" TIMESTAMP(3),
      CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "UserSession_userId_idx" ON "UserSession"("userId")`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "UserSession_expiresAt_idx" ON "UserSession"("expiresAt")`);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "AuthAudit" (
      "id" TEXT NOT NULL,
      "userId" TEXT,
      "email" TEXT NOT NULL,
      "event" TEXT NOT NULL,
      "success" BOOLEAN NOT NULL,
      "deviceName" TEXT,
      "userAgent" TEXT,
      "ipAddress" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "AuthAudit_pkey" PRIMARY KEY ("id")
    )
  `);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AuthAudit_userId_idx" ON "AuthAudit"("userId")`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AuthAudit_createdAt_idx" ON "AuthAudit"("createdAt")`);
}
