import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {readFile} from "node:fs/promises";
import {z} from "zod";
import {previewPosInvoiceSupplier,commitPosInvoiceSupplier} from "../src/services/pos-invoice-supplier.js";
import {previewPurchaseSupplierCorrection,correctPurchaseSupplier} from "../src/services/purchase-supplier-correction.js";
import {requestAadeBasicRegistry,verifiedAadeIdentity} from "../src/services/aade-basic-registry.js";
import {createPosPurchaseOrderAccess} from "../src/middleware/pos-purchase-order-access.js";
import {createInvoiceAliasGuard} from "../src/middleware/invoice-common-draft-alias.js";
import {invoiceTaxonomySchema} from "../src/lib/invoice-line-taxonomy.js";
import {isolatedInvoiceDb} from "./helpers/invoice-common-draft-fixture.js";

const native=isolatedInvoiceDb(),pgliteModule=process.env.POS_INVOICE_SUPPLIER_PGLITE_MODULE;
const sqlTest={skip:!native&&!pgliteModule};
const actor={id:"operator",operatorId:"operator",employeeId:"employee",companyId:"company",storeId:"store",operatorSessionId:"session",role:"EMPLOYEE",tokenType:"STORE_OPERATOR",fullName:"Synthetic operator"};
const secret="isolated-pos-invoice-supplier-proof-secret";
const revision="2026-01-01T00:00:00.000Z";
const options={secret,lookup:async(_db,_s,taxId)=>({taxId,name:"ΕΠΙΒΕΒΑΙΩΜΕΝΟΣ ΠΡΟΜΗΘΕΥΤΗΣ",revision})};
const definitions={
 Company:'"id" text PRIMARY KEY,"active" boolean DEFAULT true,"licenseStatus" text DEFAULT \'ACTIVE\',"subscriptionEndsAt" timestamp,"taxId" text',
 Store:'"id" text PRIMARY KEY,"companyId" text,"active" boolean DEFAULT true',
 Employee:'"id" text PRIMARY KEY,"storeId" text NOT NULL REFERENCES "Store"("id"),"active" boolean NOT NULL DEFAULT true',
 StoreOperatorCredential:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"employeeId" text,"displayName" text,"role" text,"active" boolean DEFAULT true',
 StoreOperatorSession:'"id" text PRIMARY KEY,"operatorId" text NOT NULL,"companyId" text NOT NULL,"storeId" text NOT NULL,"expiresAt" timestamptz NOT NULL,"revokedAt" timestamptz',
 StoreOperatorProfile:'"companyId" text,"storeId" text,"employeeId" text,"posAccess" boolean DEFAULT true,"backofficeMenu" jsonb,"permissions" jsonb',
 WorkforceEmployee:'"id" text PRIMARY KEY,"companyId" text,"active" boolean,"baseStoreId" text',
 WorkforceEmployeeStoreAccess:'"employeeId" text,"storeId" text,"active" boolean',
 CompanyModule:'"companyId" text,"moduleKey" text,"active" boolean DEFAULT true,"startsAt" timestamp,"endsAt" timestamp',
 StorePaidModule:'"companyId" text,"storeId" text,"moduleKey" text,"active" boolean,"startsAt" timestamptz,"endsAt" timestamptz',
 StoreInstallationTerminal:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"terminalPos" text,"active" boolean',
 StoreIntegrationCredential:'"companyId" text,"storeId" text,"kind" text,"enabled" boolean,"providerName" text,"environment" text,"updatedAt" timestamptz',
 Supplier:'"id" text PRIMARY KEY,"companyId" text NOT NULL,"name" text NOT NULL,"taxId" text,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,"myfEnabled" boolean NOT NULL DEFAULT true,"supplierCategory" text NOT NULL DEFAULT \'A\',"scope" text NOT NULL DEFAULT \'INTERNAL\',"paymentPreference" text NOT NULL DEFAULT \'CREDIT\',"vatMode" text NOT NULL DEFAULT \'NORMAL\'',
 PurchaseOrder:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"status" text DEFAULT \'NEW\',"sourceType" text,"sourceDocumentId" text,"reopenVersion" int DEFAULT 0,"awaitingInvoice" boolean DEFAULT false,"invoiceNumber" text,"description" text,"updatedAt" timestamptz DEFAULT NOW(),"updatedByName" text,"finalizedAt" timestamptz,"invoicedAt" timestamptz',
 PurchaseDocument:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"purchaseOrderId" text,"status" text,"sourceType" text,"documentType" text,"documentNumber" text,"totalGross" numeric,"paymentTransactionId" text,"settlementMode" text,"updatedAt" timestamp DEFAULT NOW()',
 PurchaseOrderLine:'"id" text PRIMARY KEY,"orderId" text,"quantity" numeric,"unitCost" numeric',
 MyDataInboundDocument:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"issuerVat" text,"rawPayload" jsonb',
 StoreOperatorAudit:'"id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL DEFAULT \'{}\'::jsonb,"createdAt" timestamptz NOT NULL DEFAULT NOW()',
 StoreTransaction:'"id" text PRIMARY KEY,"companyId" text,"storeId" text,"attachmentFilename" text,"amount" numeric',
 StoreProduct:'"id" text PRIMARY KEY,"currentStock" numeric',
 StockMovement:'"id" text PRIMARY KEY,"quantity" numeric',
 SupplierPaymentAllocation:'"id" text PRIMARY KEY,"companyId" text,"purchaseDocumentId" text',
 PurchaseDocumentAdjustment:'"id" text PRIMARY KEY,"companyId" text,"purchaseDocumentId" text',
 InvoiceDraftAlias:'"aliasOrderId" text PRIMARY KEY,"aliasDocumentId" text UNIQUE,"companyId" text,"storeId" text,"canonicalOrderId" text,"canonicalDocumentId" text,"inboxId" text,"mark" text,"details" jsonb,"actorId" text,"createdAt" timestamptz DEFAULT NOW()',
 PurchaseOrderPosting:'"orderId" text PRIMARY KEY,"companyId" text,"supplierId" text,"documentFingerprint" text,"purchaseDocumentId" text',
 InvoiceStockPosting:'"companyId" text,"sourceDocumentId" text,"storeId" text,"orderId" text,"postedDocumentId" text,"path" text,PRIMARY KEY("companyId","sourceDocumentId")'
};

