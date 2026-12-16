import {ensureNetlinkPaidIssuanceSchema,netlinkPaidIssuanceSql} from "../src/integrations/netlink/paid-issuance-schema.js";
import {PrismaClient} from "@prisma/client";

const prisma=new PrismaClient();

// ADD COLUMN IF NOT EXISTS still queues AccessExclusiveLock behind readers.
// Skip only the fully installed paid schema. The original owner handles every
// repair, including missing sequences and indexes, in the original order.
// Existing incompatible indexes or sequences are not repaired by CREATE ... IF NOT EXISTS.
// The owner paid columns are nullable ordinary columns with no default; do not
// accept restored DDL that can fabricate a dispatch/collection timestamp or
// force an incomplete issuance to have an outcome. Data repair is DBA-only.
// Do not attempt destructive repair during application startup.
async function paidSchemaState(db){
  // The initializer uses name-based DDL. Admission must reject unsupported
  // same-name relations before it creates even the provider sequence.
  // An actually absent local table is still permitted to defer initialization.
  const [target]=await db.$queryRaw`
    WITH named AS (
      SELECT oid,relkind,relpersistence FROM pg_catalog.pg_class
      WHERE relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
        AND relname='NetlinkTransaction'
    )
    SELECT EXISTS (
      SELECT 1 FROM named
      WHERE relkind<>'r'
        OR oid IS DISTINCT FROM pg_catalog.to_regclass('"NetlinkTransaction"')
    ) OR (NOT EXISTS (SELECT 1 FROM named)
      AND pg_catalog.to_regclass('"NetlinkTransaction"') IS NOT NULL) AS conflicting,
      EXISTS (
        SELECT 1 FROM named
        WHERE relkind='r' AND (
          SELECT count(*) FROM pg_catalog.pg_attribute a
          WHERE a.attrelid=named.oid AND a.attnum>0 AND NOT a.attisdropped
            AND a.attname IN ('companyId','storeId')
            AND a.atttypid='pg_catalog.text'::pg_catalog.regtype AND a.atttypmod=-1
            AND a.attnotnull AND NOT a.atthasdef
            AND a.attgenerated='' AND a.attidentity=''
        )<>2
      ) AS "conflictingTenantKeys",
      EXISTS (
        SELECT 1 FROM named
        WHERE relkind='r' AND (
          NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_attribute a
            WHERE a.attrelid=named.oid AND a.attnum>0 AND NOT a.attisdropped
              AND a.attname='requestId'
              AND a.atttypid='pg_catalog.text'::pg_catalog.regtype AND a.atttypmod=-1
              AND a.attnotnull AND NOT a.atthasdef AND a.attgenerated='' AND a.attidentity=''
          )
          OR NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_index i
            JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
            WHERE i.indrelid=named.oid AND idx.relname='NetlinkTransaction_store_request_uq'
              AND i.indisvalid AND i.indisready AND i.indislive AND i.indisunique AND i.indimmediate
              AND NOT i.indisprimary AND NOT i.indisexclusion
              AND i.indnatts=2 AND i.indnkeyatts=2 AND i.indexprs IS NULL AND i.indpred IS NULL
              AND idx.relam=(SELECT oid FROM pg_catalog.pg_am WHERE amname='btree')
              AND i.indoption::text='0 0'
              AND (SELECT count(*) FROM (VALUES (0,'storeId'),(1,'requestId')) k(n,name)
                JOIN pg_catalog.pg_attribute a ON a.attrelid=named.oid AND a.attname=k.name
                  AND a.attnum=i.indkey[k.n] AND NOT a.attisdropped
                JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[k.n]
                  AND op.opcdefault AND op.opcmethod=idx.relam
                WHERE i.indcollation[k.n]=a.attcollation)=2
          )
          -- ON CONFLICT (storeId,requestId) infers every valid matching
          -- unique arbiter, not just the named owner index. A restored
          -- deferrable alternate (including reverse key order or INCLUDE)
          -- can fail a new reservation even when the owner index is ready.
          OR EXISTS (
            SELECT 1 FROM pg_catalog.pg_index i
            WHERE i.indrelid=named.oid AND i.indisvalid AND i.indisunique
              AND NOT i.indimmediate AND i.indnkeyatts=2
              AND i.indexprs IS NULL AND i.indpred IS NULL
              AND (SELECT count(*) FROM pg_catalog.pg_attribute a
                   WHERE a.attrelid=named.oid AND a.attnum>0 AND NOT a.attisdropped
                     AND a.attname IN ('storeId','requestId')
                     AND a.attnum IN (i.indkey[0],i.indkey[1]))=2
          )
        )
      ) AS "conflictingRequestUniqueness"
  `;
  if(!target||target.conflicting!==false)throw new Error("[startup] Netlink paid target is not the expected persistent ordinary table; DBA review required before startup");
  // The original Netlink storage owner requires explicit TEXT NOT NULL
  // tenant keys with no defaults or generation. Missing/malformed scope may
  // fail only after DDL, or appear index-ready while violating tenant binding.
  if(target.conflictingTenantKeys!==false)throw new Error("[startup] Netlink paid tenant keys differ from owner definition; DBA review required before startup");
  // The original owner migration, not paid startup, owns the durable
  // (storeId,requestId) key used by ON CONFLICT; require the full arbiter
  // before creating any paid objects. No automatic repair/delete is safe.
  if(target.conflictingRequestUniqueness!==false)throw new Error("[startup] Netlink paid request uniqueness differs from owner definition; DBA review required before startup");
  const statements=netlinkPaidIssuanceSql;
  if(statements[0]!=='CREATE SEQUENCE IF NOT EXISTS "NetlinkPaidProviderRequestSeq" AS INTEGER MINVALUE 1 MAXVALUE 2147483647 START WITH 1790000000 NO CYCLE' ||
     statements.at(-1)!=='CREATE INDEX IF NOT EXISTS "NetlinkTransaction_paid_checkout_idx" ON "NetlinkTransaction" ("companyId","storeId","checkoutId") WHERE "issuanceIntentEnc" IS NOT NULL')throw new Error("[startup] Unknown Netlink paid schema definition; owner review required");
  const definitions=statements.slice(1,-1).map(sql=>
    /^ALTER TABLE "NetlinkTransaction" ADD COLUMN IF NOT EXISTS "([A-Za-z0-9_]+)" (TEXT|NUMERIC\(14,2\)|TIMESTAMPTZ|JSONB)$/.exec(sql));
  if(!definitions.length || definitions.some(value=>!value))throw new Error("[startup] Unknown Netlink paid columns; owner review required");
  const canonicalTypes={TEXT:'text','NUMERIC(14,2)':'numeric(14,2)',TIMESTAMPTZ:'timestamp with time zone',JSONB:'jsonb'};
  const columns=definitions.map(value=>value[1]);
  const columnTypes=definitions.map(value=>canonicalTypes[value[2]]);
  if(new Set(columns).size!==columns.length)throw new Error("[startup] Duplicate Netlink paid columns; owner review required");
  const [row]=await db.$queryRaw`
    SELECT
      (SELECT count(*) FROM pg_catalog.pg_attribute a
       JOIN unnest(${columns}::text[], ${columnTypes}::text[]) AS expected(name,type)
         ON expected.name=a.attname
       WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
         AND pg_catalog.format_type(a.atttypid,a.atttypmod)=expected.type
         AND NOT a.attnotnull AND NOT a.atthasdef
         AND a.attgenerated='' AND a.attidentity='')=${columns.length}::int
      AND t.relpersistence='p'
      AND COALESCE(paid_sequence.compatible,false)
      AND COALESCE(paid_index.compatible,false) AS installed,
      paid_sequence.compatible IS FALSE AS "conflictingSequence",
      paid_index.compatible IS FALSE AS "conflictingIndex",
      EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
              JOIN unnest(${columns}::text[], ${columnTypes}::text[]) AS expected(name,type)
                ON expected.name=a.attname
              WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
                AND (pg_catalog.format_type(a.atttypid,a.atttypmod)<>expected.type
                  OR a.attnotnull OR a.atthasdef OR a.attgenerated<>'' OR a.attidentity<>'')) AS "conflictingColumns",
      t.relpersistence<>'p' AS "conflictingPersistence"
    FROM pg_catalog.pg_class t
    LEFT JOIN LATERAL (
      /* Metadata only: no allocation/reset. Restored high-water needs DBA evidence. */
      SELECT COALESCE(s.relkind='S' AND s.relpersistence='p'
        AND seq.seqtypid='pg_catalog.int4'::regtype
        AND seq.seqmin=1 AND seq.seqmax=2147483647
        AND seq.seqstart=1790000000 AND seq.seqincrement=1
        AND seq.seqcache=1 AND NOT seq.seqcycle
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_depend dep
          WHERE dep.classid='pg_catalog.pg_class'::regclass
            AND dep.objid=s.oid AND dep.refclassid='pg_catalog.pg_class'::regclass
            AND dep.deptype IN ('a','i')
        ), false) AS compatible
      FROM pg_catalog.pg_class s
      LEFT JOIN pg_catalog.pg_sequence seq ON seq.seqrelid=s.oid
      WHERE s.relnamespace=t.relnamespace AND s.relname='NetlinkPaidProviderRequestSeq'
    ) paid_sequence ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        i.indrelid=t.oid AND i.indisvalid AND i.indisready AND i.indislive
        AND NOT i.indisunique AND NOT i.indisprimary AND NOT i.indisexclusion
        AND i.indnatts=3 AND i.indnkeyatts=3 AND i.indexprs IS NULL
        AND idx.relam=(SELECT oid FROM pg_catalog.pg_am WHERE amname='btree')
        AND i.indoption::text='0 0 0'
        AND pg_catalog.pg_get_expr(i.indpred,i.indrelid,false)='("issuanceIntentEnc" IS NOT NULL)'
        AND (SELECT count(*) FROM (VALUES (0,'companyId'),(1,'storeId'),(2,'checkoutId')) AS k(n,name)
             JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname=k.name
               AND a.attnum=i.indkey[k.n] AND NOT a.attisdropped
             JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[k.n]
               AND op.opcdefault AND op.opcmethod=idx.relam
             WHERE i.indcollation[k.n]=a.attcollation)=3,false) AS compatible
      FROM pg_catalog.pg_class idx
      LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=idx.oid
      WHERE idx.relnamespace=t.relnamespace AND idx.relname='NetlinkTransaction_paid_checkout_idx'
    ) paid_index ON true
    WHERE t.oid=pg_catalog.to_regclass('"NetlinkTransaction"')
      AND t.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
      AND t.relkind='r'`;
  return {tablePresent:!!row,installed:row?.installed===true,conflictingSequence:row?.conflictingSequence===true,conflictingIndex:row?.conflictingIndex===true,conflictingColumns:row?.conflictingColumns===true,conflictingPersistence:row?.conflictingPersistence===true};
}

