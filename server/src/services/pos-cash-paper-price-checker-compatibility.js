import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const fail=()=>{throw Object.assign(new Error('Reviewed POS cash paper PriceChecker catalogue changed.'),{status:409,code:'POS_CASH_PAPER_PRICE_CHECKER_CATALOGUE_CHANGED'})};
const definitionSha256='90e43e244694283d5d0a13478afe29c06f932c64ffe07b5518cca5540ceac308';
const bytes=readFileSync(new URL('../../../ops/backup/lifecycle/pos-cash-paper-price-checker-compatibility.v1.json',import.meta.url));
if(createHash('sha256').update(bytes).digest('hex')!==definitionSha256)fail();
const definition=JSON.parse(bytes);
const names=definition.tables.map(table=>table.name);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const byName=rows=>[...rows].sort((a,b)=>a.name.localeCompare(b.name));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Metadata only. Incoming references from any schema are included. No business
// rows, schema statements, locks, enrollment or recovery authority are changed.
async function catalogue(tx,schema){
 const read=sql=>tx.$queryRawUnsafe(sql,schema,names);
 const relations=await read(`SELECT c.relname AS name,c.relkind::text AS kind,c.relpersistence::text AS persistence,
   c.relispartition AS partition,c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,
   c.relowner=(SELECT s.relowner FROM pg_class s JOIN pg_namespace sn ON sn.oid=s.relnamespace WHERE sn.nspname=$1 AND s.relname='Store') AS "sameOwner",
   c.relacl::text AS acl,c.reloptions AS options,c.reltablespace=0 AS "defaultTablespace",c.relreplident::text AS "replicaIdentity",
   EXISTS(SELECT 1 FROM pg_inherits i WHERE i.inhparent=c.oid OR i.inhrelid=c.oid) AS inherited,
   EXISTS(SELECT 1 FROM pg_rewrite r WHERE r.ev_class=c.oid AND r.rulename<>'_RETURN') AS rewritten,
   EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) AS policies,
   (c.reltoastrelid=0 OR EXISTS(SELECT 1 FROM pg_class t WHERE t.oid=c.reltoastrelid AND t.relkind='t'
     AND t.relowner=c.relowner AND t.relacl IS NULL AND t.reloptions IS NULL AND t.reltablespace=0)) AS "defaultToast"
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname`);
 const columns=await read(`SELECT c.relname AS "table",a.attname AS name,a.attnum::int AS position,
   format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS "notNull",a.attidentity::text AS identity,a.attgenerated::text AS generated,
   pg_get_expr(d.adbin,d.adrelid) AS "defaultExpression",a.attacl::text AS acl,a.attoptions AS options,
   a.attcollation=t.typcollation AS "defaultCollation",a.attstorage=t.typstorage AS "defaultStorage",a.attcompression::text AS compression,
   COALESCE(a.attstattarget,-1)=-1 AS "defaultStatistics"
   FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_type t ON t.oid=a.atttypid
   LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`);
 const constraints=await read(`SELECT ns.nspname AS schema,t.relname AS "table",c.conname AS name,c.contype::text AS kind,
   c.condeferrable AS "deferrable",c.condeferred AS deferred,c.convalidated AS validated,
   ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n,p) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n ORDER BY k.p) AS columns,
   pns.nspname AS "parentSchema",p.relname AS "parentTable",
   CASE WHEN c.contype='c' THEN pg_get_expr(c.conbin,c.conrelid) END AS expression,
   CASE WHEN c.contype='f' THEN jsonb_build_object(
    'remoteColumns',ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n,p) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.n ORDER BY k.p),
    'onDelete',c.confdeltype::text,'onUpdate',c.confupdtype::text,'match',c.confmatchtype::text) END AS "foreignKey"
   FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=t.relnamespace
   LEFT JOIN pg_class p ON p.oid=c.confrelid LEFT JOIN pg_namespace pns ON pns.oid=p.relnamespace
   WHERE c.contype<>'n' AND ((ns.nspname=$1 AND t.relname=ANY($2::text[])) OR (pns.nspname=$1 AND p.relname=ANY($2::text[])))
   ORDER BY ns.nspname,t.relname,c.conname`);
 const indexes=await read(`SELECT c.relname AS "table",ic.relname AS name,am.amname AS method,
   i.indisprimary AS "primary",i.indisunique AS "unique",i.indisvalid AS valid,i.indisready AS ready,i.indislive AS live,i.indimmediate AS immediate,
   i.indisreplident AS "replicaIdentity",i.indnullsnotdistinct AS "nullsNotDistinct",i.indnkeyatts=i.indnatts AS "noIncludedColumns",
   i.indexprs IS NULL AS "noExpressions",pg_get_expr(i.indpred,i.indrelid) AS predicate,
   ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY k(n,p) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.n ORDER BY k.p) AS columns,
   i.indoption::smallint[] AS options,ic.relowner=c.relowner AS "sameOwner",ic.relacl::text AS acl,ic.reloptions AS "relationOptions",
   ic.reltablespace=0 AS "defaultTablespace",ic.relpersistence::text AS persistence,
   NOT EXISTS(SELECT 1 FROM unnest(i.indcollation::oid[]) WITH ORDINALITY v(oid,p) JOIN unnest(i.indkey::smallint[]) WITH ORDINALITY k(n,p) USING(p)
     JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.n WHERE v.oid<>a.attcollation) AS "defaultCollations",
   NOT EXISTS(SELECT 1 FROM unnest(i.indclass::oid[]) o(oid) JOIN pg_opclass op ON op.oid=o.oid WHERE NOT op.opcdefault) AS "defaultOpclasses"
   FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class ic ON ic.oid=i.indexrelid
   JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_am am ON am.oid=ic.relam
   WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname,ic.relname`);
 const triggers=await read(`SELECT c.relname AS "table",t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
   JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`);
 return {relations,columns,constraints,indexes,triggers};
}