function pgliteAdapter(engine){
 const tagged=(strings,values)=>[strings.reduce((sql,part,i)=>sql+(i?`$${i}`:"")+part,""),values];
 return {$queryRawUnsafe:async(sql,...values)=>(await engine.query(sql,values)).rows,
  $executeRawUnsafe:async(sql,...values)=>(await engine.query(sql,values)).affectedRows,
  $queryRaw:async(strings,...values)=>(await engine.query(...tagged(strings,values))).rows,
  $executeRaw:async(strings,...values)=>(await engine.query(...tagged(strings,values))).affectedRows,
  $transaction:fn=>engine.transaction(tx=>fn(pgliteAdapter(tx)))};
}
async function fixture(t){
 let db,close;
 if(native){
  const {PrismaClient}=await import("@prisma/client"),admin=new PrismaClient(),schema="pos_invoice_supplier_"+crypto.randomUUID().replaceAll("-","");
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);
  db=new PrismaClient({datasourceUrl:url.toString()});close=async()=>{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()};
 }else{const {PGlite}=await import(pgliteModule);const engine=new PGlite();await engine.waitReady;db=pgliteAdapter(engine);close=()=>engine.close()}
 t.after(close);
 for(const [name,columns] of Object.entries(definitions))await db.$executeRawUnsafe(`CREATE TABLE "${name}" (${columns})`);
 await db.$executeRawUnsafe(`CREATE UNIQUE INDEX "Supplier_company_tax_key" ON "Supplier"("companyId","taxId") WHERE "taxId" IS NOT NULL`);
 for(const sql of [
  `INSERT INTO "Company"("id","taxId") VALUES('company','099999999'),('foreign','088888888')`,
  `INSERT INTO "Store"("id","companyId") VALUES('store','company'),('other-store','company')`,
  `INSERT INTO "Employee"("id","storeId") VALUES('employee','store')`,
  `INSERT INTO "StoreOperatorCredential"("id","companyId","storeId","employeeId","displayName","role") VALUES('operator','company','store','employee','Synthetic operator','EMPLOYEE')`,
  `INSERT INTO "StoreOperatorSession"("id","operatorId","companyId","storeId","expiresAt") VALUES('session','operator','company','store',NOW()+INTERVAL '1 day')`,
  `INSERT INTO "StoreOperatorProfile"("companyId","storeId","employeeId","backofficeMenu","permissions") VALUES('company','store','employee','{"orders":true}','{"createInvoiceSupplier":true}')`,
  `INSERT INTO "CompanyModule"("companyId","moduleKey") VALUES('company','INVENTORY'),('company','DOCUMENTS')`,
  `INSERT INTO "StoreIntegrationCredential" VALUES('company','store','VAT_LOOKUP',true,'AADE','PRODUCTION','${revision}')`,
  `INSERT INTO "PurchaseOrder"("id","companyId","storeId","invoiceNumber") VALUES('draft','company','store','INV 1')`,
  `INSERT INTO "PurchaseOrderLine" VALUES('line','draft',3,2)`,
  `INSERT INTO "StoreProduct" VALUES('stock',0)`,
  `INSERT INTO "StoreTransaction" VALUES('unrelated','company','store','unrelated',17)`
 ])await db.$executeRawUnsafe(sql);
 const query=(sql,...values)=>db.$queryRawUnsafe(sql,...values),exec=(sql,...values)=>db.$executeRawUnsafe(sql,...values);
 const snapshot=async()=>{
  const result={};for(const table of ['StoreProduct','StockMovement','StoreTransaction','PurchaseOrderLine','PurchaseOrderPosting','InvoiceStockPosting'])result[table]=await query(`SELECT row_to_json(t) AS row FROM "${table}" t ORDER BY 1::text`);return JSON.stringify(result);
 };
 const preview=(patch={},actorPatch={},opts={})=>previewPosInvoiceSupplier(db,{...actor,...actorPatch},'draft',{storeId:'store',taxId:'123456789',...patch},{...options,...opts});
 const commit=(p,actorPatch={},opts={})=>commitPosInvoiceSupplier(db,{...actor,...actorPatch},'draft',{storeId:'store',previewToken:p.previewToken},{secret,...opts});
 const ocr=async({mydata=true,name=true}={})=>{
  await exec(`UPDATE "PurchaseOrder" SET "sourceType"='POS_OCR_DRAFT',"sourceDocumentId"='original' WHERE "id"='draft'`);
  await exec(`INSERT INTO "PurchaseDocument"("id","companyId","storeId","purchaseOrderId","status","sourceType","documentType","documentNumber","totalGross","settlementMode") VALUES('original','company','store','draft','DRAFT','POS_OCR_DRAFT','INVOICE','INV 1',6,'CREDIT')`);
  if(mydata){const xml=`<invoice><issuer><vatNumber>123456789</vatNumber>${name?'<name>ΠΡΟΜΗΘΕΥΤΗΣ myDATA</name>':''}</issuer><invoiceHeader><invoiceType>1.1</invoiceType></invoiceHeader></invoice>`;
   await exec(`INSERT INTO "MyDataInboundDocument" VALUES('inbound','company','store','123456789',$1::jsonb)`,JSON.stringify({xml,mydataDraftOrderId:'draft',mydataDraftDocumentId:'original'}));}
 };
 return {db,query,exec,snapshot,preview,commit,ocr};
}