// Owner DDL never installs user triggers on these provider ledgers. A
// restored hook can rewrite NEW or suppress DML, e.g. UPDATE reports one
// affected row yet the durable EXECUTING claim is not persisted. Do not drop
// or disable anything automatically; require DBA review before owner DDL.
async function assertNoOwnerDmlHooks(db){
  const [state]=await db.$queryRaw`
    WITH owner AS (
      SELECT oid FROM pg_catalog.pg_class target
      WHERE target.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
        AND target.relname IN ('NetlinkTransaction','NetlinkCancellationRequest')
    )
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_inherits e
      WHERE e.inhparent IN (SELECT oid FROM owner)
        OR e.inhrelid IN (SELECT oid FROM owner)
    ) AS "conflictingInheritance", EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger tr
      JOIN pg_catalog.pg_class target ON target.oid=tr.tgrelid
      WHERE target.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
        AND target.relname IN ('NetlinkTransaction','NetlinkCancellationRequest')
        AND NOT tr.tgisinternal AND tr.tgenabled<>'D'
    ) AS conflicting, EXISTS (
      SELECT 1 FROM pg_catalog.pg_rewrite r
      WHERE r.ev_class IN (SELECT oid FROM owner)
        AND r.ev_type IN ('2','3','4') AND r.ev_enabled<>'D'
    ) AS "conflictingRewrite", EXISTS (
      SELECT 1 FROM pg_catalog.pg_class target
      WHERE target.oid IN (SELECT oid FROM owner)
        AND target.relrowsecurity
    ) AS "conflictingRowSecurity", EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_collation co ON co.oid=a.attcollation
      WHERE a.attrelid IN (SELECT oid FROM owner)
        AND a.attnum>0 AND NOT a.attisdropped
        AND NOT co.collisdeterministic
    ) AS "conflictingOwnerCollation"`;
  // Ordinary-table inheritance is not partitioning: parent indexes do not
  // constrain child rows and recursive UPDATE can run an uninspected child
  // hook, including in another schema. These exact owner tables must be
  // standalone (the canonical migration defines no inheritance edges).
  if(state?.conflictingInheritance!==false)throw new Error("[startup] Netlink owner relation has an inheritance/partition edge; DBA review required before startup");
  if(state?.conflicting!==false)throw new Error("[startup] Netlink owner relation has an enabled non-internal DML trigger; DBA review required before startup");
  // The canonical owner migration has neither rewrite rules nor RLS.
  // Restored rules can bypass a claim/insert or execute extra DML; owner
  // uniqueness cannot protect against SQL rewriting. An active policy can
  // hide ownership rows from the runtime role even when a privileged startup
  // connection sees them. Fail closed without disabling or changing policy.
  if(state?.conflictingRewrite!==false)throw new Error("[startup] Netlink owner relation has an enabled DML rewrite rule; DBA review required before startup");
  if(state?.conflictingRowSecurity!==false)throw new Error("[startup] Netlink owner relation enables row security; DBA review required before startup");
  // The canonical owner migration has deterministic text equality. A restored
  // nondeterministic collation can collapse byte-distinct company/store/request
  // identifiers or status tokens, while the named indexes still look valid.
  // Reject that equality contract before any owner DDL and after initialization.
  if(state?.conflictingOwnerCollation!==false)throw new Error("[startup] Netlink owner relation has a nondeterministic collation; DBA review required before startup");
}

