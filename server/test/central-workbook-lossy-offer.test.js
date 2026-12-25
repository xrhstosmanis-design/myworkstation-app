import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const workbook=(value,format)=>{
 const ws=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],['00001234',value]]);
 if(format)ws.B2.z=format;
 const w=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(w,ws,'Synthetic');
 return XLSX.write(w,{bookType:'xlsx',type:'base64'});
};
const stores=[{id:'a',name:'A',companyId:'co-a'}];
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const match=[{storeId:'a',id:'expected-product',barcode:'00001234',retail:10,name:'Synthetic'}];
for(const [name,value,format] of [
 ['numeric amount rounded to cents',0.506,'0.00'],
 ['numeric percent rounded to integer',0.204,'0%'],
 ['numeric amount scaled by custom format',1000,'0,'],
 ['numeric cell impersonates gift bundle',30,'"2+1"']
])test(name+' must reject lossy offer before planning',()=>{
 const input=workbook(value,format);
 let parsed,error;
 try{parsed=read(input)}catch(e){error=e}
 if(parsed){const result=plan(parsed,stores,match,dates);
  console.log('OBSERVED',name,JSON.stringify({input:value,format,parsed,ready:result.preview.ready,batch:result.companies.get('co-a')}));}
 assert.equal(error?.status,400);
});
test('exact numeric amounts, exact percentage display, and explicit text bundles remain valid',()=>{
 for(const [value,format,term,type] of [
  [0.50,'0.00',.50,'DISCOUNT_AMOUNT'],[-0.50,'0.00',.50,'DISCOUNT_AMOUNT'],
  [0.29,'0%',29,'DISCOUNT_PERCENT'],[-0.075,'0.0%',7.5,'DISCOUNT_PERCENT'],
  ['-0,50',undefined,.50,'DISCOUNT_AMOUNT'],['-20%',undefined,20,'DISCOUNT_PERCENT'],['2+1',undefined,2,'GIFT']
 ]){
  const parsed=read(workbook(value,format));const rule=parsed[0].rule;
  assert.equal(rule.promotionType==='GIFT'?'GIFT':rule.offerMode,type);
  assert.equal(rule.discountAmount??(type==='GIFT'?rule.saleQuantity:rule.discountPercent),term);
  const p=plan(parsed,stores,match,dates);assert.equal(p.preview.ready,1);assert.equal(p.preview.items[0].productId,'expected-product');
 }
});
