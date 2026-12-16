import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ensurePlatformSchemaOnly } from "../src/platform-schema-only.js";

function isolatedCI() {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.CI === "true" && process.env.NODE_ENV === "test" &&
      ["localhost", "127.0.0.1", "postgres"].includes(url.hostname) &&
      url.pathname === "/myworkstation_test";
  } catch { return false; }
}

test("Complete platform DDL preserves four active reads and rolls back a blocked partial repair", {
  skip: !isolatedCI(),
}, async () => {
  const { PrismaClient } = await import("@prisma/client");
  const schema = "repair_" + randomUUID().replaceAll("-", "");
  const startup = new PrismaClient();
  const reader = new PrismaClient();
  const run = (client, fn) => client.$transaction(async tx => {
    await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
    return fn(tx);
  }, { timeout: 15000 });
  const blocked = error => error.meta?.code === "55P03";
  const columns = tx => tx.$queryRaw`
    SELECT attname::text AS name FROM pg_catalog.pg_attribute
    WHERE NOT attisdropped AND (
      (attrelid = '"Company"'::regclass AND attname = 'commercialNotes') OR
      (attrelid = '"Store"'::regclass AND attname = 'responsibleEmail')
    ) ORDER BY name
  `;
  let created = false;
  try {
    await startup.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    await run(startup, async tx => {
      await tx.$executeRawUnsafe(`CREATE TYPE "UserRole" AS ENUM ('OWNER','SUPER_ADMIN')`);
      for (const table of ["Company", "Store", "User"]) {
        await tx.$executeRawUnsafe(`CREATE TABLE "${table}" (id text PRIMARY KEY)`);
        await tx.$executeRawUnsafe(`INSERT INTO "${table}" VALUES ('synthetic')`);
      }
      await ensurePlatformSchemaOnly(tx);
      await tx.$executeRawUnsafe(`INSERT INTO "PilotStoreProfile" ("storeId","companyId") VALUES ('synthetic','synthetic')`);
      await tx.$executeRawUnsafe(`UPDATE "Company" SET "plan" = 'CUSTOM'`);
      await tx.$executeRawUnsafe(`UPDATE "User" SET "sessionVersion" = 7`);
    });
    await run(reader, async tx => {
      const read = () => tx.$queryRaw`
        SELECT c.plan, u."sessionVersion", s.id, p."storeId"
        FROM "Company" c CROSS JOIN "Store" s CROSS JOIN "User" u CROSS JOIN "PilotStoreProfile" p
      `;
      const expected = [{plan: "CUSTOM", sessionVersion: 7, id: "synthetic", storeId: "synthetic"}];
      assert.deepEqual(await read(), expected);
      await assert.rejects(run(startup, other => other.$executeRawUnsafe(
        'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true'
      )), blocked);
      await run(startup, ensurePlatformSchemaOnly);
      assert.deepEqual(await read(), expected);
    });
    // The Company repair comes first. If Store is busy the transaction must undo both.
    await run(startup, async tx => {
      await tx.$executeRawUnsafe('ALTER TABLE "Company" DROP COLUMN "commercialNotes"');
      await tx.$executeRawUnsafe('ALTER TABLE "Store" DROP COLUMN "responsibleEmail"');
    });
    await run(reader, async tx => {
      await tx.$queryRaw`SELECT id FROM "Store"`;
      await assert.rejects(run(startup, ensurePlatformSchemaOnly), blocked);
      assert.deepEqual(await columns(tx), []);
    });
    await run(startup, ensurePlatformSchemaOnly);
    await run(startup, async tx => {
      assert.deepEqual(await columns(tx), [{name: "commercialNotes"}, {name: "responsibleEmail"}]);
      assert.deepEqual(await tx.$queryRaw`SELECT plan FROM "Company"`, [{plan:"CUSTOM"}]);
    });
  } finally {
    try { if (created) await startup.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await Promise.all([reader.$disconnect(), startup.$disconnect()]); }
  }
});
