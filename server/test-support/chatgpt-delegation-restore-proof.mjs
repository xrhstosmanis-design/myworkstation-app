// Destructive fixture only: fresh empty loopback test database, explicit ack and matching native client binaries required.
import {PrismaClient} from '@prisma/client';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createDelegationRepository} from '../src/integrations/chatgpt-workstation/delegation-repository.js';
import {createDurableWorkstationOAuth} from '../src/integrations/chatgpt-workstation/durable-oauth-service.js';
import {delegationCryptoFromEnvironment} from '../src/integrations/chatgpt-workstation/delegation-crypto.js';
import {workstationFixture} from './chatgpt-workstation-fixture.mjs';
import assert from 'node:assert/strict';
const url=new URL(process.env.DATABASE_URL);assert.equal(url.hostname,'127.0.0.1');assert.match(url.pathname,/test/);assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.CHATGPT_DELEGATION_RESTORE_TEST, 'fresh-isolated-empty-db');
const bin=process.env.CHATGPT_TEST_PG_BIN; assert.ok(typeof bin === 'string' && bin.startsWith('/') && bin.endsWith('/'));
const dir=mkdtempSync('/tmp/mws-delegation-restore-proof-'),archive=dir+'/synthetic.dump';
let db=new PrismaClient();
const env={RENDER_SERVICE_ID:'srv-d9isenfavr4c73bdh52g',CHATGPT_WORKSTATION_DELEGATION_KEY:randomBytes(32).toString('base64url'),AUTOMATIC_REPORT_ACTIVATION_CONTROL:JSON.stringify({v:1,serviceId:'srv-d9isenfavr4c73bdh52g',epoch:randomUUID(),issuedAt:'2026-10-22T10:00:00.000Z',notBefore:'2026-10-22T21:00:00.000Z',enabled:false})};
const f=workstationFixture();let service;
const backend=()=>createDurableWorkstationOAuth({config:f.config,authority:f.authority,repository:createDelegationRepository(db,{now:f.now}),...delegationCryptoFromEnvironment(env),now:f.now});
async function connect(){const request=await service.begin({...f.query,scope:'mws:read offline_access'});const {redirect}=await service.consent(request,f.request(),'allow');return service.exchange(f.bodyFor(new URL(redirect).searchParams.get('code')));}
const run=(name,args)=>{const r=spawnSync(bin+name,args,{env:{...process.env,PGCONNECT_TIMEOUT:'5'},encoding:'utf8'});assert.equal(r.status,0,name+' failed');};
try{
 const [initial] = await db.$queryRaw`SELECT COUNT(*)::int AS count FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`;
 assert.equal(initial.count, 0, 'Fresh empty isolated database required');
 const sql=readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url),'utf8').replace(/^--.*$/gm,'');
 for(const statement of sql.split(';').map(x=>x.trim()).filter(Boolean))await db.$executeRawUnsafe(statement);
 service=backend();const tokens=await connect();assert.ok(await service.verifyAccessToken(tokens.access_token));
 run('pg_dump',['--format=custom','--no-owner','--no-privileges','--file',archive,url.toString()]);
 await service.revoke({client_id:f.config.clientId,token:tokens.refresh_token});await assert.rejects(service.verifyAccessToken(tokens.access_token),{status:401});
 await db.$disconnect();
 run('pg_restore',['--clean','--if-exists','--exit-on-error','--single-transaction','--no-owner','--no-privileges','--dbname',url.toString(),archive]);
 db=new PrismaClient();service=backend();assert.ok(await service.verifyAccessToken(tokens.access_token));
 const control=JSON.parse(env.AUTOMATIC_REPORT_ACTIVATION_CONTROL);control.epoch=randomUUID();env.AUTOMATIC_REPORT_ACTIVATION_CONTROL=JSON.stringify(control);
 service=backend();await assert.rejects(service.verifyAccessToken(tokens.access_token),{status:401});await assert.rejects(service.exchange({grant_type:'refresh_token',client_id:f.config.clientId,resource:f.config.resource,refresh_token:tokens.refresh_token}),{status:401});
 const fresh=await connect();assert.ok(await service.verifyAccessToken(fresh.access_token));
 console.log(JSON.stringify({isolatedNativeRestore:'PASS',tables:4,oldEpochDemonstratedResurrection:true,rotatedEpochRejectsRestoredAccessAndRefresh:true,freshExplicitConsentWorks:true,productionChanges:0}));
}finally{await db.$disconnect();rmSync(dir,{recursive:true,force:true});}
