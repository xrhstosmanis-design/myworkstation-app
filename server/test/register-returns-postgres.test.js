import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import XLSX from 'xlsx';
import {buildRegisterReturnsFile,createRegisterReturnsScheduler,readReportState,reportSettingsSchema,reportWeek,saveReportSettings,sendRegisterReturnsNow} from '../src/services/register-returns-report.js';
import {readRegisterReturns,recordRegisterReturnAction,registerReturnStatements,settleRegisterReturnsSchema,reopenRegisterReturnSchema} from '../src/services/register-returns.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const settle=value=>settleRegisterReturnsSchema.parse({method:'REGISTER',documentNumber:'Α12',documentDate:'2026-12-02',...value});

test('settlement input needs a real document or an explanation',()=>{
  const base={saleIds:['a'],method:'REGISTER',documentNumber:'1',documentDate:'2026-12-02'};
  assert.equal(settleRegisterReturnsSchema.safeParse(base).success,true);
  for(const bad of [{documentNumber:' '},{documentDate:'2026-02-30'},{saleIds:[]},{saleIds:['a','a']},{saleIds:Array.from({length:301},(_,i)=>'s'+i)},{method:'OTHER'},{extra:1},{method:'ACCOUNTANT',documentNumber:''}])assert.equal(settleRegisterReturnsSchema.safeParse({...base,...bad}).success,false,JSON.stringify(bad));
  assert.equal(settleRegisterReturnsSchema.safeParse({...base,method:'ACCOUNTANT',documentNumber:'',note:'Με πιστωτικό'}).success,true);
  assert.equal(reopenRegisterReturnSchema.safeParse({saleIds:['a','b'],note:'λάθος'}).success,false);
});

