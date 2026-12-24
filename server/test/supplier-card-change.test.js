import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {supplierCardChange} from "../../shared/supplier-card-change.mjs";
import {readSupplierCardChanges,acceptSupplierCardChanges} from "../src/services/supplier-card-changes.js";
import {previewLineCardCorrection,applyLineCardCorrection,createLineCardHandler} from "../src/services/purchase-line-card-correction.js";
import {summarizeOrder} from "../src/integrations/claude-workstation/purchase-fix-tools.js";
import {confirmOrderMargin,invoiceMarginNoticeHtml} from "../../client/src/lib/invoice-margin-warnings.js";
import {callClaudeTool} from "../src/integrations/claude-workstation/tools.js";
import {createConfirmations} from "../src/integrations/claude-workstation/confirmations.js";

const change=(description,previous,current)=>supplierCardChange({id:"l",productId:"new",productName:current,description},{productId:"old",productName:previous,invoices:3});

test("flags a worse fitting card and stays quiet for corrections and equal cards",()=>{
  for(const [description,previous,current] of [
    ["KINDER BUENO 43GR (KIB30TEM)","KINDER BUENO 43G","KINDER ΕΚΠΛΗΞΗ"],
    ["AMSTEL 0,5LTx4Pack ΚΟΥΤΙ","AMSTEL 500ML KΟΥΤΙ","ΑΛΦΑ ΚΟΥΤΙ 500ML"],
    ["SOFT COOKIE ΣΟΚΟΛΑΤΑ 100γρ","ΣΤΕΡΓΙΟΥ SOFT COOKIE ΣΟΚΟΛΟΤΑ 100GR","ΣΤΕΡΓΙΟΥ SOFT COOKIE ΒΑΝΙΛΙΑ 100GR"],
    ["Johnnie Walker Red Label 50ml","JOHNNIE RED LABEL 50ML","ΜΙΝΙΑΤΟΥΡΑ JOHNNIE WALKER BLACK LABEL WHISKEY 50ML"],
    ["250 BRK X24 AMITA S.CHERRY NC GR","AMITA ΒΥΣΣΙΝΟ 250ML","ΑΜΙΤΑ ΒΥΣΣΙΝΟ 1LT ΝΕΚΤΑΡ"]]){
    assert.equal(change(description,previous,current)?.previousCard,previous,description);
    assert.equal(change(description,current,previous),null,`διόρθωση: ${description}`);
  }
  assert.equal(change("ΣΟΔΑ SCHWEPPES 0,33LTx6pack KOYTI","SCHWEPPES ΣΟΔΑ 500ML","SCHWEPPES SODA 330ML"),null);
  assert.equal(change("DAVIDOFF GOLD","DAVIDOFF GOLD","DAVIDOFF GOLD"),null);
  assert.equal(supplierCardChange({id:"l",productId:"p",productName:"A",description:"A"},{productId:"p",productName:"B"}),null);
});

const warning={kind:"CARD_CHANGE",lineId:"l1",productId:"p2",name:"KINDER BUENO <b>",currentCard:"KINDER ΕΚΠΛΗΞΗ",previousCard:"KINDER BUENO 43G",previousInvoices:10};
test("the person sees both cards, can go back, and an accepted card is remembered",async()=>{
  assert.match(invoiceMarginNoticeHtml({marginWarnings:[],cardChangeWarnings:[warning]}),/πριν: KINDER BUENO 43G \(10 τιμολόγια\) · τώρα: KINDER ΕΚΠΛΗΞΗ/);
  assert.doesNotMatch(invoiceMarginNoticeHtml({marginWarnings:[],cardChangeWarnings:[warning]}),/<b>/);
  const run=async(answer,acceptFails)=>{const calls=[],asked=[];
    const api=async(path,options)=>{calls.push(path);if(options?.method==="POST"&&acceptFails)throw Error("403");return {order:{id:"o1",storeId:"s1",status:"NEW"},marginWarnings:[],cardChangeWarnings:[warning]}};
    return {result:await confirmOrderMargin({api,order:{id:"o1",storeId:"s1"},current:()=>true,confirm:text=>{asked.push(text);return answer}}),calls,asked}};
  const no=await run(false);assert.equal(no.result,false);assert.equal(no.calls.length,1);assert.match(no.asked[0],/KINDER ΕΚΠΛΗΞΗ/);
  const yes=await run(true);assert.equal(yes.result,true);assert.match(yes.calls[1],/card-changes\/accept$/);
  assert.equal((await run(true,true)).result,true);
  const summary=summarizeOrder({order:{id:"o1",supplierId:"s"},lines:[{id:"l1",productId:"p2",quantity:1}],cardChangeWarnings:[warning]});
  assert.match(summary.warnings[0],/σε 10 προηγούμενα τιμολόγια πήγαινε στην «KINDER BUENO 43G»/);
});

