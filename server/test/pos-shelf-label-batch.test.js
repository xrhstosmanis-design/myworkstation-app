import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {writeEan13LabelBatch} from '../../client/src/utils/ean13-label.js';

const name = 'MENTOS ΚΑΡΑΜΕΛΕΣ 160Γ ΜΕ ΦΡΟΥΤΑ ΚΑΙ ΠΟΛΥ ΜΑΚΡΙΑ ΠΕΡΙΓΡΑΦΗ ΓΙΑ ΤΟ ΡΑΦΙ';
const rows = Array.from({length:50}, (_, index) => ({
  barcode:'8723400781011', productName:index === 0 ? name : `Προϊόν ${index + 1}`, price:2.7,
}));

test('50 shelf labels decode before one print and keep the whole description', async () => {
  let html, printCount = 0, completeLast;
  const popup = {document:{open(){}, write(value){html=value;}, close(){}}};
  writeEan13LabelBatch(popup, rows, {widthMm:70, heightMm:38.1}, {printWhenReady:true});
  assert.equal((html.match(/class="label" hidden/g) || []).length, 50);
  assert.match(html, /break-after:page/);
  const drawn = [];
  const images = rows.map((_, index) => ({
    hidden:true, naturalWidth:827, naturalHeight:450,
    decode:() => index === 49 ? new Promise(resolve => {completeLast=resolve;}) : Promise.resolve(),
    removeAttribute(){},
  }));
  const button = {disabled:true, addEventListener(){}};
  const status = {}, body = {dataset:{}};
  const window = {print(){printCount++;}};
  const context = {
    fillRect(){}, measureText(text){return {width:text.length*32};},
    fillText(text){drawn.push(text);},
  };
  const document = {
    querySelectorAll:() => images,
    getElementById:id => id === 'print-label' ? button : status,
    body,
    createElement:() => ({getContext:() => context, toDataURL:() => 'data:image/png;base64,fixture'}),
  };
  const done = vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1], {window, document});
  window.print();
  assert.equal(printCount, 0);
  while (!completeLast) await Promise.resolve();
  assert.equal(button.disabled, true);
  assert.ok(images.every(image => image.hidden));
  completeLast();
  await done;
  assert.equal(body.dataset.labelReady, 'true');
  assert.equal(printCount, 1);
  assert.ok(images.every(image => !image.hidden));
  assert.equal(drawn.slice(0, 2).join(' '), name);
});