test("AADE adapter checks the response AFM, preserves legacy result and escapes synthetic credentials",async()=>{
 let sent;const call=xml=>requestAadeBasicRegistry({credentials:{accountId:'user<&',secret:'synthetic<&'},calledBy:'099999999',taxId:'123456789',fetchImpl:async(url,request)=>{sent={url,...request};return {ok:true,status:200,text:async()=>xml}}});
 // Shape from AADE's official RgWsPublic2DevelopersInfoV1.1.zip examples:
 // https://www.aade.gr/sites/default/files/2023-07/RgWsPublic2DevelopersInfoV1.1.zip
 const envelope=(afm,name='VERIFIED')=>`<env:Envelope xmlns:env="urn:soap"><env:Body><r:result xmlns:r="urn:test"><r:afm_called_by_rec><r:afm_called_by>099999999</r:afm_called_by></r:afm_called_by_rec><r:basic_rec><r:afm>${afm}</r:afm><r:onomasia>${name}</r:onomasia></r:basic_rec></r:result></env:Body></env:Envelope>`;
 const r=await call(envelope('123456789'));
 assert.deepEqual(verifiedAadeIdentity(r,'123456789'),{taxId:'123456789',name:'VERIFIED'});
 assert.equal(r.result.taxId,'123456789');assert.match(sent.body,/<wsse:Username>user&lt;&amp;<\/wsse:Username>/);assert.match(sent.headers['Content-Type'],/application\/soap\+xml/);
 for(const xml of [envelope('987654321'),'<afm>123456789</afm><onomasia>NO BASIC RECORD</onomasia>',envelope('123456789')+'<error_descr>Denied</error_descr>',envelope('')]){
  const response=await call(xml);assert.throws(()=>verifiedAadeIdentity(response,'123456789'),{code:'POS_INVOICE_AADE_FAILED'});
 }
});

