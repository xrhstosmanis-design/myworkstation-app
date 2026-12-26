import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyDraft, readinessEmail, currentSlot, runInvoiceReadinessDigest, readinessFingerprint, invoiceReadiness, duplicateNeed, cardChangeNeed, INVOICE_READINESS_DIGEST} from '../src/services/invoice-readiness.js';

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
      if (sql.includes('"PurchaseOrderLine" l LEFT JOIN "Product"')) return [];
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

test('25/12: a draft that looks ready but would be rejected at finalize goes to «needs» (duplicate, card change)', async () => {
  const rows = [draft('ok', {sourceDocumentId: 'd-ok'}), draft('dup', {sourceDocumentId: 'd-dup'}), draft('card', {sourceDocumentId: 'd-card'})];
  const db = {
    async $queryRaw(strings, ...values) {
      const sql = strings.join('?');
      if (sql.includes('WITH o AS')) return rows;
      if (sql.includes('"PurchaseOrderLine" l LEFT JOIN "Product"')) return values[0] === 'card'
        ? [{id: 'l1', productId: 'p-aqua', supplierCode: 'S1', description: 'SPECIAL SANDWICH', productName: 'AQUA FLAVOURS'}] : [];
      if (sql.includes('TRIM(l."supplierCode") AS "code"')) return [{code: 'S1', productId: 'p-sand', productName: 'SPECIAL SANDWICH', invoices: 6}];
      if (sql.includes('"StoreOperatorAudit" a')) return [];
      throw Error('unexpected sql ' + sql.slice(0, 60));
    },
    async $transaction(fn) {
      const tx = {async $queryRaw(strings, ...values) {
        const sql = strings.join('?');
        if (sql.includes('pg_advisory_xact_lock')) return [{locked: false}];
        if (sql.includes('"InvoiceDraftAlias"')) return [];
        if (sql.includes('"InvoiceStockPosting"')) return [];
        if (sql.includes('"PurchaseDocument" WHERE')) return [];
        if (sql.includes('"PurchaseOrderPosting"')) return [];
        if (sql.includes('information_schema') || sql.includes('to_regclass')) return [{exists: false, regclass: null, present: false}];
        if (sql.includes('d."sourceType"=\'POS_OCR_DRAFT\' LIMIT 1')) return values.includes('d-dup')
          ? [{id: 'd-dup', documentNumber: '7301ΛΝ 000064622', documentDate: new Date('2026-10-13'), documentType: 'INVOICE', totalGross: 50, supplierTaxId: '081565488'}] : [];
        if (sql.includes('LIMIT 21') && sql.includes('d."id"<>')) return [{id: 'd-old', orderId: 'o-old', documentNumber: '7301ΛΝ 000064622', documentDate: new Date('2026-10-13'), documentType: 'INVOICE', totalGross: 50, supplierTaxId: '081565488'}];
        return [];
      }, async $executeRaw() {return 0;}};
      return fn(tx);
    }};
  const r = await invoiceReadiness(db, {companyId: 'c1', storeId: 's1', now: new Date('2026-12-25T10:00:00Z')});
  assert.deepEqual(r.ready.map(i => i.orderId), ['ok']);
  const byId = Object.fromEntries(r.needs.map(i => [i.orderId, i.needs.map(n => n.code)]));
  assert.deepEqual(byId.card, ['CARD_CHANGE']);
  assert.deepEqual(byId.dup, ['DUPLICATE'], JSON.stringify(r.needs));
});

test('25/12: duplicate / card-change texts name the other invoice with its date', () => {
  assert.equal(duplicateNeed({documentNumber: '1ΤΔΑ 846666', documentDate: '2026-10-14T00:00:00Z', totalGross: 142.79}).text,
    'Πιθανό διπλό με το 1ΤΔΑ 846666 της 14/10/2026 (142,79 €): έλεγχος πρωτοτύπων');
  assert.match(cardChangeNeed([{name: 'SPECIAL SANDWICH', currentCard: 'AQUA FLAVOURS', previousCard: 'SPECIAL SANDWICH'}]).text,
    /Ένας κωδικός άλλαξε κάρτα είδους \(π\.χ\. SPECIAL SANDWICH: AQUA FLAVOURS αντί για SPECIAL SANDWICH\)/);
  const {text} = readinessEmail({storeName: 'ΔΙΑΔΟΧΟΥ', date: '25/12/2026', r: {ready: [], pending: [], readyGross: 0, unmatchedCodes: [],
    needs: [{orderId: 'x', invoiceNumber: '146066', supplierName: 'ΚΑΛΑΜΑΙΑ', issueDate: '2026-10-14', gross: 142.79, needs: [{code: 'DUPLICATE', text: 'Πιθανό διπλό'}]}]}});
  assert.match(text, /• Πιθανό διπλό τιμολόγιο \(1\):\n {3}- ΚΑΛΑΜΑΙΑ 146066 της 14\/10\/2026 \(142,79 €\) — Πιθανό διπλό/);
});

test('26/12: with more than 400 drafts the newest documents are read and the hidden older ones are counted', async () => {
  const seen = [], rows = Array.from({length: 400}, (_, i) => draft('n' + i, {supplierId: null}));
  const db = {async $queryRaw(strings, ...values) {const sql = strings.join('?'); seen.push(sql);
    if (sql.includes('WITH o AS')) {assert.match(sql, /ORDER BY COALESCE\(m\."issueDate"::timestamp,o\."createdAt"::timestamp\) DESC,o\."id" LIMIT \?/); assert.equal(values.at(-1), 400); return rows;}
    if (sql.includes('AS "drafts"')) return [{drafts: 1129}];
    return [];}};
  const r = await invoiceReadiness(db, {companyId: 'c1', storeId: 's1', now: new Date('2026-12-26T10:00:00Z')});
  assert.equal(r.olderHidden, 729);
  assert.match(readinessEmail({storeName: 'ΠΑΙΔΩΝ', date: '26/12/2026', r}).text, /Υπάρχουν και 729 παλιότερα πρόχειρα/);
});
