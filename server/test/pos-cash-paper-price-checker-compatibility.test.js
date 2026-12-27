import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {projectPosCashPaperPriceCheckerCatalogue,reviewedPosCashPaperStoreTransactionColumns} from '../src/services/pos-cash-paper-price-checker-compatibility.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';
import {reviewedPosCashPaperLazyColumns} from '../src/services/pos-cash-paper-price-checker-compatibility.js';
import {posCashPaperProfile,priceCheckerNames,loadReviewedWeeklyFixture} from './helpers/pos-cash-paper-compatibility-fixture.js';

const definition=JSON.parse(readFileSync(new URL('../../ops/backup/lifecycle/pos-cash-paper-price-checker-compatibility.v1.json',import.meta.url),'utf8'));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const denied={code:'POS_CASH_PAPER_PRICE_CHECKER_CATALOGUE_CHANGED'};
function plan(){
 const manifest=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile});
 return {...manifest,planHash:hash(manifest),nodes:new Map(manifest.tables.map(node=>[node.name,node])),ordered:manifest.tables,
  preservedOperationalTables:manifest.preservedOperationalTables||[]};
}
function metadata(present=priceCheckerNames){
 const tables=definition.tables.filter(table=>present.includes(table.name));
 return {
  relations:tables.map(table=>({name:table.name,kind:'r',persistence:'p',partition:false,rls:false,forced:false,sameOwner:true,acl:null,options:null,
   defaultTablespace:true,replicaIdentity:'d',inherited:false,rewritten:false,policies:false,defaultToast:true})),
  columns:tables.flatMap(table=>table.columns.map(([name,type,notNull,defaultExpression],i)=>({table:table.name,name,position:i+1,type,notNull,
   identity:'',generated:'',defaultExpression,acl:null,options:null,defaultCollation:true,defaultStorage:true,compression:'',defaultStatistics:true}))),
  constraints:tables.flatMap(table=>[{name:table.name+'_pkey',columns:table.primaryKey,kind:'p'},...(table.unique||[]).map(row=>({...row,kind:'u'}))]
   .map(row=>({schema:'public',table:table.name,...row,deferrable:false,deferred:false,validated:true,parentSchema:null,parentTable:null,expression:null,foreignKey:null}))),
  indexes:tables.flatMap(table=>[{name:table.name+'_pkey',columns:table.primaryKey,primary:true,unique:true},...(table.unique||[]).map(row=>({...row,primary:false,unique:true})),...(table.indexes||[]).map(row=>({...row,primary:false,unique:false}))]
   .map(row=>({table:table.name,method:'btree',valid:true,ready:true,live:true,immediate:true,replicaIdentity:false,nullsNotDistinct:false,noIncludedColumns:true,noExpressions:true,predicate:null,
    options:row.columns.map(()=>0),sameOwner:true,acl:null,relationOptions:null,defaultTablespace:true,persistence:'p',defaultCollations:true,defaultOpclasses:true,...row}))),
  triggers:[]
 };
}
function dbFor(meta){
 const commands=[];
 return {commands,$executeRawUnsafe(){assert.fail('Inspector must never mutate')},async $queryRawUnsafe(sql,...args){
  commands.push(sql);assert.match(sql,/^SELECT /);assert.deepEqual(args,['public',definition.tables.map(table=>table.name)]);
  if(sql.includes('c.reltoastrelid'))return structuredClone(meta.relations);
  if(sql.includes('a.attnum::int AS position'))return structuredClone(meta.columns);
  if(sql.includes('c.condeferrable'))return structuredClone(meta.constraints);
  if(sql.includes('i.indisprimary'))return structuredClone(meta.indexes);
  if(sql.includes('FROM pg_trigger'))return structuredClone(meta.triggers);
  assert.fail('Unexpected metadata query');
 }};
}

