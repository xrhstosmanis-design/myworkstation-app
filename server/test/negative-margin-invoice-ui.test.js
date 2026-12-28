import {installExciseAllocation} from '../../client/src/components/commerce/exciseAllocation.js';
import {installInvoiceShelfLabels} from '../../client/src/components/commerce/invoiceShelfLabels.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {invoiceMeasureLabels} from '../../shared/invoice-measured-units.mjs';
import {invoiceMarginNoticeHtml,confirmOrderMargin} from '../../client/src/lib/invoice-margin-warnings.js';
import {installMyDataPrintedEconomicsNotice} from '../../client/src/lib/mydata-printed-economics-notice.mjs';
test('actual invoice FINAL and INVOICED buttons show saved warnings, cancel without writes and ignore closed previews',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'}),w=dom.window,doc=w.document,calls=[];w.localStorage.setItem('user',JSON.stringify({role:'SUPER_ADMIN'}));
 let allowed=false,hold=false,release;
 const data={order:{id:'o',storeId:'s',status:'NEW',supplierId:'sup',invoiceNumber:'FIXTURE'},lines:[{id:'l',productId:'p',description:'Νερό',quantity:1,netAmount:2,grossAmount:2.48,currentSalePrice:1.24,marginVatRate:24}],totals:{net:2,gross:2.48},marginWarnings:[{productId:'p',name:'Νερό',margin:-100}]};
 const fetch=async(path,options={})=>{calls.push({path,options});if(path.includes('marginCheck')&&hold)return new Promise(r=>release=()=>r({ok:true,json:async()=>data}));return {ok:true,json:async()=>path.includes('/report')?{items:[],stores:[],suppliers:[],totals:{}}:data}};
 const source=(await readFile(new URL('../../client/src/components/commerce/installPurchaseOrdersSuite.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,'');
 const alerts=[],confirm=()=>allowed,open=new Function('installExciseAllocation','installInvoiceShelfLabels','installMyDataPrintedEconomicsNotice','invoiceMarginNoticeHtml','confirmOrderMargin','document','window','localStorage','fetch','greeceDateInput','installInvoiceProductMatcher','invoiceMeasureLabels','alert','confirm',source+';return openOrder;')(installExciseAllocation,installInvoiceShelfLabels,installMyDataPrintedEconomicsNotice,invoiceMarginNoticeHtml,opts=>confirmOrderMargin({...opts,confirm}),doc,w,w.localStorage,fetch,()=> '2026-11-29',()=>{},invoiceMeasureLabels,s=>alerts.push(s),confirm);
 const root=doc.querySelector('#root'),tick=()=>new Promise(r=>setTimeout(r,20)),writes=()=>calls.filter(c=>c.options.method==='PATCH');
 try{
  await open(root,'o');assert.ok(doc.querySelector('[data-negative-margin-warning]'));doc.querySelector('[data-finalize]').click();await tick();assert.equal(writes().length,0);assert.ok(calls.some(c=>c.path.includes('marginCheck=true&storeId=s')));
  allowed=true;doc.querySelector('[data-finalize]').click();await tick();assert.equal(writes().length,1);assert.equal(JSON.parse(writes()[0].options.body).status,'FINAL');
  doc.querySelector('.po-modal-overlay')?.remove();data.order.status='FINAL';await open(root,'o');allowed=false;doc.querySelector('[data-invoice]').click();await tick();assert.equal(writes().length,1);
  allowed=true;doc.querySelector('[data-invoice]').click();await tick();assert.equal(writes().length,2);assert.equal(JSON.parse(writes()[1].options.body).status,'INVOICED');
  doc.querySelector('.po-modal-overlay')?.remove();await open(root,'o');hold=true;doc.querySelector('[data-invoice]').click();await tick();doc.querySelector('.po-modal-overlay').remove();release();await tick();assert.equal(writes().length,2);
  assert.ok(!alerts.some(s=>/not defined/.test(s)),alerts.join(';'));
 }finally{w.close()}
});


test('actual matching entry grid displays the same saved negative lines with escaped names',async()=>{
 const source=(await readFile(new URL('../../client/src/components/commerce/installPurchaseOrdersSuite.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,'');
 const dom=new JSDOM('<div></div>',{url:'https://fixture.invalid'});
 const entry=new Function('invoiceMarginNoticeHtml','greeceDateInput','document','window','localStorage',source+';return entryLinesGrid;')(invoiceMarginNoticeHtml,()=> '2026-11-29',dom.window.document,dom.window,dom.window.localStorage);
 const html=entry({order:{status:'NEW'},lines:[],totals:{net:0,gross:0},marginWarnings:[{productId:'p',name:'<img src=x>',margin:-10}]});
 assert.match(html,/data-negative-margin-warning/);assert.match(html,/&lt;img/);assert.ok(!html.includes('<img'));dom.window.close();
});
