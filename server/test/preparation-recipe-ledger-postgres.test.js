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
    `UPDATE "StoreProduct" SET "currentStock"=1; TRUNCATE "StoreOperatorAudit","StorePreparationBatch","PreparationStockConsumption","StockMovement"`,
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
test('native PostgreSQL: repeated preparation lines preserve exact ledger, stock and movements; audit replay is idempotent', {skip:!native&&!offline}, () => {
  assert.ok(statements.some(sql=>sql.includes('FUNCTION mws_consume_preparation_stock_from_pos_audit()')));
  const schema='ci_recipe_'+randomUUID().replaceAll('-','');
  const program=['BEGIN',`CREATE SCHEMA "${schema}"`,`SET LOCAL search_path TO "${schema}", pg_catalog`,ddl,...statements,...rows,'ROLLBACK'].map(s=>s.trim().split('\n').filter(l=>l.trim()).join('\n').replace(/;\s*$/,'')+';\n\n').join('');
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
  assert.equal(notices.length,12,result.stderr+'\n'+result.stdout.slice(-6000));
  console.log(notices.join(', '));
});
