import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

// Same ingredient reached twice in one preparation order: stock, ledger and movements must agree.
// Runs only on the synthetic CI PostgreSQL service or an explicit throwaway database.
const ciUrl='postgresql://postgres:postgres@localhost:5432/myworkstation_test';
const url=process.env.MWS_RECIPE_TEST_URL||(process.env.NODE_ENV==='test'&&process.env.DATABASE_URL===ciUrl?ciUrl:'');
const source=readFileSync(new URL('../src/routes/store-preparation.js',import.meta.url),'utf8').split('preparationBatchReady=true')[0];
const statements=[...source.matchAll(/\$executeRawUnsafe\(`([\s\S]*?)`\)|replaceTriggerIfChanged\(prisma,`([^`]*)`,`([^`]*)`/g)].flatMap(m=>m[1]?[m[1]]:[m[2],m[3]]);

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

-- Κάρτες αγοράς: το γενικό υλικό δεν μετράει απόθεμα στο κατάστημα, μετράει η κάρτα του τιμολογίου.
INSERT INTO "ManagementModifierGroup" VALUES ('pg-sugar','synthetic-company',true,'ΖΑΧΑΡΗ');
INSERT INTO "ManagementModifier" VALUES
 ('pm-fresh','synthetic-company','cg-milk',true,'ΦΡΕΣΚΟ ΓΑΛΑ'),('pm-oat','synthetic-company','cg-milk',true,'ΓΑΛΑ ΒΡΩΜΗΣ'),
 ('pm-zero','synthetic-company','cg-milk',true,'ΓΑΛΑ 0%'),
 ('pm-sugar','synthetic-company','pg-sugar',true,'ΜΕΤΡΙΟΣ');
INSERT INTO "Product" VALUES
 ('pc-hot','synthetic-company','MWS-KAT-BEV-CAP-DOUBLE','PIECE',true,false),
 ('pc-freddo','synthetic-company','MWS-KAT-BEV-FREDDO-CAP-LATTE','PIECE',true,false),
 ('pg-zero','synthetic-company','MWS-PREP-MILK-0','ML',true,true),('pk-zero','synthetic-company','CARD-9','PIECE',true,true),
 ('pc-cold','synthetic-company','SYN-COLD-LATTE','PIECE',true,false),
 ('pg-greek','synthetic-company','MWS-PREP-GREEK-COFFEE','GR',true,true),
 ('pg-sugar-white','synthetic-company','MWS-PREP-SUGAR-WHITE','GR',true,true),
 ('pg-oat','synthetic-company','MWS-PREP-MILK-OAT','ML',true,true),
 ('pk-greek','synthetic-company','CARD-1','KG',true,true),
 ('pk-sugar','synthetic-company','CARD-2','PIECE',true,true),
 ('pk-hotmilk','synthetic-company','CARD-3','LITER',true,true),
 ('pk-coldmilk','synthetic-company','CARD-4','PIECE',true,true),
 ('pk-oat','synthetic-company','CARD-5','PIECE',true,true),
 ('pk-lid','synthetic-company','CARD-6','PIECE',true,true),
 ('pk-cup','synthetic-company','CARD-7','PIECE',true,true),
 ('pk-other','synthetic-company','CARD-8','PIECE',true,true);
INSERT INTO "StoreProduct" SELECT 'synthetic-store',id,true,1 FROM "Product" WHERE id LIKE 'pk-%' AND id<>'pk-other';
INSERT INTO "StoreProduct" VALUES ('other-store','pk-other',true,1),('synthetic-store','pg-greek',true,1),('synthetic-store','pg-oat',false,1);
INSERT INTO "PreparationModifierConsumption" VALUES ('synthetic-company','pm-sugar','pg-sugar-white',8,'GR','FIXED');
INSERT INTO "PreparationRecipeLine" VALUES
 ('synthetic-company','pc-hot','pg-greek',14,'GR',true),('synthetic-company','pc-hot','pk-hotmilk',50,'ML',true),('synthetic-company','pc-hot','pk-cup',1,'PCS',true),
 ('synthetic-company','pc-cold','pk-coldmilk',150,'ML',true),('synthetic-company','pc-cold','pk-lid',1,'PCS',true),
 ('synthetic-company','pc-freddo','pk-coldmilk',150,'ML',true),('synthetic-company','pg-zero','pk-zero',1500,'ML',false),
 ('synthetic-company','pg-greek','pk-greek',1000,'GR',false),('synthetic-company','pg-sugar-white','pk-sugar',1000,'GR',false),
 ('synthetic-company','pg-sugar-white','pk-other',1000,'GR',false),
 ('synthetic-company','ci-milk','pk-hotmilk',1000,'ML',false),('synthetic-company','ci-milk','pk-coldmilk',1500,'ML',false),
 ('synthetic-company','pg-oat','pk-oat',1000,'ML',false),('synthetic-company','pk-lid','pk-lid',100,'PCS',false);
`;
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'";
function scenario(label,productId,quantities,choices,expectedRows,deltas){
  const prep=quantities.map((quantity,i)=>({productId,quantity,modifiers:(choices[i]||[]).map(id=>({id})),note:'split '+i}));
  const audit={saleId:'synthetic-sale',items:quantities.map(quantity=>({productId,quantity,overrideReason:'PREPARATION:synthetic-batch'}))};
  const insert=`INSERT INTO "StoreOperatorAudit" VALUES ('synthetic-company','synthetic-store','POS_SALE_COMPLETED',${literal(audit)})`;
  const check=phase=>`DO $$ BEGIN
    IF (SELECT count(*) FROM "PreparationStockConsumption")<>${expectedRows} OR (SELECT count(*) FROM "StockMovement")<>${expectedRows} OR EXISTS(SELECT 1 FROM "StorePreparationBatch" WHERE status<>'CONSUMED')
      THEN RAISE EXCEPTION '${label} ${phase}: wrong ledger rows or status'; END IF;
    ${Object.entries(deltas).map(([id,q])=>`IF (SELECT 1-"currentStock" FROM "StoreProduct" WHERE "productId"='${id}') IS DISTINCT FROM ${q}::numeric
      OR (SELECT COALESCE(sum(quantity),0) FROM "PreparationStockConsumption" WHERE "ingredientProductId"='${id}') IS DISTINCT FROM ${q}::numeric
      OR (SELECT COALESCE(-sum(quantity),0) FROM "StockMovement" WHERE "productId"='${id}') IS DISTINCT FROM ${q}::numeric
      THEN RAISE EXCEPTION '${label} ${phase}: ${id} stock, ledger and movements differ'; END IF;`).join('\n')}
    END $$; SELECT 'PASS ${label} ${phase}' AS result`;
  return [`UPDATE "StoreProduct" SET "currentStock"=1; TRUNCATE "StoreOperatorAudit","StorePreparationBatch","PreparationStockConsumption","StockMovement"`,
    `INSERT INTO "StorePreparationBatch" (id,"companyId","storeId","itemsJson") VALUES ('synthetic-batch','synthetic-company','synthetic-store',${literal(prep)})`,
    insert,check('first'),insert,check('replay')];
}
const drink='synthetic-drink', cap='ci-cappuccino';
const options=['cm-decaf','cm-extra','cm-almond','cm-ice'];
const rows=[
  ...scenario('single-quantity-two',drink,[2],[[]],1,{'synthetic-ingredient':.036}),
  ...scenario('split-identical-base',drink,[1,1],[[],[]],1,{'synthetic-ingredient':.036}),
  ...scenario('split-distinct-modifiers',drink,[1,1],[['ci-mod-1'],['ci-mod-2']],3,{'synthetic-ingredient':.046}),
  ...scenario('split-same-modifier',drink,[1,1],[['ci-mod-1'],['ci-mod-1']],2,{'synthetic-ingredient':.044}),
  ...scenario('split-coffee-milk-ice',cap,[1,1],[options,options],4,{'ci-beans':0,'ci-decaf':.054,'ci-milk':0,'ci-almond':.14,'ci-ice':.1}),
  ...scenario('split-normal-and-decaf',cap,[1,1],[[],options],7,{'ci-beans':.018,'ci-decaf':.027,'ci-milk':.07,'ci-almond':.07,'ci-ice':.15}),
  // Γενικό υλικό → κάρτα αγοράς, ζάχαρη 1 kg ανά τεμάχιο, ποτήρι ένα προς ένα, και το γενικό μένει ανέπαφο.
  ...scenario('cards-hot',"pc-hot",[2],[['pm-sugar']],4,{'pk-greek':.028,'pg-greek':0,'pk-hotmilk':.1,'pk-cup':2,'pk-sugar':.016}),
  // Κανονικό γάλα: η δόση της συνταγής, μία φορά. Όχι και τα 120 ml του παλιού κανόνα.
  ...scenario('cards-hot-fresh',"pc-hot",[1],[['pm-fresh']],3,{'pk-hotmilk':.05,'ci-milk':0,'pk-greek':.014,'pk-cup':1}),
  // Γάλα βρώμης: κάρτα MWS-PREP-MILK-OAT, αντικαθιστά το γάλα της συνταγής με τη δόση του ροφήματος.
  ...scenario('cards-hot-oat',"pc-hot",[1],[['pm-oat']],3,{'pk-hotmilk':0,'pk-oat':.12,'pk-greek':.014,'pk-cup':1}),
  // Ρόφημα χωρίς δικό του κανόνα: το άλλο γάλα παίρνει τη δόση της συνταγής. Καπάκια 100 ανά συσκευασία.
  ...scenario('cards-cold',"pc-cold",[1],[[]],2,{'pk-coldmilk':.1,'pk-lid':.01}),
  ...scenario('cards-cold-oat',"pc-cold",[1],[['pm-oat']],2,{'pk-coldmilk':0,'pk-oat':.15,'pk-lid':.01}),
  // Κρύο με «ΓΑΛΑ 0%»: η δόση της συνταγής (150 ml), όχι τα 140 του παλιού κανόνα.
  ...scenario('cards-freddo-zero',"pc-freddo",[1],[['pm-zero']],1,{'pk-coldmilk':0,'pk-zero':.1})
];

test('repeated preparation lines keep stock, ledger and movements equal; a replayed sale changes nothing',{skip:!url},()=>{
  assert.ok(statements.some(sql=>sql.includes('FUNCTION mws_consume_preparation_stock_from_pos_audit()')));
  const schema='ci_recipe_'+randomUUID().replaceAll('-','');
  const program=['BEGIN',`CREATE SCHEMA "${schema}"`,`SET LOCAL search_path TO "${schema}", pg_catalog`,ddl,...statements,...rows,'ROLLBACK'].map(s=>s.trim().replace(/;\s*$/,'')+';\n').join('\n');
  const result=spawnSync('psql',['--no-psqlrc','--set=ON_ERROR_STOP=1',url],{input:program,encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,result.stderr||String(result.error));
  assert.equal([...result.stdout.matchAll(/PASS [a-z-]+ (?:first|replay)/g)].length,24);
});

test('a repeated ingredient is summed once per order and the pinned movement trigger stays as is',()=>{
  assert.equal(source.split('pending := pending ||').length-1,6);
  assert.equal(source.split('INSERT INTO "PreparationStockConsumption"').length-1,1);
  assert.match(source,/SUM\(\(x->>'quantity'\)::numeric\)/);
  assert.match(source,/AFTER INSERT ON "PreparationStockConsumption"/);
});
