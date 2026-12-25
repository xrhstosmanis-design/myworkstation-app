import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const encode=sheet=>{const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Synthetic');return XLSX.write(book,{bookType:'xlsx',type:'base64'})};
const stores=[{id:'a',name:'A',companyId:'co-a',generation:'32'},{id:'b',name:'B',companyId:'co-b',generation:'82'}];
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const matches=stores.map(s=>({storeId:s.id,id:s.id+'-target',barcode:'00001234',retail:10,name:'Synthetic'}));
function sheetWithArray(){
 const ws=XLSX.utils.aoa_to_sheet([['Notes','Barcode','Προσφορά'],['legacy','00001234','-20%']]);
 // Formula anchor is in an extra ignored column. Its cached results in the
 // required columns have .F but no .f and can masquerade as literal values.
 XLSX.utils.sheet_set_array_formula(ws,'A2:C2','{"legacy","00001234","-20%"}');
 for(const [cell,value] of [['A2','legacy'],['B2','00001234'],['C2','-20%']]){ws[cell].t='s';ws[cell].v=value}
 return ws;
}
function sheetWithBlankFormula(){
 const ws=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],['00001234','-20%'],['','']]);
 ws.A3={t:'s',v:'',f:'IF(TRUE,"","00009999")'};ws.B3={t:'s',v:'',f:'IF(TRUE,"","-30%")'};
 return ws;
}
for(const [label,sheet] of [['array-formula cached followers outside anchor',sheetWithArray()],['formulas on superficially-empty row',sheetWithBlankFormula()]]){
 test('reject '+label+' before any ready store batch',()=>{
  let parsed,err;try{parsed=read(encode(sheet))}catch(e){err=e}
  if(parsed){const result=plan(parsed,stores,matches,dates);console.log('OBSERVED',label,'ready',result.preview.ready,'batches',[...result.companies].length)}
  assert.equal(err?.status,400);
 });
}
test('literal values and genuinely empty rows stay valid; selected-store scope and generation still bind preview',()=>{
 const ws=XLSX.utils.aoa_to_sheet([['Notes','Barcode','Προσφορά'],['legacy','00001234','-20%'],['','','']]);
 const rows=read(encode(ws));assert.equal(rows.length,1);
 const first=plan(rows,stores,matches,dates);assert.equal(first.preview.ready,2);
 assert.deepEqual([...first.companies].map(([company,items])=>[company,items.map(x=>[x.storeIds,x.productIds])]),[['co-a',[[['a'],['a-target']]]],['co-b',[[['b'],['b-target']]]]]);
 const changed=plan(rows,[{...stores[0],generation:'33'},stores[1]],matches,dates);assert.notEqual(first.preview.snapshot,changed.preview.snapshot);
});