test("Claude tool previews first, skips refused lines and applies the approved hash only",async()=>{
  const calls=[];
  const native=async(g,r)=>{calls.push(r);if(r.path.endsWith("/apply"))return {ok:true,data:{corrected:1,products:[]}};
    return {ok:true,data:{hash:String(r.body.items.length).repeat(64),rejected:r.body.items.length-1,products:[{name:"BUENO",stockBefore:-192,stockAfter:18,costBefore:1,costAfter:1}],
      lines:r.body.items.map(i=>i.lineId==="bad"?{ok:false,lineId:i.lineId,reason:"STOCK_MISMATCH"}:{ok:true,lineId:i.lineId,quantity:30,fromProduct:"A",toProduct:"B"})}}};
  const grant=kind=>({kind,displayName:"Δ",identity:{userId:"u1",companyId:"c1",sessionId:"s1",sessionVersion:1,kind,authorization:"Bearer n"}}),ctx={native,confirmations:createConfirmations()};
  const args={storeId:"st1",reason:"λάθος καρτέλα",lines:[{lineId:"ok",productId:"p1"},{lineId:"bad",productId:"p1"}]};
  const p=await callClaudeTool(grant("OWNER"),"mws_prepare_move_purchase_lines",args,ctx);
  assert.equal(p.count,1);assert.equal(p.skipped.length,1);assert.equal(calls.some(c=>c.path.endsWith("/apply")),false);
  assert.equal((await callClaudeTool(grant("OWNER"),"mws_confirm",{confirmationId:p.confirmationId},ctx)).corrected,1);
  assert.deepEqual(calls.at(-1).body,{storeId:"st1",reason:"λάθος καρτέλα",items:[{lineId:"ok",productId:"p1"}],previewHash:"1".repeat(64),confirm:true});
  assert.equal((await callClaudeTool(grant("STAFF"),"mws_prepare_move_purchase_lines",args,ctx)).ok,false);
  for(const user of [{role:"OWNER",staffAccess:true},{role:"MANAGER"},{role:"OWNER",tokenType:"STORE_OPERATOR"}]){let status;
    await createLineCardHandler({}, "apply")({user,body:{}},{sendStatus:code=>{status=code}},error=>{throw error});assert.equal(status,403)}
});

