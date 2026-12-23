import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const source=(await readFile(new URL('../../client/src/components/commerce/installPurchaseOrdersSuite.js',import.meta.url),'utf8'))
  .replace(/^import .*;\n/gm,'').replace(/export /g,'');
const line=(productId,currentSalePrice,proposedSalePrice)=>({productId,description:productId,currentSalePrice,proposedSalePrice});

function open(lines,context=null){
  const alerts=[],dom=new JSDOM('<body></body>',{url:'https://fixture.invalid'}),w=dom.window,doc=w.document;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  // jsdom has no dialog form submission: emulate the browser default action.
  const press=value=>{
    const dialog=doc.querySelector('dialog'),event=new w.MouseEvent('click',{bubbles:true,cancelable:true});
    if(dialog.querySelector(`[value="${value}"]:not([type="checkbox"])`).dispatchEvent(event)){dialog.returnValue=value;dialog.dispatchEvent(new w.Event('close'))}
  };
  const choose=new Function('greeceDateInput','document','window','localStorage','alert',source+';return (lines,context)=>{posContext=context;return chooseInvoiceRetailPrices(lines)};')(()=>'2026-12-22',doc,w,w.localStorage,message=>alerts.push(message));
  const result=choose(lines,context);
  return {alerts,dom,w,doc,result,press,box:index=>doc.querySelector(`[name="retailChange"][value="${index}"]`),warning:()=>doc.querySelector('[data-retail-unselected]')};
}

test('an unpriced item is preselected and one press applies it',async()=>{
  const f=open([line('CAMEL',0,4.3)]);
  assert.equal(f.box(0).checked,true);
  f.press('continue');
  assert.deepEqual(await f.result,[{productId:'CAMEL',expectedPrice:0,proposedPrice:4.3}]);
});

test('a stale lower proposal is never preselected and keeping the old price needs a second press',async()=>{
  const f=open([line('HELL',1.5,1)]);
  assert.equal(f.box(0).checked,false);
  assert.match(f.doc.querySelector('li').textContent,/μείωση/);
  f.press('continue');
  assert.ok(f.doc.querySelector('dialog'));
  assert.equal(f.warning().hidden,false);
  assert.match(f.warning().textContent,/1 είδος θα κρατήσει την παλιά τιμή/);
  f.press('continue');
  assert.deepEqual(await f.result,[]);
});

test('ticking after the warning applies the price, and a later change asks again',async()=>{
  const f=open([line('A',3.2,3.3),line('B',2,2.5)]);
  f.press('continue');
  assert.match(f.warning().textContent,/2 είδη θα κρατήσουν/);
  f.box(0).checked=true;f.box(0).dispatchEvent(new f.w.Event('change',{bubbles:true}));
  assert.equal(f.warning().hidden,true);
  f.press('continue');
  assert.match(f.warning().textContent,/1 είδος/);
  f.press('continue');
  assert.deepEqual(await f.result,[{productId:'A',expectedPrice:3.2,proposedPrice:3.3}]);
});

test('select all, cancel and no difference',async()=>{
  const all=open([line('A',3.2,3.3),line('B',2,2.5)]);
  all.doc.querySelector('[data-retail-all]').click();
  all.press('continue');
  assert.equal((await all.result).length,2);
  const cancelled=open([line('A',3.2,3.3)]);
  cancelled.press('cancel');
  assert.equal(await cancelled.result,null);
  const same=open([line('A',3.2,3.2),line('B',2,0)]);
  assert.deepEqual(await same.result,[]);
  assert.equal(same.doc.querySelector('dialog'),null);
});

test('POS without the posting right keeps store prices and says so; holders get the choice',async()=>{
  const denied=open([line('A',3.2,3.3)],{staffCapabilities:null,canPostInvoice:false});
  assert.deepEqual(await denied.result,[]);
  assert.equal(denied.doc.querySelector('dialog'),null);
  assert.match(denied.alerts[0],/Δεν έχεις δικαίωμα/);
  // 23/12/2026: προσωπικό BackOffice χρειάζεται και «Αλλαγή τιμής» (ο server το απαιτεί πλέον).
  const staffDenied=open([line('A',3.2,3.3)],{staffCapabilities:['invoices.approve'],canPostInvoice:false});
  assert.deepEqual(await staffDenied.result,[]);
  assert.equal(staffDenied.doc.querySelector('dialog'),null);
  assert.match(staffDenied.alerts[0],/Δεν έχεις δικαίωμα αλλαγής λιανικής/);
  for(const context of [{staffCapabilities:null,canPostInvoice:true},{staffCapabilities:['invoices.approve','products.price-edit'],canPostInvoice:false}]){
    const allowed=open([line('A',3.2,3.3)],context);
    assert.ok(allowed.doc.querySelector('dialog'));
    assert.equal(allowed.alerts.length,0);
  }
});
