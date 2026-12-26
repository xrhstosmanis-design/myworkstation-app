import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {invoiceCardVatWarnings} from "../../shared/invoice-card-vat-warnings.mjs";
import {readInvoiceCardVat,acceptInvoiceCardVat,readCardVatLines} from "../src/services/invoice-card-vat.js";
import {cardVatNeed} from "../src/services/invoice-readiness.js";
import {summarizeOrder} from "../src/integrations/claude-workstation/purchase-fix-tools.js";
import {confirmOrderMargin,invoiceMarginNoticeHtml} from "../../client/src/lib/invoice-margin-warnings.js";

const line=(over={})=>({id:"l1",productId:"p1",description:"VEEV ONE STRAWBERRY",productName:"VEEV",sku:"13160",quantity:"5",netAmount:"12.79",vatRate:"24.0000",marginVatRate:"0",currentSalePrice:"3.2",gift:false,...over});
const pairs=(lines,order={})=>invoiceCardVatWarnings({order,lines}).map(r=>[r.invoiceVat,r.cardVat]);

test("warns when the card VAT differs, tobacco at 0% included",()=>{
  assert.deepEqual(pairs([line()]),[[24,0]]);
  assert.deepEqual(pairs([line({vatRate:"13",marginVatRate:"24"})]),[[13,24]]);
  assert.deepEqual(pairs([line({description:"DRUM BLUE 30gr",vatRate:"0",marginVatRate:"13",currentSalePrice:"7.6"})]),[[0,13]]);
  assert.deepEqual(pairs([line({vatRate:"0",marginVatRate:"0"})]),[]);
  assert.deepEqual(pairs([line({vatRate:"24.0000",marginVatRate:24})]),[]);
});

test("stays quiet for deposits, gifts, unmatched lines and VAT zeroed by the total repair",()=>{
  assert.deepEqual(pairs([line({productName:"ΠΑΛΕΤΕΣ",vatRate:"0",marginVatRate:"24",currentSalePrice:"0"})]),[]);
  assert.deepEqual(pairs([line({gift:true}),line({productId:null}),line({netAmount:"0"}),line({quantity:"0"}),line({marginVatRate:null})]),[]);
  const repaired={description:"myDATA • Αυτόματη συμφωνία OCR με σύνολο τιμολογίου 50.00 €"};
  assert.deepEqual(pairs([line({vatRate:"0",marginVatRate:"24"})],repaired),[]);
  assert.deepEqual(pairs([line({vatRate:"13",marginVatRate:"24"})],repaired),[[13,24]]);
  assert.equal(pairs([line(),line({id:"l2"})]).length,1,"ίδια κάρτα μία φορά");
});

const warning={lineId:"l1",productId:"p1",name:"DRUM BLUE",sku:"13095",currentCard:"DRUM <b>BLUE",invoiceVat:0,cardVat:13};
test("the person sees both rates, can go back, and the answer is remembered",async()=>{
  const html=invoiceMarginNoticeHtml({marginWarnings:[],cardVatWarnings:[warning]});
  assert.match(html,/τιμολόγιο 0% · καρτέλα 13%/);assert.doesNotMatch(html,/<b>/);
  assert.equal(invoiceMarginNoticeHtml({marginWarnings:[],cardVatWarnings:[]}),"");
  const run=async(answer,acceptFails)=>{const calls=[],asked=[];
    const api=async(path,options)=>{calls.push(path);if(options?.method==="POST"&&acceptFails)throw Error("403");return {order:{id:"o1",storeId:"s1",status:"NEW"},marginWarnings:[],cardVatWarnings:[warning]}};
    return {result:await confirmOrderMargin({api,order:{id:"o1",storeId:"s1"},current:()=>true,confirm:text=>{asked.push(text);return answer}}),calls,asked}};
  const no=await run(false);assert.equal(no.result,false);assert.equal(no.calls.length,1);assert.match(no.asked[0],/καρτέλα 13%/);
  const yes=await run(true);assert.equal(yes.result,true);assert.match(yes.calls[1],/card-vat\/accept$/);
  assert.equal((await run(true,true)).result,true);
  assert.match(summarizeOrder({order:{id:"o1",supplierId:"s"},lines:[{id:"l1",productId:"p1",quantity:1}],cardVatWarnings:[warning]}).warnings[0],/ΦΠΑ 0% και η καρτέλα 13%/);
  assert.equal(cardVatNeed([]),null);assert.equal(cardVatNeed([warning]).code,"CARD_VAT");
});