function expectedConstraints(table,schema){
 return [{name:table.name+'_pkey',columns:table.primaryKey,kind:'p'},...(table.unique||[]).map(row=>({...row,kind:'u'})),
  ...(table.checks||[]).map(row=>({...row,kind:'c'})),
  ...(table.foreignKeys||[]).map(({remoteColumns,onDelete='r',...row})=>({...row,kind:'f',parentSchema:schema,foreignKey:{remoteColumns,onDelete,onUpdate:'a',match:'s'}}))]
  .map(row=>({schema,table:table.name,deferrable:false,deferred:false,validated:true,parentSchema:null,parentTable:null,expression:null,foreignKey:null,...row}));
}

function expectedIndexes(table){
 return [{name:table.name+'_pkey',columns:table.primaryKey,primary:true,unique:true},
  ...(table.unique||[]).map(row=>({...row,primary:false,unique:true})),
  ...(table.indexes||[]).map(row=>({...row,primary:false,unique:row.unique===true}))]
  .map(row=>({table:table.name,method:'btree',valid:true,ready:true,live:true,immediate:true,replicaIdentity:false,nullsNotDistinct:false,
   noIncludedColumns:true,noExpressions:true,predicate:null,options:row.columns.map(()=>0),sameOwner:true,acl:null,relationOptions:null,
   defaultTablespace:true,persistence:'p',defaultCollations:true,defaultOpclasses:true,...row}));
}

const canonical=value=>{
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
 return value;
};
const same=(a,b)=>equal(canonical(a),canonical(b));
// Render's managed Postgres stamps columns touched by recent DDL with a single
// internal attribute-version option (pg_attver=<digits>). It is not a storage
// or statistics setting chosen by the app, so only that exact marker is read as
// default options; any other column option still fails closed.
const platformColumnOptions=row=>Array.isArray(row?.options)&&row.options.length===1&&/^pg_attver=\d+$/.test(row.options[0])?{...row,options:null}:row;

// The reports-only profile predates the nullable packaging offset introduced
// by the POS ledger. Project this exact trailing field only for validation,
// keeping the enrolled manifest and its execution permissions intact.
export function reviewedPosCashPaperStoreTransactionColumns(plan, expected, actual){
 const offset=actual.at(-1);
 if(plan.id!==definition.profileId||plan.planHash!==definition.planHash||plan.executionDisabled!==true
  ||actual.length!==expected.length+1||expected.some(([name])=>name==='returnablePackagingOffset')
  ||offset.name!=='returnablePackagingOffset'||offset.type!=='numeric(12,2)'||offset.notNull!==false
  ||offset.identity!==''||offset.generated!==''||offset.defaultExpression!==null)return expected;
 return [...expected,['returnablePackagingOffset','numeric(12,2)',false]];
}

// Purchase-order editing installs both optional measure fields in one ALTER.
export function reviewedPosCashPaperPurchaseOrderLineColumns(plan, expected, actual){
 const measureNames=['printedMeasureUnit','stockMeasureUnit'];
 if(plan.id!==definition.profileId||plan.planHash!==definition.planHash||plan.executionDisabled!==true
  ||actual.length!==expected.length+measureNames.length||expected.some(([name])=>measureNames.includes(name)))return expected;
 const extensions=actual.slice(expected.length);
 if(!extensions.every((column,index)=>column.name===measureNames[index]&&column.type==='text'&&column.notNull===false
  &&column.identity===''&&column.generated===''&&column.defaultExpression===null))return expected;
 return [...expected,...measureNames.map(name=>[name,'text',false])];
}

