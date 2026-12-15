import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

function isolated() {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV === "test" && ["localhost", "127.0.0.1", "postgres"].includes(url.hostname)
      && /test/i.test(url.pathname);
  } catch { return false; }
}

test("Platform schema-only repairs missing columns and repeats all DDL under four concurrent table reads", {
  skip: !isolated(),
}, async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { ensurePlatformCompanyColumns, ensurePlatformAccessColumns, ensurePlatformPilotColumns, ensurePlatformSchemaOnly } = await import("../src/platform-schema-only.js");
  const schema = "platform_lock_" + randomUUID().replaceAll("-", "");
  const reader = new PrismaClient();
  const startup = new PrismaClient();
  async function run(client, action) {
    return client.$transaction(async tx => {
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
      return action(tx);
    });
  }
  try {
    await reader.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    try {
      await run(startup, async tx => {
        await tx.$executeRawUnsafe('CREATE TABLE "Company" (id text PRIMARY KEY)');
        await tx.$executeRawUnsafe('INSERT INTO "Company" VALUES (1)');
        for (const table of ["User", "Store", "PilotStoreProfile"]) {
          await tx.$executeRawUnsafe(`CREATE TABLE "${table}" (id text PRIMARY KEY)`);
          await tx.$executeRawUnsafe(`INSERT INTO "${table}" VALUES (1)`);
        }
        await ensurePlatformAccessColumns(tx);
        await ensurePlatformPilotColumns(tx);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT * FROM "Store"'), [{
          id: "1", responsibleEmail: null, cashCloseEmailEnabled: true,
        }]);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT * FROM "User"'), [{
          id: "1", mustChangePassword: false, totpSecret: null, totpEnabled: false,
          totpRecoveryCodes: null, sessionVersion: 0,
        }]);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT * FROM "PilotStoreProfile"'), [{
          id: "1", loginTestedAt: null, shiftOpenTestedAt: null, shiftCloseTestedAt: null, kioskUnaffectedAt: null,
        }]);
        await tx.$executeRawUnsafe('UPDATE "Store" SET "cashCloseEmailEnabled" = false');
        await tx.$executeRawUnsafe('UPDATE "User" SET "sessionVersion" = 7, "totpEnabled" = true');
        await tx.$executeRawUnsafe('UPDATE "PilotStoreProfile" SET "loginTestedAt" = now()');
        await ensurePlatformCompanyColumns(tx);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT * FROM "Company"'), [{
          id: "1", active: true, plan: "TRIAL", trialEndsAt: null, licenseStatus: "TRIAL",
          subscriptionStartsAt: null, subscriptionEndsAt: null, autoRenew: false, commercialNotes: null,
        }]);
        await tx.$executeRawUnsafe(`UPDATE "Company" SET "plan" = 'CUSTOM', "active" = false`);
        await tx.$executeRawUnsafe('ALTER TABLE "Company" DROP COLUMN "commercialNotes"');
        await ensurePlatformCompanyColumns(tx);
        // Complete the minimal synthetic fixture for the actual schema-only entry point.
        await tx.$executeRawUnsafe(`CREATE TYPE "UserRole" AS ENUM ('OWNER', 'SUPER_ADMIN')`);
        await tx.$executeRawUnsafe('ALTER TABLE "PilotStoreProfile" ADD COLUMN "companyId" TEXT');
        await ensurePlatformSchemaOnly(tx);
      });
      await run(reader, async tx => {
        const sql = 'SELECT "active", "plan", "commercialNotes" FROM "Company"';
        const expected = [{ active: false, plan: "CUSTOM", commercialNotes: null }];
        assert.deepEqual(await tx.$queryRawUnsafe(sql), expected);
        // Keep the first transaction open while a separate connection attempts startup.
        await assert.rejects(run(startup, other => other.$executeRawUnsafe(
          'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true'
        )), error => error.meta?.code === "55P03");
        const read = 'SELECT "cashCloseEmailEnabled", "sessionVersion", "totpEnabled", ' +
          '"loginTestedAt" IS NOT NULL AS tested FROM "Store" CROSS JOIN "User" CROSS JOIN "PilotStoreProfile"';
        const values = [{ cashCloseEmailEnabled: false, sessionVersion: 7, totpEnabled: true, tested: true }];
        assert.deepEqual(await tx.$queryRawUnsafe(read), values);
        await run(startup, async other => {
          // Run the same schema function used by the persistent LAB candidate.
          // An unguarded ADD COLUMN on any of the four relations times out here.
          await ensurePlatformSchemaOnly(other);
          const exclusive = await other.$queryRaw`
            SELECT relation::regclass::text AS name
            FROM pg_catalog.pg_locks
            WHERE pid = pg_backend_pid() AND mode = 'AccessExclusiveLock'
              AND relation IN ('"Company"'::regclass, '"Store"'::regclass,
                               '"User"'::regclass, '"PilotStoreProfile"'::regclass)
          `;
          assert.deepEqual(exclusive, []);
        });
        assert.deepEqual(await tx.$queryRawUnsafe(read), values);
        assert.deepEqual(await tx.$queryRawUnsafe(sql), expected);
      });
    } finally {
      await reader.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    }
  } finally {
    await Promise.all([reader.$disconnect(), startup.$disconnect()]);
  }
});
