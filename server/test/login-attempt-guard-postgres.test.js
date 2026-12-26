import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createLoginAttemptGuard,guardIp,LOGIN_LIMITS} from '../src/services/login-attempt-guard.js';

const quiet={error(){}};
test('guard address ignores the visitor-written first forwarded entry',()=>{
  assert.equal(guardIp({headers:{'cf-connecting-ip':'203.0.113.9','x-forwarded-for':'1.1.1.1, 203.0.113.9'}}),'203.0.113.9');
  assert.equal(guardIp({headers:{'x-forwarded-for':'1.1.1.1, 203.0.113.9'}}),'203.0.113.9');
  assert.equal(guardIp({headers:{},ip:'127.0.0.1'}),'127.0.0.1');
});
test('a guard storage failure never closes the login',async()=>{
  const fail=async()=>{throw Error('offline')},guard=createLoginAttemptGuard({db:{$queryRaw:fail,$executeRaw:fail},secret:()=>'s',log:quiet});
  const subject={email:'a@example.test',ip:'203.0.113.1'};
  assert.equal(await guard.blocked(subject),false);await guard.failed(subject);await guard.succeeded(subject);
});
test('password and every 2FA route check the lock before the secret and count only failures',async()=>{
  const source=await readFile(new URL('../src/routes/auth.js',import.meta.url),'utf8');
  const part=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to));
  const login=part('router.post("/login"','router.post("/2fa/enable"'),enable=part('router.post("/2fa/enable"','router.post("/2fa/verify"'),verify=source.slice(source.indexOf('router.post("/2fa/verify"'));
  for(const [body,secret] of [[login,'bcrypt.compare('],[enable,'verifyTotp('],[verify,'verifyTotp(']]){
    assert.ok(body.indexOf('loginGuard.blocked')>0&&body.indexOf('loginGuard.blocked')<body.indexOf(secret));
    assert.ok(body.indexOf('loginGuard.failed')>body.indexOf(secret));
    assert.match(body,/status\(429\)/);
  }
});

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&u.pathname==='/myworkstation_test'}catch{return false}};
export async function scenario(db){
  const guard=createLoginAttemptGuard({db,secret:()=>'isolated',log:{error(...x){throw Error(x.join(' '))}}});
  const owner='owner@example.test',home='203.0.113.10',hit=async(subject,n)=>{for(let i=0;i<n;i++)await guard.failed(subject)};
  await hit({email:owner,ip:'198.51.100.1'},LOGIN_LIMITS.pair-1);
  assert.equal(await guard.blocked({email:owner,ip:'198.51.100.1'}),false);
  await guard.succeeded({email:owner,ip:'198.51.100.1'});
  await hit({email:owner,ip:'198.51.100.1'},LOGIN_LIMITS.pair-1);
  assert.equal(await guard.blocked({email:owner,ip:'198.51.100.1'}),false,'success resets the pair');
  await hit({email:owner,ip:'198.51.100.1'},1);
  assert.equal(await guard.blocked({email:owner,ip:'198.51.100.1'}),true);
  assert.equal(await guard.blocked({email:'other@example.test',ip:'198.51.100.1'}),false);
  for(let i=2;i<20;i++)await hit({email:owner,ip:`198.51.100.${i}`},1);
  assert.equal(await guard.blocked({email:owner,ip:'192.0.2.77'}),true,'unknown address is locked');
  assert.equal(await guard.blocked({email:owner,ip:home}),false,'a proven address of the owner still enters');
  for(let i=0;i<LOGIN_LIMITS.ip;i++)await guard.failed({email:`x${i}@example.test`,ip:'192.0.2.200'});
  assert.equal(await guard.blocked({email:'new@example.test',ip:'192.0.2.200'}),true);
  await Promise.all(Array.from({length:LOGIN_LIMITS.totp},()=>guard.failed({userId:'u1'})));
  assert.equal(await guard.blocked({userId:'u1'}),true,'parallel failures are all counted');
  assert.equal(await guard.blocked({userId:'u2'}),false);
  await db.$executeRaw`UPDATE "BackofficeStaffLoginGuard" SET "blockedUntil"=NOW()-INTERVAL '1 second',"windowStartedAt"=NOW()-INTERVAL '16 minutes'`;
  assert.equal(await guard.blocked({userId:'u1'}),false,'the lock expires by itself');
  await guard.failed({userId:'u1'});assert.equal(await guard.blocked({userId:'u1'}),false,'a new window starts from one');
  const rows=await db.$queryRaw`SELECT "key" FROM "BackofficeStaffLoginGuard"`;
  assert.ok(rows.every(row=>!/example|\d+\.\d+\.\d+/.test(row.key)));
}
export const TABLES=[
  `CREATE TABLE "User" ("id" TEXT PRIMARY KEY,"email" TEXT UNIQUE NOT NULL)`,
  `CREATE TABLE "UserSession" ("id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL,"ipAddress" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE "BackofficeStaffLoginGuard" ("key" TEXT PRIMARY KEY,"attempts" INTEGER NOT NULL DEFAULT 0,"windowStartedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"blockedUntil" TIMESTAMPTZ)`,
  `INSERT INTO "User" VALUES ('u1','owner@example.test')`,
  `INSERT INTO "UserSession" ("id","userId","ipAddress") VALUES ('s1','u1','203.0.113.10')`
];
test('real PostgreSQL limits, owner safety, expiry and parallel failures',{skip:!isolated(),timeout:60000},async()=>{
  const {PrismaClient}=await import('@prisma/client'),schema='login_guard_'+crypto.randomBytes(8).toString('hex'),admin=new PrismaClient(),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const db=new PrismaClient({datasourceUrl:url.toString()});
  try{await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);for(const sql of TABLES)await db.$executeRawUnsafe(sql);await scenario(db)}
  finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
