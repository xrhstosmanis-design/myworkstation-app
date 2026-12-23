import {rbsNetlinkAuditDetails} from "./integrations/netlink/paid-rbs-manifest.js";
import {assertLifecycleMutation} from "./services/store-lifecycle-generation.js";
import {assertCustomerDemoOutboundAllowed} from "./customer-demo-runtime.js";
import crypto from "crypto";
import {insertPosSaleSafetyAudit} from "./pos-sale-safety.js";
import {prisma} from "./prisma.js";
import {reserveSharedStock} from "./routes/store-pos.js";

// Snapshot the server-side match while the duplicate window is still open.
// The fiscal writer can finish later. A successful card outcome is a separate decision.
export function rbsDuplicateEvidence(recent, confirmed) {
  return confirmed === true && recent?.id
    ? {duplicateConfirmed: true, relatedSaleId: recent.id}
    : {};
}

function confirmedDuplicate(checkout) {
  return checkout.duplicateConfirmed === true &&
    typeof checkout.relatedSaleId === "string" && checkout.relatedSaleId.length > 0;
}

async function auditDuplicate(tx, locked, saleId, actorId, actorName) {
  const checkout = locked.checkoutJson;
  if (!confirmedDuplicate(checkout)) return;
  await insertPosSaleSafetyAudit(tx, {
    companyId: locked.companyId, storeId: locked.storeId, saleId,
    relatedSaleId: checkout.relatedSaleId, eventType: "DUPLICATE_CONFIRMED",
    clientTransactionId: locked.clientTransactionId, saleFingerprint: locked.requestHash,
    actorId, actorName, details: {total: Number(locked.total), paymentMethod: locked.paymentMethod}
  });
}

