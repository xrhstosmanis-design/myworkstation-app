import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {createMyDataSyncAlertScheduler} from '../src/services/mydata-sync-alert.js';
import {myDataSyncState,recordSyncHealth} from '../src/routes/commerce-mydata-inbox.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const H=3600000,noon=Date.parse('2026-12-28T10:00:00Z'),iso=ms=>new Date(ms).toISOString();

test('receiving state: one failure is a retry, two hours without success is an interruption',()=>{
  const state=value=>myDataSyncState({watched:true,...value},noon);
  assert.equal(state({}),'UNKNOWN');assert.equal(state({lastSyncAt:iso(noon-H)}),'OK');
  assert.equal(state({lastSyncAt:iso(noon-H),lastSyncError:'x',failingSince:iso(noon-1000)}),'RETRYING');
  assert.equal(state({lastSyncAt:iso(noon-2*H-1)}),'INTERRUPTED');
  assert.equal(state({lastSyncError:'x',failingSince:iso(noon-H)}),'RETRYING');assert.equal(state({lastSyncError:'x',failingSince:iso(noon-3*H)}),'INTERRUPTED');
  assert.equal(myDataSyncState({watched:false,lastSyncAt:iso(0)},noon),'NOT_WATCHED');
});

test('native myDATA health and alerts: kept state, one email per interruption, recovery, general outage, isolation',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='mydata_health_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Company"("id" text primary key,"active" boolean default true)','CREATE TABLE "Store"("id" text primary key,"companyId" text,"name" text,"active" boolean default true)',
      'CREATE TABLE "StoreIntegrationCredential"("companyId" text,"storeId" text,"kind" text,"environment" text,"enabled" boolean,"credentialsEnc" text,"metadataJson" jsonb not null default \'{}\',"updatedAt" timestamptz default \'2026-01-01\')',
      'CREATE TABLE "User"("id" text primary key,"companyId" text,"email" text,"role" text,"mustChangePassword" boolean default false)',
      'CREATE TABLE "BackofficeStaffAccount"("userId" text,"companyId" text,"active" boolean)','CREATE TABLE "BackofficeStaffGrant"("userId" text,"companyId" text,"storeId" text,"active" boolean,"profile" text)',
      'CREATE TABLE "AutomaticReportRecipient"("companyId" text,"storeId" text,"email" text,"verifiedAt" timestamptz,"revokedAt" timestamptz)',
      `INSERT INTO "Company" VALUES('c',true),('x',true)`,`INSERT INTO "Store" VALUES('a','c','Α'),('b','c','Β'),('d','c','Δ'),('lab','c','Lab'),('off','c','Κλειστό'),('x1','x','Ξένο')`,
      `INSERT INTO "StoreIntegrationCredential"("companyId","storeId","kind","environment","enabled","credentialsEnc","metadataJson") VALUES('c','a','MYDATA','PRODUCTION',true,'k','{"myDataRecipientBranch":3}'),('c','b','MYDATA','PRODUCTION',true,'k','{}'),('c','d','MYDATA','PRODUCTION',true,'k','{}'),('c','lab','MYDATA','SANDBOX',true,'k','{}'),('c','off','MYDATA','PRODUCTION',false,'k','{}'),('x','x1','MYDATA','PRODUCTION',true,'k','{}'),('c','a','EFOOD','PRODUCTION',true,'k','{}')`,
      `INSERT INTO "User" VALUES('o','c','owner@c.gr','OWNER'),('z','x','owner@x.gr','OWNER')`])await db.$executeRawUnsafe(sql);
    const meta=async(store,kind='MYDATA')=>(await db.$queryRaw`SELECT "metadataJson" AS m FROM "StoreIntegrationCredential" WHERE "storeId"=${store} AND "kind"=${kind}`)[0].m;
    const setLast=(store,at)=>db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"="metadataJson"||jsonb_build_object('myDataSyncHealth',jsonb_build_object('lastSyncAt',${iso(at)}::text)) WHERE "storeId"=${store} AND "kind"='MYDATA'`;

    const scope={companyId:'c',storeId:'a'};
    await recordSyncHealth(db,scope,Object.assign(new Error('myDATA 403: κλειδί'),{code:'MYDATA_HTTP_ERROR'}));
    const failed=(await meta('a')).myDataSyncHealth;assert.deepEqual([failed.failures,failed.lastError,failed.lastSyncAt,failed.failingSince],[1,'myDATA 403: κλειδί',undefined,failed.lastTriedAt]);
    await recordSyncHealth(db,scope,new Error('password=SECRET at 10.0.0.1'));
    const again=(await meta('a')).myDataSyncHealth;assert.deepEqual([again.failures,again.failingSince],[2,failed.failingSince]);assert.doesNotMatch(JSON.stringify(again),/SECRET/);
    await recordSyncHealth(db,scope);
    const ok=await meta('a');assert.deepEqual([ok.myDataSyncHealth.failures,ok.myDataSyncHealth.lastError,ok.myDataSyncHealth.failingSince,ok.myDataRecipientBranch],[0,undefined,undefined,3]);
    assert.deepEqual([await meta('a','EFOOD'),await meta('b')],[{},{}],'another connection or store never changes');
    assert.equal((await db.$queryRaw`SELECT count(*)::int AS n FROM "StoreIntegrationCredential" WHERE "updatedAt"<>'2026-01-01' OR "credentialsEnc"<>'k'`)[0].n,0);
    await recordSyncHealth({$executeRaw:async()=>{throw new Error('down')}},scope); // never breaks a receiving run

    let at=noon,sent=[],licence=true;const make=()=>createMyDataSyncAlertScheduler({db,work:{stopping:false,onStop(){},track:p=>p},licensed:async()=>licence,now:()=>new Date(at),send:async m=>{sent.push(m)}});
    const one=make(),two=make(),flush=()=>{const out=sent.map(m=>`${m.to} ${m.subject}`);sent=[];return out};
    await setLast('a',at-H);await setLast('b',at-H);await setLast('x1',at-H);
    await one.sweep();assert.deepEqual(flush(),[]);assert.equal((await meta('d')).myDataSyncAlert.watchingSince,iso(at),'the first look only starts the clock');
    assert.deepEqual([await meta('lab'),await meta('off')],[{},{}]);
    await setLast('d',at);at+=6*H;await setLast('b',at);await setLast('x1',at);await setLast('d',at);
    await Promise.all([one.sweep(),two.sweep()]);
    assert.deepEqual([sent.length,sent[0].to,sent[0].storeId],[1,'owner@c.gr','a']);assert.match(sent[0].text,/Τελευταία επιτυχής λήψη: 28\/12\/2026/);assert.match(sent[0].text,/Δεν χάνονται/);flush();
    at+=H;await setLast('b',at);await setLast('x1',at);await setLast('d',at);await make().sweep();assert.deepEqual(flush(),[],'a restart does not repeat it');
    await setLast('a',at+1000);at+=2000;await Promise.all([one.sweep(),two.sweep()]);assert.deepEqual(flush(),['owner@c.gr myDATA: η λήψη τιμολογίων αποκαταστάθηκε · Α']);assert.equal((await meta('a')).myDataSyncAlert,undefined);

    // Night is silent; a general outage waits 12 hours instead of 6.
    at=Date.parse('2026-12-29T07:00:00Z');for(const s of ['a','b','d','x1'])await setLast(s,at-8*H);
    await one.sweep();assert.deepEqual(flush(),[]);at+=4*H;licence=false;await one.sweep();assert.deepEqual(flush(),[]);licence=true;
    const day=at;at=Date.parse('2026-12-29T21:00:00Z');await one.sweep();assert.deepEqual(flush(),[]);at=day;
    await one.sweep();assert.deepEqual(flush().map(x=>x.split(' ')[0]).sort(),['owner@c.gr','owner@c.gr','owner@c.gr','owner@x.gr']);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
