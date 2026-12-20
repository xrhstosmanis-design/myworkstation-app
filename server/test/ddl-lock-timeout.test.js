import test from 'node:test';
import assert from 'node:assert/strict';
import {withDdlLockTimeout,isGuardedSchemaStatement,statementText} from '../src/ddl-lock-timeout.js';

function fakeClient({failures=0,code='55P03'}={}){
  const calls=[];let left=failures;
  const tx={
    $executeRawUnsafe:async sql=>{calls.push(['tx',sql]);if(/lock_timeout/.test(sql))return 0;if(left-->0)throw Object.assign(new Error('canceling statement due to lock timeout'),{code:'P2010',meta:{code}});return 1;},
    $executeRaw:async(...args)=>{calls.push(['txRaw',statementText(args)]);return 1;}
  };
  return {calls,client:{
    $executeRawUnsafe:sql=>{calls.push(['direct',sql]);return Promise.resolve(7);},
    $executeRaw:(...args)=>{calls.push(['directRaw',statementText(args)]);return Promise.resolve(7);},
    $transaction:async(work,options)=>{calls.push(['transaction',options.timeout]);return work(tx);},
    $queryRaw:()=>'untouched',
    user:{findMany:()=>'delegate'}
  }};
}

test('recognises schema statements and leaves data statements alone',()=>{
  assert.equal(isGuardedSchemaStatement('ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "x" BOOLEAN'),true);
  assert.equal(isGuardedSchemaStatement('  -- comment\nCREATE INDEX IF NOT EXISTS i ON t(c)'),true);
  assert.equal(isGuardedSchemaStatement('DROP TRIGGER IF EXISTS trg ON "AiReaderJob"'),true);
  assert.equal(isGuardedSchemaStatement('DO $$ BEGIN ALTER TABLE t ADD COLUMN c int; EXCEPTION WHEN others THEN NULL; END $$'),true);
  assert.equal(isGuardedSchemaStatement('DO $$ BEGIN PERFORM 1; END $$'),false);
  assert.equal(isGuardedSchemaStatement('CREATE INDEX CONCURRENTLY IF NOT EXISTS i ON t(c)'),false);
  assert.equal(isGuardedSchemaStatement('UPDATE "Sale" SET "status"=$1'),false);
  assert.equal(isGuardedSchemaStatement('INSERT INTO t VALUES (1)'),false);
});

test('data statements and other methods go straight through, unchanged',async()=>{
  const f=fakeClient(),db=withDdlLockTimeout(f.client);
  assert.equal(await db.$executeRawUnsafe('UPDATE t SET a=1'),7);
  assert.equal(await db.$executeRaw`DELETE FROM t WHERE id=${1}`,7);
  assert.equal(db.$queryRaw(),'untouched');
  assert.equal(db.user.findMany(),'delegate');
  assert.deepEqual(f.calls.map(c=>c[0]),['direct','directRaw']);
});

test('schema statements run with a short lock wait and retry when the table is busy',async()=>{
  const f=fakeClient({failures:2}),waits=[],logs=[];
  const db=withDdlLockTimeout(f.client,{wait:async ms=>{waits.push(ms)},log:(...a)=>logs.push(a)});
  assert.equal(await db.$executeRawUnsafe('ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "x" BOOLEAN'),1);
  assert.equal(f.calls.filter(c=>/SET LOCAL lock_timeout = '5000ms'/.test(c[1]||'')).length,3);
  assert.deepEqual(waits,[2000,4000]);
  assert.equal(logs.length,2);
  assert.ok(f.calls.some(c=>c[0]==='transaction'&&c[1]===600000));
});

test('gives up after the last attempt and never retries other errors',async()=>{
  const busy=fakeClient({failures:99});
  await assert.rejects(withDdlLockTimeout(busy.client,{attempts:3,wait:async()=>{},log:()=>{}}).$executeRawUnsafe('DROP TRIGGER IF EXISTS x ON y'),/lock timeout/);
  const broken=fakeClient({failures:1,code:'42P01'});
  broken.client.$transaction=async(work)=>work({$executeRawUnsafe:async sql=>{if(/lock_timeout/.test(sql))return 0;throw Object.assign(new Error('relation does not exist'),{meta:{code:'42P01'}});}});
  let waited=0;
  await assert.rejects(withDdlLockTimeout(broken.client,{wait:async()=>{waited++},log:()=>{}}).$executeRawUnsafe('ALTER TABLE missing ADD COLUMN c int'),/does not exist/);
  assert.equal(waited,0);
});

test('tagged schema templates keep their values',async()=>{
  const f=fakeClient(),db=withDdlLockTimeout(f.client);
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS "T" ("id" TEXT)`;
  assert.ok(f.calls.some(c=>c[0]==='txRaw'&&/CREATE TABLE IF NOT EXISTS/.test(c[1])));
});
