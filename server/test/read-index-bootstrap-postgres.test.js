import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureReadIndexes,READ_INDEXES,startReadIndexBootstrap} from '../src/read-index-bootstrap.js';
import {isGuardedSchemaStatement} from '../src/ddl-lock-timeout.js';

const quiet={log(){},error(){}};
test('a failed index never reaches the application and leaves the other one to be built',async()=>{
  const ran=[],db={$queryRaw:async()=>[{tableExists:true,valid:null,building:false}],$executeRawUnsafe:async sql=>{ran.push(sql);if(ran.length===1)throw Object.assign(Error('x'),{code:'P2010'})}};
  assert.deepEqual((await ensureReadIndexes(db,{log:quiet})).map(row=>row.status),['failed',...READ_INDEXES.slice(1).map(()=>'created')]);
  assert.ok(ran.every(sql=>/^CREATE INDEX CONCURRENTLY IF NOT EXISTS /.test(sql)&&!isGuardedSchemaStatement(sql)),'must run outside a transaction');
});
test('ready, missing-table and in-progress states change nothing',async()=>{
  for(const [state,status] of [[{tableExists:true,valid:true},'ready'],[{tableExists:false},'no-table'],[{tableExists:true,valid:false,building:true},'building']]){
    const db={$queryRaw:async()=>[state],$executeRawUnsafe:async()=>assert.fail('no DDL')};
    assert.deepEqual((await ensureReadIndexes(db,{log:quiet})).map(row=>row.status),READ_INDEXES.map(()=>status));
  }
});
test('the server starts it only after listening and it can be switched off',async()=>{
  const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
  assert.ok(source.indexOf('startReadIndexBootstrap(prisma)')>source.indexOf('const server=app.listen('));
  assert.match(source,/READ_INDEXES_ENABLED!=="false"/);
  let calls=0;const stop=startReadIndexBootstrap({$queryRaw:async()=>{calls++;return []}},{delayMs:1,log:quiet});stop();
  await new Promise(resolve=>setTimeout(resolve,10));assert.equal(calls,0);
});
export const TABLES=[
  `CREATE TABLE "StoreOperatorAudit"("id" text primary key,"companyId" text,"storeId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz)`,
  `CREATE TABLE "StockMovement"("id" text primary key,"storeId" text,"productId" text,"sourceType" text,"sourceId" text,"movementType" text,"unitCost" numeric,"createdAt" timestamptz)`,
  `CREATE TABLE "MyDataInboundDocument"("id" text primary key,"storeId" text,"rawPayload" jsonb not null)`,
  `CREATE TABLE "PurchaseDocument"("id" text primary key,"purchaseOrderId" text,"createdAt" timestamptz)`,
  `CREATE TABLE "AiReaderJob"("id" text primary key,"companyId" text,"purchaseDocumentId" text)`
];
export async function scenario(db){
  assert.deepEqual((await ensureReadIndexes(db,{log:quiet})).map(row=>row.status),READ_INDEXES.map(()=>'created'));
  assert.deepEqual((await ensureReadIndexes(db,{log:quiet})).map(row=>row.status),READ_INDEXES.map(()=>'ready'));
  // An interrupted CONCURRENTLY build leaves an invalid index: a failing unique build reproduces it.
  await db.$executeRawUnsafe(`DROP INDEX "${READ_INDEXES[1].name}"`);
  await db.$executeRawUnsafe(`INSERT INTO "StockMovement"("id","storeId") VALUES ('a','s'),('b','s')`);
  await assert.rejects(db.$executeRawUnsafe(`CREATE UNIQUE INDEX CONCURRENTLY "${READ_INDEXES[1].name}" ON "StockMovement"("storeId")`));
  assert.deepEqual((await ensureReadIndexes(db,{log:quiet})).map(row=>row.status),READ_INDEXES.map((_,at)=>at===1?'created':'ready'));
  const rows=await db.$queryRaw`SELECT c."relname",i."indisvalid",pg_get_expr(i."indpred",i."indrelid") AS "predicate" FROM pg_index i JOIN pg_class c ON c."oid"=i."indexrelid" WHERE i."indrelid" IN (to_regclass('"StoreOperatorAudit"'),to_regclass('"StockMovement"'),to_regclass('"MyDataInboundDocument"'),to_regclass('"PurchaseDocument"'),to_regclass('"AiReaderJob"')) AND NOT i."indisprimary" ORDER BY 1`;
  assert.equal(rows.length,READ_INDEXES.length);assert.ok(rows.every(row=>row.indisvalid&&row.predicate));
  // The real lookups (own document OR source document, myDATA draft document) stop reading the whole table.
  await db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" SELECT 'd'||n,'o'||n,now() FROM generate_series(1,8000) n`);
  await db.$executeRawUnsafe(`INSERT INTO "MyDataInboundDocument" SELECT 'm'||n,'s',jsonb_build_object('mydataDraftDocumentId','d'||n) FROM generate_series(1,8000) n`);
  await db.$executeRawUnsafe('ANALYZE "PurchaseDocument"');await db.$executeRawUnsafe('ANALYZE "MyDataInboundDocument"');
  const plan=async sql=>(await db.$queryRawUnsafe(`EXPLAIN ${sql}`)).map(row=>row['QUERY PLAN']).join('\n');
  const own=await plan(`SELECT "id" FROM "PurchaseDocument" WHERE "purchaseOrderId"='o7' OR "id"='d9' ORDER BY "createdAt" DESC LIMIT 1`);
  assert.match(own,/PurchaseDocument_purchase_order_idx/);assert.doesNotMatch(own,/Seq Scan/);
  assert.match(await plan(`SELECT 1 FROM "MyDataInboundDocument" WHERE "storeId"='s' AND "rawPayload"->>'mydataDraftDocumentId'='d7'`),/MyDataInboundDocument_draft_document_idx/);
}
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('real PostgreSQL builds, keeps and repairs the indexes',{skip:!isolated(),timeout:60000},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='read_index_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{for(const sql of TABLES)await db.$executeRawUnsafe(sql);await scenario(db)}
  finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
