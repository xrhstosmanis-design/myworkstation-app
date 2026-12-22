import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/middleware/pos-purchase-order-access.js',import.meta.url),'utf8');
const createPosPurchaseOrderAccess=new Function('prisma','requireStoreModule',source.replace(/^import .*;$/gm,'').replaceAll('export ', '')+';return createPosPurchaseOrderAccess;')({},()=>()=>{});

function fixture({orders=true,posAccess=true,orderStore='A',lineOrder='one',role='EMPLOYEE',reopenVersion=0,permissions={}}={}){
 const calls=[],entitlements=[];let granted=orders;
 const db={$queryRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push({sql,values});
  if(sql.includes('StoreOperatorCredential'))return values.includes('co')?[{backofficeMenu:{orders:granted},permissions,posAccess}]:[];
  if(sql.includes('PurchaseOrderLine'))return values.includes(lineOrder)?[{id:'line'}]:[];
  if(sql.includes('PurchaseOrder'))return values.includes(orderStore)&&values.includes('one')?[{id:'one',storeId:orderStore,reopenVersion}]:[];
  throw Error(sql);
 }};
 const guard=createPosPurchaseOrderAccess(db,(req,res,next)=>{entitlements.push(req.params.storeId);next()});
 const run=async({path='/report',method='GET',query={},body={},tokenType='STORE_OPERATOR',companyId='co',baseUrl='/api/purchase-orders',route,params={}}={})=>{
  const req={user:{id:'op',operatorId:'op',storeId:'A',companyId,tokenType,role},path,method,query,body,params,baseUrl,route};
  const res={code:200,status(code){this.code=code;return this},json(body){this.body=body;return this}};let next=false,error;
  await guard(req,res,e=>{if(e)error=e;else next=true});if(error)throw error;return {req,res,next};
 };
 return {run,calls,entitlements,revoke:()=>{granted=false}};
}
test('existing orders checkbox grants employee and manager but neither role grants unchecked access',async()=>{
 for(const role of ['EMPLOYEE','MANAGER']){const yes=fixture({role});const result=await yes.run();assert.equal(result.next,true);assert.equal(result.req.query.storeId,'A');assert.deepEqual(yes.entitlements,['A']);assert.equal(result.req.posPurchaseOrderAccess.storeId,'A');const no=fixture({role,orders:false});assert.equal((await no.run()).res.code,403);assert.equal(no.entitlements.length,0)}
});
test('revocation is read from persisted profile on every request',async()=>{const f=fixture();assert.equal((await f.run({path:'/one/detail'})).next,true);f.revoke();assert.equal((await f.run({path:'/one/detail'})).res.code,403)});
test('cross-store filters/body/orders and mismatched line ids fail before any write handler',async()=>{
 const f=fixture();for(const args of [{query:{storeId:'B'}},{path:'/',method:'POST',body:{storeId:'B'}},{path:'/other/detail'},{path:'/one/lines/line',method:'PATCH'}])assert.equal((await f.run(args)).next,args.path==='/one/lines/line');
 assert.equal((await fixture({orderStore:'B'}).run({path:'/one/detail'})).res.code,404);
 assert.equal((await fixture({lineOrder:'other'}).run({path:'/one/lines/line',method:'PATCH'})).res.code,404);
});
test('draft creation, corrections and normal finalization retain scoped guarded route access',async()=>{
 const f=fixture();for(const args of [{path:'/',method:'POST',body:{storeId:'A'}},{path:'/one',method:'PATCH',body:{status:'FINAL'}},{path:'/one/lines',method:'POST'},{path:'/one/lines/line',method:'PATCH'},{path:'/one/lines/line',method:'DELETE'},{path:'/one/reconcile-ocr-total',method:'POST'}])assert.equal((await f.run(args)).next,true);
});
test('email, central product/barcode management, deletion and unknown routes remain unavailable',async()=>{
 const f=fixture();for(const args of [{path:'/one/email',method:'POST'},{path:'/products/p/barcodes',method:'POST'},{path:'/one/lines/line/product-card',method:'PATCH'},{path:'/one',method:'DELETE'},{path:'/stock-proposal'},{path:'/one/unknown',method:'POST'}])assert.equal((await f.run(args)).res.code,403);
});
test('OCR and assistant access remains scoped, extra barcode write requires existing barcode right',async()=>{
 const f=fixture();for(const tail of ['ocr-lines','ocr-lines/line/search','ocr-lines/line/options','ocr-lines/line/catalog-matches','invoice-assistant/source'])assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/'+tail})).next,true);
 assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/catalog-matches',method:'POST'})).res.code,403);
 assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/resolve-existing',method:'POST',body:{addBarcode:true}})).res.code,403);
 for(const barcodeMode of ['PROVIDED','GENERATED'])assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/create-product',method:'POST',body:{barcodeMode}})).res.code,403);
 assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/other/invoice-assistant/preview',method:'POST'})).res.code,404);
});
test('missing tenant/POS access deny; normal administrative paths remain unchanged',async()=>{assert.equal((await fixture().run({companyId:null})).res.code,403);assert.equal((await fixture().run({companyId:'foreign'})).res.code,403);assert.equal((await fixture({posAccess:false}).run()).res.code,403);const f=fixture({orders:false});assert.equal((await f.run({tokenType:undefined})).res.code,403);assert.equal((await f.run({tokenType:'USER'})).next,true);assert.equal(f.calls.length,1)});