// Cancellation uniqueness is provider safety: IF NOT EXISTS accepts even a
// same-name nonunique/partial index. Preflight before either owner can mutate.
async function cancellationSchemaState(db){
  const [row]=await db.$queryRaw`
    WITH target AS (
      SELECT oid,relkind,relpersistence,relnamespace
      FROM pg_catalog.pg_class WHERE relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
        AND relname='NetlinkCancellationRequest'
    ), expected(name,kind,required,def) AS (VALUES
      ('id','text',true,NULL::text), ('companyId','text',true,NULL),
      ('storeId','text',true,NULL), ('transactionId','text',true,NULL),
      ('status','text',true,'''PENDING_NETLINK''::text'), ('reason','text',true,NULL),
      ('requestedById','text',false,NULL), ('requestedByName','text',false,NULL),
      ('netlinkReference','text',false,NULL), ('netlinkResponse','text',false,NULL),
      ('resolvedAt','timestamp with time zone',false,NULL),
      ('createdAt','timestamp with time zone',true,'now()'),
      ('updatedAt','timestamp with time zone',true,'now()')
    ), definition AS (
      SELECT t.oid, t.relkind='r' AND t.relpersistence='p'
        AND pg_catalog.to_regclass('"NetlinkCancellationRequest"')=t.oid
        AND NOT EXISTS (
          SELECT 1 FROM expected e
          LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname=e.name AND NOT a.attisdropped AND a.attnum>0
          LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
          WHERE a.attnum IS NULL OR pg_catalog.format_type(a.atttypid,a.atttypmod)<>e.kind
            OR a.attnotnull<>e.required OR a.attgenerated<>'' OR a.attidentity<>''
            OR pg_catalog.pg_get_expr(d.adbin,d.adrelid,false) IS DISTINCT FROM e.def
        )
        AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_index i
          JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname='id' AND i.indkey[0]=a.attnum
          WHERE i.indrelid=t.oid AND i.indisprimary AND i.indisunique AND i.indisvalid AND i.indisready AND i.indislive
            AND i.indimmediate AND i.indnkeyatts=1 AND i.indnatts=1 AND i.indpred IS NULL AND i.indexprs IS NULL
        ) AS compatible
      FROM target t
    ), indexes AS (
      SELECT idx.relname, COALESCE(
        i.indrelid=t.oid AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
        AND NOT i.indisprimary AND NOT i.indisexclusion AND i.indexprs IS NULL AND i.indpred IS NULL
        AND idx.relam=(SELECT oid FROM pg_catalog.pg_am WHERE amname='btree')
        AND CASE
          WHEN idx.relname='NetlinkCancellationRequest_transaction_uq' THEN
            i.indisunique AND i.indnkeyatts=1 AND i.indnatts=1 AND i.indoption::text='0'
            AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_opclass op
              ON op.oid=i.indclass[0] AND op.opcdefault AND op.opcmethod=idx.relam
              WHERE a.attrelid=t.oid AND a.attname='transactionId' AND a.attnum=i.indkey[0] AND NOT a.attisdropped
                AND i.indcollation[0]=a.attcollation)
          ELSE NOT i.indisunique AND i.indnkeyatts=2 AND i.indnatts=2 AND i.indoption::text='0 3'
            AND (SELECT count(*) FROM (VALUES (0,'companyId'),(1,'createdAt')) k(n,name)
              JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname=k.name
                AND a.attnum=i.indkey[k.n] AND NOT a.attisdropped
              JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[k.n] AND op.opcdefault AND op.opcmethod=idx.relam
              WHERE i.indcollation[k.n]=a.attcollation)=2
        END,false) AS compatible
      FROM pg_catalog.pg_class idx LEFT JOIN target t ON true
      LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=idx.oid
      WHERE idx.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema()))
        AND idx.relname IN ('NetlinkCancellationRequest_transaction_uq','NetlinkCancellationRequest_company_created_idx')
    )
    SELECT EXISTS (SELECT 1 FROM target) AS "tablePresent",
      EXISTS (SELECT 1 FROM definition WHERE compatible IS NOT TRUE)
        OR (NOT EXISTS (SELECT 1 FROM target) AND pg_catalog.to_regclass('"NetlinkCancellationRequest"') IS NOT NULL) AS "conflictingTable",
      EXISTS (SELECT 1 FROM indexes WHERE NOT compatible) AS "conflictingIndex",
      COALESCE((SELECT compatible FROM indexes WHERE relname='NetlinkCancellationRequest_transaction_uq'),false) AS "uniqueReady",
      COALESCE((SELECT compatible FROM indexes WHERE relname='NetlinkCancellationRequest_company_created_idx'),false) AS "lookupReady"`;
  if(!row)throw new Error("[startup] Netlink cancellation schema inspection failed");
  return row;
}
function assertCancellationSchema(state){
  if(state.conflictingTable)throw new Error("[startup] Netlink cancellation table differs from owner definition; DBA repair required before startup");
  if(state.conflictingIndex)throw new Error("[startup] Netlink cancellation index differs from owner definition; DBA repair required before startup");
}

