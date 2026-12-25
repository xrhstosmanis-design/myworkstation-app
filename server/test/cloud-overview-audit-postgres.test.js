import test from "node:test";
import assert from "node:assert/strict";

const isolated = process.env.GITHUB_ACTIONS === "true" && process.env.NODE_ENV === "test" &&
  process.env.DATABASE_URL === "postgresql://postgres:postgres@localhost:5432/myworkstation_test";

test("Cloud overview preserves the latest 20 and scopes audit events to both company and store", {
  skip: !isolated,
}, async t => {
  const { PrismaClient, Prisma } = await import("@prisma/client");
  const { cloudOverviewAuditQuery } = await import("../src/services/cloud-overview-audit.js");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL search_path TO pg_temp");
      await tx.$executeRawUnsafe(`CREATE TEMP TABLE "CloudAudit" (
        id text PRIMARY KEY, "companyId" text NOT NULL, "storeId" text,
        "actorType" text NOT NULL, "actorId" text NOT NULL, "eventType" text NOT NULL,
        details jsonb NOT NULL, "createdAt" timestamptz NOT NULL
      ) ON COMMIT DROP`);
      await tx.$executeRawUnsafe(`CREATE INDEX "CloudAudit_company_created_idx"
        ON "CloudAudit" ("companyId", "createdAt")`);
      await tx.$executeRawUnsafe(`INSERT INTO "CloudAudit"
        SELECT n::text, CASE WHEN n<=26 THEN 'A' ELSE 'B' END,
          CASE WHEN n<=25 THEN 'store' WHEN n=26 THEN 'other' ELSE 'sibling' END,
          'DEVICE', 'synthetic', 'READ', jsonb_build_object('n',n),
          timestamptz '2026-01-01 00:00:00+00' + n * interval '1 second'
        FROM generate_series(1,20000) n`);
      await tx.$executeRawUnsafe('ANALYZE "CloudAudit"');
      const store = { companyId: "A", id: "store" };
      const previous = Prisma.sql`SELECT * FROM "CloudAudit" WHERE "storeId"=${store.id}
        ORDER BY "createdAt" DESC LIMIT 20`;
      const candidate = cloudOverviewAuditQuery(store);
      const baseline = await tx.$queryRaw(previous);
      assert.deepEqual(baseline.map(row => row.id), Array.from({length:20}, (_,i) => String(25-i)));
      assert.deepEqual(await tx.$queryRaw(candidate), baseline);
      assert.deepEqual(await tx.$queryRaw(cloudOverviewAuditQuery({...store,id:"absent"})), []);
      for (const [label,sql] of [["previous",previous],["scoped",candidate]]) {
        const [result] = await tx.$queryRaw(Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`);
        const plan = result["QUERY PLAN"][0];
        const node = plan.Plan;
        const usesIndex = JSON.stringify(node).includes("CloudAudit_company_created_idx");
        t.diagnostic(JSON.stringify({label, usesIndex, rows:node["Actual Rows"],
          localHits:node["Local Hit Blocks"], ms:plan["Execution Time"]}));
        assert.equal(node["Actual Rows"], 20);
        if (label === "scoped") assert.ok(usesIndex);
      }
      // A stale event from another company must never displace a valid entry.
      await tx.$executeRawUnsafe(`INSERT INTO "CloudAudit" VALUES
        ('foreign','B','store','DEVICE','synthetic','READ','{}','2026-02-01'),
        ('unbound','A',NULL,'DEVICE','synthetic','READ','{}','2026-02-02')`);
      assert.equal((await tx.$queryRaw(previous))[0].id, "foreign");
      assert.deepEqual(await tx.$queryRaw(candidate), baseline);
    }, { timeout: 15000 });
  } finally {
    await db.$disconnect();
  }
});
