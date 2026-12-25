import test from 'node:test';
import assert from 'node:assert/strict';
import {remapPosLayoutProducts} from '../src/lib/inventory-merge-pos-layout.js';

const target={id:'keep-id',name:'ΤΣΙΧΛΑ 0,10'},sources=[{id:'old-id',sku:'10997',name:'FINI ΤΣΙΧΛΕΣ ΒΑΜΠΙΡ'}];

test('quick keys, categories and packed categories follow the card that stays',()=>{
 const packed=`ΤΣΙΧΛΕΣ::MWSCHILD::${encodeURIComponent(JSON.stringify([{label:'Χύμα',productCodes:['old-id']}]))}`;
 const layout={quickKeys:[{id:'q1',label:'FINI ΤΣΙΧΛΕΣ ΒΑΜΠΙΡ',productQuery:'old-id',productCodes:['old-id']},{id:'q2',label:'Χύμα',productQuery:'10997',productCodes:['10997']},{id:'q3',label:'ΑΛΛΟ',productCodes:['x']}],
  categories:[{id:'c1',label:'ΤΣΙΧΛΕΣ',categoryName:packed,productCodes:['x','keep-id','old-id','x'],children:[{id:'k',label:'Χύμα',categoryName:'Χύμα::MWSMETA::x,old-id',productCodes:['old-id','y']}]}],audienceSettings:{a:1,b:null,c:true}};
 const before=structuredClone(layout),{layout:next,changed}=remapPosLayoutProducts(layout,sources,target);
 assert.equal(changed,true);assert.deepEqual(layout,before);
 assert.deepEqual(next.quickKeys,[{id:'q1',label:'ΤΣΙΧΛΑ 0,10',productQuery:'keep-id',productCodes:['keep-id']},{id:'q2',label:'Χύμα',productQuery:'keep-id',productCodes:['keep-id']},layout.quickKeys[2]]);
 assert.deepEqual(next.categories[0].productCodes,['x','keep-id','x']);
 assert.equal(next.categories[0].categoryName,packed.replace('old-id','keep-id'));
 assert.deepEqual(next.categories[0].children[0],{id:'k',label:'Χύμα',categoryName:'Χύμα::MWSMETA::x,keep-id',productCodes:['keep-id','y']});
 assert.deepEqual(next.audienceSettings,layout.audienceSettings);
 assert.doesNotMatch(JSON.stringify(next),/old-id/);
});

test('a layout without the merged card stays untouched, also when its SKU appears as plain text',()=>{
 const layout={quickKeys:[{id:'q',label:'10997',productCodes:['x','x']}],categories:[]},result=remapPosLayoutProducts(layout,sources,target);
 assert.equal(result.changed,false);assert.deepEqual(result.layout,layout);
});