test('reviewed native fixture loads both real module levels before the mandatory isolated database boundary',async()=>{
 const weekly=await loadReviewedWeeklyFixture(),chat=await weekly.helpers();
 assert.equal(typeof weekly.v3Fixture,'function');
 for(const name of ['fixture','addCurrentReportSources','seedChat'])assert.equal(typeof chat[name],'function');
 assert.deepEqual(chat.scope,{companyId:'fixture-company',storeId:'target'});
 // A separate process executes the same native entry through Prisma loading.
 // Its cleared DB URL must stop at the existing guard before any SQL is issued.
 const source=`import assert from 'node:assert/strict';
 import {loadReviewedWeeklyFixture} from ${JSON.stringify(new URL('./helpers/pos-cash-paper-compatibility-fixture.js',import.meta.url).href)};
 const weekly=await loadReviewedWeeklyFixture();
 await assert.rejects(weekly.v3Fixture(),{name:'AssertionError',message:'Actual isolated PostgreSQL is mandatory'});
 process.stdout.write('REACHED_ISOLATED_DATABASE_BOUNDARY');`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',timeout:15000,
  env:{...process.env,NODE_ENV:'test',DATABASE_URL:'',TEST_DATABASE_URL:'',DIRECT_URL:''}});
 assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'REACHED_ISOLATED_DATABASE_BOUNDARY');
});

test('independent definition binds the existing canonical target and JS/Python enrolled hashes stay unchanged',()=>{
 const target=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile});
 assert.equal(definition.profileId,target.id);assert.equal(definition.planHash,hash(target));assert.equal(target.executionDisabled,true);
 assert.equal(hash(target),'439d93e4c83c79d332ea42b65bea8758182b553909812833035a798b9d50c43d');
 assert.equal(target.knownTables.length,306);assert.equal(target.tables.length,198);
 assert.ok(priceCheckerNames.every(name=>!target.knownTables.includes(name)&&!target.tables.some(table=>table.name===name)));
 const parent=posCashPaperProfile.replace(/__POS_CASH_PAPERS_V1$/,'');
 assert.equal(hash(selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:parent})),'371d006bfc2bcdc491ef3fdc8d0b4ac68fb6d861520b0f6924a8da1657edc912');
 const python=spawnSync('python3',['-c','import sys,hashlib;sys.path.insert(0,sys.argv[1]);import worker;m=worker.selected_manifest_document({"MWS_STORE_LIFECYCLE_PROFILE":sys.argv[2]});print(hashlib.sha256(worker.compact(m).encode()).hexdigest());assert m["executionDisabled"] is True',fileURLToPath(new URL('../../ops/backup/lifecycle',import.meta.url)),posCashPaperProfile],{encoding:'utf8',timeout:15000,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(python.status,0,python.stderr);assert.equal(python.stdout.trim(),definition.planHash);
});

test('non-target profiles are untouched and target identity or authority drift cannot query the database',async()=>{
 const db={$queryRawUnsafe(){assert.fail('No database query admitted')}};
 for(const profile of ['BASE','BASE__POS_CASH_PAPERS_V1','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3__POS_CASH_PAPERS_V1']){
  const manifest=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:profile});assert.equal(await projectPosCashPaperPriceCheckerCatalogue(db,manifest,'public'),manifest);
 }
 for(const patch of [{planHash:'0'.repeat(64)},{executionDisabled:false},{knownTables:null},{nodes:new Map([['PriceCheckerFridge',{}]])}])await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(db,{...plan(),...patch},'public'),denied);
});

test('zero, every singleton, independent lazy subsets and all seven project only present reviewed physical tables',async()=>{
 const cases=[[],...priceCheckerNames.map(name=>[name]),['PriceCheckerCatalogPrice','PriceCheckerFridgeTransfer'],priceCheckerNames];
 for(const present of cases){
  const original=plan(),before=structuredClone(original),db=dbFor(metadata(present));
  const projected=await projectPosCashPaperPriceCheckerCatalogue(db,original,'public');
  assert.notEqual(projected,original);assert.deepEqual(original,before);assert.equal(projected.nodes,original.nodes);assert.equal(projected.ordered,original.ordered);
  assert.equal(projected.planHash,original.planHash);assert.equal(projected.executionDisabled,true);assert.equal(projected.knownTables.length,306+present.length);
  assert.deepEqual(projected.posPriceCheckerCompatibility.preservedTables,priceCheckerNames.filter(name=>present.includes(name)));
  for(const name of priceCheckerNames)assert.equal(projected.knownTables.includes(name),present.includes(name));
  assert.equal(db.commands.length,5);
  projected.databaseReferences=new Map();assert.ok(projected.databaseReferences instanceof Map,'ordinary validator can bind its derived references');
 }
});

