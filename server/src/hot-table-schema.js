// ADD COLUMN IF NOT EXISTS still takes AccessExclusiveLock before checking
// the column. Avoid that lock for the audited, already-installed hot columns.
// Keep this deliberately narrow: unknown/multi-action SQL uses its old path.
const hotColumnStatement=/^ALTER TABLE "(Product|ProductBarcode|PurchaseDocument|StoreTransaction)" ADD COLUMN IF NOT EXISTS "([A-Za-z_][A-Za-z0-9_]*)" (?:TEXT|BOOLEAN|INTEGER|(?:DECIMAL|NUMERIC)\(\d+,\d+\)|TIMESTAMPTZ)(?: NOT NULL)?(?: DEFAULT (?:false|true|0|NOW\(\)))?;?\s*$/;
const purchaseOrderColumnStatement = /^ALTER TABLE "(PurchaseOrder|PurchaseOrderLine)" ADD COLUMN IF NOT EXISTS "([A-Za-z_][A-Za-z0-9_]*)" /;

const checkoutColumnStatement = /^ALTER TABLE "(CashShiftSession|BankLedgerEntry|Sale)" ADD COLUMN IF NOT EXISTS "([A-Za-z_][A-Za-z0-9_]*)" /;

// Audited definitions from routes/store-transactions.js. Other ledger DDL
// keeps its old execution path; this is not a general schema readiness cache.
const storeTransactionColumns=new Map([
  ["attachmentData","TEXT"],["attachmentMimeType","TEXT"],
  ["attachmentFilename","TEXT"],["attachmentChecksum","TEXT"],
  ["paymentMethod","TEXT"],["subtractFromShift","BOOLEAN NOT NULL DEFAULT false"],
  ["supplierId","TEXT"],["expenseCategoryId","TEXT"],["invoiceDocumentNumber","TEXT"],["invoicePaymentKey","TEXT"],
  ["returnablePackagingOffset","DECIMAL(12,2)"]
]);

const auditedColumnDefinitions = new Map([
  ["StoreTransaction", storeTransactionColumns],
  ["CashShiftSession", new Map([
    ["openedByName", "TEXT"],
    ["closedByName", "TEXT"],
    ["terminalPos", "TEXT NOT NULL DEFAULT 'MAIN'"]
  ])],
  ["BankLedgerEntry", new Map([["proofAmount", "NUMERIC(14,2)"]])],
  ["Sale", new Map([
    ["operationChannel", "TEXT NOT NULL DEFAULT 'COUNTER'"],
    ["audience", "TEXT NOT NULL DEFAULT 'NORMAL'"]
  ])],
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
  const column=hotColumnStatement.exec(statement) ?? purchaseOrderColumnStatement.exec(statement)
    ?? checkoutColumnStatement.exec(statement);
  const definitions = column && auditedColumnDefinitions.get(column[1]);
  if(column && (!definitions || (definitions.has(column[2]) &&
    statement===`ALTER TABLE "${column[1]}" ADD COLUMN IF NOT EXISTS "${column[2]}" ${definitions.get(column[2])}`))){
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
