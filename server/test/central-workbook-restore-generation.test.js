import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';
const sheet=XLSX.utils.aoa_to_sheet([['Barcode','Προσφορά'],['00001234','-20%'],['00005678','2+1']]);
const workbook=XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook,sheet,'Synthetic');
const rows=read(XLSX.write(workbook,{bookType:'xlsx',type:'base64'}));
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const stores=[{id:'a',name:'A',companyId:'co-a',generation:'31'},{id:'b',name:'B',companyId:'co-b',generation:'81'}];
const matches=stores.flatMap(s=>rows.map(r=>({storeId:s.id,id:s.id+'-'+r.barcode,barcode:r.barcode,retail:10,name:'Synthetic'})));
for(const [label,nextStores] of [
 ['same-company restore first store', [{...stores[0],generation:'32'},stores[1]]],
 ['same-company restore second store', [stores[0],{...stores[1],generation:'82'}]],
 ['rollback to stale store generation',[{...stores[0],generation:'30'},stores[1]]]
])test('preview snapshot invalidates '+label+' even if every product/retail/plan row is unchanged',()=>{
 const first=plan(rows,stores,matches,dates);
 const next=plan(rows,nextStores,matches,dates);
 assert.deepEqual(first.preview.items,next.preview.items);
 assert.deepEqual([...first.companies],[...next.companies]);
 console.log('OBSERVED',label,'snapshotEqual',first.preview.snapshot===next.preview.snapshot,'ready',next.preview.ready);
 assert.notEqual(first.preview.snapshot,next.preview.snapshot,'old preview may not authorize publish under a new generation even if current request generation is valid');
});
test('same scopes and lifecycle generations retain stable snapshot',()=>{
 const a=plan(rows,stores,matches,dates),b=plan(rows,stores.map(s=>({...s})),matches.map(m=>({...m})),{...dates});
 assert.equal(a.preview.snapshot,b.preview.snapshot);assert.equal(a.preview.ready,4);
});