test('product preparation uses existing live POS permission/module checks and guards barcode mutation',async()=>{
 const f=fixture();for(const [tail,method,body] of [['product-proposal','GET',{}],['confirm-product','POST',{barcode:''}]])assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/'+tail,method,body})).next,true);
 assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/confirm-product',method:'POST',body:{barcode:'5200000000001'}})).res.code,403);
 f.revoke();assert.equal((await f.run({baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/confirm-product',method:'POST'})).res.code,403);
});

test('POS operators can read reopened purchases but correction stays in BackOffice',async()=>{
 const f=fixture({reopenVersion:1,role:'MANAGER'});
 assert.equal((await f.run({path:'/one/detail'})).next,true);
 for(const request of [
  {path:'/one',method:'PATCH',body:{status:'FINAL'}},
  {path:'/one/lines',method:'POST'},
  {path:'/one/invoice-assistant/source',baseUrl:'/api/commerce/purchase-orders'}
 ]){
  const result=await f.run(request);
  assert.equal(result.res.code,403);
  assert.equal(result.res.body.code,'POS_ORDERS_REOPEN_DENIED');
 }
});

test('assistant line transfer requires a scoped writable POS draft',async()=>{
 const request={path:'/one/assistant-line-transfer',method:'POST',body:{storeId:'A'}};
 assert.equal((await fixture().run(request)).next,true);
 assert.equal((await fixture().run({...request,body:{storeId:'B'}})).res.code,403);
 assert.equal((await fixture({orderStore:'B'}).run(request)).res.code,404);
 assert.equal((await fixture({reopenVersion:1}).run(request)).res.body.code,'POS_ORDERS_REOPEN_DENIED');
});

test('POS final posting and invoice product taxonomy are independent store permissions',async()=>{
 const post={path:'/one',method:'PATCH',body:{status:'INVOICED'}};
 const update={path:'/one/lines/line',method:'PATCH',body:{productTaxonomy:{categoryId:'category'}}};
 const create={baseUrl:'/api/commerce/purchase-orders',path:'/one/ocr-lines/line/create-product',method:'POST',body:{vatDepartmentId:null}};
 const postOnly=fixture({permissions:{postPurchaseInvoice:true}});
 const taxonomyOnly=fixture({permissions:{editInvoiceProductTaxonomy:true}});
 assert.equal((await postOnly.run(post)).req.posPurchaseOrderAccess.canPostInvoice,true);
 assert.equal((await postOnly.run(update)).res.code,403);
 assert.equal((await postOnly.run(create)).res.code,403);
 assert.equal((await taxonomyOnly.run(post)).res.code,403);
 assert.equal((await taxonomyOnly.run(update)).req.posPurchaseOrderAccess.canEditProductTaxonomy,true);
 assert.equal((await taxonomyOnly.run(create)).next,true);
 assert.equal((await postOnly.run({...post,body:{...post.body,storeId:'B'}})).res.code,403);
 assert.equal((await fixture({reopenVersion:1,permissions:{postPurchaseInvoice:true}}).run(post)).res.body.code,'POS_ORDERS_REOPEN_DENIED');
});

test('initial supplier preview and commit require their own explicit current POS permission',async()=>{
 const requests=[{path:'/one/issuer-supplier-preview',query:{storeId:'A'}},{path:'/one/issuer-supplier',method:'POST',body:{storeId:'A',previewToken:'proof'}}];
 for(const role of ['EMPLOYEE','MANAGER'])for(const request of requests){
  for(const permissions of [{},{supplierPayment:true},{createInvoiceSupplier:'true'},{createInvoiceSupplier:false}])assert.equal((await fixture({role,permissions}).run(request)).res.code,403);
  assert.equal((await fixture({role,permissions:{createInvoiceSupplier:true}}).run(request)).req.posPurchaseOrderAccess.canCreateInvoiceSupplier,true);
 }
 const yes=fixture({permissions:{createInvoiceSupplier:true}});
 for(const request of [{path:'/one/supplier-correction-preview'},{path:'/one/supplier-correction',method:'POST'},{path:'/one/issuer-supplier',method:'GET'},{path:'/one/issuer-supplier-preview',method:'POST'},{path:'/one/issuer-supplier',method:'POST',baseUrl:'/api/commerce/purchase-orders'}])assert.equal((await yes.run(request)).res.code,403);
 for(const options of [{orders:false},{posAccess:false},{orderStore:'B'},{reopenVersion:1}])assert.equal((await fixture({...options,permissions:{createInvoiceSupplier:true}}).run(requests[0])).next,false);
 assert.equal((await yes.run({...requests[1],body:{storeId:'B'}})).res.code,403);
});

test('direct POS invoice label reads require current posting rights and same-store invoice access',async()=>{
 const request={path:'/api/purchase-orders/one/detail',baseUrl:'',route:{path:'/api/purchase-orders/:orderId/detail'},params:{orderId:'one'},query:{shelfLabels:'true',storeId:'A'}};
 const granted=fixture({permissions:{postPurchaseInvoice:true}});
 const allowed=await granted.run({...request,query:{...request.query},params:{...request.params}});
 assert.equal(allowed.next,true);
 assert.equal(allowed.req.posPurchaseOrderAccess.canPostInvoice,true);
 assert.deepEqual(granted.entitlements,['A']);
 assert.equal((await fixture().run(request)).res.code,403);
 assert.equal((await fixture({posAccess:false,permissions:{postPurchaseInvoice:true}}).run(request)).res.code,403);
 assert.equal((await fixture({orderStore:'B',permissions:{postPurchaseInvoice:true}}).run(request)).res.code,404);
 assert.equal((await granted.run({...request,query:{shelfLabels:'true',storeId:'B'}})).res.code,403);
 granted.revoke();
 assert.equal((await granted.run(request)).res.code,403);
});

test('POS supplier correction requires its own live grant within the order store',async()=>{
 const preview={path:'/one/supplier-correction-preview',query:{storeId:'A',supplierId:'target'}};
 const commit={path:'/one/supplier-correction',method:'POST',body:{storeId:'A',supplierId:'target'}};
 for(const request of [preview,commit]){
  const granted=fixture({permissions:{correctInvoiceSupplier:true}});
  assert.equal((await granted.run(request)).next,true);
  granted.revoke();
  assert.equal((await granted.run(request)).res.code,403);
  assert.equal((await fixture({permissions:{createInvoiceSupplier:true}}).run(request)).res.body.code,'POS_INVOICE_SUPPLIER_CORRECTION_DENIED');
  assert.equal((await fixture({permissions:{correctInvoiceSupplier:true},orderStore:'B'}).run(request)).res.code,404);
  assert.equal((await fixture({permissions:{correctInvoiceSupplier:true},reopenVersion:1}).run(request)).res.body.code,'POS_ORDERS_REOPEN_DENIED');
 }
});
test('draft archive requires its explicit POS permission and a same-store draft',async()=>{
 const request={path:'/one/archive',method:'POST',body:{storeId:'A'}};
 for(const permissions of [{},{postPurchaseInvoice:true},{archivePurchaseInvoiceDraft:'true'}]){
  assert.equal((await fixture({permissions,role:'MANAGER'}).run(request)).res.body.code,'POS_INVOICE_ARCHIVE_DENIED');
 }
 const permissions={archivePurchaseInvoiceDraft:true};
 const f=fixture({permissions});
 assert.equal((await f.run(request)).req.posPurchaseOrderAccess.canArchivePurchaseInvoiceDraft,true);
 assert.equal((await f.run({path:'/one/archive',method:'GET'})).res.code,403);
 assert.equal((await f.run({...request,baseUrl:'/api/commerce/purchase-orders'})).res.code,403);
 assert.equal((await f.run({...request,body:{storeId:'B'}})).res.code,403);
 assert.equal((await fixture({permissions,orderStore:'B'}).run(request)).res.code,404);
 assert.equal((await fixture({permissions,reopenVersion:1}).run(request)).res.body.code,'POS_ORDERS_REOPEN_DENIED');
 permissions.archivePurchaseInvoiceDraft=false;
 assert.equal((await f.run(request)).res.body.code,'POS_INVOICE_ARCHIVE_DENIED');
});

test('POS order catalog search requires same-store order and live Orders grant',async()=>{
 const search={path:'/one/catalog-matches',baseUrl:'/api/commerce/purchase-orders',method:'GET',query:{q:'coffee'}};
 const granted=fixture();
 assert.equal((await granted.run(search)).next,true);
 assert.equal((await fixture({orderStore:'B'}).run(search)).res.code,404);
 assert.equal((await fixture({reopenVersion:1}).run(search)).res.code,403);
 assert.equal((await granted.run({...search,method:'POST'})).res.code,403);
 granted.revoke();
 assert.equal((await granted.run(search)).res.code,403);
});

test('POS myDATA prefill grants only the mounted action on a current same-store order',async()=>{
 const route={path:'/documents/mydata/orders/:orderId/prefill'};
 const request={path:'/documents/mydata/orders/one/prefill',baseUrl:'/api/commerce',route,params:{orderId:'one'},method:'POST',body:{storeId:'A'}};
 const granted=fixture();
 assert.equal((await granted.run({...request,params:{...request.params}})).next,true);
 assert.equal((await granted.run({...request,route:undefined})).res.code,403);
 assert.equal((await granted.run({...request,method:'GET'})).res.code,403);
 assert.equal((await granted.run({...request,body:{storeId:'B'}})).res.code,403);
 assert.equal((await fixture({orderStore:'B'}).run(request)).res.code,404);
 assert.equal((await fixture({reopenVersion:1}).run(request)).res.code,403);
 granted.revoke();
 assert.equal((await granted.run(request)).res.code,403);
});

test('retail price changes from an invoice need the posting right on every status',async()=>{
 const change=[{productId:'p',expectedPrice:1,proposedPrice:2}];
 for(const status of ['FINAL','INVOICED'])for(const retailPriceSelections of [change,null,{}]){
  const request={path:'/one',method:'PATCH',body:{status,retailPriceSelections}};
  assert.equal((await fixture().run(request)).res.code,403);
  assert.equal((await fixture({permissions:{postPurchaseInvoice:'true'}}).run(request)).res.code,403);
  assert.equal((await fixture({permissions:{postPurchaseInvoice:true}}).run(request)).next,true);
 }
 assert.equal((await fixture().run({path:'/one',method:'PATCH',body:{status:'FINAL',retailPriceSelections:change}})).res.body.code,'POS_INVOICE_RETAIL_DENIED');
 assert.equal((await fixture().run({path:'/one',method:'PATCH',body:{status:'FINAL',retailPriceSelections:[]}})).next,true);
});
