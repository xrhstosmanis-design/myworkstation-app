import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readCashChatEvidence,scheduledCashPaperWindow} from '../src/services/cash-chat-evidence.js';
import {readStoredCashPaperEvidence} from '../src/services/cash-reconciliation-source.js';
import {createCashPaperRepository} from '../src/services/cash-paper-repository.js';
import {paperKey,intentId,completionId,CASH_PAPER_ENTITY} from '../src/services/cash-paper-contract.js';
import {boundAutomaticPaperDiscovery,automaticPaperByteLimit,projectAutomaticPaperEvidence} from '../src/services/cash-paper-automatic.js';
import {readStoredCashPaperPreview} from '../src/services/cash-paper-stored-preview.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('native stored preview: same-snapshot original validation, aggregate admission, incomplete projection and tenant/generation invariance',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='cash_stored_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 const scope={companyId:'c',storeId:'s',generation:'0'},bytes=Buffer.from('%PDF-1.4\nsynthetic-original\n%%EOF'),checksum=createHash('sha256').update(bytes).digest('hex');
 const raw={dateText:'01/11/2026',documentDate:'2026-11-01',operatorText:'TEST',shiftText:null,notes:[],lines:[{kind:'EXPENSE',label:'synthetic expense',amountText:'10,00',quantityText:null,timeText:'11:30',uncertain:false}]};
 const original={session:{id:'shift',companyId:'c',storeId:'s',status:'CLOSED',openedByName:'TEST',openedAt:'2026-11-01T09:00:00Z',closedAt:'2026-11-01T10:00:00Z'},sourceHash:'a'.repeat(64),transactions:[{id:'expense',type:'OTHER_EXPENSE',cashEffect:true,amountCents:1000,occurredAt:'2026-11-01T09:30:00Z'}]};
 const sessions=new Map([['shift',original]]),originalBefore=JSON.stringify(original);
 async function snapshot(){return {messages:await db.$queryRaw`SELECT row_to_json(message) AS "message" FROM "StoreChatMessage" message ORDER BY "id"`,readings:await db.$queryRaw`SELECT * FROM "WorkforceAuditLog" ORDER BY "id"`,ledger:await db.$queryRaw`SELECT * FROM "StoreTransaction" ORDER BY "id"`,reviews:await db.$queryRaw`SELECT * FROM "CashControlReview" ORDER BY "id"`};}
 async function read(selectedScope=scope){
  const before=await snapshot(),validated=[];
  const result=await db.$transaction(async tx=>{
   const discovery=await readCashChatEvidence(tx,selectedScope),admitted=boundAutomaticPaperDiscovery(discovery),repository=createCashPaperRepository(tx);
   const readonly={get:repository.get,source:async(...args)=>{validated.push(args[1]);return repository.source(...args);}};
   const preview=await readStoredCashPaperPreview({repository:readonly,scope:selectedScope,discovery,admitted,byteLimit:automaticPaperByteLimit});
   const evidence=projectAutomaticPaperEvidence({scope:selectedScope,sessions,...preview,selectedIds:['shift'],period:{from:'2026-11-01',to:'2026-11-01'},storeName:'synthetic'});
   return {preview,evidence,admitted};
  },{isolationLevel:'RepeatableRead',maxWait:5000,timeout:15000});
  assert.deepEqual(await snapshot(),before);assert.equal(JSON.stringify(original),originalBefore);
  assert.equal(result.evidence.financialAdjustmentCents,0);assert.equal(result.evidence.humanApproval,false);
  return {...result,validated};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "StoreChatMessage"("id" text primary key,"companyId" text,"storeId" text,"category" text,"createdAt" timestamp,"attachmentName" text,"attachmentMimeType" text,"attachmentSize" integer,"attachmentChecksum" text,"attachmentData" text)');
  await db.$executeRawUnsafe('CREATE TABLE "WorkforceAuditLog"("id" text primary key,"companyId" text,"storeId" text,"entityType" text,"entityId" text,"action" text,"afterJson" jsonb,"createdAt" timestamp)');
  await db.$executeRawUnsafe('CREATE TABLE "StoreTransaction"("id" text primary key,"companyId" text,"storeId" text,"amount" numeric)');
  await db.$executeRawUnsafe('CREATE TABLE "CashControlReview"("id" text primary key,"companyId" text,"storeId" text,"amount" numeric)');
  await db.$executeRaw`INSERT INTO "StoreTransaction" VALUES ('own','c','s',10),('control','other','control',20)`;
  await db.$executeRaw`INSERT INTO "CashControlReview" VALUES ('own','c','s',0),('control','other','control',3)`;
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES ('good','c','s','CASH','2026-11-01 12:00','good.pdf','application/pdf',${bytes.length},${checksum},${bytes.toString('base64')})`;
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES ('foreign','other','control','CASH','2026-11-01 13:00','foreign.pdf','application/pdf',${bytes.length},${checksum},${bytes.toString('base64')})`;
  const key=paperKey(scope,checksum),intent={version:1,generation:'0',checksum,status:'PENDING'},completion={version:1,generation:'0',checksum,status:'EXTRACTED_UNVERIFIED',raw};
  for(const [id,action,detail] of [[intentId(key),'CASH_PAPER_REQUESTED',intent],[completionId(key),'CASH_PAPER_COMPLETED',completion]])await db.$executeRaw`INSERT INTO "WorkforceAuditLog" VALUES (${id},'c','s',${CASH_PAPER_ENTITY},${key},${action},${JSON.stringify(detail)}::jsonb,'2026-11-01 12:01')`;
  const normal=await read();assert.equal(normal.evidence.coverage.readCount,1);assert.equal(normal.evidence.items[0].status,'MATCHED');assert.equal(normal.evidence.coverage.complete,true);assert.deepEqual(normal.validated,['good']);
  // Unrelated, unread metadata must not suppress the good original. It is not
  // fetched as an original and cannot satisfy paid admission or coverage.
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES ('oversized','c','s','CASH','2026-11-01 14:00','unrelated.pdf','application/pdf',${automaticPaperByteLimit+1},${'b'.repeat(64)},'JVBERi0=')`;
  const over=await read();assert.equal(over.admitted.reason,'ATTACHMENT_BYTE_LIMIT');assert.deepEqual(over.admitted.sources,[]);
  assert.equal(over.evidence.coverage.readCount,1);assert.equal(over.evidence.coverage.complete,false);assert.equal(over.evidence.status,'INCOMPLETE');assert.equal(over.preview.discovery.status,'LIMITED');assert.deepEqual(over.validated,['good']);
  assert.equal(over.evidence.items.find(i=>i.checksum===checksum).status,'MATCHED');
  await db.$executeRaw`UPDATE "StoreChatMessage" SET "attachmentSize"=NULL WHERE "id"='oversized'`;
  const unknown=await read();assert.equal(unknown.admitted.reason,'ATTACHMENT_SIZE_UNAVAILABLE');assert.equal(unknown.evidence.coverage.readCount,1);assert.equal(unknown.evidence.coverage.complete,false);assert.deepEqual(unknown.validated,['good']);
  const nextGeneration=await read({...scope,generation:'1'});assert.equal(nextGeneration.evidence.coverage.readCount,0);assert.deepEqual(nextGeneration.validated,[]);
  const foreign=await read({...scope,companyId:'other',storeId:'control'});assert.equal(foreign.evidence.coverage.readCount,0);assert.equal(foreign.preview.papers[0].reading.status,'NOT_READ');assert.doesNotMatch(JSON.stringify(foreign.preview),/good\.pdf|synthetic expense/);
  await assert.rejects(createCashPaperRepository(db).source({...scope,storeId:'control'},'good',checksum),e=>e.code==='CASH_PAPER_NOT_FOUND');
  await db.$executeRaw`UPDATE "StoreChatMessage" SET "attachmentData"=${Buffer.from('%PDF-1.4\ntampered\n%%EOF').toString('base64')} WHERE "id"='good'`;
  const tampered=await read();assert.equal(tampered.evidence.coverage.readCount,0);assert.equal(tampered.preview.papers.find(p=>p.checksum===checksum).reading.status,'REQUIRES_REVIEW');assert.equal(tampered.evidence.coverage.complete,false);assert.doesNotMatch(JSON.stringify(tampered.preview.papers),/synthetic expense/);

  const period={from:'2026-11-01',to:'2026-11-01'};
  const window=scheduledCashPaperWindow({from:'2026-11-01T05:00:00Z',to:'2026-11-02T05:00:00Z',now:'2026-11-02T06:00:00Z'});
  const readReportEvidence=()=>db.$transaction(async tx=>{
   await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
   // Fixture timestamp literals represent the UTC values in the Chat table.
   await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
   const result=await readStoredCashPaperEvidence(tx,scope,{sessions,selectedIds:['shift'],period,store:{name:'synthetic'}},{checkChatSchema:true,window});
   assert.equal((await tx.$queryRaw`SELECT 1 AS n`)[0].n,1);
   return result;
  },{isolationLevel:'RepeatableRead'});
  await db.$executeRaw`DELETE FROM "StoreChatMessage" WHERE "id"='oversized'`;
  await db.$executeRaw`UPDATE "StoreChatMessage" SET "attachmentData"=${bytes.toString('base64')} WHERE "id"='good'`;
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES ('old','c','s','CASH','2026-10-31 21:00','old.pdf','application/pdf',7,${'c'.repeat(64)},'unused')`;
  const legacyBefore=await snapshot();
  const legacy=await readReportEvidence();
  assert.equal(legacy.coverage.complete,true);
  assert.deepEqual(legacy.items.map(item=>[item.filename,item.status]),[['good.pdf','MATCHED']]);
  assert.deepEqual(await snapshot(),legacyBefore);

  await db.$executeRawUnsafe('ALTER TABLE "StoreChatMessage" ADD COLUMN "cashDay" date');
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES
   ('late','c','s','CASH','2026-11-02 05:45','late-copy.pdf','application/pdf',${bytes.length},${checksum},${bytes.toString('base64')},'2026-11-01'),
   ('other-day','c','s','CASH','2026-11-02 05:50','other-day.pdf','application/pdf',7,${'d'.repeat(64)},'unused','2026-11-02'),
   ('future','c','s','CASH','2026-11-02 06:05','future.pdf','application/pdf',7,${'e'.repeat(64)},'unused','2026-11-01')`;
  const before=await snapshot();
  const dated=await readReportEvidence();
  assert.equal(dated.coverage.sourceCount,1);
  assert.equal(dated.coverage.complete,true);
  assert.deepEqual(dated.items.map(item=>[item.filename,item.transactionId,item.status]),[['late-copy.pdf','expense','MATCHED']]);
  assert.deepEqual(await snapshot(),before);

  const notebookBytes=Buffer.from('%PDF-1.4\nsynthetic-notebook\n%%EOF');
  const notebookChecksum=createHash('sha256').update(notebookBytes).digest('hex');
  const notebookKey=paperKey(scope,notebookChecksum);
  const notebookLine=(kind,label,amountText)=>({kind,label,amountText,quantityText:null,timeText:null,uncertain:false});
  const notebookRaw={...raw,dateText:null,documentDate:null,operatorText:null,lines:[
   notebookLine('OTHER','Χειριστής: Άννα',null),notebookLine('OPENING_CASH','Αρχικό','100,00'),
   notebookLine('OPENING_CASH','Αρχικό','200,00'),notebookLine('OPENING_CASH','Αρχικό','300,00')
  ]};
  await db.$executeRaw`INSERT INTO "StoreChatMessage" VALUES
   ('notebook','c','s','CASH','2026-11-02 05:50','notebook.pdf','application/pdf',${notebookBytes.length},
     ${notebookChecksum},${notebookBytes.toString('base64')},'2026-11-01')`;
  const notebookIntent={...intent,checksum:notebookChecksum};
  const notebookCompletion={...completion,checksum:notebookChecksum,raw:notebookRaw};
  for(const [id,action,detail] of [[intentId(notebookKey),'CASH_PAPER_REQUESTED',notebookIntent],[completionId(notebookKey),'CASH_PAPER_COMPLETED',notebookCompletion]]){
   await db.$executeRaw`INSERT INTO "WorkforceAuditLog" VALUES
    (${id},'c','s',${CASH_PAPER_ENTITY},${notebookKey},${action},${JSON.stringify(detail)}::jsonb,'2026-11-02 05:51')`;
  }
  const notebookBefore=await snapshot();
  const withNotebook=await readReportEvidence();
  assert.deepEqual(withNotebook.notebookSections.map(section=>[section.printedOperator,section.sessionId,section.values[0].amountCents]),
   [['Άννα',null,10000],[null,null,20000],[null,null,30000]]);
  assert.ok(withNotebook.notebookSections.every(section=>!section.hasFullPrintedDate&&!section.hasReadableTime));
  assert.equal(withNotebook.coverage.complete,false);
  assert.deepEqual(await snapshot(),notebookBefore);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();}
});
