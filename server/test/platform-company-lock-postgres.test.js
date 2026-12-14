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

test("Company bootstrap repairs missing columns and leaves readers unblocked on repeat startup", {
  skip: !isolated(),
}, async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { ensurePlatformCompanyColumns } = await import("../src/platform-bootstrap.js");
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
        await tx.$executeRawUnsafe('CREATE TABLE "Company" (id int PRIMARY KEY)');
        await tx.$executeRawUnsafe('INSERT INTO "Company" VALUES (1)');
        await ensurePlatformCompanyColumns(tx);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT * FROM "Company"'), [{
          id: 1, active: true, plan: "TRIAL", trialEndsAt: null, licenseStatus: "TRIAL",
          subscriptionStartsAt: null, subscriptionEndsAt: null, autoRenew: false, commercialNotes: null,
        }]);
        await tx.$executeRawUnsafe(`UPDATE "Company" SET "plan" = 'CUSTOM', "active" = false`);
        await tx.$executeRawUnsafe('ALTER TABLE "Company" DROP COLUMN "commercialNotes"');
        await ensurePlatformCompanyColumns(tx);
      });
      await run(reader, async tx => {
        const sql = 'SELECT "active", "plan", "commercialNotes" FROM "Company"';
        const expected = [{ active: false, plan: "CUSTOM", commercialNotes: null }];
        assert.deepEqual(await tx.$queryRawUnsafe(sql), expected);
        // Keep the first transaction open while a separate connection attempts startup.
        await assert.rejects(run(startup, other => other.$executeRawUnsafe(
          'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true'
        )), error => error.meta?.code === "55P03");
        await run(startup, ensurePlatformCompanyColumns);
        assert.deepEqual(await tx.$queryRawUnsafe(sql), expected);
      });
    } finally {
      await reader.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    }
  } finally {
    await Promise.all([reader.$disconnect(), startup.$disconnect()]);
  }
});
