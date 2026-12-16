import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// Only the explicitly synthetic CI PostgreSQL service, or an offline single-user
// backend initialized in a new temporary directory. Never use a general DATABASE_URL.
const native = process.env.NODE_ENV === 'test' &&
  process.env.DATABASE_URL === 'postgresql://postgres:postgres@localhost:5432/myworkstation_test';
const offline = process.env.MWS_RECIPE_TEST_PGBIN;
const source = readFileSync(new URL('../src/routes/store-preparation.js', import.meta.url), 'utf8');
const statements = [...source.split('preparationBatchReady=true')[0].matchAll(/\$executeRawUnsafe\(`([\s\S]*?)`\)/g)].map(m => m[1]);

const ddl = `
CREATE TABLE "Product" (id text primary key,"companyId" text,sku text,unit text,active boolean,"trackStock" boolean);
CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,active boolean,"currentStock" numeric);
CREATE TABLE "StockMovement" (id text primary key,"storeId" text,"productId" text,"movementType" text,quantity numeric,"sourceType" text,"sourceId" text,note text,"createdByUserId" text);
CREATE TABLE "StoreOperatorAudit" ("companyId" text,"storeId" text,"eventType" text,details jsonb);
CREATE TABLE "PreparationRecipeLine" ("companyId" text,"productId" text,"ingredientProductId" text,quantity numeric,unit text,automatic boolean);
CREATE TABLE "StoreBakingPolicy" ("companyId" text,"storeId" text,"productId" text,mode text);
CREATE TABLE "StoreBakedBalance" ("companyId" text,"storeId" text,"productId" text,enabled boolean);
CREATE TABLE "ManagementModifier" (id text,"companyId" text,"groupId" text,active boolean,description text);
CREATE TABLE "ManagementModifierGroup" (id text,"companyId" text,active boolean,description text);
CREATE TABLE "PreparationModifierConsumption" ("companyId" text,"modifierId" text,"ingredientProductId" text,quantity numeric,unit text,"multiplierMode" text);
INSERT INTO "Product" VALUES ('synthetic-drink','synthetic-company','SYN-DRINK','PIECE',true,false), ('synthetic-ingredient','synthetic-company','SYN-INGREDIENT','KG',true,true);
INSERT INTO "StoreProduct" VALUES ('synthetic-store','synthetic-ingredient',true,1.0000);
INSERT INTO "PreparationRecipeLine" VALUES ('synthetic-company','synthetic-drink','synthetic-ingredient',18,'GR',true);
INSERT INTO "ManagementModifierGroup" VALUES ('synthetic-group','synthetic-company',true,'synthetic-group');
INSERT INTO "ManagementModifier" VALUES ('ci-mod-1','synthetic-company','synthetic-group',true,'synthetic-choice-1'),('ci-mod-2','synthetic-company','synthetic-group',true,'synthetic-choice-2');
INSERT INTO "PreparationModifierConsumption" VALUES ('synthetic-company','ci-mod-1','synthetic-ingredient',4,'GR','FIXED'),('synthetic-company','ci-mod-2','synthetic-ingredient',6,'GR','FIXED');

INSERT INTO "Product" VALUES
 ('ci-cappuccino','synthetic-company','MWS-KAT-BEV-FREDDO-CAP','PIECE',true,false),
 ('ci-beans','synthetic-company','MWS-PREP-COFFEE-BEANS','KG',true,true),
 ('ci-decaf','synthetic-company','MWS-PREP-DECAF','KG',true,true),
 ('ci-milk','synthetic-company','MWS-PREP-MILK','LITER',true,true),
 ('ci-almond','synthetic-company','MWS-PREP-ALMOND','LITER',true,true),
 ('ci-ice','synthetic-company','MWS-PREP-ICE','KG',true,true);
INSERT INTO "StoreProduct" VALUES
 ('synthetic-store','ci-beans',true,1),('synthetic-store','ci-decaf',true,1),
 ('synthetic-store','ci-milk',true,1),('synthetic-store','ci-almond',true,1),
 ('synthetic-store','ci-ice',true,1);
INSERT INTO "PreparationRecipeLine" VALUES
 ('synthetic-company','ci-cappuccino','ci-beans',18,'GR',true),
 ('synthetic-company','ci-cappuccino','ci-milk',70,'ML',true),
 ('synthetic-company','ci-cappuccino','ci-ice',100,'GR',true);
INSERT INTO "ManagementModifierGroup" VALUES
 ('cg-decaf','synthetic-company',true,'COFFEE'),('cg-extra','synthetic-company',true,'EXTRA'),
 ('cg-milk','synthetic-company',true,'ΓΑΛΑ'),('cg-ice','synthetic-company',true,'ΠΑΓΟΣ');
INSERT INTO "ManagementModifier" VALUES
 ('cm-decaf','synthetic-company','cg-decaf',true,'DECAF'),
 ('cm-extra','synthetic-company','cg-extra',true,'EXTRA ΔΟΣΗ'),
 ('cm-almond','synthetic-company','cg-milk',true,'ΓΑΛΑ ΑΜΥΓΔΑΛΟΥ'),
 ('cm-ice','synthetic-company','cg-ice',true,'ΛΙΓΟΣ ΠΑΓΟΣ');
`;
const literal = s => "'"+JSON.stringify(s).replaceAll("'","''")+"'";
function scenario(label, productId, quantities, choices, expectedRows, deltas) {
  const prep = quantities.map((quantity,i) => ({productId, quantity, modifiers:(choices[i]||[]).map(id=>({id})), note:'ci split '+i}));
  const audit = {saleId:'synthetic-sale',items:quantities.map(quantity=>({productId, quantity, overrideReason:'PREPARATION:synthetic-batch'}))};
  const insert = `INSERT INTO "StoreOperatorAudit" VALUES ('synthetic-company','synthetic-store','POS_SALE_COMPLETED',${literal(audit)})`;
  const check = phase => `DO $$ BEGIN
    IF (SELECT count(*) FROM "PreparationStockConsumption") <> ${expectedRows} OR (SELECT count(*) FROM "StockMovement") <> ${expectedRows}
      OR EXISTS(SELECT 1 FROM "StorePreparationBatch" WHERE status <> 'CONSUMED') THEN RAISE EXCEPTION '${label} ${phase}: wrong counts or status'; END IF;
    ${Object.entries(deltas).map(([id,q])=>`IF (SELECT 1-"currentStock" FROM "StoreProduct" WHERE "productId"='${id}') IS DISTINCT FROM ${q}::numeric
         OR (SELECT COALESCE(sum(quantity),0) FROM "PreparationStockConsumption" WHERE "ingredientProductId"='${id}') IS DISTINCT FROM ${q}::numeric
         OR (SELECT COALESCE(-sum(quantity),0) FROM "StockMovement" WHERE "productId"='${id}') IS DISTINCT FROM ${q}::numeric
         THEN RAISE EXCEPTION '${label} ${phase}: ${id} stock/ledger/movement mismatch'; END IF;`).join('\n')}
    END $$; SELECT 'PASS ${label} ${phase}' AS result`;
  return [
    `UPDATE "StoreProduct" SET "currentStock"=1; TRUNCATE "StoreOperatorAudit","StorePreparationBatch","PreparationStockConsumption","StockMovement","PreparationSaleConsumption"`,
    `INSERT INTO "StorePreparationBatch" (id,"companyId","storeId","itemsJson") VALUES ('synthetic-batch','synthetic-company','synthetic-store',${literal(prep)})`,
    insert, check('first'), insert, check('replay')
  ];
}
const drink='synthetic-drink', cap='ci-cappuccino';
const options=['cm-decaf','cm-extra','cm-almond','cm-ice'];
const rows=[
  ...scenario('single-quantity-two',drink,[2],[[]],1,{'synthetic-ingredient':.036}),
  ...scenario('split-identical-base',drink,[1,1],[[],[]],1,{'synthetic-ingredient':.036}),
  ...scenario('split-distinct-modifiers',drink,[1,1],[['ci-mod-1'],['ci-mod-2']],3,{'synthetic-ingredient':.046}),
  ...scenario('split-same-modifier',drink,[1,1],[['ci-mod-1'],['ci-mod-1']],2,{'synthetic-ingredient':.044}),
  ...scenario('split-coffee-milk-ice',cap,[1,1],[options,options],4,{'ci-beans':0,'ci-decaf':.054,'ci-milk':0,'ci-almond':.14,'ci-ice':.1}),
  ...scenario('split-normal-and-decaf',cap,[1,1],[[],options],7,{'ci-beans':.018,'ci-decaf':.027,'ci-milk':.07,'ci-almond':.07,'ci-ice':.15})
];
function runNative(programRows, expectedNotices) {
  assert.ok(statements.some(sql=>sql.includes('FUNCTION mws_consume_preparation_stock_from_pos_audit()')));
  const schema='ci_recipe_'+randomUUID().replaceAll('-','');
  const program=['BEGIN',`CREATE SCHEMA "${schema}"`,`SET LOCAL search_path TO "${schema}", pg_catalog`,ddl,...statements,...programRows,'ROLLBACK'].map(s=>s.trim().split('\n').filter(l=>l.trim()).join('\n').replace(/;\s*$/,'')+';\n\n').join('');
  let result;
  if (offline) {
    const dir=mkdtempSync(join(tmpdir(),'ci-recipe-ledger-'));
    const data=join(dir,'pgdata');
    try {
      const init=spawnSync(join(offline,'initdb'),['-D',data,'-U','postgres','--auth=trust','--no-locale','--encoding=UTF8'],{encoding:'utf8',timeout:30000});
      assert.equal(init.status,0,init.stderr || String(init.error));
      result=spawnSync(join(offline,'postgres'),['--single','-j','-D',data,'postgres'],{input:program,encoding:'utf8',timeout:30000});
    } finally { rmSync(dir,{recursive:true,force:true}); }
  } else {
    result=spawnSync('psql',['--no-psqlrc','--set=ON_ERROR_STOP=1',process.env.DATABASE_URL],{input:program,encoding:'utf8',timeout:30000});
  }
  assert.equal(result.status,0,result.stderr || String(result.error));
  assert.doesNotMatch(result.stderr+'\n'+result.stdout,/\b(?:ERROR|FATAL|PANIC):/);
  const notices=[...result.stdout.matchAll(/PASS ([a-z-]+) (first|replay)/g)].map(m=>m[1]+':'+m[2]);
  assert.equal(notices.length,expectedNotices,result.stderr+'\n'+result.stdout.slice(-6000));
  console.log(notices.join(', '));
}

