import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
test('mounted Archive selects dependent taxonomy/real VAT, store price payload, horizontal control and explicit merge preview',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid/'}),keys=['window','document','navigator','HTMLElement','Node','Event','IS_REACT_ACT_ENVIRONMENT'],previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/InventoryArchivePanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});
 const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const rows=[{productId:'p1',sku:'1',name:'ONE',salePrice:2,currentStock:0,vatDepartmentName:'Food13'},{productId:'p2',sku:'2',name:'TWO',salePrice:3,currentStock:-1}];
 const archive={items:rows,categories:[],subcategories:[],taxonomy:{categories:[{id:'cat',name:'Food'},{id:'other',name:'Other'}],subcategories:[{id:'sub',categoryId:'cat',name:'Snacks'},{id:'foreign',categoryId:'other',name:'Wrong'}]},vatDepartments:[{id:'dep',description:'Food13',vatRate:13,cashRegisterDepartment:5}],page:1,pages:1,total:2,totals:{}};
 const calls=[],api=async(path,options)=>{calls.push({path,options});if(path.startsWith('/api/inventory-archive?'))return archive;if(path.endsWith('/bulk-card'))return {changed:2};if(path.endsWith('/merge/preview'))return {rows:rows.map(r=>({...r,id:r.productId})),barcodes:[{barcode:'123'}],combinedStock:-1,blockers:['Υπάρχει πρόχειρο παραστατικό με επιλεγμένο είδος.'],blockerDetails:[{message:'Υπάρχει πρόχειρο παραστατικό με επιλεγμένο είδος.',kind:'PURCHASE_DRAFT',entries:[{id:'draft',number:'LAB-DRAFT-01',productId:'p2'}],hasMore:false}],previewHash:'a'.repeat(64)};throw Error(path)};
 const root=createRoot(document.getElementById('root')),button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text),field=text=>[...document.querySelectorAll('.ia-modal label')].find(l=>l.firstChild?.textContent===text)?.querySelector('select,input');
 const change=async(el,value)=>act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));if(el.tagName==='INPUT')el.dispatchEvent(new dom.window.Event('input',{bubbles:true}))});
 try{
 await act(async()=>root.render(React.createElement(module.exports.default,{api,storeId:'A',stores:[{id:'A',name:'LAB'}],onClose(){}})));
 assert.ok(document.querySelector('input[aria-label="Οριζόντια κύλιση ειδών"]'));assert.match(document.querySelector('.ia-row.head').textContent,/Τμήμα ΦΠΑ/);assert.match(document.querySelector('.ia-row.data').textContent,/Food13/);
 await act(async()=>document.querySelector('.ia-row.head input[type=checkbox]').click());await act(async()=>button('Ομαδική διόρθωση').click());
 await change(field('Κατηγορία'),'cat');assert.ok([...field('Υποκατηγορία').options].some(o=>o.value==='sub'));assert.ok(![...field('Υποκατηγορία').options].some(o=>o.value==='foreign'));
 await change(field('Υποκατηγορία'),'sub');await change(field('Τμήμα ΦΠΑ'),'dep');await change(field('Αλλαγή λιανικής'),'INCREASE_PERCENT');await change(field('Ποσοστό %'),'10');await act(async()=>button('Καταχώρηση').click());
 const payload=JSON.parse(calls.find(c=>c.path.endsWith('/bulk-card')).options.body);assert.equal(payload.storeId,'A');assert.equal(payload.categoryId,'cat');assert.equal(payload.subcategoryId,'sub');assert.equal(payload.vatDepartmentId,'dep');assert.equal(payload.vatRate,13);assert.equal(payload.priceMode,'INCREASE_PERCENT');assert.equal(payload.priceValue,10);assert.deepEqual(payload.expectedPrices,{p1:2,p2:3});assert.match(payload.requestId,/^[a-f0-9-]{36}$/);
 // Existing price-only save omits the permission (KEEP).
 assert.equal(Object.hasOwn(payload,'allowPosPriceChange'),false);
 await act(async()=>document.querySelectorAll('.ia-row.data > span:nth-child(2) input[type=checkbox]')[1].click());
 await act(async()=>button('Ομαδική διόρθωση').click());assert.equal(field('Αλλαγή τιμής στο POS').value,'KEEP');
 await change(field('Αλλαγή τιμής στο POS'),'YES');await act(async()=>button('Καταχώρηση').click());
 let sent=JSON.parse(calls.filter(c=>c.path.endsWith('/bulk-card')).at(-1).options.body);assert.deepEqual(sent.productIds,['p1']);assert.equal(sent.allowPosPriceChange,true);assert.equal(Object.hasOwn(sent,'priceMode'),false);
 await act(async()=>button('Ομαδική διόρθωση').click());await change(field('Αλλαγή τιμής στο POS'),'NO');await act(async()=>button('Καταχώρηση').click());assert.equal(JSON.parse(calls.filter(c=>c.path.endsWith('/bulk-card')).at(-1).options.body).allowPosPriceChange,false);
 await act(async()=>document.querySelectorAll('.ia-row.data > span:nth-child(2) input[type=checkbox]')[0].click());
 await act(async()=>button('Ομαδική διόρθωση').click());const count=calls.filter(c=>c.path.endsWith('/bulk-card')).length;
 await act(async()=>button('Καταχώρηση').click());assert.equal(calls.filter(c=>c.path.endsWith('/bulk-card')).length,count);
 await change(field('Κατηγορία'),'cat');await change(field('Εφαρμογή άδειας POS'),'ALL');assert.equal(field('Κατηγορία'),undefined);assert.match(document.querySelector('.ia-modal').textContent,/σε όλες τις σελίδες/);
 await act(async()=>button('Καταχώρηση').click());assert.equal(calls.filter(c=>c.path.endsWith('/bulk-card')).length,count);
 await change(field('Αλλαγή τιμής στο POS'),'YES');await act(async()=>button('Καταχώρηση').click());
 sent=JSON.parse(calls.filter(c=>c.path.endsWith('/bulk-card')).at(-1).options.body);assert.equal(sent.allProducts,true);assert.deepEqual(sent.productIds,[]);assert.equal(sent.allowPosPriceChange,true);assert.equal(Object.hasOwn(sent,'categoryId'),false);
 await act(async()=>document.querySelector('.ia-row.head input[type=checkbox]').click());
 await act(async()=>button('Συγχώνευση ειδών').click());await change(field('Είδος που θα κρατηθεί'),'p1');assert.equal(button('Επιβεβαίωση συγχώνευσης').disabled,true);await act(async()=>button('Προεπισκόπηση συγχώνευσης').click());assert.match(document.querySelector('.ia-merge-body').textContent,/Τελικό απόθεμα: -1/);assert.match(document.querySelector('.ia-merge-body [role=alert]').textContent,/LAB-DRAFT-01 · SKU 2/);assert.equal(button('Επιβεβαίωση συγχώνευσης').disabled,true);assert.equal(calls.some(c=>c.path.endsWith('/merge/confirm')),false);
 await act(async()=>root.render(React.createElement(module.exports.default,{api,storeId:'B',stores:[{id:'B',name:'CONTROL'}],onClose(){}})));assert.equal(document.querySelector('.ia-modal'),null);assert.equal(button('Συγχώνευση ειδών').disabled,true);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,d]of previous){if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key]}}
});

