import crypto from 'node:crypto';
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
export const dispatchExchangeSchema=[
 `ALTER TABLE "DispatchNote" ADD COLUMN IF NOT EXISTS "supplierId" TEXT`,
 `CREATE TABLE IF NOT EXISTS "DispatchExchangeLink" ("noteId" TEXT NOT NULL REFERENCES "DispatchNote"("id"),"orderId" TEXT NOT NULL,"lineId" TEXT NOT NULL UNIQUE,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"reopenVersion" INTEGER NOT NULL,"createdByUserId" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("noteId","lineId"))`,
 `CREATE TABLE IF NOT EXISTS "DispatchStockPosting" ("noteId" TEXT PRIMARY KEY REFERENCES "DispatchNote"("id"),"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"proofReference" TEXT NOT NULL,"createdByUserId" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`
];
export async function ensureDispatchExchangeSchema(db){for(const sql of dispatchExchangeSchema)await db.$executeRawUnsafe(sql);}
async function noteFor(tx,scope,lock=false){
 if(!scope.companyId||!scope.storeId||!scope.noteId)fail('Επίλεξε κατάστημα και δελτίο.',400);
 const rows=lock?await tx.$queryRaw`SELECT d.* FROM "DispatchNote" d JOIN "Store" s ON s."id"=d."storeId" AND s."companyId"=d."companyId" WHERE d."id"=${scope.noteId} AND d."companyId"=${scope.companyId} AND d."storeId"=${scope.storeId} FOR UPDATE OF d`:await tx.$queryRaw`SELECT d.* FROM "DispatchNote" d JOIN "Store" s ON s."id"=d."storeId" AND s."companyId"=d."companyId" WHERE d."id"=${scope.noteId} AND d."companyId"=${scope.companyId} AND d."storeId"=${scope.storeId}`;
 if(!rows[0])fail('Δεν βρέθηκε το δελτίο στο επιλεγμένο κατάστημα.',404);return rows[0];
}
function validNote(note){if(note.direction!=='OUTBOUND'||note.status==='DRAFT'||note.status==='CANCELLED_LOCAL'||!note.supplierId)fail('Απαιτείται οριστικοποιημένο εξερχόμενο δελτίο με επιβεβαιωμένο προμηθευτή.');}
const zero=line=>line.productId&&Number(line.quantity)>0&&['unitCost','netAmount','vatAmount','grossAmount','exciseTotal'].every(k=>line[k]!=null&&Number(line[k])===0);
async function eligibleLines(tx,note){return tx.$queryRaw`SELECT l.*,o."invoiceNumber",o."reopenVersion",o."status" AS "orderStatus",o."awaitingInvoice",p."purchaseDocumentId" FROM "PurchaseOrder" o JOIN "PurchaseOrderPosting" p ON p."orderId"=o."id" AND p."companyId"=o."companyId" JOIN "PurchaseDocument" doc ON doc."id"=p."purchaseDocumentId" AND doc."companyId"=o."companyId" AND doc."storeId"=o."storeId" JOIN "PurchaseOrderLine" l ON l."orderId"=o."id" JOIN "Product" product ON product."id"=l."productId" AND product."companyId"=o."companyId" AND product."trackStock"=true WHERE o."companyId"=${note.companyId} AND o."storeId"=${note.storeId} AND o."supplierId"=${note.supplierId} AND o."status" IN ('FINAL','INVOICED') AND o."awaitingInvoice"=false AND doc."documentType"='INVOICE' AND doc."status"='APPROVED' AND l."quantity">0 AND l."unitCost"=0 AND l."netAmount"=0 AND l."vatAmount"=0 AND l."grossAmount"=0 AND l."exciseTotal"=0 AND NOT EXISTS (SELECT 1 FROM "DispatchExchangeLink" used WHERE used."lineId"=l."id" AND used."noteId"<>${note.id}) AND NOT EXISTS (SELECT 1 FROM "StoreOperatorAudit" a WHERE a."companyId"=o."companyId" AND a."storeId"=o."storeId" AND a."eventType"='INVOICE_STOCK_LINES_EXCLUDED' AND a."details"->>'orderId'=o."id" AND a."details"->>'reopenVersion'=o."reopenVersion"::text AND a."details"->'excludedStockLineIds' ? l."id") ORDER BY o."createdAt" DESC,l."id" LIMIT 1000`;}
export async function readDispatchExchange(db,scope){
 const note=await noteFor(db,scope);
 const outgoing=await db.$queryRaw`SELECT "id","productId","description","quantity","unit" FROM "DispatchNoteLine" WHERE "dispatchNoteId"=${note.id} ORDER BY "id"`;
 const links=await db.$queryRaw`SELECT x.*,l."description",l."productId",l."quantity",l."unitCost",l."netAmount",l."vatAmount",l."grossAmount",l."exciseTotal",o."invoiceNumber",o."status" AS "orderStatus",o."awaitingInvoice",o."reopenVersion" AS "currentVersion",o."supplierId" AS "currentSupplierId" FROM "DispatchExchangeLink" x LEFT JOIN "PurchaseOrder" o ON o."id"=x."orderId" AND o."companyId"=x."companyId" AND o."storeId"=x."storeId" LEFT JOIN "PurchaseOrderLine" l ON l."id"=x."lineId" AND l."orderId"=o."id" WHERE x."noteId"=${note.id} AND x."companyId"=${scope.companyId} AND x."storeId"=${scope.storeId} ORDER BY x."lineId"`;
 const posting=await db.$queryRaw`SELECT "noteId","createdAt" FROM "DispatchStockPosting" WHERE "noteId"=${note.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 const candidates=note.supplierId&&note.status!=='CANCELLED_LOCAL'?await eligibleLines(db,note):[];
 return {outgoing,received:links.map(l=>({...l,requiresReview:!candidates.some(c=>c.id===l.lineId)||!zero(l)||l.currentSupplierId!==note.supplierId||l.currentVersion!==l.reopenVersion||l.awaitingInvoice||!['FINAL','INVOICED'].includes(l.orderStatus)})),candidates,stockPosted:Boolean(posting[0]),providerAvailable:false,providerMessage:'Η αφαίρεση απαιτεί πραγματική επιβεβαίωση παρόχου. Ο adapter έκδοσης Δ.Α. δεν έχει συνδεθεί.'};
}
export async function linkDispatchExchange(db,scope,lineIds){
 if(!Array.isArray(lineIds)||!lineIds.length||lineIds.length>200||new Set(lineIds).size!==lineIds.length||lineIds.some(x=>typeof x!=='string'||!x))fail('Επίλεξε μοναδικές γραμμές τιμολογίου.',400);
 return db.$transaction(async tx=>{
  const note=await noteFor(tx,scope,true);validNote(note);
  const old=await tx.$queryRaw`SELECT "lineId" FROM "DispatchExchangeLink" WHERE "noteId"=${note.id} ORDER BY "lineId"`;
  if(old.length){if(old.map(x=>x.lineId).sort().join('\0')!==[...lineIds].sort().join('\0'))fail('Το δελτίο έχει ήδη συνδεθεί. Δεν αλλάζει η καταχωρισμένη σύνδεση.');return {ok:true,idempotent:true,stockChanged:false};}
  // Freeze candidate orders before re-reading their posted lines; reopening uses the same order row lock.
  const rows=await eligibleLines(tx,note),selected=rows.filter(l=>lineIds.includes(l.id));
  if(selected.length!==lineIds.length||selected.some(l=>!zero(l)))fail('Οι γραμμές δεν είναι καταχωρισμένες μηδενικές γραμμές του ίδιου προμηθευτή.');
  const orderIds=[...new Set(selected.map(l=>l.orderId))].sort();
  if(orderIds.length!==1)fail('Επίλεξε γραμμές από ένα τιμολόγιο.');
  await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id"=ANY(${orderIds}::text[]) AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`;
  const fresh=(await eligibleLines(tx,note)).filter(l=>lineIds.includes(l.id));
  if(fresh.length!==lineIds.length)fail('Το τιμολόγιο άλλαξε. Ανανέωσε την προβολή.');
  const used=await tx.$queryRaw`SELECT "lineId" FROM "DispatchExchangeLink" WHERE "lineId"=ANY(${lineIds}::text[])`;
  if(used.length)fail('Μία γραμμή έχει ήδη συνδεθεί με άλλο δελτίο.');
  for(const l of fresh)await tx.$executeRaw`INSERT INTO "DispatchExchangeLink" ("noteId","orderId","lineId","companyId","storeId","reopenVersion","createdByUserId") VALUES (${note.id},${l.orderId},${l.id},${scope.companyId},${scope.storeId},${l.reopenVersion},${scope.actorId})`;
  return {ok:true,idempotent:false,stockChanged:false};
 }).catch(error=>{if(error?.meta?.code==='23505'||error?.code==='P2002')fail('Μία γραμμή συνδέθηκε ήδη από άλλη ενέργεια. Ανανέωσε την προβολή.');throw error;});
}
// verifyProvider is an INTERNAL adapter dependency, never request data. No production verifier is currently wired.
export async function postDispatchStock(db,scope,{verifyProvider}={}){
 return db.$transaction(async tx=>{
  const note=await noteFor(tx,scope,true);validNote(note);
  const prior=await tx.$queryRaw`SELECT "noteId" FROM "DispatchStockPosting" WHERE "noteId"=${note.id}`;
  if(prior.length)return {ok:true,idempotent:true,stockChanged:false};
  if(typeof verifyProvider!=='function')fail('Δεν έχει συνδεθεί πραγματικός πάροχος έκδοσης Δ.Α. Δεν αφαιρέθηκε stock.');
  const proof=await verifyProvider({tx,note});
  if(proof?.verified!==true||proof.environment!=='PRODUCTION'||proof.externalCall!==true||proof.companyId!==scope.companyId||proof.storeId!==scope.storeId||proof.noteId!==note.id||typeof proof.reference!=='string'||!proof.reference.trim())fail('Δεν επιβεβαιώθηκε πραγματική έκδοση του συγκεκριμένου Δ.Α.');
  const lines=await tx.$queryRaw`SELECT l."productId",l."quantity",l."unit",p."trackStock",p."costPrice",p."unit" AS "productUnit" FROM "DispatchNoteLine" l JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${scope.companyId} WHERE l."dispatchNoteId"=${note.id} ORDER BY l."productId",l."id"`;
  const counts=await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "DispatchNoteLine" WHERE "dispatchNoteId"=${note.id}`;
  if(!lines.length||lines.length!==Number(counts[0]?.count))fail('Επιβεβαίωσε όλα τα είδη του δελτίου.');
  const quantities=new Map();for(const line of lines){if(!line.trackStock||!Number.isFinite(Number(line.quantity))||Number(line.quantity)<=0||line.unit==='PACKAGE'||!['PIECE','KG','LITER'].includes(line.unit)||line.unit!==line.productUnit)fail('Επιβεβαίωσε ποσότητες και μονάδες αποθήκης.');quantities.set(line.productId,(quantities.get(line.productId)||0)+Number(line.quantity));}
  const ids=[...quantities.keys()].sort();
  const stock=await tx.$queryRaw`SELECT "productId","currentStock" FROM "StoreProduct" WHERE "storeId"=${scope.storeId} AND "productId"=ANY(${ids}::text[]) ORDER BY "productId" FOR UPDATE`;
  if(stock.length!==ids.length||stock.some(s=>!Number.isFinite(Number(s.currentStock))||Number(s.currentStock)<quantities.get(s.productId)))fail('Δεν επαρκεί το απόθεμα. Δεν έγινε καμία αφαίρεση.');
  for(const productId of ids){const quantity=quantities.get(productId),cost=Number(lines.find(l=>l.productId===productId).costPrice||0);
   await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"-${quantity},"updatedAt"=NOW() WHERE "storeId"=${scope.storeId} AND "productId"=${productId}`;
   await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${crypto.randomUUID()},${scope.storeId},${productId},'SUPPLIER_RETURN',${-quantity},${cost},'DISPATCH_NOTE',${note.id},${`Επιστροφή χωρίς πιστωτικό · ${note.documentNumber}`},${scope.actorId})`;
  }
  await tx.$executeRaw`INSERT INTO "DispatchStockPosting" ("noteId","companyId","storeId","proofReference","createdByUserId") VALUES (${note.id},${scope.companyId},${scope.storeId},${proof.reference},${scope.actorId})`;
  return {ok:true,idempotent:false,stockChanged:true};
 });
}
