import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePackHint,invoiceLineMargin,invoiceLineCostJump,invoiceCostJumpWarnings} from '../../shared/product-margin-warnings.mjs';
import {confirmOrderMargin,confirmPackOverride,invoiceMarginNoticeHtml,marginWarningText} from '../../client/src/lib/invoice-margin-warnings.js';

test('pack hint reads printed carton sizes conservatively',()=>{
 const cases={'ΑΓΡΑΦΙΩΤΙΚΗ ΚΟΤΟΠΙΤΑ  6ΤΜΧ':6,'COCA COLA 330ML x24':24,'ΜΠΥΡΑ 24Χ330ML':24,'1x6 ΖΑΓΟΡΙ':6,'SCHWEPPES 6P':6,'ΤΕΤΡΑΔΑ 12 ΤΕΜ':12,'COMPLET 3*190G':3,
  'ΝΕΡΟ 500ML':null,'MARLBORO GOLD 100s':null,'AMSTEL 5+1':null,'ΑΛΦΑ 0,5LT ΚΟΥΤΙ':null,'COMPLET 3*190 2% ΝΕΟ':null,'':null,'X 1':null,'ΚΟΥΤΙ 1000ΤΜΧ':null};
 for(const [text,expected] of Object.entries(cases))assert.equal(invoicePackHint(text),expected,text);
});

test('negative margin rows carry the printed pack hint only for single-piece lines',()=>{
 const line={id:'l',productId:'p',description:'COCA COLA 330ML x24',quantity:1,invoiceUnit:'PIECE',netAmount:13.68,currentSalePrice:1,marginVatRate:13};
 assert.equal(invoiceLineMargin(line).packHint,24);
 assert.equal(invoiceLineMargin({...line,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:24}).negative,false);
 assert.equal(invoiceLineMargin({...line,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:6,netAmount:30}).packHint,undefined);
 assert.equal(invoiceLineMargin({...line,description:'COCA COLA 330ML'}).packHint,undefined);
});

test('cost jump flags a product without retail whose piece cost is far above the last purchase',()=>{
 const line={id:'l',productId:'p',productName:'ΑΓΡΑΦΙΩΤΙΚΗ ΚΟΤΟΠΙΤΑ  6ΤΜΧ',description:'ΚΟΤΟΠΙΤΑ 6ΤΜΧ',quantity:6,invoiceUnit:'PIECE',netAmount:58.8,currentSalePrice:0,previousPieceCost:1.63};
 const jump=invoiceLineCostJump(line);
 assert.equal(jump.kind,'COST_JUMP');assert.equal(jump.packHint,6);assert.ok(Math.abs(jump.netCost-9.8)<1e-9);
 for(const x of [{...line,currentSalePrice:2.7},{...line,proposedSalePrice:2.7},{...line,previousPieceCost:null},{...line,previousPieceCost:5},{...line,gift:true},{...line,productId:null},{...line,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:6}])
  assert.equal(invoiceLineCostJump(x),null);
 assert.equal(invoiceCostJumpWarnings({lines:[line,{...line,id:'ok',previousPieceCost:9}]}).length,1);
});

test('typed override is required for hinted rows and plain rows keep the single confirmation',()=>{
 assert.equal(confirmPackOverride([{name:'Νερό',margin:-10}],()=>{throw Error('no prompt')}),true);
 const rows=[{name:'COCA',packHint:24,lineId:'l'}];
 assert.equal(confirmPackOverride(rows,()=>null),false);
 assert.equal(confirmPackOverride(rows,()=>'ok'),false);
 assert.equal(confirmPackOverride(rows,()=>' σωστο '),true);
 assert.equal(confirmPackOverride(rows,()=>'ΣΩΣΤΟ'),true);
 assert.equal(confirmPackOverride(rows,undefined),false);
 assert.match(marginWarningText([{name:'COCA',sku:'C',margin:-50,packHint:24}]),/ΠΡΟΣ ΕΛΕΓΧΟ: μοιάζει συσκευασία των 24/);
});

