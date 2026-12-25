import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const sheet=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],['00001234','-20%'],['00005678','2+1']]);
const workbook=XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook,sheet,'Synthetic');
const rows=read(XLSX.write(workbook,{bookType:'xlsx',type:'base64'}));
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const stores=[{id:'a',name:'A',companyId:'co-a'},{id:'b',name:'B',companyId:'co-b'}];
const matches=stores.flatMap(s=>rows.map(r=>({storeId:s.id,id:s.id+'-'+r.barcode,barcode:r.barcode,retail:10,name:'Synthetic'})));
for (const [label,change] of [
 ['price',m=>({...m,retail:20})],
 ['null price',m=>({...m,retail:null})],
 ['name',m=>({...m,name:'Restored different name'})],
])test('conflicting duplicate mapping fails closed independent of SQL tie order: '+label,()=>{
 const conflict=change(matches[0]);
 for(const list of [[...matches,conflict],[conflict,...matches]]){
  const result=plan(rows,stores,list,dates);
  const unsafeBatch=[...result.companies.values()].flat().some(b=>b.productIds.includes(matches[0].id)&&b.storeIds.includes(matches[0].storeId));
  console.log('OBSERVED',label,'problems',result.preview.problems.length,'ready',result.preview.ready,'unsafeBatch',unsafeBatch);
  assert.ok(result.preview.problems.length>0);
  assert.equal(unsafeBatch,false);
  assert.equal(result.preview.ready,3);
  assert.equal([...result.companies.values()].flat().length,3);
 }
});
test('equivalent duplicate rows retain one deterministic batch and previous snapshot',()=>{
 const first=plan(rows,stores,matches,dates);
 const repeat=plan(rows,stores,[...matches,{...matches[0]}],dates);
 assert.deepEqual(repeat.preview,first.preview);
 assert.deepEqual([...repeat.companies],[...first.companies]);
 assert.equal(repeat.preview.ready,4);
});
