import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const encode=sheet=>{const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Synthetic');return XLSX.write(book,{bookType:'xlsx',type:'base64'})};
const stores=[{id:'a',name:'A',companyId:'co-a',generation:'32'},{id:'b',name:'B',companyId:'co-b',generation:'82'}];
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const matches=stores.flatMap(s=>['00001234','00009999'].map(b=>({storeId:s.id,id:s.id+'-'+b,barcode:b,retail:10,name:'Synthetic'})));
function sheet(){return XLSX.utils.aoa_to_sheet([['Notes','Barcode','Προσφορά'],['legacy','00001234','-20%'],['stale','00009999','-30%']])}
for(const [label,mutate] of [
 ['hidden stale barcode under merged cells',s=>{s['!merges']=[XLSX.utils.decode_range('B2:B3')]}],
 ['hidden stale offer under merged cells',s=>{s['!merges']=[XLSX.utils.decode_range('C2:C3')]}],
 ['formula-defined barcode header',s=>{s.B1={t:'s',v:'Barcode',f:'IF(TRUE,"Barcode","Notes")'}}],
 ['formula-defined offer header',s=>{s.C1={t:'s',v:'Προσφορά',f:'IF(TRUE,"Προσφορά","Notes")'}}]
]){
 test('reject '+label+' before any ready store batch',()=>{
  const ws=sheet();mutate(ws);let parsed,err;try{parsed=read(encode(ws))}catch(e){err=e}
  if(parsed){const result=plan(parsed,stores,matches,dates);console.log('OBSERVED',label,'ready',result.preview.ready,'batches',[...result.companies].length)}
  assert.equal(err?.status,400);
 });
}
test('literal required inputs and merged ignored notes remain valid; scoped 2 stores and generation bound',()=>{
 const ws=sheet();ws['!merges']=[XLSX.utils.decode_range('A2:A3')];
 const rows=read(encode(ws));assert.equal(rows.length,2);
 const result=plan(rows,stores,matches,dates);assert.equal(result.preview.ready,4);
 assert.deepEqual([...result.companies].map(([company,items])=>[company,items.map(x=>[x.storeIds,x.productIds])]),[['co-a',[[['a'],['a-00001234']],[['a'],['a-00009999']]]],['co-b',[[['b'],['b-00001234']],[['b'],['b-00009999']]]]]);
 const changed=plan(rows,[{...stores[0],generation:'33'},stores[1]],matches,dates);assert.notEqual(result.preview.snapshot,changed.preview.snapshot)
});
