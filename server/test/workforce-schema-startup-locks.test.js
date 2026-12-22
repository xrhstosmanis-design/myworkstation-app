import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureWorkforceSchema,statements,statementTarget} from '../src/ensure-workforce-v2-schema.js';

const catalogue=(except=[])=>{
  const relations=[],columns=[];
  for(const statement of statements){
    const target=statementTarget(statement);
    if(except.includes(statement))continue;
    if(target.column)columns.push({name:target.relation,column:target.column});else relations.push({name:target.relation.slice(0,63)});
  }
  return {$queryRawUnsafe:async sql=>sql.includes('pg_attribute')?columns:relations};
};
const recorder=()=>{const ran=[];return {ran,ddl:{$executeRawUnsafe:async sql=>{ran.push(sql)}}}};

test('every workforce startup statement can be checked without touching its table',()=>{
  assert.ok(statements.length>30);
  for(const statement of statements)assert.ok(statementTarget(statement),statement.slice(0,90));
  assert.equal(statementTarget('ALTER TABLE "WorkforceRole" DROP COLUMN "name"'),null);
  assert.equal(statementTarget('ALTER TABLE "WorkforceRole" ADD COLUMN IF NOT EXISTS "a" TEXT, ADD COLUMN IF NOT EXISTS "b" TEXT'),null);
});

test('an installed schema runs no DDL at startup',async()=>{
  const {ran,ddl}=recorder();
  assert.equal(await ensureWorkforceSchema(catalogue(),{ddl}),0);
  assert.deepEqual(ran,[]);
});

test('only the missing statements run, in order, and unknown ones always run',async()=>{
  const missing=statements.filter(sql=>/"dailyRate" DECIMAL\(12,2\)$|requestKey_key/.test(sql)),{ran,ddl}=recorder();
  assert.equal(missing.length,3);
  assert.equal(await ensureWorkforceSchema(catalogue(missing),{ddl}),3);
  assert.deepEqual(ran,missing);
  const unknown='ALTER TABLE "WorkforceRole" DROP COLUMN "name"',other=recorder();
  assert.equal(await ensureWorkforceSchema(catalogue(),{ddl:other.ddl,items:[unknown]}),1);
  assert.deepEqual(other.ran,[unknown]);
});

test('missing DDL uses the bounded lock wait',async()=>{
  const calls=[],tx={$executeRawUnsafe:async sql=>{calls.push(sql)}};
  const client={$queryRawUnsafe:async()=>[],$executeRawUnsafe:async()=>assert.fail('unbounded DDL'),$transaction:work=>work(tx)};
  await ensureWorkforceSchema(client,{items:[statements[1]]});
  assert.match(calls[0],/lock_timeout = '5000ms'/);assert.equal(calls[1],statements[1]);
});
