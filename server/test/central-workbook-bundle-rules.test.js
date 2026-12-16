import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {readCentralPromotionWorkbook as read,planCentralPromotionWorkbook as plan} from '../src/services/central-promotion-workbook.js';

const workbook=(rows,change)=>{const ws=XLSX.utils.aoa_to_sheet(rows);if(change)change(ws);const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,ws,'Synthetic');return XLSX.write(w,{bookType:'xlsx',type:'base64'})};
const rows=read(workbook([['Barcode','Προσφορά'],['00001234','2+1'],['00005678','−0,50'],['00009012','-20%']]));
const stores=[{id:'store-a',name:'A',companyId:'company-a'},{id:'store-b',name:'B',companyId:'company-b'}];
const matches=stores.flatMap(s=>rows.map(r=>({storeId:s.id,id:s.id+'-'+r.barcode,barcode:r.barcode,retail:2.5,name:'Synthetic'})));
const dates={validFrom:'2026-12-20T00:00:00Z',validUntil:'2026-12-30T00:00:00Z'};
const existing=(store,index,changes={})=>({...rows[index].rule,storeId:store.id,productId:store.id+'-'+rows[index].barcode,exactPeriod:true,hasGiftProducts:false,validFrom:dates.validFrom,validUntil:dates.validUntil,...changes});
const statuses=p=>Object.fromEntries(p.preview.items.map(i=>[i.storeId+'|'+i.barcode,i.status]));

test('real XLSX ingestion preserves leading zeros, amount/percent/gift terms; batches scoped by company',()=>{
 assert.deepEqual(rows.map(x=>x.barcode),['00001234','00005678','00009012']);
 assert.deepEqual(rows.map(x=>x.rule),[
  {promotionType:'GIFT',discountPercent:100,saleQuantity:2,bonusQuantity:1},
  {promotionType:'LEAFLET',offerMode:'DISCOUNT_AMOUNT',discountAmount:.5},
  {promotionType:'LEAFLET',offerMode:'DISCOUNT_PERCENT',discountPercent:20}
 ]);
 const p=plan(rows,stores,matches,dates);
 assert.equal(p.preview.ready,6);assert.deepEqual(p.preview.problems,[]);
 for(const store of stores){const batch=p.companies.get(store.companyId);assert.equal(batch.length,3);assert.ok(batch.every(x=>x.storeIds.length===1&&x.storeIds[0]===store.id&&x.productIds[0].startsWith(store.id+'-')))}
});

test('same-product gift exact/opt-in partial window remains unchanged and independent across stores',()=>{
 const old=[existing(stores[0],0),existing(stores[1],0,{exactPeriod:false,validUntil:'2026-12-28T00:00:00Z'}),existing(stores[0],1)];
 const p=plan(rows,stores,matches,dates,old,true);
 assert.equal(p.preview.ready,3);assert.deepEqual(p.preview.problems,[]);
 assert.deepEqual(statuses(p),{'store-a|00001234':'EXISTING','store-b|00001234':'KEPT','store-a|00005678':'EXISTING','store-b|00005678':'READY','store-a|00009012':'READY','store-b|00009012':'READY'});
 assert.equal(p.companies.get('company-a').length,1);assert.equal(p.companies.get('company-b').length,2);
 const kept=p.preview.items.find(x=>x.status==='KEPT');
 assert.equal(kept.validUntil,'2026-12-28T00:00:00Z');
 assert.notEqual(p.preview.snapshot,plan(rows,stores,matches,dates,[old[0],{...old[1],validUntil:'2026-12-29T00:00:00Z'},old[2]],true).preview.snapshot);
});

test('different gift quantity or separate gift product conflicts even with opt-in',()=>{
 for(const change of [{saleQuantity:1},{bonusQuantity:2},{hasGiftProducts:true}]){
  const p=plan(rows,stores,matches,dates,[existing(stores[0],0,change)],true);
  assert.equal(p.preview.problems.length,1);assert.equal(statuses(p)['store-a|00001234'],'CONFLICT');
  assert.ok(p.companies.get('company-a').every(batch=>!batch.productIds.includes('store-a-00001234')));
  assert.equal(statuses(p)['store-b|00001234'],'READY');
 }
});

test('equal rounded price is not an equal monetary/percentage promotion term',()=>{
 const p=plan(rows,stores,matches,dates,[existing(stores[0],1,{offerMode:'DISCOUNT_PERCENT',discountAmount:null,discountPercent:20})],true);
 assert.equal(p.preview.items.find(x=>x.storeId==='store-a'&&x.barcode==='00005678').price,2);
 assert.equal(p.preview.problems.length,1);assert.equal(statuses(p)['store-a|00005678'],'CONFLICT');
 assert.equal(statuses(p)['store-b|00005678'],'READY');
});

test('cannot accept barcode formulas, duplicate barcode, or two workbook aliases for the same store product',()=>{
 assert.throws(()=>read(workbook([['Barcode','Προσφορά'],['00001234','2+1']],ws=>{ws.A2.f='"00001234"'})),/barcode/i);
 assert.throws(()=>read(workbook([['Barcode','Προσφορά'],['00001234','2+1'],['00001234','-20%']])),/barcode/i);
 const matchesAlias=matches.map(x=>x.storeId==='store-a'&&x.barcode==='00005678'?{...x,id:'store-a-00001234'}:x);
 const blocked=plan(rows,stores,matchesAlias,dates);
 assert.equal(blocked.preview.problems.length,1);
 assert.equal(blocked.companies.get('company-a').length,2);
 assert.equal(blocked.companies.get('company-b').length,3);
 console.log('SYNTHETIC_PROOF parser/formula/alias, GIFT identical/KEPT/mismatch, amount-vs-percent conflict, scoped company batches');
});