// Columns that existing features append on their first use. Each entry is the
// exact definition issued by the application. Any subset may be present, always
// after the reviewed columns; every other extra column still fails closed.
const lazyColumns={
 StoreTransaction:[['returnablePackagingOffset','numeric(12,2)'],['sourceRef','text'],['sourceHash','text'],['importedAt','timestamp with time zone']],
 Supplier:[['iban','text']],
 StoreLabelSettings:[['design','text']],
 PaymentDeviceRouteAttempt:[['providerTransactionId','text'],['providerReference','text'],['errorCode','text'],['reconciliationNote','text'],['parentAttemptId','text'],
  ['attemptNo','integer',true,'1'],['resolvedAt','timestamp with time zone'],['updatedAt','timestamp with time zone',true,'now()']]
};
const lazyReviewedColumns=['PaymentDeviceRouteAttempt.providerTransactionId','PaymentDeviceRouteAttempt.parentAttemptId'];
export function reviewedPosCashPaperLazyColumns(plan,name,expected,actual){
 const allowed=lazyColumns[name];
 if(!allowed||plan.id!==definition.profileId||plan.planHash!==definition.planHash||plan.executionDisabled!==true||actual.length<=expected.length)return expected;
 const extensions=actual.slice(expected.length);
 if(new Set(extensions.map(column=>column.name)).size!==extensions.length
  ||!extensions.every(column=>!expected.some(([known])=>known===column.name)&&column.identity===''&&column.generated===''
   &&allowed.some(([known,type,notNull=false,defaultExpression=null])=>known===column.name&&type===column.type&&notNull===column.notNull&&defaultExpression===column.defaultExpression)))return expected;
 return [...expected,...extensions.map(column=>[column.name,column.type,column.notNull])];
}

export async function projectPosCashPaperPriceCheckerCatalogue(tx,plan,schema){
 if(plan?.id!==definition.profileId)return plan;
 if(plan.planHash!==definition.planHash||plan.executionDisabled!==true||typeof schema!=='string'||!schema||schema.length>128
  ||!Array.isArray(plan.knownTables)||!plan.knownColumns||!Array.isArray(plan.preservedOperationalTables)
  ||!(plan.nodes instanceof Map)||!Array.isArray(plan.ordered))fail();
 if(names.some(name=>plan.nodes.has(name)||plan.ordered.some(node=>node.name===name)||plan.knownTables.includes(name)||Object.hasOwn(plan.knownColumns,name)))fail();
 const actual=await catalogue(tx,schema);
 if(!Array.isArray(actual.relations)||actual.relations.length>names.length||new Set(actual.relations.map(row=>row.name)).size!==actual.relations.length)fail();
 const present=definition.tables.filter(table=>actual.relations.some(row=>row.name===table.name));
 if(present.length!==actual.relations.length||actual.triggers.length)fail();
 for(const table of present){
  const relation={name:table.name,kind:'r',persistence:'p',partition:false,rls:false,forced:false,sameOwner:true,acl:null,options:null,
   defaultTablespace:true,replicaIdentity:'d',inherited:false,rewritten:false,policies:false,defaultToast:true};
  if(!same(actual.relations.find(row=>row.name===table.name),relation))fail();
  const expected=table.columns.map(([name,type,notNull,defaultExpression],index)=>({table:table.name,name,position:index+1,type,notNull,
   identity:'',generated:'',defaultExpression,acl:null,options:null,defaultCollation:true,defaultStorage:true,compression:'',defaultStatistics:true}));
  if(!same(actual.columns.filter(row=>row.table===table.name).map(platformColumnOptions),expected))fail();
 }
 if(actual.columns.some(row=>!present.some(table=>row.table===table.name)))fail();
 const constraints=present.flatMap(table=>expectedConstraints(table,schema));
 const indexes=present.flatMap(expectedIndexes);
 if(!same(byName(actual.constraints),byName(constraints))||!same(byName(actual.indexes),byName(indexes)))fail();
 const presentNames=present.map(table=>table.name);
 const knownColumns={...plan.knownColumns};
 for(const table of present)knownColumns[table.name]=table.columns.map(([name,type,notNull])=>[name,type,notNull]);
 // The enrolled logical plan is untouched. Only this local validation view
 // includes exact, already-present non-owning operational tables. The ordinary
 // validator still rejects every unknown relation and every missing base table.
 return {...plan,knownTables:[...plan.knownTables,...presentNames],knownColumns,
  reviewedColumns:[...(plan.reviewedColumns||[]),...lazyReviewedColumns,...present.flatMap(table=>table.columns.map(([column])=>table.name+'.'+column))],
  preservedOperationalTables:[...plan.preservedOperationalTables,...presentNames],
  posPriceCheckerCompatibility:{format:definition.format,definitionSha256,catalogueSha256:digest(canonical(actual)),preservedTables:presentNames,
   enrolledPlanHash:plan.planHash,executionEnabled:false}};
}