test("manual draft uses the actual Employee store schema and links once without changing money, stock or lines",sqlTest,async t=>{
 const f=await fixture(t),before=await f.snapshot();
 const employeeColumns=await f.query(`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='Employee'`);
 assert.ok(employeeColumns.some(c=>c.column_name==='storeId'));
 assert.equal(employeeColumns.some(c=>c.column_name==='companyId'),false);
 const prismaSchema=await readFile(new URL('../prisma/schema.prisma',import.meta.url),'utf8');
 const employeeModel=prismaSchema.match(/model Employee \{([\s\S]*?)\n\}/)?.[1];
 assert.ok(employeeModel);assert.match(employeeModel,/\bstoreId\s+String\b/);assert.doesNotMatch(employeeModel,/\bcompanyId\b/);
 const initial=await f.preview({taxId:undefined});assert.equal(initial.needsTaxId,true);assert.equal(initial.previewToken,null);
 const p=await f.preview();assert.equal(p.taxIdFixed,false);assert.equal(p.issuer.nameSource,'AADE');
 assert.equal((await f.query('SELECT * FROM "Supplier"')).length,0);
 const saved=await f.commit(p);assert.equal(saved.created,true);assert.equal(saved.linked,true);
 assert.deepEqual(await f.commit(p),{...saved,replay:true});
 assert.equal((await f.query('SELECT "supplierId" FROM "PurchaseOrder"'))[0].supplierId,saved.supplier.id);
 assert.equal((await f.query('SELECT * FROM "Supplier"')).length,1);assert.equal((await f.query('SELECT * FROM "StoreOperatorAudit"')).length,1);
 assert.equal(await f.snapshot(),before);
 await f.exec(`UPDATE "PurchaseOrder" SET "status"='INVOICED'`);await assert.rejects(f.commit(p),{code:'POS_INVOICE_DRAFT_NOT_INITIAL'});
});

test("myDATA fixes issuer AFM and links its original; missing issuer name uses scoped AADE",sqlTest,async t=>{
 for(const name of [true,false])await t.test(String(name),async t=>{
  const f=await fixture(t);await f.ocr({name});let calls=0;
  const p=await f.preview({taxId:undefined},{},{lookup:async(...args)=>{calls++;return options.lookup(...args)}});
  assert.equal(p.taxIdFixed,true);assert.equal(calls,name?0:1);assert.equal(p.issuer.nameSource,name?'MYDATA':'AADE');
  await assert.rejects(f.preview({taxId:'987654321'}),{code:'POS_INVOICE_ISSUER_MISMATCH'});
  const saved=await f.commit(p);assert.equal((await f.query('SELECT "supplierId" FROM "PurchaseDocument"'))[0].supplierId,saved.supplier.id);
  assert.equal((await f.commit(p)).replay,true);
 });
});

test("owned non-myDATA OCR supports typed AFM; guessed or shared originals are rejected",sqlTest,async t=>{
 const f=await fixture(t);await f.ocr({mydata:false});assert.equal((await f.preview({taxId:undefined})).needsTaxId,true);
 const p=await f.preview();await f.exec(`UPDATE "PurchaseDocument" SET "purchaseOrderId"='someone-else'`);
 await assert.rejects(f.commit(p),{code:'POS_INVOICE_SUPPLIER_CHANGED'});
 await f.exec(`UPDATE "PurchaseDocument" SET "purchaseOrderId"='draft'`);await f.exec(`INSERT INTO "PurchaseOrder"("id","companyId","storeId","sourceDocumentId") VALUES('shared','company','other-store','original')`);
 await assert.rejects(f.preview(),{code:'POS_INVOICE_SUPPLIER_CHANGED'});
 await f.exec(`DELETE FROM "PurchaseOrder" WHERE "id"='shared'`);assert.equal((await f.commit(await f.preview())).linked,true);
});

