import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {businessPictureCalendarRange} from '../src/business-picture-dates.js';
import {finishBusinessPictureRow} from '../src/business-picture-totals.js';
import {applyBusinessPictureCostEstimates,collectBusinessPictureMissingCosts} from '../src/business-picture-cost-estimates.js';

test('expense documents leave purchases and count once as expenses, before and after payment',{skip:!process.env.DATABASE_URL,timeout:45000},async()=>{
 const url=new URL(process.env.DATABASE_URL);
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));assert.match(url.pathname,/_test$/);assert.equal(process.env.NODE_ENV,'test');
 const {PrismaClient}=await import('@prisma/client'),db=new PrismaClient();
 try{await db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('CREATE TEMP TABLE "Store" ("id" TEXT PRIMARY KEY,"companyId" TEXT) ON COMMIT DROP');
  await tx.$executeRawUnsafe('CREATE TEMP TABLE "PurchaseDocument" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"documentType" TEXT NOT NULL DEFAULT \'INVOICE\',"documentNumber" TEXT,"sourceType" TEXT,"status" TEXT,"documentDate" TIMESTAMP(3),"totalNet" NUMERIC(14,4),"totalVat" NUMERIC(14,4),"totalGross" NUMERIC(14,4)) ON COMMIT DROP');
  await tx.$executeRawUnsafe('CREATE TEMP TABLE "StoreTransaction" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"type" TEXT,"amount" NUMERIC,"occurredAt" TIMESTAMPTZ,"attachmentMimeType" TEXT,"attachmentFilename" TEXT,"reversedAt" TIMESTAMPTZ,"description" TEXT,"actorName" TEXT,"supplierName" TEXT,"subtractFromShift" BOOLEAN) ON COMMIT DROP');
  const doc=async(id,date,net,vat,gross,{source='MANUAL_EXPENSE',status='APPROVED',company='a',store='a1'}={})=>tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","documentNumber","sourceType","status","documentDate","totalNet","totalVat","totalGross") VALUES (${id},${company},${store},${'N-'+id},${source},${status},${new Date(date+'T00:00:00Z')},${net},${vat},${gross})`;
  const pay=async(id,document,amount,date,{reversed=false,company='a',store='a1'}={})=>tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","type","amount","occurredAt","attachmentMimeType","attachmentFilename","reversedAt") VALUES (${id},${company},${store},'OTHER_EXPENSE',${amount},${new Date(date+'T12:00:00Z')},'application/vnd.myworkstation.purchase-document',${document},${reversed?new Date(date+'T13:00:00Z'):null})`;
  const source=await readFile(new URL('../src/routes/owner-payments.js',import.meta.url),'utf8'),handlers=new Map();
  const router=Object.fromEntries(['get','post','patch','put','delete','use'].map(method=>[method,(path,...args)=>{if(method==='get')handlers.set(path,args.at(-1));}]));
  const prisma={store:{findFirst:async({where})=>where.companyId==='a'&&where.id==='a1'?{id:'a1'}:null,findMany:async()=>[{id:'a1',name:'Isolated test'}]},
   $queryRaw:(parts,...values)=>/WITH "expenseLinks"|WITH "openExpenseDocuments"|AS "purchaseGross"/.test(parts.join(''))?tx.$queryRaw(parts,...values):Promise.resolve([])};
  new Function('Router','z','prisma','businessPictureCalendarRange','finishBusinessPictureRow','applyBusinessPictureCostEstimates','collectBusinessPictureMissingCosts',source.replace(/^import .*;\s*$/gm,'').replace(/export default router;?/,'').replace(/^export /gm,''))(()=>router,z,prisma,businessPictureCalendarRange,finishBusinessPictureRow,applyBusinessPictureCostEstimates,collectBusinessPictureMissingCosts);
  const report=async(from,to=from)=>{let result;await handlers.get('/business-picture')({user:{companyId:'a',role:'OWNER'},query:{storeId:'a1',calendarFrom:from,calendarTo:to}},{set(){},json(r){result=r;}},e=>{throw e;});return result;};
  const near=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<1e-6,`${label||''} ${actual} != ${expected}`);
  // The category panel must always add up to the expense column.
  const check=(r,{gross,vat,purchases=0,documents=0},label)=>{near(r.totals.expenseGross,gross,label);near(r.totals.expenseVat,vat,label);near(r.totals.expenses,gross-vat,label);near(r.totals.netProfit,-(gross-vat),label);near(r.totals.purchaseGross,purchases,label);assert.equal(r.totals.documents,documents,label);near(r.expenseEntries.reduce((sum,row)=>sum+Number(row.amount),0),gross,label);};

  await doc('phone','2033-05-16',60.63,14.55,75.18);
  await doc('goods','2033-05-16',100,24,124,{source:'INVOICE_ORDER'});await doc('legacy','2033-05-16',10,2.4,12.4,{source:null});
  let r=await report('2033-05-16');check(r,{gross:75.18,vat:14.55,purchases:136.4,documents:2},'unpaid');
  assert.equal(r.totals.expensePayments,0);assert.equal(r.totals.missingExpenseVatPayments,0);assert.equal(r.totals.paymentTotal,0);
  assert.equal(r.expenseEntries.length,1);assert.deepEqual([r.expenseEntries[0].category,r.expenseEntries[0].description,r.expenseEntries[0].storeName],['Ανεξόφλητα παραστατικά εξόδων','Παραστατικό εξόδου N-phone','Isolated test']);
  assert.equal(new Date(r.expenseEntries[0].occurredAt).toISOString(),'2033-05-16T00:00:00.000Z');

  // A reversed payment changes nothing; a partial one moves only its own share.
  await pay('phone-reversed','phone',75.18,'2033-05-20',{reversed:true});check(await report('2033-05-01','2033-05-31'),{gross:75.18,vat:14.55,purchases:136.4,documents:2},'reversed');
  await pay('phone-a','phone',30,'2033-05-20');check(await report('2033-05-01','2033-05-31'),{gross:75.18,vat:14.55,purchases:136.4,documents:2},'partial');
  near((await report('2033-05-16')).totals.expenseGross,45.18);near((await report('2033-05-20')).totals.expenseGross,30);
  await pay('phone-b','phone',45.18,'2033-06-02');
  r=await report('2033-05-16');check(r,{gross:0,vat:0,purchases:136.4,documents:2},'paid document day');
  check(await report('2033-05-01','2033-06-30'),{gross:75.18,vat:14.55,purchases:136.4,documents:2},'paid across months');

  // Overpayment keeps the existing payment rule and never produces a negative remainder.
  await doc('over','2033-07-01',100,24,124);await pay('over-a','over',130,'2033-07-02');check(await report('2033-07-01','2033-07-31'),{gross:130,vat:0},'overpaid');
  // A payment of another store or company with the same reference is not ours.
  await doc('scope','2033-08-01',100,24,124);await pay('scope-b','scope',124,'2033-08-01',{company:'b',store:'b1'});await pay('scope-s','scope',124,'2033-08-01',{store:'a2'});check(await report('2033-08-01'),{gross:124,vat:24},'scope');
  for(const [id,options] of [['draft',{status:'DRAFT'}],['foreign',{company:'b'}],['sibling',{store:'a2'}]])await doc(id,'2033-09-01',100,24,124,options);
  check(await report('2033-09-01'),{gross:0,vat:0},'excluded');
  const digest=async()=>tx.$queryRawUnsafe('SELECT (SELECT md5(string_agg(row_to_json(t)::text,\',\' ORDER BY "id")) FROM "StoreTransaction" t) AS t,(SELECT md5(string_agg(row_to_json(d)::text,\',\' ORDER BY "id")) FROM "PurchaseDocument" d) AS d');
  const before=await digest();await report('2033-05-01','2033-09-30');assert.deepEqual(await digest(),before);
 },{timeout:40000});}finally{await db.$disconnect();}
});
