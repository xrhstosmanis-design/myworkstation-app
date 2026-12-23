import {schemaStatementIsNoop} from './schema-noop.js';
// ADD COLUMN IF NOT EXISTS still takes AccessExclusiveLock before checking
// the column. Avoid that lock for the audited, already-installed hot columns.
// Keep this deliberately narrow: unknown/multi-action SQL uses its old path.
const hotColumnStatement=/^ALTER TABLE "(Product|ProductBarcode|PurchaseDocument|StoreTransaction)" ADD COLUMN IF NOT EXISTS "([A-Za-z_][A-Za-z0-9_]*)" (?:TEXT|BOOLEAN|INTEGER|(?:DECIMAL|NUMERIC)\(\d+,\d+\)|TIMESTAMPTZ)(?: NOT NULL)?(?: DEFAULT (?:false|true|0|NOW\(\)))?;?\s*$/;
const purchaseOrderColumnStatement = /^ALTER TABLE "(PurchaseOrder|PurchaseOrderLine)" ADD COLUMN IF NOT EXISTS "([A-Za-z_][A-Za-z0-9_]*)" /;

// Audited definitions from routes/store-transactions.js. Other ledger DDL
// keeps its old execution path; this is not a general schema readiness cache.
const storeTransactionColumns=new Map([
  ["attachmentData","TEXT"],["attachmentMimeType","TEXT"],
  ["attachmentFilename","TEXT"],["attachmentChecksum","TEXT"],
  ["paymentMethod","TEXT"],["subtractFromShift","BOOLEAN NOT NULL DEFAULT false"],
  ["supplierId","TEXT"],["supplierName","TEXT"],["sourceType","TEXT"],["expenseCategoryId","TEXT"],["invoiceDocumentNumber","TEXT"],["invoicePaymentKey","TEXT"],
  ["returnablePackagingOffset","DECIMAL(12,2)"]
]);

const auditedColumnDefinitions = new Map([
  ["StoreTransaction", storeTransactionColumns],
  ["PurchaseOrder", new Map([
    ["reopenVersion", "INTEGER NOT NULL DEFAULT 0"],
    ["awaitingInvoice", "BOOLEAN NOT NULL DEFAULT FALSE"],
    ["sourceType", "TEXT"],
    ["sourceDocumentId", "TEXT"]
  ])],
  ["PurchaseOrderLine", new Map([
    ["supplierCode", "TEXT"],
    ["ocrRawText", "TEXT"],
    ["ocrConfidence", "NUMERIC(6,3)"],
    ["resolutionStatus", "TEXT NOT NULL DEFAULT 'MATCHED'"],
    ["detectedBarcode", "TEXT"],
    ["ocrSequence", "INTEGER"],
    ["ocrLineType", "TEXT NOT NULL DEFAULT 'PRODUCT'"],
    ["ocrLineIndex", "INTEGER"],
    ["invoiceUnit", "TEXT"],
    ["stockUnitsPerInvoiceUnit", "NUMERIC(14,4)"],
    ["ocrReviewReasons", "TEXT"]
  ])]
]);

const purchaseOrderLineAlterations = new Map([
  ['ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "printedMeasureUnit" TEXT, ADD COLUMN IF NOT EXISTS "stockMeasureUnit" TEXT',
    { columns: ["printedMeasureUnit", "stockMeasureUnit"], type: null }],
  ['ALTER TABLE "PurchaseOrderLine" ALTER COLUMN "discount1" TYPE NUMERIC(12,8), ALTER COLUMN "discount2" TYPE NUMERIC(12,8), ALTER COLUMN "discount3" TYPE NUMERIC(12,8)',
    { columns: ["discount1", "discount2", "discount3"], type: "numeric(12,8)" }]
]);

export async function executeHotTableBootstrap(client,statement){
  const alteration = purchaseOrderLineAlterations.get(statement);
  if (alteration) {
    const { columns, type } = alteration;
    const rows = await client.$queryRaw`
      SELECT count(*) = ${columns.length}::integer AS present
      FROM pg_catalog.pg_attribute
      WHERE attrelid=pg_catalog.to_regclass('"PurchaseOrderLine"')
        AND attname=ANY(${columns}::text[]) AND attnum>0 AND NOT attisdropped
        AND (${type}::text IS NULL OR pg_catalog.format_type(atttypid,atttypmod)=${type}::text)`;
    if (rows[0]?.present === true) return 0;
  }
  const column=hotColumnStatement.exec(statement) ?? purchaseOrderColumnStatement.exec(statement);
  const definitions = column && auditedColumnDefinitions.get(column[1]);
  if(column && (!definitions ||
    statement===`ALTER TABLE "${column[1]}" ADD COLUMN IF NOT EXISTS "${column[2]}" ${definitions.get(column[2])}`)){
    const relation=`"${column[1]}"`;
    // Resolve the same relation/search path as the original unqualified ALTER.
    // Use this client's transaction, not a separate global connection/cache.
    const rows=await client.$queryRaw`
      SELECT EXISTS (
        SELECT 1 FROM pg_catalog.pg_attribute
        WHERE attrelid=pg_catalog.to_regclass(${relation})
          AND attname=${column[2]} AND attnum>0 AND NOT attisdropped
      ) AS present`;
    if(rows[0]?.present===true)return 0;
  }
  // Missing columns keep the exact original definition and concurrency guard.
  // Errors are propagated; all non-target statements remain unchanged.
  return client.$executeRawUnsafe(statement);
}