try{
  await assertNoOwnerDmlHooks(prisma);
  const cancellation=await cancellationSchemaState(prisma);
  assertCancellationSchema(cancellation);
  // A missing unique key may be repairable, but existing duplicate rows
  // are not. Reject them before any paid owner DDL, never delete data.
  if(cancellation.tablePresent && !cancellation.uniqueReady){
    const [duplicates]=await prisma.$queryRaw`
      SELECT EXISTS (SELECT 1 FROM "NetlinkCancellationRequest"
        GROUP BY "transactionId" HAVING count(*)>1) AS present`;
    if(duplicates?.present!==false)throw new Error("[startup] Netlink duplicate cancellation transactions; DBA repair required before startup");
  }
  const state=await paidSchemaState(prisma);
  if(state.conflictingSequence)throw new Error("[startup] Netlink paid provider sequence differs from owner definition; DBA repair required before startup");
  if(state.conflictingPersistence)throw new Error("[startup] Netlink paid table must be persistent; DBA repair required before startup");
  if(state.conflictingColumns)throw new Error("[startup] Netlink paid column type differs from owner definition or has unexpected nullability/default/generation; DBA repair required before startup");
  if(state.conflictingIndex)throw new Error("[startup] Netlink paid checkout index exists but is invalid, unready, attached elsewhere or structurally incompatible; DBA repair required before startup");
  if(!state.installed){
    const repair=await ensureNetlinkPaidIssuanceSchema(prisma);
    if((state.tablePresent || repair?.ready) && !(await paidSchemaState(prisma)).installed)
      throw new Error("[startup] Netlink paid schema remains incomplete after initialization; DBA review required");
  }
  if(!cancellation.tablePresent)await prisma.$executeRawUnsafe(`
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
  if(!cancellation.uniqueReady)await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "NetlinkCancellationRequest_transaction_uq"
    ON "NetlinkCancellationRequest"("transactionId")
  `);
  if(!cancellation.lookupReady)await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "NetlinkCancellationRequest_company_created_idx"
    ON "NetlinkCancellationRequest"("companyId", "createdAt" DESC)
  `);
  const installedCancellation=await cancellationSchemaState(prisma);
  assertCancellationSchema(installedCancellation);
  if(!installedCancellation.tablePresent || !installedCancellation.uniqueReady || !installedCancellation.lookupReady)throw new Error("[startup] Netlink cancellation schema remains incomplete after initialization");
  await assertNoOwnerDmlHooks(prisma);
  console.log("[startup] Netlink reports and cancellation-request storage ready");
}finally{await prisma.$disconnect()}