test('native returns: open totals, Athens day, Z difference, settle, reopen, races and isolation',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='register_returns_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TYPE "Method" AS ENUM (\'CASH\',\'CARD\',\'IRIS\')',
      'CREATE TABLE "Sale"("id" text primary key,"companyId" text,"storeId" text,"total" numeric(14,4),"status" text,"occurredAt" timestamp,"transactionMode" text,"originalSaleId" text)',
      'CREATE TABLE "SaleLine"("id" text primary key,"saleId" text,"description" text,"quantity" numeric(14,4),"vatRate" numeric default 13,"lineTotal" numeric(14,4))','CREATE TABLE "Payment"("id" text primary key,"saleId" text,"method" "Method","amount" numeric)',
      'CREATE TABLE "PosSaleActionAudit"("id" text primary key,"companyId" text,"storeId" text,"saleId" text,"actionType" text,"reason" text,"actorName" text,"details" jsonb,"createdAt" timestamptz default now())'])await db.$executeRawUnsafe(sql);
    const add=async(id,at,total,mode,{store='s',company='c',method='CASH',original=null,terminal='POS-1',status='COMPLETED'}={})=>{
      await db.$executeRaw`INSERT INTO "Sale" VALUES(${id},${company},${store},${total},${status},${new Date(at)},${mode},${original})`;
      await db.$executeRaw`INSERT INTO "SaleLine" VALUES(${id+'l'},${id},'ΝΕΡΟ 500ML',${total<0?-2:2},13,${total})`;await db.$executeRaw`INSERT INTO "Payment" VALUES(${id+'p'},${id},${method}::"Method",${total})`;
      if(total<0)await db.$executeRaw`INSERT INTO "PosSaleActionAudit"("id","companyId","storeId","saleId","actionType","reason","actorName","details") VALUES(${id+'a'},${company},${store},${id},${mode==='SCANNED_CASH_RETURN'?mode:'RETURN_ITEMS'},'Λάθος χειριστή','Βέρα',${JSON.stringify({terminalPos:terminal})}::jsonb)`;
    };
    await add('sale','2026-12-01T21:50:00Z',5,'NORMAL');
    await add('r1','2026-12-01T22:10:00Z',-5,'INTERNAL_RETURN_PENDING_RBS',{original:'sale'}); // 00:10 on 2/12 in Athens
    await add('r2','2026-12-02T10:00:00Z',-1.2,'SCANNED_CASH_RETURN');
    await add('r3','2026-12-02T11:00:00Z',-3.3,'INTERNAL_RETURN_FTEXT',{method:'CARD',terminal:'POS-2'});
    await add('old','2026-10-11T10:00:00Z',-0.5,'INTERNAL_RETURN_PENDING_RBS');
    await add('normal-return','2026-12-02T12:00:00Z',-9,'NORMAL');await add('void','2026-12-02T12:00:00Z',-9,'INTERNAL_RETURN_PENDING_RBS',{status:'CANCELLED'});
    await add('other-store','2026-12-02T12:00:00Z',-7,'INTERNAL_RETURN_PENDING_RBS',{store:'s2'});await add('foreign','2026-12-02T12:00:00Z',-7,'INTERNAL_RETURN_PENDING_RBS',{company:'x'});
    const scope={companyId:'c',storeId:'s',actor:{id:'u',name:'Ιδιοκτήτης'}},period={companyId:'c',storeId:'s',from:'2026-12-02',to:'2026-12-02'},read=()=>readRegisterReturns(db,period);
    const facts=()=>db.$queryRaw`SELECT (SELECT json_agg(s ORDER BY "id") FROM "Sale" s)::text AS s,(SELECT json_agg(p ORDER BY "id") FROM "Payment" p)::text AS p`,before=await facts();

    let out=await read();
    assert.deepEqual(out.open,{count:4,total:10,oldest:'2026-10-11'});assert.deepEqual(out.rows.map(r=>r.id),['r3','r2','r1','old']);assert.deepEqual(out.settled,[]);
    assert.deepEqual(out.days.map(d=>[d.day,d.terminalPos,d.count,d.total,d.zDifference,d.withoutOriginal,d.methods]),[['2026-12-02','POS-1',2,6.2,6.2,1.2,{CASH:6.2,CARD:0,IRIS:0}],['2026-12-02','POS-2',1,3.3,3.3,0,{CASH:0,CARD:3.3,IRIS:0}]]);
    const first=out.rows.find(r=>r.id==='r1');assert.deepEqual([first.amount,first.items,first.reason,first.actorName,first.original.total,first.withoutOriginal],[5,'2 × ΝΕΡΟ 500ML','Λάθος χειριστή','Βέρα',5,false]);

    for(const sql of registerReturnStatements)await db.$executeRawUnsafe(sql);
    // Two simultaneous settlements of the same return: exactly one is recorded.
    const race=await Promise.allSettled([recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:['r1']})),recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:['r1']}))]);
    assert.deepEqual(race.map(r=>r.status).sort(),['fulfilled','rejected']);assert.equal(race.find(r=>r.status==='rejected').reason.status,409);
    out=await read();assert.deepEqual(out.open,{count:3,total:5,oldest:'2026-10-11'});assert.deepEqual(out.days[0].zDifference,1.2,'same-day register document corrects that Z');
    assert.deepEqual([out.settled[0].id,out.settled[0].settlement.documentNumber,out.settled[0].settlement.documentDate],['r1','Α12','2026-12-02']);

    // A batch is all or nothing, and other stores or companies stay invisible.
    for(const [ids,status] of [[['r2','r1'],409],[['r2','other-store'],404],[['foreign'],404],[['sale'],404],[['normal-return'],404]])await assert.rejects(recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:ids})),{status});
    await assert.rejects(recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:['r2'],documentDate:'2026-12-01'})),{status:400});await assert.rejects(recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:['r2'],documentDate:'2999-01-01'})),{status:400});
    assert.equal((await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "RegisterReturnSettlement"`)[0].n,1);

    // A later document or an accountant's entry closes the case but that day's Z still differs.
    assert.deepEqual(await recordRegisterReturnAction(db,scope,'SETTLED',settle({saleIds:['r2','r3','old'],method:'ACCOUNTANT',documentNumber:null,note:'Με δήλωση',documentDate:'2026-12-05'})),{ok:true,count:3,total:5});
    out=await read();assert.equal(out.open.count,0);assert.equal(out.open.oldest,null);assert.deepEqual(out.days.map(d=>[d.open,d.zDifference]),[[0,1.2],[0,3.3]]);
    await recordRegisterReturnAction(db,scope,'REOPENED',reopenRegisterReturnSchema.parse({saleIds:['r1'],note:'Λάθος αριθμός'}));
    await assert.rejects(recordRegisterReturnAction(db,scope,'REOPENED',{saleIds:['r1'],note:'ξανά'}),{status:409});
    out=await read();assert.deepEqual(out.open,{count:1,total:5,oldest:'2026-12-02'});assert.equal(out.days[0].zDifference,6.2);
    assert.equal((await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "RegisterReturnSettlement"`)[0].n,5,'history is kept');assert.deepEqual(await facts(),before,'sales and payments never change');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});

