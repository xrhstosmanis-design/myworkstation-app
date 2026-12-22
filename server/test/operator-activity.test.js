import test from 'node:test';
import assert from 'node:assert/strict';
import {readOperatorActivity} from '../src/services/operator-activity.js';
import {operatorActivityLabel} from '../../shared/operator-activity.mjs';

const owner={id:'o',companyId:'a',role:'OWNER',tokenType:'BACKOFFICE_USER',sessionId:'q'};
function fixture(sources={}){
  const sqls=[];
  const db={company:{findFirst:async()=>({id:'a'})},$queryRaw:async(parts,...values)=>{const sql=parts.join('?');
    if(sql.includes('"UserSession"'))return [{id:'o',companyId:'a',role:'OWNER',fullName:'Owner'}];
    sqls.push({sql,values});assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER)\b/);assert.ok(sql.includes('to_regclass')||values.includes('a'),'every read is bound to the company');
    if(sql.includes('FROM "BackofficeStaffAccount"'))return [{id:'u',fullName:'Μαρία'}];
    if(sql.includes('FROM "Store" '))return [{id:'s',name:'Κατάστημα'}];
    if(sql.includes('to_regclass'))return [{operator:true,workforce:true,transactions:true,postings:true}];
    if(sql.includes('FROM "Product"'))return [{id:'p',name:'Νερό'}];
    if(sql.includes('FROM "PurchaseOrder" o'))return [{id:'order',invoiceNumber:'4471',supplierName:'COSMOS'}];
    if(sql.includes("'INVOICE_POSTED'"))return (sources.POSTING||[]).map(row=>({kind:'STORE',event:'INVOICE_POSTED',actorId:'u',storeId:'s',...row}));
    const kind=/SELECT '([A-Z]+)' AS "kind"/.exec(sql)[1];assert.ok(values.some(value=>Array.isArray(value)&&value.includes('u')),'only operators');
    return (sources[kind]||[]).map(row=>({kind,actorId:'u',storeId:'s',detail:{},...row}));}};
  return {db,sqls};
}
const range={from:'2026-12-20',to:'2026-12-22'};

test('operator history merges every source newest first and never returns raw details',async()=>{
  const {db}=fixture({STAFF:[{id:'1',event:'OWNER_PRODUCT_CHANGE_REQUESTED',createdAt:'2026-12-22T10:00:00Z',detail:{capability:'products.destroy',method:'POST',path:'/api/owner-products/p/destruction',fields:['secretField']}}],
    STORE:[{id:'2',event:'PURCHASE_ORDER_DELETED',createdAt:'2026-12-22T11:00:00Z',detail:{documentNumber:'77',phone:'6900000000'}}],
    TRANSACTION:[{id:'3',event:'SUPPLIER_PAYMENT',createdAt:'2026-12-21T09:00:00Z',detail:{amount:'230.00',supplierName:'COSMOS',reversed:true}}]});
  const result=await readOperatorActivity(db,owner,range);
  assert.deepEqual(result.items.map(item=>[item.label,item.status,item.subject,item.amount]),[['Διαγραφή πρόχειρου τιμολογίου','RECORDED',null,null],['Καταστροφή / φύρα είδους','REQUESTED','Νερό',null],['Πληρωμή προμηθευτή','REVERSED','COSMOS',230]]);
  assert.doesNotMatch(JSON.stringify(result),/secretField|6900000000|owner-products/);assert.equal(result.nextBefore,null);
});
test('a full page keeps same-instant rows together and continues without loss',async()=>{
  const rows=Array.from({length:101},(_,i)=>({id:String(i).padStart(3,'0'),event:'OTHER_EXPENSE',createdAt:new Date(Date.UTC(2026,11,22,10)-Math.floor(i/3)*1000).toISOString()}));
  const result=await readOperatorActivity(fixture({TRANSACTION:rows}).db,owner,range);
  assert.equal(result.items.length,99);assert.equal(result.nextBefore,result.items.at(-1).at);
});
test('operators, other tenants and wide or malformed ranges are refused before any history read',async()=>{
  const {db,sqls}=fixture();
  await assert.rejects(readOperatorActivity(db,{...owner,staffAccess:true},range),{status:403});
  for(const query of [{from:'x',to:'y'},{...range,extra:'1'},{from:'2026-12-22',to:'2026-12-20'},{from:'2026-01-01',to:'2026-12-22'}])await assert.rejects(readOperatorActivity(db,owner,query),{status:400});
  for(const query of [{...range,storeId:'foreign'},{...range,userId:'foreign'}])await assert.rejects(readOperatorActivity(db,owner,query),{status:404});
  assert.ok(sqls.every(({sql})=>!sql.includes('"BackofficeStaffAudit"')));
});
test('labels stay readable for unknown events',()=>{assert.equal(operatorActivityLabel('STORE','SOMETHING_NEW'),'Άλλη ενέργεια');assert.equal(operatorActivityLabel('WORKFORCE','inventory.finalize')!=='Άλλη ενέργεια',true)});
test('invoice work is one line per invoice and system side effects are left out',async()=>{
  const {db,sqls}=fixture({STORE:[{id:'1',event:'INVOICE_LINE_CORRECTED',count:24,createdAt:'2026-12-22T10:00:00Z',detail:{orderId:'order'}}],POSTING:[{id:'order:posted',createdAt:'2026-12-22T11:00:00Z',detail:{orderId:'order',totalGross:'120.50'}}]});
  const {items}=await readOperatorActivity(db,owner,{...range,before:'2026-12-22T12:00:00.000Z'});
  assert.deepEqual(items.map(item=>[item.label,item.count,item.subject,item.document,item.amount]),[['Οριστικοποίηση τιμολογίου',1,'COSMOS','4471',120.5],['Διόρθωση γραμμής τιμολογίου',24,'COSMOS','4471',null]]);
  const grouped=sqls.find(({sql})=>sql.includes('FROM "StoreOperatorAudit"'));
  assert.match(grouped.sql,/HAVING max\("createdAt"\)<\?/);assert.ok(grouped.values.some(value=>Array.isArray(value)&&value.includes('PURCHASE_COST_INCREASED')));
});