const isolated=()=>{try{const url=new URL(process.env.DATABASE_URL);return ["localhost","127.0.0.1","postgres"].includes(url.hostname)&&/test/i.test(url.pathname)}catch{return false}};
test("PostgreSQL: warning, acceptance and exact correction of posted lines",{skip:!isolated()},async t=>{
  const {PrismaClient}=await import("@prisma/client"),admin=new PrismaClient(),schema="card_change_"+crypto.randomUUID().replaceAll("-","");
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  t.after(async()=>{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()});
  const sql=text=>db.$executeRawUnsafe(text),rows=text=>db.$queryRawUnsafe(text);
  for(const text of [
    'CREATE TABLE "Store"("id" TEXT,"companyId" TEXT)','CREATE TABLE "User"("id" TEXT,"companyId" TEXT)',
    'CREATE TABLE "Product"("id" TEXT,"companyId" TEXT,"name" TEXT,"active" BOOLEAN DEFAULT true,"trackStock" BOOLEAN DEFAULT true,"costPrice" NUMERIC(14,6),"updatedAt" TIMESTAMPTZ)',
    'CREATE TABLE "StoreProduct"("id" TEXT,"storeId" TEXT,"productId" TEXT,"currentStock" NUMERIC(14,4) DEFAULT 0,"costPriceOverride" NUMERIC(14,6),"updatedAt" TIMESTAMPTZ,UNIQUE("storeId","productId"))',
    'CREATE TABLE "PurchaseOrder"("id" TEXT,"companyId" TEXT,"storeId" TEXT,"supplierId" TEXT,"status" TEXT,"invoiceNumber" TEXT,"createdAt" TIMESTAMPTZ)',
    'CREATE TABLE "PurchaseOrderLine"("id" TEXT,"orderId" TEXT,"productId" TEXT,"supplierCode" TEXT,"description" TEXT,"quantity" NUMERIC(14,4),"netAmount" NUMERIC(14,4),"exciseTotal" NUMERIC(14,4) DEFAULT 0,"invoiceUnit" TEXT,"stockUnitsPerInvoiceUnit" NUMERIC(14,4),"gift" BOOLEAN DEFAULT false,"updatedAt" TIMESTAMPTZ)',
    'CREATE TABLE "PurchaseDocument"("id" TEXT,"companyId" TEXT,"storeId" TEXT,"status" TEXT,"documentType" TEXT,"sourceType" TEXT)',
    'CREATE TABLE "PurchaseDocumentLine"("id" TEXT,"purchaseDocumentId" TEXT,"productId" TEXT,"description" TEXT,"quantity" NUMERIC(14,4),"netAmount" NUMERIC(14,4))',
    'CREATE TABLE "StockMovement"("id" TEXT,"storeId" TEXT,"productId" TEXT,"movementType" TEXT,"quantity" NUMERIC(14,4),"unitCost" NUMERIC(14,6),"sourceType" TEXT,"sourceId" TEXT,"note" TEXT,"createdByUserId" TEXT,"idempotencyKey" TEXT UNIQUE,"createdAt" TIMESTAMPTZ DEFAULT NOW())',
    'CREATE TABLE "Stocktake"("id" TEXT,"companyId" TEXT,"storeId" TEXT,"status" TEXT,"finalizedAt" TIMESTAMPTZ)',
    'CREATE TABLE "StocktakeLine"("id" TEXT,"stocktakeId" TEXT,"productId" TEXT,"countedQuantity" NUMERIC(14,4),"countedAt" TIMESTAMPTZ)',
    'CREATE TABLE "SupplierProductMapping"("companyId" TEXT,"supplierId" TEXT,"supplierItemCode" TEXT,"productId" TEXT,"updatedAt" TIMESTAMPTZ)',
    'CREATE TABLE "StoreOperatorAudit"("id" TEXT,"companyId" TEXT,"storeId" TEXT,"operatorId" TEXT,"actorId" TEXT,"eventType" TEXT,"details" JSONB,"createdAt" TIMESTAMPTZ DEFAULT NOW())',
    `INSERT INTO "Store" VALUES('st','c')`,`INSERT INTO "User" VALUES('u','c')`,
    `INSERT INTO "Product"("id","companyId","name","costPrice") VALUES('bueno','c','KINDER BUENO 43G',0.7),('egg','c','KINDER ΕΚΠΛΗΞΗ',0.705),('alfa','c','ΑΛΦΑ ΚΟΥΤΙ 500ML',1.04),('amstel','c','AMSTEL 500ML ΚΟΥΤΙ',1.07),('other','x','ΞΕΝΟ',1)`,
    `INSERT INTO "StoreProduct"("id","storeId","productId","currentStock") VALUES('1','st','bueno',-12),('2','st','egg',72),('3','st','alfa',68)`,
    `INSERT INTO "PurchaseOrder" SELECT x.id,'c','st','sup',x.status,'T'||x.id,NOW()-x.age*INTERVAL '1 day' FROM (VALUES('o1','INVOICED',40),('o2','INVOICED',30),('o3','INVOICED',10),('o4','FINAL',5),('o5','NEW',1),('o6','INVOICED',4)) x(id,status,age)`,
    `INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","description","quantity","netAmount","invoiceUnit","stockUnitsPerInvoiceUnit") VALUES
      ('l1','o1','bueno','K1','KINDER BUENO 43GR',30,21.15,'PIECE',1),('e1','o1','egg','K2','KINDER SURPRISE EGG',12,11.07,'PIECE',1),
      ('l2','o2','egg','K1','KINDER BUENO 43GR',30,21.15,'PIECE',1),('l3','o3','egg','K1','KINDER BUENO 43GR',30,21.15,'PIECE',1),
      ('a1','o4','alfa','A1','ΑΛΦΑ 0,5LTx4Pack',3,12.49,'PACKAGE',4),('a2','o4','alfa','A2','AMSTEL 0,5LTx4Pack',2,8.61,'PACKAGE',4),
      ('n1','o5','egg','K1','KINDER BUENO 43GR',30,21.15,'PIECE',1),('m1','o6','egg','K9','KINDER BUENO 43GR',30,21.15,'PIECE',1)`,
    `INSERT INTO "PurchaseDocument" SELECT "id",'c','st','APPROVED','INVOICE','PURCHASE_ORDER' FROM "PurchaseOrder" WHERE "status"<>'NEW'`,
    `INSERT INTO "PurchaseDocumentLine" SELECT 'd-'||"id","orderId","productId","description","quantity","netAmount" FROM "PurchaseOrderLine"`,
    `INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","createdAt") VALUES
      ('m1','st','bueno','PURCHASE',30,0.705,'PURCHASE_ORDER','o1',NOW()-INTERVAL '40 days'),('m2','st','egg','PURCHASE',12,0.9225,'PURCHASE_ORDER','o1',NOW()-INTERVAL '40 days'),
      ('m3','st','egg','PURCHASE',30,0.705,'PURCHASE_ORDER','o2',NOW()-INTERVAL '30 days'),('m4','st','egg','PURCHASE',30,0.705,'PURCHASE_ORDER','o3',NOW()-INTERVAL '10 days'),
      ('m5','st','alfa','PURCHASE',5,4.22,'PURCHASE_ORDER','o4',NOW()-INTERVAL '5 days'),('m6','st','alfa','PURCHASE_PACK_CORRECTION',15,1.055,'PURCHASE_ORDER','o4',NOW()-INTERVAL '5 days'),
      ('m7','st','egg','PURCHASE',29,0.705,'PURCHASE_ORDER','o6',NOW()-INTERVAL '4 days')`,
    // Both Kinder cards were counted 20 days ago: after o2 was posted, before o3.
    `INSERT INTO "Stocktake" VALUES('k','c','st','FINALIZED',NOW()-INTERVAL '20 days')`,
    `INSERT INTO "StocktakeLine" VALUES('k1','k','bueno',18,NOW()-INTERVAL '20 days'),('k2','k','egg',5,NOW()-INTERVAL '20 days')`,
    `INSERT INTO "SupplierProductMapping" VALUES('c','sup','K1','egg'),('c','sup','A2','alfa')`])await sql(text);

  const user={id:"u",companyId:"c",role:"OWNER"},draft={companyId:"c",storeId:"st",supplierId:"sup",orderId:"o5",lines:[{id:"n1",productId:"egg",productName:"KINDER ΕΚΠΛΗΞΗ",supplierCode:" K1",description:"KINDER BUENO 43GR"}]};
  const [found]=await readSupplierCardChanges(db,draft);
  assert.equal(found.previousCard,"KINDER BUENO 43G");assert.equal(found.previousInvoices,1);
  assert.deepEqual(await readSupplierCardChanges(db,{...draft,companyId:"x"}),[]);
  assert.equal(await db.$transaction(tx=>acceptSupplierCardChanges(tx,{...draft,lineIds:["other"],user})),0);
  assert.equal(await db.$transaction(tx=>acceptSupplierCardChanges(tx,{...draft,lineIds:["n1"],user})),1);
  assert.deepEqual(await readSupplierCardChanges(db,draft),[]);

  const input=items=>({storeId:"st",reason:"λάθος καρτέλα",items});
  const refused=await previewLineCardCorrection(db,user,input([{lineId:"m1",productId:"bueno"},{lineId:"n1",productId:"bueno"},{lineId:"l1",productId:"bueno"},{lineId:"l3",productId:"other"},{lineId:"zz",productId:"bueno"}]));
  assert.deepEqual(refused.lines.map(l=>l.reason),["STOCK_MISMATCH","NOT_APPROVED","ALREADY_THERE","PRODUCT_NOT_FOUND","LINE_NOT_FOUND"]);
  await assert.rejects(previewLineCardCorrection(db,{...user,companyId:"x"},input([{lineId:"l3",productId:"bueno"}])),/κατάστημα/);

  const items=[{lineId:"l2",productId:"bueno"},{lineId:"l3",productId:"bueno"},{lineId:"a2",productId:"amstel"}];
  const preview=await previewLineCardCorrection(db,user,input(items));
  assert.equal(preview.accepted,3);
  assert.deepEqual(preview.lines.map(l=>[l.fromDelta,l.toDelta]),[[0,0],[-30,30],[-8,8]]);
  assert.equal(preview.lines[2].fromUnitCost,1.040833);
  await assert.rejects(applyLineCardCorrection(db,user,{...input(items),confirm:true,previewHash:"0".repeat(64)}),/άλλαξαν/);
  assert.equal(Number((await rows('SELECT "currentStock" s FROM "StoreProduct" WHERE "productId"=\'egg\''))[0].s),72);
  await applyLineCardCorrection(db,user,{...input(items),confirm:true,previewHash:preview.hash});
  const stock=Object.fromEntries((await rows('SELECT "productId" p,"currentStock"::float8 s FROM "StoreProduct"')).map(r=>[r.p,r.s]));
  assert.deepEqual(stock,{bueno:18,egg:42,alfa:60,amstel:8});
  const cost=Object.fromEntries((await rows('SELECT "id" p,"costPrice"::float8 s FROM "Product"')).map(r=>[r.p,r.s]));
  // The egg gets back the newest cost of its own remaining lines; alfa never took the cost of the moved line.
  assert.equal(cost.bueno,0.705);assert.equal(cost.alfa,1.04);assert.equal(cost.amstel,1.07625);
  assert.deepEqual((await rows('SELECT "id","productId" p FROM "PurchaseOrderLine" WHERE "id" IN (\'l2\',\'l3\',\'a1\',\'a2\') ORDER BY 1')).map(r=>r.p),["alfa","amstel","bueno","bueno"]);
  assert.deepEqual((await rows('SELECT "id","productId" p FROM "PurchaseDocumentLine" WHERE "id" IN (\'d-l3\',\'d-a1\',\'d-a2\') ORDER BY 1')).map(r=>r.p),["alfa","amstel","bueno"]);
  assert.deepEqual((await rows('SELECT "productId" p FROM "SupplierProductMapping" ORDER BY "supplierItemCode"')).map(r=>r.p),["amstel","bueno"]);
  // Repeating it changes nothing.
  assert.deepEqual((await previewLineCardCorrection(db,user,input(items))).lines.map(l=>l.reason),["ALREADY_THERE","ALREADY_THERE","ALREADY_THERE"]);
  await assert.rejects(applyLineCardCorrection(db,user,{...input(items),confirm:true,previewHash:preview.hash}),/άλλαξαν/);
  assert.equal((await rows('SELECT 1 FROM "StoreOperatorAudit" WHERE "eventType"=\'PURCHASE_LINE_CARD_CORRECTED\'')).length,3);
});