test('catalogue relation, ordered column, constraints, indexes and executable drift are rejected before projection',async()=>{
 const cases=[
  ['relations',0,'kind','v'],['relations',0,'persistence','u'],['relations',0,'partition',true],['relations',0,'rls',true],['relations',0,'forced',true],
  ['relations',0,'sameOwner',false],['relations',0,'acl','{PUBLIC=r}'],['relations',0,'options',['fillfactor=70']],['relations',0,'defaultTablespace',false],
  ['relations',0,'inherited',true],['relations',0,'rewritten',true],['relations',0,'policies',true],['relations',0,'defaultToast',false],
  ['columns',0,'type','uuid'],['columns',0,'notNull',false],['columns',0,'position',2],['columns',0,'identity','a'],['columns',0,'generated','s'],
  ['columns',0,'defaultExpression',"'unreviewed'::text"],['columns',0,'acl','{PUBLIC=r}'],['columns',0,'options',['n_distinct=1']],
  ['columns',0,'defaultCollation',false],['columns',0,'defaultStorage',false],['columns',0,'compression','p'],['columns',0,'defaultStatistics',false],
  ['constraints',0,'kind','f'],['constraints',0,'deferrable',true],['constraints',0,'validated',false],['constraints',0,'columns',['storeId']],
  ['indexes',0,'valid',false],['indexes',0,'ready',false],['indexes',0,'live',false],['indexes',0,'immediate',false],['indexes',0,'noIncludedColumns',false],
  ['indexes',0,'noExpressions',false],['indexes',0,'sameOwner',false],['indexes',0,'defaultOpclasses',false],['indexes',0,'defaultCollations',false],
  ['indexes',0,'nullsNotDistinct',true],['indexes',0,'options',[1,0,0]],['indexes',0,'predicate','true']
 ];
 for(const [group,index,key,value] of cases){const changed=metadata();changed[group][index][key]=value;await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(dbFor(changed),plan(),'public'),denied,group+'.'+key)}
 for(const group of ['relations','columns','constraints','indexes','triggers']){
  const changed=metadata();changed[group].push({name:'unreviewed',table:'PriceCheckerFridge',schema:'foreign'});await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(dbFor(changed),plan(),'public'),denied,group+' extra');
 }
 const missing=metadata();missing.columns.pop();await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(dbFor(missing),plan(),'public'),denied);
 const incoming=metadata();incoming.constraints.push({name:'external_fk',table:'ForeignTable',schema:'foreign',kind:'f',parentSchema:'public',parentTable:'PriceCheckerFridge'});
 await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(dbFor(incoming),plan(),'public'),denied);
});

test('only the managed pg_attver column marker is read as default column options',async()=>{
 const stamped=metadata([...priceCheckerNames,'PurchasePackRepair']);
 for(const column of stamped.columns)if(column.table==='PurchasePackRepair')column.options=['pg_attver=662179976152'];
 const projected=await projectPosCashPaperPriceCheckerCatalogue(dbFor(stamped),plan(),'public');
 assert.ok(projected.knownTables.includes('PurchasePackRepair'));
 for(const options of [['pg_attver=1','n_distinct=1'],['pg_attver=abc'],['n_distinct=1'],['pg_attver=']]){
  const changed=metadata([...priceCheckerNames,'PurchasePackRepair']);changed.columns.find(row=>row.table==='PurchasePackRepair').options=options;
  await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(dbFor(changed),plan(),'public'),denied,JSON.stringify(options));
 }
});

