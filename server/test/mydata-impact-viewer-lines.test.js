import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImpactViewerLines,impactViewerSegments} from '../src/lib/mydata-impact-viewer-lines.js';

// Modeled on the impact viewer of ΜΑΝΤΖΙΛΑΣ 00ΠΔΓ 5223 (MARK 400016361824454):
// header label/value list and a two-column key/value table per line.
const rates=new Map([[1,24],[2,13],[3,6],[4,17],[5,9],[6,4],[7,0]]);
const row=(k,v)=>`<tr><td>${k}</td><td>${v}</td></tr>`;
const page=lines=>`<html><head><title>EL081565488_EL802523158_2026-12-12_00ΠΔΓ_5223</title><script>var x="Κωδικός Είδους";</script></head><body>
<h3>Στοιχεία Εκδότη</h3><ul><li>ΑΦΜ <b>081565488</b></li></ul>
<ul><li>Σειρά Παραστατικού</li><li>00ΠΔΓ</li><li>ΑΑ Παραστατικού</li><li>5223</li>
<li>Μοναδικός Αριθμός Καταχώρησης Παραστατικού</li><li>400016361824454</li></ul>
${lines.map(l=>`<table>${Object.entries(l).map(([k,v])=>row(k,v)).join('')}</table>`).join('')}
<h3>Σύνολα</h3><table>${row('Καθαρή Αξία','12,92')}${row('Ποσό ΦΠΑ','0,00')}</table></body></html>`;
const crate={'Κωδικός Είδους':'60009','Περιγραφή Είδους':'ΠΛΑΣΤΙΚΟ ΜΠΥΡΑΣ 500gr','Ποσότητα':'4','Καθαρή Αξία':'12,92','Κατηγορία ΦΠΑ':'7','Ποσό ΦΠΑ':'0,00'};
const ctx={mark:'400016361824454',issuerVat:'081565488',series:'00ΠΔΓ',documentNumber:'5223',groups:[{rate:0,net:12.92,vat:0,category:7}],vatRates:rates};

test('reads label/value line blocks and verifies identity and VAT groups',()=>{
  assert.deepEqual(parseImpactViewerLines(page([crate]),ctx),[
    {description:'ΠΛΑΣΤΙΚΟ ΜΠΥΡΑΣ 500gr',itemCode:'60009',measurementUnit:1,quantity:4,netValue:12.92,vatAmount:0,vatCategory:7}]);
  assert.ok(!impactViewerSegments(page([crate])).includes('var x="Κωδικός Είδους";'));
});

test('reads several lines with 13% VAT and Greek thousands',()=>{
  const soda={'Κωδικός Είδους':'050080','Περιγραφή Είδους':'TSIKI ΣΟΔΑ ΛΕΜ ΚΟΥΤΙ 6PACK 0,33 ML','Ποσότητα':'3','Καθαρή Αξία':'9,89','Κατηγορία ΦΠΑ':'2','Ποσό ΦΠΑ':'1,29'};
  const big={...soda,'Κωδικός Είδους':'050081','Περιγραφή Είδους':'ΚΙΒΩΤΙΟ','Ποσότητα':'1,00','Καθαρή Αξία':'1.000,00','Ποσό ΦΠΑ':'130,00'};
  const lines=parseImpactViewerLines(page([soda,big]),{...ctx,groups:[{rate:13,net:1009.89,vat:131.29,category:2}]});
  assert.deepEqual(lines.map(l=>[l.itemCode,l.quantity,l.netValue,l.vatAmount]),[['050080',3,9.89,1.29],['050081',1,1000,130]]);
});

test('refuses another document, other issuer, totals mismatch or bad VAT',()=>{
  assert.equal(parseImpactViewerLines(page([crate]),{...ctx,mark:'400016361824455'}),null);
  assert.equal(parseImpactViewerLines(page([crate]),{...ctx,issuerVat:'081565489'}),null);
  assert.equal(parseImpactViewerLines(page([crate]),{...ctx,documentNumber:'5224'}),null);
  assert.equal(parseImpactViewerLines(page([crate]),{...ctx,groups:[{rate:0,net:12.93,vat:0,category:7}]}),null);
  assert.equal(parseImpactViewerLines(page([{...crate,'Κατηγορία ΦΠΑ':'2'}]),ctx),null);
  assert.equal(parseImpactViewerLines(page([{...crate,'Καθαρή Αξία':'12.92'}]),ctx),null);
  assert.equal(parseImpactViewerLines('<html></html>',ctx),null);
});

// 30/12/2026 (ΠΤΠ1 8238): the «Εμπορική Προβολή» table prints the column titles «Ποσότητα»,
// «Καθαρή Αξία», «Ποσό ΦΠΑ» before the lines; each line then starts with «ΑΑ Γραμμής».
test('column titles of the commercial table do not join the first line',()=>{
  const titles=`<table><tr><th>Κωδικός</th><th>Περιγραφή</th><th>Ποσότητα</th><th>M.M.</th><th>Καθαρή Αξία</th><th>Σύνολο Εκπτώσεων</th><th>Ποσό ΦΠΑ</th><th>13,00%</th></tr></table>`;
  const numbered=lines=>lines.map((l,i)=>({'ΑΑ Γραμμής':String(i+1),...l}));
  const soda={'Κωδικός Είδους':'050080','Περιγραφή Είδους':'ΣΟΔΑ ΔΟΚΙΜΗΣ','Ποσότητα':'3,0000','Καθαρή Αξία':'9,89','Κατηγορία ΦΠΑ':'2','Ποσό ΦΠΑ':'1,29'};
  const cola={...soda,'Κωδικός Είδους':'050081','Περιγραφή Είδους':'ΚΟΛΑ ΔΟΚΙΜΗΣ','Ποσότητα':'6,0000','Καθαρή Αξία':'7,95','Ποσό ΦΠΑ':'1,03'};
  const html=page(numbered([soda,cola])).replace('<table>',titles+'<table>');
  const groups=[{rate:13,net:17.84,vat:2.32,category:2}];
  assert.deepEqual(parseImpactViewerLines(html,{...ctx,groups})?.map(l=>[l.itemCode,l.quantity,l.netValue,l.vatAmount]),
    [['050080',3,9.89,1.29],['050081',6,7.95,1.03]]);
  // Without «ΑΑ Γραμμής» the titles still make the page unreadable, as before.
  assert.equal(parseImpactViewerLines(page([soda,cola]).replace('<table>',titles+'<table>'),{...ctx,groups}),null);
  // Totals are still checked.
  assert.equal(parseImpactViewerLines(html,{...ctx,groups:[{rate:13,net:17.85,vat:2.32,category:2}]}),null);
});