test("unique active formatted AFM is reused unchanged; inactive and ambiguous identities fail",sqlTest,async t=>{
 const f=await fixture(t);await f.exec(`INSERT INTO "Supplier"("id","companyId","name","taxId","active") VALUES('existing','company','Existing legal name','EL 123 456 789',true),('foreign','foreign','Other company','123456789',true)`);
 const p=await f.preview();assert.equal(p.existingSupplier.taxId,'123456789');const saved=await f.commit(p);assert.equal(saved.created,false);assert.equal(saved.supplier.id,'existing');
 assert.equal((await f.query(`SELECT "taxId","name" FROM "Supplier" WHERE "id"='existing'`))[0].taxId,'EL 123 456 789');
 await f.exec(`UPDATE "Supplier" SET "active"=false WHERE "id"='existing'`);await assert.rejects(f.commit(p),{code:'SUPPLIER_INACTIVE'});
 await f.exec(`UPDATE "Supplier" SET "active"=true WHERE "id"='existing'`);await f.exec(`UPDATE "PurchaseOrder" SET "supplierId"=NULL`);
 await f.exec(`INSERT INTO "Supplier"("id","companyId","name","taxId","active") VALUES('duplicate','company','Duplicate','123456789',true)`);await assert.rejects(f.preview(),{code:'SUPPLIER_AFM_AMBIGUOUS'});
});

test("fresh permission, operator session, role, company/store and modules are rechecked before writes",sqlTest,async t=>{
 const f=await fixture(t),p=await f.preview();
 const cases=[
  [`UPDATE "StoreOperatorProfile" SET "permissions"='{}'`,`UPDATE "StoreOperatorProfile" SET "permissions"='{"createInvoiceSupplier":true}'`],
  [`UPDATE "StoreOperatorProfile" SET "permissions"='{"createInvoiceSupplier":"true"}'`,`UPDATE "StoreOperatorProfile" SET "permissions"='{"createInvoiceSupplier":true}'`],
  [`UPDATE "StoreOperatorProfile" SET "backofficeMenu"='{}'`,`UPDATE "StoreOperatorProfile" SET "backofficeMenu"='{"orders":true}'`],
  [`UPDATE "StoreOperatorProfile" SET "posAccess"=false`,`UPDATE "StoreOperatorProfile" SET "posAccess"=true`],
  [`UPDATE "StoreOperatorSession" SET "revokedAt"=NOW()`,`UPDATE "StoreOperatorSession" SET "revokedAt"=NULL`],
  [`UPDATE "StoreOperatorSession" SET "companyId"='foreign'`,`UPDATE "StoreOperatorSession" SET "companyId"='company'`],
  [`UPDATE "StoreOperatorSession" SET "storeId"='other-store'`,`UPDATE "StoreOperatorSession" SET "storeId"='store'`],
  [`UPDATE "StoreOperatorSession" SET "expiresAt"=NOW()-INTERVAL '1 hour'`,`UPDATE "StoreOperatorSession" SET "expiresAt"=NOW()+INTERVAL '1 day'`],
  [`UPDATE "StoreOperatorCredential" SET "active"=false`,`UPDATE "StoreOperatorCredential" SET "active"=true`],
  [`UPDATE "Employee" SET "active"=false`,`UPDATE "Employee" SET "active"=true`],
  [`UPDATE "Store" SET "active"=false WHERE "id"='store'`,`UPDATE "Store" SET "active"=true`],
  [`UPDATE "Company" SET "licenseStatus"='SUSPENDED'`,`UPDATE "Company" SET "licenseStatus"='ACTIVE'`],
  [`UPDATE "CompanyModule" SET "active"=false WHERE "moduleKey"='INVENTORY'`,`UPDATE "CompanyModule" SET "active"=true`],
  [`INSERT INTO "StorePaidModule" VALUES('company','store','INVENTORY',false,NULL,NULL)`,`DELETE FROM "StorePaidModule"`],
  [`UPDATE "StoreOperatorCredential" SET "role"='MANAGER'`,`UPDATE "StoreOperatorCredential" SET "role"='EMPLOYEE'`]
 ];
 for(const [disable,restore] of cases){await f.exec(disable);await assert.rejects(f.commit(p),{status:403});assert.equal((await f.query('SELECT * FROM "Supplier"')).length,0);await f.exec(restore)}
 for(const patch of [{tokenType:'USER',role:'SUPER_ADMIN'},{storeId:'other-store'},{companyId:'foreign'},{operatorSessionId:'another'},{employeeId:'another'}])await assert.rejects(f.commit(p,patch),e=>[403,409].includes(e.status));
 await f.exec(`UPDATE "StoreOperatorCredential" SET "role"='MANAGER'`);assert.equal((await f.commit(await f.preview({}, {role:'MANAGER'}),{role:'MANAGER'})).linked,true);
});