export async function finalizeConfirmedCardRequest(requestId,{db=prisma,inTransaction=false}={}){
  const rows=await db.$queryRaw`SELECT "id","companyId","storeId","terminalPos","clientTransactionId","paymentMethod","total","status","checkoutJson" FROM "RbsCapDriverV1Request" WHERE "id"=${requestId} LIMIT 1`;
  const request=rows[0];
  assertCustomerDemoOutboundAllowed(request);if(!request||request.status!=="OPERATOR_CONFIRMED"||request.paymentMethod!=="CARD")return {skipped:true};
  const checkout=request.checkoutJson||{},resolved=Array.isArray(checkout.resolvedItems)?checkout.resolvedItems:[],summary=checkout.baseSummary||{},actorId=checkout.actorId||"RBS_CAPDRIVER_V1",actorName=checkout.actorName||"RBS CAP Driver v1",operatorEmployeeId=checkout.operatorEmployeeId||null;
  if(!resolved.length)throw new Error("RBS card auto-finalize: missing resolved checkout items.");
  const transact=inTransaction?work=>work(db):work=>db.$transaction(work);
  return transact(async tx=>{const locked=(await tx.$queryRaw`SELECT * FROM "RbsCapDriverV1Request" WHERE "id"=${requestId} FOR UPDATE`)[0];assertCustomerDemoOutboundAllowed(locked);if(!locked||locked.status!=="OPERATOR_CONFIRMED"||locked.saleId)return {skipped:true};if(JSON.stringify(locked.checkoutJson||{})!==JSON.stringify(checkout))throw Object.assign(new Error("Η αρχική συναλλαγή άλλαξε. Απαιτείται νέος έλεγχος."),{status:409,code:"RBS_CAPDRIVER_V1_CHECKOUT_CHANGED"});await assertLifecycleMutation(tx,{companyId:locked.companyId,storeId:locked.storeId},locked.checkoutJson?.lifecycleGeneration);const existing=(await tx.$queryRaw`SELECT "id" FROM "Sale" WHERE "companyId"=${locked.companyId} AND "storeId"=${locked.storeId} AND "clientTransactionId"=${locked.clientTransactionId} LIMIT 1`)[0];if(existing){await tx.$executeRaw`UPDATE "RbsCapDriverV1Request" SET "status"='SALE_COMMITTED',"saleId"=${existing.id},"updatedAt"=NOW() WHERE "id"=${locked.id}`;return {saleId:existing.id,replay:true}}
    const shift=(await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "companyId"=${locked.companyId} AND "storeId"=${locked.storeId} AND UPPER(TRIM("terminalPos"))=UPPER(TRIM(${locked.terminalPos})) AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1 FOR KEY SHARE`)[0];if(!shift)throw new Error(`RBS card auto-finalize: no open shift for ${locked.terminalPos}.`);
    const saleId=crypto.randomUUID(),operationChannel=checkout.operationChannel||"COUNTER",audience=checkout.audience||"NORMAL";await tx.$executeRaw`INSERT INTO "Sale" ("id","companyId","storeId","customerId","operatorEmployeeId","fiscalStatus","subtotal","discount","total","status","source","clientTransactionId","saleFingerprint","duplicateConfirmed","transactionMode","operationChannel","audience") VALUES (${saleId},${locked.companyId},${locked.storeId},${checkout.customerId||null},${operatorEmployeeId},'ISSUED',${Number(summary.subtotal||locked.total)},${Number(summary.discount||0)},${Number(summary.total||locked.total)},'COMPLETED','POS',${locked.clientTransactionId},${locked.requestHash},${confirmedDuplicate(checkout)},'NORMAL',${operationChannel},${audience})`;
    await auditDuplicate(tx, locked, saleId, actorId, actorName);
    for(const item of resolved){const lineId=crypto.randomUUID(),qty=Number(item.quantity||1),unit=Number(item.effectiveUnitPrice??item.unitPrice??0),lineTotal=Number(item.lineTotal??unit*qty);await tx.$executeRaw`INSERT INTO "SaleLine" ("id","saleId","productId","description","quantity","unitPrice","discount","vatRate","lineTotal","promotionId","promotionType","scannedBarcode") VALUES (${lineId},${saleId},${item.productId},${item.name||""},${qty},${unit},${Number(item.discount||0)},${Number(item.vatRate||0)},${lineTotal},${item.promotionId||null},${item.promotionType||null},${item.barcode||null})`;await reserveSharedStock(tx,{companyId:locked.companyId,storeId:locked.storeId,productId:item.productId,quantity:qty,productName:item.name,saleId,saleLineId:lineId,priceSource:item.priceSource});}
    await tx.$executeRaw`INSERT INTO "Payment" ("id","saleId","method","amount") VALUES (${crypto.randomUUID()},${saleId},'CARD',${Number(summary.total||locked.total)})`;await tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","actorId","actorName") VALUES (${crypto.randomUUID()},${locked.companyId},${locked.storeId},${shift.id},'SALE_CARD',${Number(summary.total||locked.total)},${`POS πώληση ${saleId} · ΚΑΡΤΑ`},${actorId},${actorName})`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${locked.companyId},${locked.storeId},${actorId},${actorId},'POS_SALE_COMPLETED',${JSON.stringify({...rbsNetlinkAuditDetails(checkout.items),source:"RBS_CAPDRIVER_V1",saleId,terminalPos:locked.terminalPos,total:Number(summary.total||locked.total),paymentMethod:"CARD",sessionId:shift.id,operatorEmployeeId,operationChannel})}::jsonb)`;
    await tx.$executeRaw`UPDATE "RbsCapDriverV1Request" SET "status"='SALE_COMMITTED',"saleId"=${saleId},"updatedAt"=NOW() WHERE "id"=${locked.id} AND "status"='OPERATOR_CONFIRMED'`;return {saleId};});
}

export async function finalizeDispatchedCashRequest(requestId,{db=prisma,inTransaction=false}={}){
  const rows=await db.$queryRaw`SELECT "id","companyId","storeId","terminalPos","clientTransactionId","paymentMethod","total","status","checkoutJson" FROM "RbsCapDriverV1Request" WHERE "id"=${requestId} LIMIT 1`;
  const request=rows[0];
  assertCustomerDemoOutboundAllowed(request);
  if(!request||request.status!=="DISPATCHED"||request.paymentMethod!=="CASH")return {skipped:true};
  const checkout=request.checkoutJson||{},resolved=Array.isArray(checkout.resolvedItems)?checkout.resolvedItems:[],actorId=checkout.actorId||"RBS_CAPDRIVER_V1",actorName=checkout.actorName||"RBS CAP Driver v1",operatorEmployeeId=checkout.operatorEmployeeId||null;
  if(!resolved.length)throw new Error("RBS cash auto-finalize: missing resolved checkout items.");
  const transact=inTransaction?work=>work(db):work=>db.$transaction(work);
  return transact(async tx=>{
    const locked=(await tx.$queryRaw`SELECT * FROM "RbsCapDriverV1Request" WHERE "id"=${requestId} FOR UPDATE`)[0];
    assertCustomerDemoOutboundAllowed(locked);if(!locked||locked.status!=="DISPATCHED"||locked.saleId)return {skipped:true};
    if(JSON.stringify(locked.checkoutJson||{})!==JSON.stringify(checkout))throw Object.assign(new Error("Η αρχική συναλλαγή άλλαξε. Απαιτείται νέος έλεγχος."),{status:409,code:"RBS_CAPDRIVER_V1_CHECKOUT_CHANGED"});await assertLifecycleMutation(tx,{companyId:locked.companyId,storeId:locked.storeId},locked.checkoutJson?.lifecycleGeneration);
    const existing=(await tx.$queryRaw`SELECT "id" FROM "Sale" WHERE "companyId"=${locked.companyId} AND "storeId"=${locked.storeId} AND "clientTransactionId"=${locked.clientTransactionId} LIMIT 1`)[0];
    if(existing){await tx.$executeRaw`UPDATE "RbsCapDriverV1Request" SET "status"='SALE_COMMITTED',"saleId"=${existing.id},"updatedAt"=NOW() WHERE "id"=${locked.id} AND "status"='DISPATCHED'`;return {saleId:existing.id,replay:true}}
    const saleId=crypto.randomUUID(),summary=checkout.baseSummary||{},audience=checkout.audience||"NORMAL",operationChannel=checkout.operationChannel||"COUNTER";
    await tx.$executeRaw`INSERT INTO "Sale" ("id","companyId","storeId","customerId","operatorEmployeeId","fiscalStatus","subtotal","discount","total","status","source","clientTransactionId","saleFingerprint","duplicateConfirmed","transactionMode","operationChannel","audience") VALUES (${saleId},${locked.companyId},${locked.storeId},${checkout.customerId||null},${operatorEmployeeId},'ISSUED',${Number(summary.subtotal||locked.total)},${Number(summary.discount||0)},${Number(summary.total||locked.total)},'COMPLETED','POS',${locked.clientTransactionId},${locked.requestHash},${confirmedDuplicate(checkout)},'NORMAL',${operationChannel},${audience})`;
    await auditDuplicate(tx, locked, saleId, actorId, actorName);
    for(const item of resolved){const lineId=crypto.randomUUID(),qty=Number(item.quantity||1),unit=Number(item.effectiveUnitPrice??item.unitPrice??0),lineTotal=Number(item.lineTotal??unit*qty);await tx.$executeRaw`INSERT INTO "SaleLine" ("id","saleId","productId","description","quantity","unitPrice","discount","vatRate","lineTotal","promotionId","promotionType","scannedBarcode") VALUES (${lineId},${saleId},${item.productId},${item.name||""},${qty},${unit},${Number(item.discount||0)},${Number(item.vatRate||0)},${lineTotal},${item.promotionId||null},${item.promotionType||null},${item.barcode||null})`;await reserveSharedStock(tx,{companyId:locked.companyId,storeId:locked.storeId,productId:item.productId,quantity:qty,productName:item.name,saleId,saleLineId:lineId,priceSource:item.priceSource});}
    await tx.$executeRaw`INSERT INTO "Payment" ("id","saleId","method","amount") VALUES (${crypto.randomUUID()},${saleId},'CASH',${Number(summary.total||locked.total)})`;
    const shift=(await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "companyId"=${locked.companyId} AND "storeId"=${locked.storeId} AND UPPER(TRIM("terminalPos"))=UPPER(TRIM(${locked.terminalPos})) AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1 FOR KEY SHARE`)[0];
    if(!shift)throw new Error(`RBS cash auto-finalize: no open shift for ${locked.terminalPos}.`);
    await tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","actorId","actorName") VALUES (${crypto.randomUUID()},${locked.companyId},${locked.storeId},${shift.id},'SALE_CASH',${Number(summary.total||locked.total)},${`POS πώληση ${saleId} · ΜΕΤΡΗΤΑ`},${actorId},${actorName})`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${locked.companyId},${locked.storeId},${actorId},${actorId},'POS_SALE_COMPLETED',${JSON.stringify({...rbsNetlinkAuditDetails(checkout.items),source:"RBS_CAPDRIVER_V1",saleId,terminalPos:locked.terminalPos,total:Number(summary.total||locked.total),paymentMethod:"CASH",sessionId:shift.id,operatorEmployeeId})}::jsonb)`;
    await tx.$executeRaw`UPDATE "RbsCapDriverV1Request" SET "status"='SALE_COMMITTED',"saleId"=${saleId},"updatedAt"=NOW() WHERE "id"=${locked.id} AND "status"='DISPATCHED'`;
    return {saleId};
  });
}