test('reports-only cash paper validation permits just the reviewed nullable packaging offset',()=>{
 const enrolled=plan();
 const expected=enrolled.knownColumns.StoreTransaction;
 const actual=expected.map(([name,type,notNull])=>({name,type,notNull}));
 const offset={name:'returnablePackagingOffset',type:'numeric(12,2)',notNull:false,identity:'',generated:'',defaultExpression:null};
 const review=(columns,profile=enrolled)=>reviewedPosCashPaperStoreTransactionColumns(profile,expected,columns);
 assert.strictEqual(review(actual),expected);
 assert.deepEqual(review([...actual,offset]),[...expected,[offset.name,offset.type,false]]);
 assert.strictEqual(enrolled.knownColumns.StoreTransaction,expected);
 for(const change of [{name:'other'},{type:'numeric(14,2)'},{notNull:true},{defaultExpression:'0'},{identity:'d'},{generated:'s'}]){
  assert.strictEqual(review([...actual,{...offset,...change}]),expected);
 }
 assert.strictEqual(review([...actual,offset,{name:'anotherColumn'}]),expected);
 assert.strictEqual(review([...actual,offset],{...enrolled,executionDisabled:false}),expected);
 assert.strictEqual(review([...actual,offset],{...enrolled,planHash:'wrong'}),expected);
 assert.strictEqual(review([...actual,offset],{...enrolled,id:'BASE'}),expected);
});

// Production startup refuses any relation it does not know. A table that is
// created lazily after a release therefore blocks the NEXT release and restart.
// Declare every new table in the reviewed definition before it can be created.
test('every runtime table is declared for the startup catalogue',()=>{
 const reviewed=new Set([...plan().knownTables,...definition.tables.map(table=>table.name),
  'StoreLifecycleFence','StoreLifecycleExecution','StoreLifecycleTombstone','StoreLifecycleRuntime','PlatformStoreCatalogTransferAudit','CashPaperPosSubmission','CashPaperPosPhoto']);
 // Created only by a separately reviewed installation with its own catalogue check, never by a route.
 const pending=['SupplierExpectedReceiptAllocation','SupplierExpectedReceiptLine','SupplierExpectedReceiptOperation'];
 const undeclared=new Set();
 const walk=folder=>{for(const entry of readdirSync(folder,{withFileTypes:true})){
  const path=join(folder,entry.name);
  if(entry.isDirectory())walk(path);
  else if(/\.m?js$/.test(entry.name))for(const match of readFileSync(path,'utf8').matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+"(\w+)"/g))if(!reviewed.has(match[1]))undeclared.add(match[1]);
 }};
 for(const folder of ['../src','../scripts'])walk(fileURLToPath(new URL(folder,import.meta.url)));
 assert.deepEqual([...undeclared].sort(),pending);
});

test('every column added at runtime to a reviewed table is declared',()=>{
 const target=plan(),undeclared=new Set();
 const purchaseOrderLine=['printedMeasureUnit','stockMeasureUnit'];
 const lazyTables=['StoreTransaction','Supplier','StoreLabelSettings','PaymentDeviceRouteAttempt'];
 const types={TEXT:'text',TIMESTAMPTZ:'timestamp with time zone',INTEGER:'integer','DECIMAL(12,2)':'numeric(12,2)'};
 const walk=folder=>{for(const entry of readdirSync(folder,{withFileTypes:true})){
  const path=join(folder,entry.name);
  if(entry.isDirectory()){walk(path);continue}
  if(!/\.m?js$/.test(entry.name))continue;
  for(const alter of readFileSync(path,'utf8').matchAll(/ALTER TABLE(?: IF EXISTS)?(?: ONLY)? "(\w+)"([^`;]*)/g)){
   const known=target.knownColumns[alter[1]];if(!known)continue;
   for(const [,name,type,rest] of alter[2].matchAll(/ADD COLUMN(?: IF NOT EXISTS)? "(\w+)" ([A-Z]+(?:\(\d+,\d+\))?)([^,`']*)/g)){
    if(known.some(([column])=>column===name)||alter[1]==='PurchaseOrderLine'&&purchaseOrderLine.includes(name))continue;
    const defaultExpression=/DEFAULT NOW\(\)/.test(rest)?'now()':rest.match(/DEFAULT (\d+)/)?.[1]??null;
    const column={name,type:types[type],notNull:/NOT NULL/.test(rest),identity:'',generated:'',defaultExpression};
    const base=known.map(([knownName,knownType,notNull])=>({name:knownName,type:knownType,notNull}));
    if(!lazyTables.includes(alter[1])||reviewedPosCashPaperLazyColumns(target,alter[1],known,[...base,column])===known)undeclared.add(alter[1]+'.'+name);
   }
  }
 }};
 for(const folder of ['../src','../scripts'])walk(fileURLToPath(new URL(folder,import.meta.url)));
 assert.deepEqual([...undeclared].sort(),[]);
});