test("stale, expired, tampered, arbitrary browser identities and revoked AADE configuration cannot commit",sqlTest,async t=>{
 const f=await fixture(t),p=await f.preview();
 await assert.rejects(commitPosInvoiceSupplier(f.db,actor,'draft',{storeId:'store',previewToken:p.previewToken,name:'Injected',supplierId:'foreign'},{secret}));
 await assert.rejects(f.commit({...p,previewToken:p.previewToken+'x'}),{code:'POS_INVOICE_SUPPLIER_CHANGED'});
 await assert.rejects(f.commit(p,{}, {now:()=>new Date(Date.now()+360000)}),{code:'POS_INVOICE_SUPPLIER_CHANGED'});
 await f.exec(`UPDATE "StoreIntegrationCredential" SET "enabled"=false`);await assert.rejects(f.commit(p),{code:'POS_INVOICE_SUPPLIER_CHANGED'});await f.exec(`UPDATE "StoreIntegrationCredential" SET "enabled"=true`);
 await f.exec(`UPDATE "PurchaseOrder" SET "invoiceNumber"='Changed'`);await assert.rejects(f.commit(p),{code:'POS_INVOICE_SUPPLIER_CHANGED'});
 assert.equal((await f.query('SELECT * FROM "Supplier"')).length,0);
 await assert.rejects(f.preview({}, {},{lookup:async()=>({taxId:'987654321',name:'Wrong',revision})}),{code:'POS_INVOICE_AADE_FAILED'});
});

test("paid, posted, allocated, reopened, merged and non-invoice drafts cannot use initial assignment",sqlTest,async t=>{
 const f=await fixture(t);await f.ocr();
 const cases=[
  [`UPDATE "PurchaseOrder" SET "status"='INVOICED'`,`UPDATE "PurchaseOrder" SET "status"='NEW'`],
  [`UPDATE "PurchaseOrder" SET "reopenVersion"=1`,`UPDATE "PurchaseOrder" SET "reopenVersion"=0`],
  [`UPDATE "PurchaseOrder" SET "supplierId"='somebody'`,`UPDATE "PurchaseOrder" SET "supplierId"=NULL`],
  [`UPDATE "PurchaseDocument" SET "paymentTransactionId"='paid'`,`UPDATE "PurchaseDocument" SET "paymentTransactionId"=NULL`],
  [`UPDATE "PurchaseDocument" SET "settlementMode"='PAID'`,`UPDATE "PurchaseDocument" SET "settlementMode"='CREDIT'`],
  [`UPDATE "PurchaseDocument" SET "documentType"='CREDIT_NOTE'`,`UPDATE "PurchaseDocument" SET "documentType"='INVOICE'`],
  [`INSERT INTO "SupplierPaymentAllocation" VALUES('allocation','company','original')`,`DELETE FROM "SupplierPaymentAllocation"`],
  [`INSERT INTO "PurchaseDocumentAdjustment" VALUES('adjustment','company','original')`,`DELETE FROM "PurchaseDocumentAdjustment"`],
  [`INSERT INTO "PurchaseOrderPosting"("orderId","companyId") VALUES('draft','company')`,`DELETE FROM "PurchaseOrderPosting"`],
  [`INSERT INTO "InvoiceStockPosting"("companyId","sourceDocumentId","orderId") VALUES('company','original','draft')`,`DELETE FROM "InvoiceStockPosting"`],
  [`INSERT INTO "InvoiceDraftAlias"("aliasOrderId","canonicalOrderId") VALUES('other','draft')`,`DELETE FROM "InvoiceDraftAlias"`],
  [`INSERT INTO "StoreTransaction" VALUES('linked','company','store','original',2)`,`DELETE FROM "StoreTransaction" WHERE "id"='linked'`]
 ];
 for(const [mutation,restore] of cases){const p=await f.preview();await f.exec(mutation);await assert.rejects(f.commit(p),{status:409});assert.equal((await f.query('SELECT * FROM "Supplier"')).length,0);await f.exec(restore)}
});

