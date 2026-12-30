import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createMisuseAlert} from '../src/integrations/claude-workstation/usage-alerts.js';
import {recordPlatformAiEvent} from '../src/services/ai-provider-account-alert.js';
import {ensureClaudeControlsSchema, createStoreControls, createUsageLog, claudeUsageReport, readStorePermissions, writeStorePermissions, PERMISSION_KEYS, TERMS_VERSION} from '../src/integrations/claude-workstation/store-controls.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('switches survive for stores already on Claude, new stores start with reports only, usage report counts per user',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const schema='claudeuse_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe('CREATE TABLE "Store" ("id" text PRIMARY KEY,"name" text)');
    await db.$executeRawUnsafe('CREATE TABLE "StorePaidModule" ("storeId" text,"companyId" text,"moduleKey" text,"active" boolean)');
    await db.$executeRawUnsafe(`INSERT INTO "Store" VALUES('old','Παλιό'),('new','Νέο')`);
    await db.$executeRawUnsafe(`INSERT INTO "StorePaidModule" VALUES('old','c','CLAUDE_CONNECTOR',true),('new','c','CLAUDE_CONNECTOR',false),('new','c','INVENTORY',true)`);
    await ensureClaudeControlsSchema(db);
    assert.deepEqual((await readStorePermissions(db,'old')).permissions,[...PERMISSION_KEYS]);
    const fresh=await readStorePermissions(db,'new');assert.deepEqual(fresh.permissions,['REPORTS']);assert.equal(fresh.configured,false);
    await writeStorePermissions(db,{storeId:'new',companyId:'c',permissions:['INVOICES','REPORTS','ROOT'],actorId:'sa'});
    await writeStorePermissions(db,{storeId:'new',companyId:'c',permissions:['INVOICES'],actorId:'sa'});
    assert.deepEqual([...(await createStoreControls({db}).permissions(['new','none'])).get('new')],['INVOICES']);

    const errors=[],log=createUsageLog({db,onError:e=>errors.push(e)}),grant=(userId,displayName)=>({kind:'OWNER',displayName,identity:{userId,companyId:'c'}});
    await log.record({grant:grant('u1','Πάνος'),event:'TERMS',outcome:'OK',code:TERMS_VERSION});
    await log.record({grant:grant('u1','Πάνος'),tool:'mws_sales_report',permission:'REPORTS',storeIds:['old','new'],outcome:'OK',details:{from:'2026-12-01'}});
    await log.record({grant:grant('u1','Πάνος'),tool:'mws_prepare_supplier_payment',permission:'PAYMENTS',storeIds:['new'],outcome:'DENIED',code:'MWS_NOT_PERMITTED'});
    await log.record({grant:grant('u1','Πάνος'),event:'ACTION',tool:'mws_prepare_new_supplier',permission:'INVOICES',storeIds:['new'],outcome:'OK',details:{action:'NEW_SUPPLIER'}});
    await log.record({grant:grant('u2','Χωρίς όρους'),tool:'mws_expenses',permission:'REPORTS',storeIds:['old'],outcome:'OK'});
    assert.deepEqual(errors,[]);
    await db.$executeRawUnsafe(`INSERT INTO "ClaudeUsageLog" ("id","event","storeId","userId","userName","userKind","tool","outcome") SELECT 'h'||g,'TOOL','old','u2','Χωρίς όρους','OWNER','mws_expenses','OK' FROM generate_series(1,300) g`);

    const mails=[],alert=createMisuseAlert({db,recipients:async()=>['sa@example.gr'],send:async m=>{mails.push(m.text)},mark:(id,d)=>recordPlatformAiEvent(db,id,d),onError:e=>errors.push(e)});
    for(let i=0;i<20;i++)await alert.check({grant:grant('u2','Χωρίς όρους'),storeId:'old',outcome:'OK'});
    await alert.check({grant:grant('u1','Πάνος'),storeId:'new',outcome:'DENIED'});
    assert.deepEqual(errors,[]);assert.equal(mails.length,1);assert.match(mails[0],/ζητήσεις σήμερα/);
    const one=await claudeUsageReport(db,{storeId:'new',days:'7'});
    assert.equal(one.days,7);assert.equal(one.users.length,1);
    assert.deepEqual([one.users[0].reads,one.users[0].actions,one.users[0].denied,one.users[0].termsAccepted,one.users[0].storeName],[1,1,1,true,'Νέο']);
    assert.deepEqual(one.attention.map(a=>a.kind),['DENIED']);
    assert.deepEqual(one.events.map(e=>e.outcome).sort(),['DENIED','OK']);
    const all=await claudeUsageReport(db);
    assert.equal(all.users.length,3);
    assert.deepEqual([...new Set(all.attention.map(a=>a.kind))].sort(),['DENIED','HEAVY','TERMS']);
    assert.equal(all.attention.find(a=>a.kind==='TERMS').userName,'Χωρίς όρους');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