// 20/12/2026 incident: a startup `DROP TRIGGER … ON "AiReaderJob"` waited
// behind a 70-minute read-only query. Every request that touched the table
// then queued behind the DDL lock, the Prisma pool filled and POS stopped.
//
// runSchemaBootstrap keeps every statement's exact SQL, but:
//  1. skips a `DROP TRIGGER IF EXISTS x ON "T"` + `CREATE TRIGGER x … ON "T"`
//     pair when the live trigger already has exactly that definition, so a
//     normal restart takes no lock on the hot table at all;
//  2. runs each statement in its own short transaction with
//     SET LOCAL lock_timeout, so a blocked DDL fails fast (startup exits and
//     Render keeps the previous instance live) instead of queueing the app.
const dropTriggerStatement=/^\s*DROP TRIGGER IF EXISTS "?([A-Za-z_][A-Za-z0-9_]*)"? ON "([A-Za-z_][A-Za-z0-9_]*)"\s*;?\s*$/;
const createTriggerStatement=/^\s*CREATE TRIGGER "?([A-Za-z_][A-Za-z0-9_]*)"?\s[\s\S]*\sON "([A-Za-z_][A-Za-z0-9_]*)"\s[\s\S]*$/;
// pg_get_triggerdef prints public."T", leaves lowercase identifiers unquoted and
// says EXECUTE FUNCTION; normalise the source statement the same way.
const normalizeTriggerDefinition=sql=>String(sql).replace(/\bpublic\.(?=")/g,"").replace(/"([a-z_][a-z0-9_]*)"/g,"$1")
 .replace(/\bEXECUTE PROCEDURE\b/gi,"EXECUTE FUNCTION").replace(/\s+/g," ").replace(/\s*;\s*$/,"").trim();

export function pairedTriggerReplacement(statements,index){
  const drop=dropTriggerStatement.exec(statements[index]??"");
  const create=createTriggerStatement.exec(statements[index+1]??"");
  if(!drop||!create||drop[1]!==create[1]||drop[2]!==create[2])return null;
  return {name:drop[1],relation:`"${drop[2]}"`,definition:statements[index+1]};
}

export async function triggerAlreadyInstalled(client,{name,relation,definition}){
  const rows=await client.$queryRaw`
    SELECT pg_catalog.pg_get_triggerdef(t.oid) AS def
    FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid=pg_catalog.to_regclass(${relation}) AND t.tgname=${name} AND NOT t.tgisinternal`;
  return rows.length===1&&normalizeTriggerDefinition(rows[0].def)===normalizeTriggerDefinition(definition);
}

function guarded(client,lockTimeout,work){
  if(typeof client.$transaction!=="function")return work(client);
  return client.$transaction(async tx=>{
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='${lockTimeout}'`);
    return work(tx);
  },{maxWait:10000,timeout:120000});
}

export async function runSchemaBootstrap(client,statements,{lockTimeout="5s"}={}){
  if(!/^\d+(ms|s)$/.test(lockTimeout))throw new Error("Invalid lock_timeout");
  for(let index=0;index<statements.length;index++){
    const pair=pairedTriggerReplacement(statements,index);
    if(pair){
      const installed=await guarded(client,lockTimeout,tx=>triggerAlreadyInstalled(tx,pair));
      if(installed){index++;continue}
      // Replace in one transaction so the table is never left without it.
      await guarded(client,lockTimeout,async tx=>{
        await tx.$executeRawUnsafe(statements[index]);
        await tx.$executeRawUnsafe(statements[index+1]);
      });
      index++;continue;
    }
    const statement=statements[index];
    await guarded(client,lockTimeout,async tx=>{
      if(!await schemaStatementIsNoop(tx,statement))await executeHotTableBootstrap(tx,statement);
    });
  }
}

// For code that issues a DROP TRIGGER + CREATE TRIGGER pair directly.
export async function replaceTriggerIfChanged(client,dropStatement,createStatement,{lockTimeout="5s"}={}){
  if(!pairedTriggerReplacement([dropStatement,createStatement],0))throw new Error("replaceTriggerIfChanged needs a matching DROP/CREATE TRIGGER pair");
  await runSchemaBootstrap(client,[dropStatement,createStatement],{lockTimeout});
}