test('the accountant week starts on Monday 08:00 in Athens, in winter, summer and across the year',()=>{
  for(const [at,monday,through,due] of [['2026-12-28T05:59:00Z','2026-12-28','2026-12-27',false],['2026-12-28T06:00:00Z','2026-12-28','2026-12-27',true],['2026-07-06T05:00:00Z','2026-07-06','2026-07-05',true],['2027-01-03T21:59:00Z','2026-12-28','2026-12-27',true],['2027-01-03T22:01:00Z','2027-01-04','2027-01-03',false]])assert.deepEqual(reportWeek(new Date(at)),{monday,through,due},at);
  assert.equal(reportSettingsSchema.safeParse({email:'',weekly:true}).success,false);assert.equal(reportSettingsSchema.safeParse({email:'a@b.gr, c@d.gr',weekly:false}).success,false);assert.equal(reportSettingsSchema.parse({email:' A@B.gr ',weekly:true}).email,'a@b.gr');
});

test('native accountant file: contents, weekly send once, retry only after a refusal, empty week and store isolation',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='register_report_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Company"("id" text primary key,"name" text,"taxId" text,"active" boolean default true)','CREATE TABLE "Store"("id" text primary key,"companyId" text,"name" text,"active" boolean default true)',
      'CREATE TABLE "Sale"("id" text primary key,"companyId" text,"storeId" text,"total" numeric(14,4),"status" text,"occurredAt" timestamp,"transactionMode" text,"originalSaleId" text)',
      'CREATE TABLE "SaleLine"("id" text primary key,"saleId" text,"description" text,"quantity" numeric(14,4),"vatRate" numeric,"lineTotal" numeric(14,4))','CREATE TABLE "Payment"("id" text primary key,"saleId" text,"method" text,"amount" numeric)',
      'CREATE TABLE "FtextCashRequest"("saleId" text,"companyId" text,"storeId" text,"result" jsonb)',...registerReturnStatements])await db.$executeRawUnsafe(sql);
    await db.$executeRaw`INSERT INTO "Company" VALUES('c','Εταιρεία Δοκιμής','123456789')`;await db.$executeRaw`INSERT INTO "Store" VALUES('s','c','Δοκιμή & Σία'),('empty','c','Άδειο'),('off','c','Κλειστό'),('late','c','Νέο')`;
    const add=async(id,store,at,lines,original=null)=>{const total=lines.reduce((sum,line)=>sum+line[1],0);await db.$executeRaw`INSERT INTO "Sale" VALUES(${id},'c',${store},${-total},'COMPLETED',${new Date(at)},${original?'INTERNAL_RETURN_FTEXT':'SCANNED_CASH_RETURN'},${original})`;await db.$executeRaw`INSERT INTO "Payment" VALUES(${id+'p'},${id},'CASH',${-total})`;for(const [i,[name,amount,vat]] of lines.entries())await db.$executeRaw`INSERT INTO "SaleLine" VALUES(${id+i},${id},${name},-1,${vat},${-amount})`};
    await db.$executeRaw`INSERT INTO "Sale" VALUES('o','c','s',9,'COMPLETED','2026-12-20 09:00','NORMAL',NULL)`;await db.$executeRaw`INSERT INTO "FtextCashRequest" VALUES('o','c','s','{"dayId":"526","dayCounter":"41"}')`;
    await add('a','s','2026-12-20T10:00:00Z',[['=1+1 ΝΕΡΟ',1.13,13],['ΤΣΙΓΑΡΑ',5,0]],'o');await add('b','s','2026-12-27T21:59:00Z',[['ΧΑΡΤΙ',1.24,24]]);await add('monday','s','2026-12-27T22:01:00Z',[['ΚΑΦΕΣ',2,13]]);await add('l','late','2026-12-20T10:00:00Z',[['ΚΑΦΕΣ',2,13]]);
    const scope={companyId:'c',storeId:'s',actor:{id:'u',name:'Ιδιοκτήτης'}},file=await buildRegisterReturnsFile(db,{...scope,through:'2026-12-27'});
    assert.deepEqual([file.ids,file.count,file.fresh,file.total,file.filename],[['a','b'],2,2,7.37,'Epistrofes_Δοκιμή_Σία_2026-12-27.xlsx']);
    const book=XLSX.read(file.data),rows=XLSX.utils.sheet_to_json(book.Sheets['Επιστροφές'],{header:1}),vat=XLSX.utils.sheet_to_json(book.Sheets['Σύνολα ΦΠΑ'],{header:1});
    assert.equal(rows[1][0],'Εταιρεία Δοκιμής · ΑΦΜ 123456789');assert.deepEqual(rows[5].slice(0,12),[1,'20/12/2026','12:00','','=1+1 ΝΕΡΟ',1,13,1.13,'Μετρητά','20/12/2026 11:00',9,'Ζ 526 · Νο 41']);assert.equal(book.Sheets['Επιστροφές'].E6.f,undefined,'text never becomes a formula');assert.equal(rows[7][9],'Δεν δηλώθηκε');assert.equal(rows.at(-1)[7],7.37);
    assert.deepEqual(vat.slice(5),[[0,5,5,0],[13,1.13,1,.13],[24,1.24,1,.24],['ΣΥΝΟΛΟ',7.37]]);

    for(const [storeId,email,weekly] of [['s','l@example.gr',true],['empty','l@example.gr',true],['off','l@example.gr',false],['late','l@example.gr',true]])await saveReportSettings(db,{...scope,storeId},{email,weekly});
    await db.$executeRaw`UPDATE "RegisterReturnReportSettings" SET "weeklySince"='2026-12-26T10:00:00Z' WHERE "weekly"`;await db.$executeRaw`UPDATE "RegisterReturnReportSettings" SET "weeklySince"='2026-12-28T09:00:00Z' WHERE "storeId"='late'`;
    await saveReportSettings(db,scope,{email:'l@example.gr',weekly:true});assert.equal((await db.$queryRaw`SELECT "weeklySince" FROM "RegisterReturnReportSettings" WHERE "storeId"='s'`)[0].weeklySince.toISOString(),'2026-12-26T10:00:00.000Z','saving again does not skip a week');
    let at=new Date('2026-12-28T05:00:00Z'),mode='refuse',enabled=true;const mails=[],work={stopping:false,onStop(){},track:p=>p};
    const send=async mail=>{mails.push(mail);if(mode==='refuse')throw Object.assign(Error('x'),{cause:{responseCode:550}});if(mode==='unclear')throw Object.assign(Error('x'),{cause:{code:'ETIMEDOUT'}});return {accepted:[mail.to]}};
    const make=()=>createRegisterReturnsScheduler({db,work,send,moduleEnabled:async()=>enabled,now:()=>at}),sweep=()=>make().sweep();
    await sweep();assert.equal(mails.length,0,'before 08:00');at=new Date('2026-12-28T06:05:00Z');enabled=false;await sweep();assert.equal(mails.length,0,'module off');enabled=true;
    await sweep();assert.deepEqual(mails.map(m=>m.storeId),['s']);assert.equal((await readReportState(db,scope)).sent[0].status,'FAILED');
    mode='ok';await Promise.all([sweep(),sweep()]);assert.equal(mails.length,2,'two servers send one email');assert.match(mails[1].text,/Επιστροφές: 2\n[\s\S]*7,37/);assert.equal(mails[1].attachments[0].filename,file.filename);
    await sweep();at=new Date('2026-12-31T10:00:00Z');await sweep();assert.equal(mails.length,2);
    const state=await readReportState(db,scope);assert.deepEqual([state.sent.length,state.sent[0].status,state.sent[0].saleIds,state.sent[0].total],[1,'SENT',['a','b'],7.37]);assert.deepEqual((await readReportState(db,{companyId:'x',storeId:'s'})),{email:'',weekly:false,sent:[]});
    const view=await readRegisterReturns(db,{companyId:'c',storeId:'s',from:'2026-12-28',to:'2026-12-28'});assert.equal(view.open.count,3,'sending never settles');assert.deepEqual(view.rows.map(row=>[row.id,Boolean(row.reportedAt)]),[['monday',false],['b',true],['a',true]]);
    mode='unclear';await assert.rejects(sendRegisterReturnsNow(db,scope,{requestId:randomUUID()},{send,now:at}),/Ρώτησε τον λογιστή/);
    at=new Date('2027-01-04T06:05:00Z');mode='unclear';await sweep();const count=mails.length;mode='ok';await sweep();assert.equal(mails.length,count,'an unclear delivery is never repeated by itself');
    await assert.rejects(sendRegisterReturnsNow(db,{...scope,storeId:'empty'},{requestId:randomUUID()},{send,now:at}),/Δεν υπάρχουν ανοιχτές/);await assert.rejects(sendRegisterReturnsNow(db,{...scope,storeId:'missing'},{requestId:randomUUID()},{send,now:at}),{status:422});
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