test('POS operator merges differently named cards only with the merge grant and can start from a barcode conflict',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid/'}),keys=['window','document','navigator','HTMLElement','Node','Event','IS_REACT_ACT_ENVIRONMENT'],previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/InventoryArchivePanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});
 const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const rows=[{productId:'p1',sku:'1',name:'HARIBO MIX FIZZ',salePrice:1.5,currentStock:0},{productId:'p2',sku:'2',name:'Mix Fizz ζελίνι',salePrice:1.5,currentStock:3}];
 const api=async()=>({items:rows,categories:[],subcategories:[],taxonomy:{categories:[],subcategories:[]},vatDepartments:[],page:1,pages:1,total:2,totals:{}});
 const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text),rights={read:true,edit:true,prices:true,barcodes:true};
 const base={api,storeId:'A',stores:[{id:'A',name:'LAB'}],onClose(){}},C=module.exports.default;let root=createRoot(document.getElementById('root'));
 const render=props=>act(async()=>{root.render(React.createElement(C,{...base,...props}));await new Promise(r=>setTimeout(r,10))});
 const restart=async()=>{await act(async()=>root.unmount());root=createRoot(document.getElementById('root'))};
 try{
  await render({operatorCapabilities:{...rights,merge:false}});await act(async()=>document.querySelector('.ia-row.head input[type=checkbox]').click());assert.equal(button('Συγχώνευση ειδών').disabled,true);
  await restart();await render({operatorCapabilities:{...rights,merge:true}});assert.equal(button('Συγχώνευση ειδών').disabled,true);
  await act(async()=>document.querySelector('.ia-row.head input[type=checkbox]').click());await act(async()=>button('Συγχώνευση ειδών').click());
  assert.match(document.querySelector('.ia-modal').textContent,/Συγχώνευση 2 ειδών/);assert.equal(button('Επιβεβαίωση συγχώνευσης').disabled,true);
  const items=[{id:'p1',name:'HARIBO MIX FIZZ',sku:'1'},{id:'p2',name:'Mix Fizz ζελίνι',sku:'2'}];
  await restart();let handled=0;await render({operatorCapabilities:{...rights,merge:true},initialMerge:items,onInitialMergeHandled(){handled++}});
  assert.ok(handled>=1);assert.match(document.querySelector('.ia-modal').textContent,/HARIBO MIX FIZZ/);
  await restart();await render({operatorCapabilities:{...rights,merge:false},initialMerge:items,onInitialMergeHandled(){}});assert.equal(document.querySelector('.ia-modal'),null);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,d]of previous){if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key]}}
});
