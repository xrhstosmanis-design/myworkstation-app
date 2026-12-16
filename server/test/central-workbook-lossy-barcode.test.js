import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const workbook=(value,format)=>{
 const ws=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],[value,'-20%']]);
 if(format)ws.A2.z=format;
 const w=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(w,ws,'Synthetic');
 return XLSX.write(w,{bookType:'xlsx',type:'base64'});
};
const stores=[{id:'a',name:'A',companyId:'co-a'}];
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
for(const [name,value,format,wrongBarcode] of [
 ['fractional numeric displayed rounded',1234.49,'0','1234'],
 ['negative numeric custom absolute display',-1234,'0;0','1234'],
 ['numeric scaled custom thousands display',1234000,'0,','1234']
])test(name+' must reject lossy barcode before planning',()=>{
 const input=workbook(value,format);
 // Show whether unsafe value was accepted into a real planner READY row.
 let parsed;let err;
 try{parsed=read(input)}catch(e){err=e}
 if(parsed){const result=plan(parsed,stores,[{storeId:'a',id:'unintended-product',barcode:wrongBarcode,retail:10,name:'Other product'}],dates);
  console.log('OBSERVED',name,JSON.stringify({input:value,format,parsed,ready:result.preview.ready,plannedProduct:result.preview.items[0]?.productId}));}
 assert.equal(err?.status,400);
});
test('integer and zero-padding remain lossless, long text barcode remains exact',()=>{
 for(const [value,format,expected] of [[1234,'00000000','00001234'],[1234,'0','1234'],['00001234',undefined,'00001234'],['12345678901234567890',undefined,'12345678901234567890']]){
  const parsed=read(workbook(value,format));assert.equal(parsed[0].barcode,expected);
  const p=plan(parsed,stores,[{storeId:'a',id:'intended',barcode:expected,retail:10,name:'Target'}],dates);
  assert.equal(p.preview.ready,1);assert.equal(p.preview.items[0].productId,'intended');
 }
});
