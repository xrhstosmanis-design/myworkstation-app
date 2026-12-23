import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyDraft, readinessEmail, currentSlot, runInvoiceReadinessDigest, readinessFingerprint, INVOICE_READINESS_DIGEST} from '../src/services/invoice-readiness.js';

const base = {supplierId: 'su1', issuerVat: '081565488', lines: 5, unmatched: 0, packZero: 0, gross: 100, mydataGross: 100, hasOriginal: true, xmlItems: true};

test('23/12: draft classification — ready, needs (exactly what is missing), pending', () => {
  assert.deepEqual(classifyDraft(base), {state: 'READY', needs: []});
  assert.equal(classifyDraft({...base, mydataGross: null}).state, 'READY');
  const solvi = classifyDraft({...base, lines: 0, gross: 0, hasOriginal: false, xmlItems: false});
  assert.equal(solvi.state, 'NEEDS'); assert.deepEqual(solvi.needs.map(n => n.code), ['ORIGINAL']);
  assert.equal(classifyDraft({...base, lines: 0, gross: 0, hasOriginal: true}).state, 'PENDING');
  const many = classifyDraft({...base, supplierId: null, unmatched: 3, packZero: 1, gross: 99.5});
  assert.deepEqual(many.needs.map(n => n.code), ['SUPPLIER', 'MAPPING', 'PACK', 'TOTAL']);
  assert.match(many.needs[0].text, /ΑΦΜ 081565488/);
  assert.match(many.needs[3].text, /Σύνολο 99\.50 € ενώ στο myDATA 100\.00 €/);
  assert.equal(classifyDraft({...base, gross: 100.04}).state, 'READY'); // ανοχή 5 λεπτών
});

const r = {ready: [{orderId: 'o1', invoiceNumber: 'ΤΔΑ 116194', supplierName: 'ΡΗΓΑΣ ΔΙΑΝΟΜΕΣ ΑΕ', gross: 1294.9, needs: []}],
  needs: [{orderId: 'o2', invoiceNumber: '0 21', supplierName: 'SOLVI', gross: 347.2, needs: [{code: 'ORIGINAL', text: 'x'}]},
    {orderId: 'o3', invoiceNumber: '00ΤΔΓ 17823', supplierName: 'ΜΑΝΤΖΙΛΑΣ', gross: 400.59, needs: [{code: 'MAPPING', text: '8 γραμμές χωρίς αντιστοίχιση είδους'}]}],
  pending: [{orderId: 'o4'}], readyGross: 1294.9,
  unmatchedCodes: [{supplierName: 'ΜΑΝΤΖΙΛΑΣ', codes: [{supplierCode: '1234', description: 'ΚΑΡΑΜΕΛΑ Χ', times: 2}]}]};

test('23/12: one message with ready list and exactly what each draft needs', () => {
  const {subject, text} = readinessEmail({storeName: 'ΔΡΑΚΟΥ', date: '24/12/2026', r});
  assert.equal(subject, 'ΔΡΑΚΟΥ · Τιμολόγια 24/12/2026 · 1 έτοιμα · 2 χρειάζονται κάτι');
  assert.match(text, /✅ 1 έτοιμα για τιμολόγηση \(1\.294,90 €\):\n {3}- ΡΗΓΑΣ ΔΙΑΝΟΜΕΣ ΑΕ ΤΔΑ 116194/);
  assert.match(text, /• Φωτογραφία ή PDF \(1\):\n {3}- SOLVI 0 21 \(347,20 €\)/);
  assert.match(text, /ΜΑΝΤΖΙΛΑΣ 00ΤΔΓ 17823 \(400,59 €\) — 8 γραμμές χωρίς αντιστοίχιση είδους/);
  assert.match(text, /- 1234 ΚΑΡΑΜΕΛΑ Χ \(×2\)/);
  assert.match(text, /⏳ 1 ακόμα συμπληρώνονται αυτόματα/);
  assert.match(text, /τίποτα δεν τιμολογείται και δεν μπαίνει στην αποθήκη χωρίς το δικό σας «ναι»/);
});

test('23/12: slots 08:00 and 16:00 Athens', () => {
  assert.equal(currentSlot(new Date('2026-12-24T05:30:00Z')), null); // 07:30
  assert.equal(currentSlot(new Date('2026-12-24T06:05:00Z')).key, '2026-12-24@08');
  assert.equal(currentSlot(new Date('2026-12-24T14:10:00Z')).key, '2026-12-24@16');
});

function fakeDb({done = false, lastFingerprint = null, rows = [], emails = ['owner@example.invalid']}) {
  const inserts = [];
  return {inserts,
    async $queryRaw(strings) {
      const sql = strings.join('?');
      if (sql.includes(`"details"->>'slot'`)) return done ? [{x: 1}] : [];
      if (sql.includes(`"details"->>'fingerprint'`)) return lastFingerprint ? [{fingerprint: lastFingerprint}] : [];
      if (sql.includes('"PurchaseOrder" o') && sql.includes('WITH o AS')) return rows;
      if (sql.includes('"PurchaseOrderLine" l JOIN')) return [];
      if (sql.includes('"User" u')) return emails.map(email => ({email}));
      throw Error('unexpected sql');
    },
    async $executeRaw(strings, ...values) {if (strings.join('?').includes('INSERT')) inserts.push(values); return 1;}};
}
const draft = (id, extra = {}) => ({id, invoiceNumber: 'Α ' + id, supplierName: 'ΡΗΓΑΣ', ...base, ...extra});

test('23/12: sends only when the picture changed; records before sending', async () => {
  const store = {id: 's1', name: 'ΔΡΑΚΟΥ', companyId: 'c1'}, now = new Date('2026-12-24T06:05:00Z');
  const sends = []; const send = async m => {sends.push(m); return {accepted: [m.to]};};
  const db = fakeDb({rows: [draft('o1'), draft('o2', {unmatched: 2})]});
  assert.deepEqual(await runInvoiceReadinessDigest(db, {store, send, now}), {sent: 1, status: 'SENT'});
  assert.equal(db.inserts[0][3], INVOICE_READINESS_DIGEST);
  assert.match(db.inserts[0][4], /"slot":"2026-12-24@08"/);
  assert.equal(sends.length, 1);
  const fp = JSON.parse(db.inserts[0][4]).fingerprint;
  const same = fakeDb({lastFingerprint: fp, rows: [draft('o1'), draft('o2', {unmatched: 2})]});
  assert.deepEqual(await runInvoiceReadinessDigest(same, {store, send, now}), {sent: 0, status: 'UNCHANGED'});
  assert.deepEqual(await runInvoiceReadinessDigest(fakeDb({done: true}), {store, send, now}), {skipped: 'ALREADY_DONE'});
  assert.deepEqual(await runInvoiceReadinessDigest(fakeDb({rows: []}), {store, send, now}), {sent: 0, status: 'NOTHING'});
  assert.equal(sends.length, 1);
  assert.equal(readinessFingerprint({ready: [{orderId: 'a'}], needs: []}), readinessFingerprint({ready: [{orderId: 'a'}], needs: []}));
});

test('23/12: invoice readiness wired (owner-only route, read-only Claude tool, scheduler)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/invoice-readiness",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createInvoiceReadinessHandler\(\)\)/);
  assert.match(index, /invoiceReadinessScheduler\.start\(\)/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/tools.js', import.meta.url), 'utf8'), /\.\.\.invoiceReadinessTools[,\]]/);
});
