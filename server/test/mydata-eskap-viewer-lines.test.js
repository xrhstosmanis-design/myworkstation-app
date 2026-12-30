import test from 'node:test';
import assert from 'node:assert/strict';
import {eskapViewerUrl,parseEskapViewerLines} from '../src/lib/mydata-eskap-viewer-lines.js';
import {prefillEmptyDraftsFromEskapViewer} from '../src/routes/commerce-mydata-inbox.js';

// Synthetic page with the layout of www.eskap.gr/invoice/<token> (BAZAAR EXPRESS / ΜΑΡΗΣ 0 11588, 21/12/2026).
const page = rows => `<html><body><div>ESKAP</div><div>Στοιχεία Εκδότη</div><div>BAZAAR EXPRESS</div><div>Α.Φ.Μ.</div><div>046938415</div>
<div>Α/Α Παραστατικού</div><div>Τιμολόγιο Πώλησης</div><div>21/12/2026 08:00:48</div><div>21/12/2026</div><div>0</div><div>11588</div>
<div>Α.Φ.Μ.</div><div>997261585</div>
${['Κωδικός','Περιγραφή','Μ.Μ.','Ποσότητα','Τιμή Μονάδος','Καθαρή Αξία','% Φ.Π.Α.','Αξία Φ.Π.Α.','Συνολική Αξία'].map(h=>`<div>${h}</div>`).join('')}
${rows.map(r=>r.map(c=>`<div>${c}</div>`).join('')).join('\n')}
<div>Ανάλυση ΦΠΑ</div><div>13.00%</div><div>18,62€</div><div>2,42€</div>
<div>Πληρωτέο</div><div>18,62€</div><div>2,42€</div><div>21,04€</div><div>21,04€</div>
<div>Μοναδικός Αριθμός Καταχώρησης Παραστατικού</div><div>400016461048541</div></body></html>`;
const ROWS = [['69029','ΠΟΡΤΟΚΑΛΙΑ ΛΑΝΕΤ ΛΑΚ. ΚΑΤΗΓ:1','ΤΕΜΑΧΙΑ','16.40','13.06€','13,06€','13.00%','1,70€','14,76€'],
  ['69026','ΜΠΑΝΑΝΕΣ DOLE ECUADOR ΚΑΤΗΓ:1','ΤΕΜΑΧΙΑ','3.72','5.56€','5,56€','13.00%','0,72€','6,28€']];
const xmlLines = [{lineNumber:1,quantity:16.4,measurementUnit:1,netValue:13.06,vatAmount:1.7,vatCategory:2},
  {lineNumber:2,quantity:3.72,measurementUnit:1,netValue:5.56,vatAmount:0.72,vatCategory:2}];
const vatRates = new Map([[1,24],[2,13],[3,6]]);
const args = {mark:'400016461048541',issuerVat:'046938415',counterpartVat:'997261585',series:'0',documentNumber:'11588',
  totalNet:18.62,totalVat:2.42,totalGross:21.04,xmlLines,vatRates};

test('eskap page: descriptions and codes for the bare XML rows, in order', () => {
  assert.deepEqual(parseEskapViewerLines(page(ROWS), args), [
    {description:'ΠΟΡΤΟΚΑΛΙΑ ΛΑΝΕΤ ΛΑΚ. ΚΑΤΗΓ:1',itemCode:'69029',measurementUnit:1,quantity:16.4,netValue:13.06,vatAmount:1.7,vatCategory:2},
    {description:'ΜΠΑΝΑΝΕΣ DOLE ECUADOR ΚΑΤΗΓ:1',itemCode:'69026',measurementUnit:1,quantity:3.72,netValue:5.56,vatAmount:0.72,vatCategory:2}]);
});
test('eskap page: identity, row order, quantities and totals must all agree', () => {
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, mark:'400016461048542'}), null);
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, issuerVat:'046938416'}), null);
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, counterpartVat:'801937345'}), null);
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, documentNumber:'11589'}), null);
  assert.equal(parseEskapViewerLines(page([ROWS[1], ROWS[0]]), args), null);
  assert.equal(parseEskapViewerLines(page([ROWS[0]]), args), null);
  assert.equal(parseEskapViewerLines(page([ROWS[0], ROWS[1].map((c,i)=>i===3?'3.73':c)]), args), null);
  assert.equal(parseEskapViewerLines(page([ROWS[0], ROWS[1].map((c,i)=>i===8?'6,29€':c)]), args), null);
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, totalGross:21.05}), null);
  assert.equal(parseEskapViewerLines(page(ROWS), {...args, xmlLines:[{...xmlLines[0],description:'X'},xmlLines[1]]}), null);
});
test('eskap link: only https://www.eskap.gr/invoice/<token>', () => {
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  assert.equal(eskapViewerUrl(xml('https://www.eskap.gr/invoice/AbCdEfGhIjKlMnOpQrStUvWx')), 'https://www.eskap.gr/invoice/AbCdEfGhIjKlMnOpQrStUvWx');
  for (const url of ['http://www.eskap.gr/invoice/AbCdEfGhIjKlMnOpQrStUvWx','https://eskap.gr/invoice/AbCdEfGhIjKlMnOpQrStUvWx',
    'https://www.eskap.gr/invoice/AbCdEfGhIjKlMnOpQrStUvWx?x=1','https://www.eskap.gr/invoice/short','https://www.eskap.gr:444/invoice/AbCdEfGhIjKlMnOpQrStUvWx'])
    assert.equal(eskapViewerUrl(xml(url)), null, url);
});
test('eskap sweep: one attempt, up to 3 while the page does not answer; needs INVENTORY', async () => {
  const updates = [];
  const db = {$queryRaw: async () => [{inboxId:'i1',orderId:'o1',attempts:0},{inboxId:'i2',orderId:'o2',attempts:2},{inboxId:'i3',orderId:'o3',attempts:0}],
    $executeRaw: async (strings, ...values) => { updates.push(values); }};
  const results = {o1:{lineCount:2,prefillSource:'PROVIDER_VIEWER'},o2:{lineCount:0,transient:true},o3:{lineCount:0,transient:true}};
  const req = {user:{companyId:'c',id:'u'},license:{activeModules:['INVENTORY']}};
  assert.equal(await prefillEmptyDraftsFromEskapViewer(db, req, 's', {prefill: async (_db, params) => results[params.orderId]}), 1);
  assert.deepEqual(updates.map(values => [values[0], values[1], values.at(-1)]), [[1,true,'i1'],[3,true,'i2'],[1,false,'i3']]);
  assert.equal(await prefillEmptyDraftsFromEskapViewer(db, {...req, license:{activeModules:[]}}, 's', {prefill: async () => ({lineCount:1})}), 0);
});