test('native PostgreSQL: repeated preparation lines preserve exact ledger, stock and movements; audit replay is idempotent', {skip:!native&&!offline}, () => runNative(rows,12));

// Cross-batch and persisted ledger evidence, using the same actual-source trigger,
// CI-only datasource admission and fresh temporary schema as the existing suite.
const resetCross = `UPDATE "StoreProduct" SET "currentStock"=1;
  UPDATE "PreparationRecipeLine" SET automatic=true;
  TRUNCATE "StoreOperatorAudit","StorePreparationBatch","PreparationStockConsumption","StockMovement","PreparationSaleConsumption"`;
const crossFixture = `
  INSERT INTO "Product" VALUES ('cross-drink-a','synthetic-company','CROSS-A','PIECE',true,false),
    ('cross-drink-b','synthetic-company','CROSS-B','PIECE',true,false),
    ('cross-ing-a','synthetic-company','CROSS-ING-A','KG',true,true),
    ('cross-ing-b','synthetic-company','CROSS-ING-B','KG',true,true);
  INSERT INTO "StoreProduct" VALUES ('synthetic-store','cross-ing-a',true,1),('synthetic-store','cross-ing-b',true,1),
    ('control-store','cross-ing-a',true,10),('control-store','cross-ing-b',true,20);
  INSERT INTO "PreparationRecipeLine" VALUES ('synthetic-company','cross-drink-a','cross-ing-a',.25,'KG',true),
    ('synthetic-company','cross-drink-b','cross-ing-b',.50,'KG',true);
  CREATE TABLE synthetic_snapshot(v jsonb)`;