const isolated=()=>{try{const url=new URL(process.env.DATABASE_URL);return ["localhost","127.0.0.1","postgres"].includes(url.hostname)&&/test/i.test(url.pathname)}catch{return false}};
test("PostgreSQL: store VAT department wins and an accepted pair stays quiet only in its store",{skip:!isolated()},async t=>{
  const {PrismaClient}=await import("@prisma/client"),admin=new PrismaClient(),schema="card_vat_"+crypto.randomUUID().replaceAll("-","");
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  t.after(async()=>{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()});
  for(const text of [
    'CREATE TABLE "Product"("id" TEXT,"companyId" TEXT,"name" TEXT,"sku" TEXT,"salePrice" NUMERIC(14,4),"vatRate" NUMERIC(8,4))',
    'CREATE TABLE "StoreProduct"("storeId" TEXT,"productId" TEXT,"salePrice" NUMERIC(14,4),"vatDepartmentIdOverride" TEXT)',
    'CREATE TABLE "ManagementVatDepartment"("id" TEXT,"companyId" TEXT,"vatRate" NUMERIC(8,4))',
    'CREATE TABLE "PurchaseOrderLine"("id" TEXT,"orderId" TEXT,"productId" TEXT,"description" TEXT,"quantity" NUMERIC(14,4),"netAmount" NUMERIC(14,4),"gift" BOOLEAN DEFAULT false,"vatRate" NUMERIC(8,4))',
    'CREATE TABLE "StoreOperatorAudit"("id" TEXT,"companyId" TEXT,"storeId" TEXT,"operatorId" TEXT,"actorId" TEXT,"eventType" TEXT,"details" JSONB)',
    `INSERT INTO "ManagementVatDepartment" VALUES('v0','c',0)`,
    `INSERT INTO "Product" VALUES('drum','c','DRUM BLUE','13095',7.6,13),('red','c','RED','1',4,24),('veev','c','VEEV','13160',3.2,0)`,
    `INSERT INTO "StoreProduct" VALUES('s1','drum',NULL,NULL),('s1','red',NULL,'v0'),('s1','veev',NULL,NULL)`,
    `INSERT INTO "PurchaseOrderLine" VALUES('a','o','drum','DRUM BLUE 30gr',5,35,false,0),('b','o','red','RED 20',5,19,false,0),('c','o','veev','VEEV ONE',5,12.79,false,24)`]) await db.$executeRawUnsafe(text);
  const scope={companyId:"c",storeId:"s1",order:{id:"o"}},lines=await readCardVatLines(db,{companyId:"c",storeId:"s1",orderId:"o"});
  const first=await readInvoiceCardVat(db,{...scope,lines});
  assert.deepEqual(first.map(r=>r.lineId).sort(),["a","c"]);
  assert.equal(await acceptInvoiceCardVat(db,{...scope,lines,lineIds:["a"],user:{id:"u"}}),1);
  assert.deepEqual((await readInvoiceCardVat(db,{...scope,lines})).map(r=>r.lineId),["c"]);
  assert.equal((await readInvoiceCardVat(db,{...scope,storeId:"s2",lines})).length,2);
  assert.equal((await readInvoiceCardVat(db,{...scope,lines:lines.map(l=>({...l,marginVatRate:24}))})).map(r=>r.lineId).includes("a"),true,"άλλος συντελεστής ρωτά ξανά");
});
