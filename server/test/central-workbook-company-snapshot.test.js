import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const sheet=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],['00001234','2+1'],['00005678','-20%']]);
const workbook=XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook,sheet,'Synthetic');
const rows=read(XLSX.write(workbook,{bookType:'xlsx',type:'base64'}));
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const stores=[{id:'a',name:'A',companyId:'co-a'},{id:'b',name:'B',companyId:'co-b'}];
const matches=stores.flatMap(s=>rows.map(r=>({storeId:s.id,id:s.id+'-'+r.barcode,barcode:r.barcode,retail:10,name:'Synthetic'})));
for(const [label,nextStores] of [
 ['reassigned company', [{...stores[0],companyId:'co-new'},stores[1]]],
 ['swapped companies', [ {...stores[0],companyId:'co-b'},{...stores[1],companyId:'co-a'}]]
])test('preview snapshot invalidates '+label+' even if UI rows are unchanged',()=>{
 const first=plan(rows,stores,matches,dates);
 const next=plan(rows,nextStores,matches,dates);
 assert.deepEqual(first.preview.items,next.preview.items);
 assert.notDeepEqual([...first.companies].sort(),[...next.companies].sort());
 console.log('OBSERVED',label,'snapshotEqual',first.preview.snapshot===next.preview.snapshot,'ready',next.preview.ready);
 assert.notEqual(first.preview.snapshot,next.preview.snapshot,'must require fresh preview before publishing under changed company grouping');
});
test('same scopes retain stable snapshot; changed retail still invalidates',()=>{
 const a=plan(rows,stores,matches,dates),b=plan(rows,stores.map(s=>({...s})),matches.map(m=>({...m})),{...dates});
 assert.equal(a.preview.snapshot,b.preview.snapshot);assert.equal(a.preview.ready,4);
 assert.equal(a.companies.get('co-a').length,2);assert.equal(a.companies.get('co-b').length,2);
 assert.notEqual(a.preview.snapshot,plan(rows,stores,matches.map((m,i)=>i===0?{...m,retail:12}:m),dates).preview.snapshot);
});