test("audit failure rolls supplier creation and both initial links back atomically",sqlTest,async t=>{
 const f=await fixture(t);await f.ocr();const p=await f.preview(),before=await f.snapshot();
 await f.exec(`CREATE FUNCTION reject_supplier_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$`);
 await f.exec(`CREATE TRIGGER reject_supplier_audit BEFORE INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION reject_supplier_audit()`);
 await assert.rejects(f.commit(p));assert.equal((await f.query('SELECT * FROM "Supplier"')).length,0);
 assert.equal((await f.query('SELECT "supplierId" FROM "PurchaseOrder"'))[0].supplierId,null);assert.equal((await f.query('SELECT "supplierId" FROM "PurchaseDocument"'))[0].supplierId,null);assert.equal(await f.snapshot(),before);
});

test("concurrent same-AFM drafts across stores and same-store retry create one supplier",{skip:!native},async t=>{
 const f=await fixture(t);
 for(const sql of [
  `INSERT INTO "Employee"("id","storeId") VALUES('employee-2','other-store')`,
  `INSERT INTO "StoreOperatorCredential"("id","companyId","storeId","employeeId","displayName","role") VALUES('operator-2','company','other-store','employee-2','Second synthetic operator','EMPLOYEE')`,
  `INSERT INTO "StoreOperatorSession"("id","operatorId","companyId","storeId","expiresAt") VALUES('session-2','operator-2','company','other-store',NOW()+INTERVAL '1 day')`,
  `INSERT INTO "StoreOperatorProfile"("companyId","storeId","employeeId","backofficeMenu","permissions") VALUES('company','other-store','employee-2','{"orders":true}','{"createInvoiceSupplier":true}')`,
  `INSERT INTO "StoreIntegrationCredential" VALUES('company','other-store','VAT_LOOKUP',true,'AADE','PRODUCTION','${revision}')`,
  `INSERT INTO "PurchaseOrder"("id","companyId","storeId","invoiceNumber") VALUES('second','company','other-store','INV 2')`
 ])await f.exec(sql);
 const secondActor={...actor,id:'operator-2',operatorId:'operator-2',employeeId:'employee-2',storeId:'other-store',operatorSessionId:'session-2'};
 const p=await f.preview(),other=await previewPosInvoiceSupplier(f.db,secondActor,'second',{storeId:'other-store',taxId:'123456789'},options);
 const [a,b,replay]=await Promise.all([f.commit(p),commitPosInvoiceSupplier(f.db,secondActor,'second',{storeId:'other-store',previewToken:other.previewToken},{secret}),f.commit(p)]);
 assert.equal(a.supplier.id,b.supplier.id);assert.equal(a.supplier.id,replay.supplier.id);assert.equal([a,replay].filter(r=>r.replay).length,1);
 assert.equal((await f.query('SELECT * FROM "Supplier"')).length,1);assert.equal((await f.query('SELECT * FROM "StoreOperatorAudit"')).length,2);
});

test("registered HTTP routes run the real POS allowlist, alias guard and service; old correction remains denied",sqlTest,async t=>{
 const f=await fixture(t),{default:express}=await import('express'),routes={};
 const capture={use(){},get:(path,...handlers)=>{routes['GET '+path]=handlers.at(-1)},post:(path,...handlers)=>{routes['POST '+path]=handlers.at(-1)},patch(){},delete(){}};
 const source=(await readFile(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,'').replace('default router;','return router;');
 new Function('Router','prisma','crypto','z','invoiceTaxonomySchema','previewPosInvoiceSupplier','commitPosInvoiceSupplier',source)(()=>capture,f.db,crypto,z,invoiceTaxonomySchema,
  (db,user,id,query)=>previewPosInvoiceSupplier(db,user,id,query,options),(db,user,id,body)=>commitPosInvoiceSupplier(db,user,id,body,{secret}));
 const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user={...actor};next()});
 app.use('/api/purchase-orders',createPosPurchaseOrderAccess(f.db,(_q,_s,next)=>next()),createInvoiceAliasGuard(f.db));
 for(const method of ['GET','POST'])for(const tail of ['issuer-supplier-preview','issuer-supplier'])if(routes[method+' /:orderId/'+tail])app[method.toLowerCase()]('/api/purchase-orders/:orderId/'+tail,routes[method+' /:orderId/'+tail]);
 app.use((err,_req,res,_next)=>res.status(err.status||400).json({code:err.code,error:err.message}));
 const server=await new Promise(resolve=>{const listening=app.listen(0,'127.0.0.1',()=>resolve(listening))});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/purchase-orders/draft';
 const preview=await fetch(url+'/issuer-supplier-preview?storeId=store&taxId=123456789');assert.equal(preview.status,200);const p=await preview.json();
 const old=await fetch(url+'/supplier-correction-preview?storeId=store');assert.equal(old.status,403);
 await f.exec(`UPDATE "StoreOperatorProfile" SET "permissions"='{}'`);
 const denied=await fetch(url+'/issuer-supplier',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId:'store',previewToken:p.previewToken})});assert.equal(denied.status,403);
 await f.exec(`UPDATE "StoreOperatorProfile" SET "permissions"='{"createInvoiceSupplier":true}'`);
 const saved=await fetch(url+'/issuer-supplier',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId:'store',previewToken:p.previewToken})});assert.equal(saved.status,200);assert.equal((await saved.json()).linked,true);
});

