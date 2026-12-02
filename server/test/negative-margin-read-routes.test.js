import test from 'node:test';
import assert from 'node:assert/strict';
import pos from '../src/routes/store-pos-catalog.js';
import invoices from '../src/routes/commerce-invoice-draft-approval.js';
import {prisma} from '../src/prisma.js';
const handler=(r,path)=>r.stack.find(x=>x.route?.path===path).route.stack.at(-1).handle;
const posHandler=handler(pos,'/stores/:storeId/margin-warnings'),invoiceHandler=handler(invoices,'/purchases/:documentId/margin-warnings');
const response=()=>({statusCode:200,headers:{},set(k,v){this.headers[k]=v;return this},sendStatus(n){this.statusCode=n;return this},json(v){this.body=v;return this}});
test('actual warning GET handlers preserve existing POS/approval permissions and bounded read-only snapshots',async()=>{
 const original=prisma.$transaction,calls=[];let missing=false;
 prisma.$transaction=async(fn,options)=>{assert.ok(options.timeout<=8000);return fn({$executeRawUnsafe:async sql=>{assert.match(sql,/^SET (TRANSACTION READ ONLY|LOCAL statement_timeout)/);calls.push(sql)},$queryRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push({sql,values});if(sql.includes('FROM flagged) AS total'))return [{total:1,items:[{productId:'p',sku:'N',name:'Νερό',netCost:2}]}];if(sql.includes('FROM "PurchaseDocument" d'))return missing?[]:[{id:'doc',storeId:'s',documentType:'INVOICE'}];if(sql.includes('FROM "PurchaseDocumentLine" l'))return [{id:'l',productId:'p',productName:'Νερό',quantity:1,unit:'PIECE',netAmount:2,currentSalePrice:1.24,marginVatRate:24}];throw Error('Unexpected query')}})};
 const run=async(fn,req)=>{const res=response();let error;await fn(req,res,e=>{error=e});return {res,error}},user={companyId:'c',storeId:'s',role:'OWNER',tokenType:'BACKOFFICE_USER'},req={user,query:{},params:{storeId:'s'},storeOperatorStore:{id:'s',companyId:'c'}};
 try{
  const good=await run(posHandler,req);assert.equal(good.res.body.total,1);assert.equal(good.res.body.items[0].netCost,undefined);assert.equal(good.res.headers['Cache-Control'],'private, no-store');
  const count=calls.length;assert.equal((await run(posHandler,{...req,storeOperatorStore:{id:'other',companyId:'c'}})).res.statusCode,403);assert.equal((await run(posHandler,{...req,storeOperatorStore:{id:'s',companyId:'foreign'}})).res.statusCode,403);assert.equal(calls.length,count);assert.ok((await run(posHandler,{...req,query:{page:'0'}})).error);assert.equal(calls.length,count);
  const invoiceReq={user,params:{documentId:'doc'},query:{storeId:'s'}};assert.equal((await run(invoiceHandler,invoiceReq)).res.body.marginWarnings.length,1);
  for(const actor of [{...user,tokenType:'STORE_OPERATOR'},{...user,role:'CASHIER'},{...user,role:'SUPER_ADMIN'},{...user,storeId:'other'}]){const before=calls.length;assert.equal((await run(invoiceHandler,{...invoiceReq,user:actor})).res.statusCode,403);assert.equal(calls.length,before)}
  missing=true;assert.equal((await run(invoiceHandler,invoiceReq)).error.status,404);
  assert.ok(calls.filter(c=>c.sql?.includes('FROM "PurchaseDocument" d')).every(c=>c.values.includes('c')&&c.values.includes('s')));
 }finally{prisma.$transaction=original}
});
