import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {readRegisterReturns,recordRegisterReturnAction,registerReturnStatements,settleRegisterReturnsSchema,reopenRegisterReturnSchema} from '../src/services/register-returns.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const settle=value=>settleRegisterReturnsSchema.parse({method:'REGISTER',documentNumber:'Α12',documentDate:'2026-12-02',...value});

test('settlement input needs a real document or an explanation',()=>{
  const base={saleIds:['a'],method:'REGISTER',documentNumber:'1',documentDate:'2026-12-02'};
  assert.equal(settleRegisterReturnsSchema.safeParse(base).success,true);
  for(const bad of [{documentNumber:' '},{documentDate:'2026-02-30'},{saleIds:[]},{saleIds:['a','a']},{saleIds:Array.from({length:101},(_,i)=>'s'+i)},{method:'OTHER'},{extra:1},{method:'ACCOUNTANT',documentNumber:''}])assert.equal(settleRegisterReturnsSchema.safeParse({...base,...bad}).success,false,JSON.stringify(bad));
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
      'CREATE TABLE "SaleLine"("id" text primary key,"saleId" text,"description" text,"quantity" numeric(14,4))','CREATE TABLE "Payment"("id" text primary key,"saleId" text,"method" "Method","amount" numeric)',
      'CREATE TABLE "PosSaleActionAudit"("id" text primary key,"companyId" text,"storeId" text,"saleId" text,"actionType" text,"reason" text,"actorName" text,"details" jsonb,"createdAt" timestamptz default now())'])await db.$executeRawUnsafe(sql);
    const add=async(id,at,total,mode,{store='s',company='c',method='CASH',original=null,terminal='POS-1',status='COMPLETED'}={})=>{
      await db.$executeRaw`INSERT INTO "Sale" VALUES(${id},${company},${store},${total},${status},${new Date(at)},${mode},${original})`;
      await db.$executeRaw`INSERT INTO "SaleLine" VALUES(${id+'l'},${id},'ΝΕΡΟ 500ML',${total<0?-2:2})`;await db.$executeRaw`INSERT INTO "Payment" VALUES(${id+'p'},${id},${method}::"Method",${total})`;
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
