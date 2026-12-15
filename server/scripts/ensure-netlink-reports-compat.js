import {ensureNetlinkPaidIssuanceSchema,netlinkPaidIssuanceSql} from "../src/integrations/netlink/paid-issuance-schema.js";
import {PrismaClient} from "@prisma/client";

const prisma=new PrismaClient();

// ADD COLUMN IF NOT EXISTS still queues AccessExclusiveLock behind readers.
// Skip only the fully installed paid schema. The original owner handles every
// repair, including missing sequences and indexes, in the original order.
// An existing incompatible index is not repaired by CREATE INDEX IF NOT EXISTS.
// Do not attempt destructive repair during application startup.
async function paidSchemaState(db){
  const statements=netlinkPaidIssuanceSql;
  if(!statements[0]?.startsWith('CREATE SEQUENCE IF NOT EXISTS "NetlinkPaidProviderRequestSeq" ') ||
     !statements.at(-1)?.startsWith('CREATE INDEX IF NOT EXISTS "NetlinkTransaction_paid_checkout_idx" ON "NetlinkTransaction" '))throw new Error("[startup] Unknown Netlink paid schema definition; owner review required");
  const columns=statements.slice(1,-1).map(sql=>
    /^ALTER TABLE "NetlinkTransaction" ADD COLUMN IF NOT EXISTS "([A-Za-z0-9_]+)" (?:TEXT|NUMERIC\(14,2\)|TIMESTAMPTZ|JSONB)$/.exec(sql)?.[1]);
  if(!columns.length || columns.some(name=>!name))throw new Error("[startup] Unknown Netlink paid columns; owner review required");
  const [row]=await db.$queryRaw`
    SELECT
      (SELECT count(*) FROM pg_catalog.pg_attribute a
       WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
         AND a.attname=ANY(${columns}::text[]))=${columns.length}::int
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_class s
                  WHERE s.relnamespace=t.relnamespace AND s.relkind='S'
                    AND s.relname='NetlinkPaidProviderRequestSeq')
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_index i
                  JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
                  WHERE i.indrelid=t.oid AND i.indisvalid AND i.indisready
                    AND idx.relnamespace=t.relnamespace
                    AND idx.relname='NetlinkTransaction_paid_checkout_idx') AS installed,
      EXISTS (SELECT 1 FROM pg_catalog.pg_class idx
              WHERE idx.relnamespace=t.relnamespace
                AND idx.relname='NetlinkTransaction_paid_checkout_idx'
                AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index i
                                WHERE i.indexrelid=idx.oid AND i.indrelid=t.oid
                                  AND i.indisvalid AND i.indisready)) AS "conflictingIndex"
    FROM pg_catalog.pg_class t
    WHERE t.oid=pg_catalog.to_regclass('"NetlinkTransaction"')
      AND t.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
      AND t.relkind='r'`;
  return {tablePresent:!!row,installed:row?.installed===true,conflictingIndex:row?.conflictingIndex===true};
}

try{
  const state=await paidSchemaState(prisma);
  if(state.conflictingIndex)throw new Error("[startup] Netlink paid checkout index exists but is invalid, unready or attached elsewhere; DBA repair required before startup");
  if(!state.installed){
    const repair=await ensureNetlinkPaidIssuanceSchema(prisma);
    if((state.tablePresent || repair?.ready) && !(await paidSchemaState(prisma)).installed)
      throw new Error("[startup] Netlink paid schema remains incomplete after initialization; DBA review required");
  }
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "NetlinkCancellationRequest" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT NOT NULL,
      "storeId" TEXT NOT NULL,
      "transactionId" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDING_NETLINK',
      "reason" TEXT NOT NULL,
      "requestedById" TEXT,
      "requestedByName" TEXT,
      "netlinkReference" TEXT,
      "netlinkResponse" TEXT,
      "resolvedAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "NetlinkCancellationRequest_transaction_uq"
    ON "NetlinkCancellationRequest"("transactionId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "NetlinkCancellationRequest_company_created_idx"
    ON "NetlinkCancellationRequest"("companyId", "createdAt" DESC)
  `);
  console.log("[startup] Netlink reports and cancellation-request storage ready");
}finally{await prisma.$disconnect()}
