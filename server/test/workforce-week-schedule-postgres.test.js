import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import express from 'express';
import {z} from 'zod';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('a whole week is checked like the screen, saved all or nothing, and only published on request',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const schema='week_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);let server;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');
    await ensureWorkforceSchema(db);
    await run(`INSERT INTO "Company" VALUES('c')`);await run(`INSERT INTO "Store" VALUES('s','c'),('other','c')`);
    const person=(id,extra={})=>db.workforceEmployee.create({data:{id,companyId:'c',baseStoreId:'s',fullName:id,maxDaysPerWeek:7,maxHoursPerWeek:56,worksNight:true,...extra}});
    await person('ana');await person('bob',{worksNight:false});await person('eve',{maxDaysPerWeek:1});await person('far',{baseStoreId:'other'});await person('gone',{active:false});
    for(const [id,category,startTime,endTime] of [['m','MORNING','07:00','15:00'],['n','NIGHT','23:00','07:00']])
      await db.workforceShiftTemplate.create({data:{id,companyId:'c',storeId:'s',name:id,code:id,category,startTime,endTime,minimumPeople:1,maximumPeople:2}});
    await db.workforceLeaveRequest.create({data:{companyId:'c',employeeId:'bob',startDate:new Date('2027-01-06T00:00:00Z'),endDate:new Date('2027-01-06T00:00:00Z'),leaveType:'SICKNESS',status:'APPROVED'}});

    const source=(await readFile(new URL('../src/routes/platform-workforce-v2-schedules.js',import.meta.url),'utf8')).replace(/^import [\s\S]*?;\s*$/gm,'').replace(/^export (?=async function)/gm,'').replace('export default router;','return router;');
    const audits=[],deps={z,Router:express.Router,prisma:db,confirmed:z.literal(true),requireStaffGrant:async()=>{},audit:async(_tx,_req,row)=>{audits.push(row.action)},loadEmployee:async()=>assert.fail('employees are loaded once'),
      contextFor:async()=>({company:{id:'c'},store:{id:'s',name:'Fixture'}}),employeeInclude:{roleAssignments:{include:{role:true}},storeAccess:true,rules:true}};
    let user={id:'owner',role:'OWNER'};
    const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user=user;next()});app.use(new Function(...Object.keys(deps),source)(...Object.values(deps)));
    app.use((error,_req,res,_next)=>res.status(error.status||(error.name==='ZodError'?400:500)).json({error:error.message}));
    server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});
    const send=async body=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/week`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({periodStart:'2027-01-06',confirmed:true,reason:'Synthetic',...body})});return {status:r.status,body:await r.json()}};
    const days=['04','05','06','07','08','09','10'].map(d=>`2027-01-${d}`),shift=(date,shiftTemplateId,employeeId)=>({date,shiftTemplateId,employeeId});
    const full=days.flatMap(d=>[shift(d,'m',d.endsWith('06')?'eve':'bob'),shift(d,'n','ana')]);
    const count=()=>db.workforceSchedule.count();

    const preview=await send({assignments:full,dryRun:true});
    assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.canPublish,true,JSON.stringify(preview.body));assert.equal(preview.body.periodStart,'2027-01-04');
    assert.equal(await count(),0,'a preview leaves nothing behind');

    const sick=await send({assignments:[shift('2027-01-06','m','bob'),shift('2027-01-07','n','bob'),shift('2027-01-08','m','ana')],dryRun:true});
    assert.equal(sick.body.canSave,false);assert.equal(sick.body.blocked.length,2);assert.match(sick.body.blocked[0].message,/άδεια/);assert.match(sick.body.blocked[1].message,/νυχτερινή/);assert.ok(sick.body.errors.length>5,'uncovered shifts are listed');
    const refused=await send({assignments:[shift('2027-01-08','m','ana'),shift('2027-01-06','m','bob')]});assert.equal(refused.status,409);assert.equal(await count(),0,'all or nothing');
    for(const [bad,status] of [[shift('2027-01-11','m','ana'),400],[shift('2027-01-04','m','far'),409],[shift('2027-01-04','m','gone'),409],[shift('2027-01-04','x','ana'),409],[shift('2027-02-31','m','ana'),400]])assert.equal((await send({assignments:[bad],dryRun:true})).status,status,JSON.stringify(bad));
    assert.equal((await send({assignments:[full[0],full[0]]})).status,400);

    const draft=await send({assignments:full.slice(0,4)});assert.equal(draft.status,201,JSON.stringify(draft.body));assert.equal(draft.body.schedule.status,'DRAFT');
    assert.equal((await db.$queryRaw`SELECT to_regclass('"StoreChatMessage"')::text AS t`)[0].t,null,'a draft sends nothing to the chat');
    const exists=await send({assignments:full,publish:true});assert.equal(exists.status,409);assert.equal(exists.body.code,'SCHEDULE_EXISTS');
    const gaps=await send({assignments:full.slice(0,4),publish:true,replace:true});assert.equal(gaps.status,409);assert.match(gaps.body.error,/Δεν δημοσιεύεται/);
    assert.equal((await db.workforceSchedule.findMany())[0].status,'DRAFT','a refused publication keeps the old draft');

    const live=await send({assignments:full,publish:true,replace:true});assert.equal(live.status,201,JSON.stringify(live.body));assert.equal(live.body.schedule.status,'PUBLISHED');assert.equal(live.body.schedule.version,2);
    const chat=await db.$queryRaw`SELECT "body" FROM "StoreChatMessage"`;assert.equal(chat.length,1);assert.match(chat[0].body,/ana/);
    assert.deepEqual((await db.workforceSchedule.findMany({orderBy:{version:'asc'}})).map(x=>x.status),['SUPERSEDED','PUBLISHED']);
    const hide=await send({assignments:full,replace:true});assert.equal(hide.status,409);assert.equal(hide.body.code,'SCHEDULE_PUBLISHED');

    // eve: όριο 1 ημέρα, δουλεύει 2 → προειδοποίηση που πρέπει να εγκριθεί ρητά.
    const tired=full.map(x=>x.date==='2027-01-07'&&x.shiftTemplateId==='m'?{...x,employeeId:'eve'}:x),warn=await send({assignments:tired,publish:true,replace:true,dryRun:true});
    assert.equal(warn.body.warnings[0].ruleCode,'MAX_DAYS_EXCEEDED');assert.equal(warn.body.canPublish,false);
    assert.equal((await send({assignments:tired,publish:true,replace:true})).status,409);
    const approved=await send({assignments:tired,publish:true,replace:true,approveWarnings:true});assert.equal(approved.status,201,JSON.stringify(approved.body));
    const row=await db.workforceScheduleAssignment.findFirst({where:{scheduleId:approved.body.schedule.id,warningState:'APPROVED_EXCEPTION'}});assert.deepEqual(row.warningJson.approvedRuleCodes,['MAX_DAYS_EXCEEDED']);assert.equal(row.warningJson.approvedBy,'owner');

    user={id:'staff',role:'OWNER',staffAccess:true};assert.equal((await send({assignments:full,dryRun:true})).status,403);
    user={id:'m',role:'MANAGER'};assert.equal((await send({assignments:full,dryRun:true})).status,403);
    assert.ok(audits.includes('WORKFORCE_SCHEDULE_PUBLISHED')&&audits.includes('WORKFORCE_SCHEDULE_SUPERSEDED'));
  }finally{await new Promise(resolve=>server?server.close(resolve):resolve());await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