test("POS supplier correction requires a live separate grant and an unpaid draft with matching issuer",sqlTest,async t=>{
 const f=await fixture(t);
 await f.ocr();
 await f.exec(`CREATE TABLE "PurchaseDocumentLine" ("id" text PRIMARY KEY, "purchaseDocumentId" text)`);
 await f.exec(`INSERT INTO "Supplier" ("id","companyId","taxId","name") VALUES
   ('before','company','111111111','Original entry'),('target','company','123456789','Verified issuer'),
   ('wrong','company','222222222','Wrong issuer')`);
 await f.exec(`UPDATE "PurchaseOrder" SET "supplierId"='before' WHERE "id"='draft'`);
 await f.exec(`UPDATE "PurchaseDocument" SET "supplierId"='before' WHERE "id"='original'`);
 const preview=(supplierId='target',storeId='store')=>previewPurchaseSupplierCorrection(f.db,actor,'draft',{storeId,supplierId});
 const grant=allowed=>f.exec(`UPDATE "StoreOperatorProfile" SET "permissions"=jsonb_set("permissions",'{correctInvoiceSupplier}',$1::jsonb)`,JSON.stringify(allowed));
 const commit=p=>correctPurchaseSupplier(f.db,actor,'draft',{storeId:'store',supplierId:'target',version:p.version,
   reason:'Checked against original invoice',confirmOriginal:true});
 await assert.rejects(preview(),{code:"POS_INVOICE_SUPPLIER_CORRECTION_DENIED"});
 await grant(true);
 await assert.rejects(preview('target','other-store'),{status:403});
 await assert.rejects(preview('wrong'),{code:"POS_INVOICE_ISSUER_MISMATCH"});
 await f.exec(`UPDATE "PurchaseDocument" SET "paymentTransactionId"='unrelated' WHERE "id"='original'`);
 await assert.rejects(preview(),{code:"POS_INVOICE_DRAFT_PAID"});
 await f.exec(`UPDATE "PurchaseDocument" SET "paymentTransactionId"=NULL WHERE "id"='original'`);
 await f.exec(`UPDATE "PurchaseOrder" SET "status"='FINAL' WHERE "id"='draft'`);
 await assert.rejects(preview(),{code:"POS_INVOICE_DRAFT_NOT_INITIAL"});
 await f.exec(`UPDATE "PurchaseOrder" SET "status"='NEW' WHERE "id"='draft'`);
 const unchanged=await f.snapshot();
 const candidate=await preview();
 await grant(false);
 await assert.rejects(commit(candidate),{code:"POS_INVOICE_SUPPLIER_CORRECTION_DENIED"});
 await grant(true);
 assert.equal((await commit(candidate)).supplierId,'target');
 assert.equal((await commit(candidate)).idempotent,true);
 for(const table of ['PurchaseOrder','PurchaseDocument']){
   const rows=await f.query(`SELECT "supplierId" FROM "${table}"`);
   assert.deepEqual(rows,[{supplierId:'target'}]);
 }
 assert.deepEqual(await f.query(`SELECT "operatorId","eventType" FROM "StoreOperatorAudit"`),
   [{operatorId:actor.id,eventType:'PURCHASE_SUPPLIER_CORRECTED'}]);
 assert.equal(await f.snapshot(),unchanged);
});