const snapTables=['StoreProduct','PreparationStockConsumption','StockMovement','StoreOperatorAudit','StorePreparationBatch','PreparationSaleConsumption'];
const snapshot = 'jsonb_build_array('+snapTables.map(n=>`(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM "${n}" t)`).join(',')+')';
const batchProduct=id=>id.endsWith('a')?'cross-drink-a':'cross-drink-b';
const batch=(id)=>`INSERT INTO "StorePreparationBatch" (id,"companyId","storeId","itemsJson")
 VALUES ('${id}','synthetic-company','synthetic-store',${literal([{productId:batchProduct(id),quantity:1,modifiers:[]}])})`;
const receipt=(ids,sale='synthetic-sale')=>{
  const items=ids.length?ids.map(id=>({productId:batchProduct(id),quantity:1,overrideReason:'PREPARATION:'+id})):
    [{productId:'cross-drink-a',quantity:1,overrideReason:'ORDINARY'}];
  return `INSERT INTO "StoreOperatorAudit" VALUES ('synthetic-company','synthetic-store','POS_SALE_COMPLETED',${literal({saleId:sale,items})})`;
};
const prime=receipt(['batch-b','batch-a']);
function after(label,primeOld,mutate,incoming,allowed,expectedStock=[.75,.50],expectedRows=2,expectedAudit=2,sale='synthetic-sale'){
 return [resetCross,'TRUNCATE synthetic_snapshot',batch('batch-a'),batch('batch-b'),...(primeOld?[prime]:[]),...mutate,
   'INSERT INTO synthetic_snapshot VALUES ('+snapshot+')',
   allowed?`${receipt(incoming,sale)}; DO $$ BEGIN
     IF (SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='synthetic-store' AND "productId"='cross-ing-a') IS DISTINCT FROM ${expectedStock[0]}::numeric
         OR (SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='synthetic-store' AND "productId"='cross-ing-b') IS DISTINCT FROM ${expectedStock[1]}::numeric
         OR (SELECT count(*) FROM "PreparationStockConsumption")<>${expectedRows} OR (SELECT count(*) FROM "StockMovement")<>${expectedRows}
         OR (SELECT count(*) FROM "StoreOperatorAudit")<>${expectedAudit}
         THEN RAISE EXCEPTION '${label}: stock/ledger/movement/audit mismatch'; END IF;
     IF (SELECT "batchIds" FROM "PreparationSaleConsumption" WHERE "saleId"='synthetic-sale') IS DISTINCT FROM ARRAY['batch-a','batch-b']::text[]
         THEN RAISE EXCEPTION '${label}: witness mismatch'; END IF; END $$; SELECT 'PASS ${label} replay' AS result`:
     `DO $$ DECLARE rejected boolean:=false; BEGIN
       BEGIN ${receipt(incoming,sale)}; EXCEPTION WHEN SQLSTATE 'P0001' THEN rejected:=true; END;
       IF NOT rejected OR ${snapshot} IS DISTINCT FROM (SELECT v FROM synthetic_snapshot)
         THEN RAISE EXCEPTION '${label}: expected rejected and unchanged snapshot'; END IF;
      END $$; SELECT 'PASS ${label} replay' AS result`];
}
const crossRows=[crossFixture,
 ...after('cross-first',false,[],['batch-b','batch-a'],true,[.75,.50],2,1),
 ...after('cross-reversed-replay',true,[],['batch-a','batch-b'],true),
 ...after('cross-ordinary-other-sale',true,[],[],true,[.75,.50],2,2,'other-sale'),
 ...after('cross-omit-one',true,[],['batch-a'],false),
 ...after('cross-omit-all',true,[],[],false),
 ...after('cross-append',true,[batch('fresh-a')],['batch-a','batch-b','fresh-a'],false),
 ...after('cross-torn-batch',true,[`DELETE FROM "PreparationStockConsumption" WHERE "batchId"='batch-b'; DELETE FROM "StockMovement" WHERE "productId"='cross-ing-b'; DELETE FROM "StorePreparationBatch" WHERE id='batch-b'`],['batch-a'],false),
 ...after('cross-empty-batch-omitted',false,[`UPDATE "PreparationRecipeLine" SET automatic=false WHERE "productId"='cross-drink-b'`,prime],['batch-a'],false),
 ...after('cross-reset-status',true,[`UPDATE "StorePreparationBatch" SET status='READY' WHERE id='batch-b'`],['batch-a'],false),
 ...after('cross-orphan-ledger',true,[`INSERT INTO "PreparationStockConsumption" (id,"companyId","storeId","saleId","batchId","sourceProductId","ingredientProductId",quantity,unit,kind) VALUES ('orphan','synthetic-company','synthetic-store','synthetic-sale','missing-batch','cross-drink-a','cross-ing-a',.1,'KG','RECIPE')`],['batch-a','batch-b'],false),
 ...after('cross-no-witness',true,[`DELETE FROM "PreparationSaleConsumption"`],['batch-a','batch-b'],false),
 ...after('cross-mutated-witness',true,[`UPDATE "PreparationSaleConsumption" SET "batchIds"=ARRAY['batch-a']`],['batch-a','batch-b'],false),
 ...after('cross-empty-batch-valid',false,[`UPDATE "PreparationRecipeLine" SET automatic=false WHERE "productId"='cross-drink-b'`,prime],['batch-a','batch-b'],true,[.75,1],1),
 ...after('cross-reuse-other-sale',true,[],['batch-a'],false,[],0,0,'other-sale'),
 ...after('cross-stale-sale',false,[`UPDATE "StorePreparationBatch" SET "saleId"='prior-sale' WHERE id='batch-b'`],['batch-a','batch-b'],false),
 // Persisted ledger evidence must remain invariant even when related rows are coherently changed.
 ...after('ledger-delete',true,[`DELETE FROM "PreparationStockConsumption" WHERE "batchId"='batch-b'`],['batch-a','batch-b'],false),
 ...after('ledger-delete-all',true,[`DELETE FROM "PreparationStockConsumption"`],['batch-a','batch-b'],false),
 ...after('movement-delete',true,[`DELETE FROM "StockMovement" WHERE "productId"='cross-ing-b'`],['batch-a','batch-b'],false),
 ...after('ledger-movement-delete',true,[`DELETE FROM "PreparationStockConsumption" WHERE "batchId"='batch-b'; DELETE FROM "StockMovement" WHERE "productId"='cross-ing-b'`],['batch-a','batch-b'],false),
 ...after('ledger-movement-delete-all',true,[`DELETE FROM "PreparationStockConsumption"; DELETE FROM "StockMovement"`],['batch-a','batch-b'],false),
 ...after('ledger-quantity-altered',true,[`UPDATE "PreparationStockConsumption" SET quantity=.35 WHERE "batchId"='batch-b'; UPDATE "StockMovement" SET quantity=-.35 WHERE "productId"='cross-ing-b'`],['batch-a','batch-b'],false),
 ...after('movement-duplicate',true,[`INSERT INTO "StockMovement" SELECT 'dupe',"storeId","productId","movementType",quantity,"sourceType","sourceId",note,"createdByUserId" FROM "StockMovement" WHERE "productId"='cross-ing-b'`],['batch-a','batch-b'],false),
 ...after('ledger-unit-altered',true,[`UPDATE "PreparationStockConsumption" SET unit='PCS' WHERE "batchId"='batch-b'`],['batch-a','batch-b'],false),
 ...after('ledger-witness-missing',true,[`UPDATE "StorePreparationBatch" SET "consumptionEvidence"=NULL WHERE id='batch-b'`],['batch-a','batch-b'],false),
 ...after('ledger-recipe-mutable',true,[`UPDATE "PreparationRecipeLine" SET quantity=.99`],['batch-a','batch-b'],true)
];
test('native PostgreSQL: complete scoped sale batch set and immutable consumption evidence', {skip:!native&&!offline},()=>runNative(crossRows,25));