test('order confirmation offers the pack repair on NEW orders, writes only the hinted lines and stops before posting',async()=>{
 const order={id:'o',storeId:'s'};
 const detail=status=>({order:{...order,status},marginWarnings:[{name:'COCA',margin:-80,lineId:'l1',packHint:24},{name:'Νερό',margin:-5,lineId:'l2'}],
  costJumpWarnings:[{name:'ΚΟΤΟΠΙΤΑ',netCost:9.8,previousPieceCost:1.63,ratio:6,lineId:'l3',packHint:6}]});
 const run=async({status='NEW',answers,promptAnswer='',refresh=async()=>{refreshed++}})=>{
  const calls=[],asked=[];let i=0;refreshed=0;
  const api=async(path,opts={})=>{calls.push({path,...opts});return path.includes('/detail')?detail(status):{ok:true}};
  const result=await confirmOrderMargin({api,order,current:()=>true,confirm:text=>{asked.push(text);return answers[i++]},prompt:()=>promptAnswer,refresh});
  return {result,patches:calls.filter(c=>c.method==='PATCH'),asked};
 };
 let refreshed=0;
 let r=await run({answers:[true]});
 assert.equal(r.result,false);assert.equal(refreshed,1);
 assert.deepEqual(r.patches.map(p=>[p.path,JSON.parse(p.body)]),[['/api/purchase-orders/o/lines/l1',{invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:24}],['/api/purchase-orders/o/lines/l3',{invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:6}]]);
 r=await run({answers:[false,true,true],promptAnswer:'ΣΩΣΤΟ'});assert.equal(r.result,true);assert.equal(r.patches.length,0);assert.equal(r.asked.length,3);
 r=await run({answers:[false,true,true],promptAnswer:'ναι'});assert.equal(r.result,false);
 r=await run({status:'FINAL',answers:[true,true],promptAnswer:'ΣΩΣΤΟ'});assert.equal(r.result,true);assert.equal(r.patches.length,0);assert.equal(r.asked.length,2);
 r=await run({answers:[true,true],promptAnswer:'ΣΩΣΤΟ',refresh:null});assert.equal(r.patches.length,0);assert.equal(r.result,true);
});

test('order notice lists both negative margin and cost jump rows escaped',()=>{
 const html=invoiceMarginNoticeHtml({marginWarnings:[{name:'<b>',margin:-1}],costJumpWarnings:[{name:'<i>',netCost:2,previousPieceCost:0.5,ratio:4,packHint:6}]});
 assert.match(html,/data-negative-margin-warning/);assert.match(html,/data-cost-jump-warning/);assert.ok(!html.includes('<i>')&&!html.includes('<b>'));assert.match(html,/συσκευασία των 6/);
 assert.equal(invoiceMarginNoticeHtml({marginWarnings:[],costJumpWarnings:[]}),'');
});

test('a new product with no retail and no purchase history still gets the soft pack hint and the repair offer',async()=>{
 const {invoicePackHintWarnings}=await import('../../shared/product-margin-warnings.mjs');
 const line={id:'l',productId:'p',productName:'ΑΓΡΑΦΙΩΤΙΚΗ ΚΟΤΟΠΙΤΑ  6ΤΜΧ',description:'ΚΟΤΟΠΙΤΑ 6ΤΜΧ',quantity:6,invoiceUnit:'PIECE',netAmount:58.8,currentSalePrice:0};
 assert.deepEqual(invoicePackHintWarnings({lines:[line]}).map(r=>[r.kind,r.lineId,r.packHint]),[['PACK_HINT','l',6]]);
 for(const x of [{...line,currentSalePrice:2.7},{...line,previousPieceCost:1.6},{...line,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:6},{...line,description:'ΚΟΤΟΠΙΤΑ',productName:'ΚΟΤΟΠΙΤΑ'}])
  assert.equal(invoicePackHintWarnings({lines:[x]}).length,0);
 assert.match(invoiceMarginNoticeHtml({marginWarnings:[],packHintWarnings:[{name:'ΚΟΤΟΠΙΤΑ',packHint:6}]}),/data-pack-hint-warning[\s\S]*κούτα των 6/);
 const calls=[];let refreshed=0;
 const api=async(path,opts={})=>{calls.push({path,...opts});return path.includes('/detail')?{order:{id:'o',storeId:'s',status:'NEW'},marginWarnings:[],costJumpWarnings:[],packHintWarnings:[{name:'ΚΟΤΟΠΙΤΑ',lineId:'l',packHint:6}]}:{ok:true}};
 assert.equal(await confirmOrderMargin({api,order:{id:'o',storeId:'s'},current:()=>true,confirm:()=>true,prompt:()=>{throw Error('no prompt')},refresh:async()=>{refreshed++}}),false);
 assert.equal(refreshed,1);assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
 // Declining the soft hint needs no typed override: there is no cost evidence.
 assert.equal(await confirmOrderMargin({api,order:{id:'o',storeId:'s'},current:()=>true,confirm:()=>false,prompt:()=>{throw Error('no prompt')},refresh:async()=>{}}),true);
});
