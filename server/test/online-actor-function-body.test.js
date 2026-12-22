import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ONLINE_ACTOR_FUNCTION_BODY,ONLINE_ACTOR_FUNCTION_SHA256,syncOnlineActorFunction} from '../src/online-actor-function.js';

const bodyOf=src=>src.match(/FUNCTION mws_preserve_online_transaction_actor\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$/)[1];
const manifestSha=async()=>{
  const m=JSON.parse(await readFile(new URL('../../ops/backup/lifecycle/manifest.json',import.meta.url),'utf8'));
  const found=new Set();
  (function walk(v){if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object'){if(v.functionName==='mws_preserve_online_transaction_actor'&&v.bodySha256)found.add(v.bodySha256);Object.values(v).forEach(walk)}})(m);
  assert.equal(found.size,1);return [...found][0];
};

test('both startup sources define the reviewed function body byte for byte', async()=>{
  const expected=await manifestSha();
  assert.equal(ONLINE_ACTOR_FUNCTION_SHA256,expected);
  for(const f of ['../src/online-transaction-actor-fix.js','../src/kat-online-ordering-bootstrap.js']){
    const body=bodyOf(await readFile(new URL(f,import.meta.url),'utf8'));
    assert.equal(body,ONLINE_ACTOR_FUNCTION_BODY,f);
    assert.equal(createHash('sha256').update(body).digest('hex'),expected,f);
  }
});

test('sync replaces only a drifted body and skips a missing function', async()=>{
  const run=async rows=>{const calls=[];const db={$queryRawUnsafe:async()=>rows,$executeRawUnsafe:async sql=>{calls.push(sql)}};return [await syncOnlineActorFunction(db),calls]};
  assert.deepEqual(await run([]),['missing',[]]);
  assert.deepEqual(await run([{prosrc:ONLINE_ACTOR_FUNCTION_BODY}]),['same',[]]);
  const [r,calls]=await run([{prosrc:'\n BEGIN RETURN NEW; END;\n'}]);
  assert.equal(r,'replaced');assert.equal(calls.length,1);assert.match(calls[0],/CREATE OR REPLACE FUNCTION mws_preserve_online_transaction_actor/);
});

test('root start syncs the function before the reviewed-guard check', async()=>{
  const pkg=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8'));
  const s=pkg.scripts.start;
  assert.ok(s.indexOf('sync-online-actor-function.js')>0);
  assert.ok(s.indexOf('sync-online-actor-function.js')<s.indexOf('ensure-pos-cash-paper-schema.js'));
});
