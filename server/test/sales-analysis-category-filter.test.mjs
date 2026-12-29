import test from 'node:test';
import assert from 'node:assert/strict';
import {salesCategoryOptions,filterSalesByCategory} from '../../client/src/components/backoffice/salesCategoryFilter.js';
const items=[
 {name:'ΤΥΧΕΡΗ ΣΑΚΟΥΛΑ',categoryName:'Παιχνίδια και συλλεκτικά',subcategoryName:'Παιχνίδια και συλλεκτικά',salesQuantity:8,grossSales:64},
 {name:'καρτες φιφα 365',categoryName:'Παιχνίδια και συλλεκτικά',subcategoryName:null,salesQuantity:29,grossSales:37.7},
 {name:'KINDER BUENO',categoryName:'Γλυκά και σνακ',subcategoryName:'Σοκολάτες',salesQuantity:44,grossSales:66},
 {name:'ΧΥΜΑ',categoryName:null,subcategoryName:null,salesQuantity:1,grossSales:1},
];
test('sales analysis category filter: options per category, subcategories only for the chosen one, «Χωρίς κατηγορία» kept', ()=>{
 const all=salesCategoryOptions(items,'');
 assert.equal(all.categories.length,3); assert.deepEqual(all.subcategories,[]);
 assert.ok(all.categories.includes('__none__'));
 const toys=salesCategoryOptions(items,'Παιχνίδια και συλλεκτικά');
 assert.equal(toys.subcategories.length,2);
 assert.deepEqual(filterSalesByCategory(items,'Παιχνίδια και συλλεκτικά','').map(r=>r.name),['ΤΥΧΕΡΗ ΣΑΚΟΥΛΑ','καρτες φιφα 365']);
 assert.deepEqual(filterSalesByCategory(items,'Παιχνίδια και συλλεκτικά','__none__').map(r=>r.name),['καρτες φιφα 365']);
 assert.deepEqual(filterSalesByCategory(items,'__none__','').map(r=>r.name),['ΧΥΜΑ']);
 assert.equal(filterSalesByCategory(items,'','').length,4);
});
