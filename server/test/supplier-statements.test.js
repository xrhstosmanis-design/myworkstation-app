import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digestMonth, statementRequestEmail, statementDigestEmail, sendStatementRequests, TOKEN_RE, monthLabel, STATEMENT_REQUESTED} from '../src/services/supplier-statements.js';

test('26/12: month-end digest only on the last day of the month from 20:00 Athens', () => {
  assert.equal(digestMonth(new Date('2026-12-31T17:59:00Z')), null);          // 19:59
  assert.equal(digestMonth(new Date('2026-12-31T18:05:00Z')), '2026-12');     // 20:05
  assert.equal(digestMonth(new Date('2026-12-30T19:00:00Z')), null);
  assert.equal(digestMonth(new Date('2027-02-28T19:00:00Z')), '2027-02');
  assert.equal(monthLabel('2026-12'), 'Δεκέμβριο 2026');
});

test('26/12: request email asks for the customer statement and carries the reply code', () => {
  const m = statementRequestEmail({companyName: 'ΠΕΡΙΠΤΕΡΟ ΔΙΑΔΟΧΟΥ ΠΑΥΛΟΥ ΕΕ', companyTaxId: '802387132', storeName: 'Περίπτερο Διαδόχου Παύλου', supplierName: 'ΑΛΦΑ', month: '2026-12', token: 'AB12CD34'});
  assert.match(m.subject, /Αίτημα καρτέλας πελάτη · ΠΕΡΙΠΤΕΡΟ ΔΙΑΔΟΧΟΥ ΠΑΥΛΟΥ ΕΕ · Δεκέμβριο 2026 \[ΚΑΡΤΕΛΑ AB12CD34\]/);
  assert.equal(m.subject.match(TOKEN_RE)[1], 'AB12CD34');
  assert.match(m.text, /ΑΦΜ 802387132/);
  assert.match(m.text, /τιμολόγια, τα πιστωτικά, τις πληρωμές και το υπόλοιπο/);
});

test('26/12: owner digest lists ready/without email/discrepancies and asks for a yes in Claude', () => {
  const {subject, text} = statementDigestEmail({storeName: 'Διαδόχου', plan: {month: '2026-12', requested: [],
    ready: [{supplierName: 'ΑΛΦΑ', email: 'a@alfa.gr'}], withoutEmail: [{supplierName: 'ΜΟΥΧΑΛΗΣ'}],
    issues: [{supplierName: 'ΛΕΥΚΑΔΙΤΗΣ', missingInMws: [], notInMydata: [{number: '2533', date: '2026-12-24', gross: 874.25}], amountDiffs: []}]}});
  assert.equal(subject, 'Διαδόχου · Προμηθευτές Δεκέμβριο 2026 · 2 με κίνηση · 1 με απόκλιση');
  assert.match(text, /- ΑΛΦΑ \(a@alfa\.gr\)/);
  assert.match(text, /- ΜΟΥΧΑΛΗΣ/);
  assert.match(text, /Δεν υπάρχει στο myDATA: 2533 της 24\/12\/2026 \(874,25 €\)/);
  assert.match(text, /τίποτα δεν στέλνεται στους προμηθευτές χωρίς το δικό σας «ναι»/);
});

function fakeDb() {
  const inserts = [], updates = [];
  return {inserts, updates,
    async $queryRaw(strings) {
      const sql = strings.join('?');
      if (sql.includes('"MyDataInboundDocument" m')) return [{id: 'm1', issuerVat: '111', series: 'A', documentNumber: '5', issueDate: new Date('2026-12-05T10:00:00Z'), invoiceType: '1.1', totalGross: 10, linkedDocumentId: null}];
      if (sql.includes('"PurchaseDocument" d')) return [{id: 'd1', supplierId: 's1', documentNumber: 'A 5', documentDate: new Date('2026-12-05T10:00:00Z'), documentType: 'INVOICE', totalGross: 10, supplierName: 'ΑΛΦΑ', taxId: '111'},
        {id: 'd2', supplierId: 's2', documentNumber: '9', documentDate: new Date('2026-12-06T10:00:00Z'), documentType: 'INVOICE', totalGross: 5, supplierName: 'ΒΗΤΑ', taxId: '222'}];
      if (sql.includes('FROM "Supplier" WHERE "companyId"=? LIMIT')) return [{id: 's1', name: 'ΑΛΦΑ', taxId: '111'}, {id: 's2', name: 'ΒΗΤΑ', taxId: '222'}];
      if (sql.includes('"email","taxId" FROM "Supplier"')) return [{id: 's1', name: 'ΑΛΦΑ', email: 'Orders@Alfa.gr', taxId: '111'}, {id: 's2', name: 'ΒΗΤΑ', email: null, taxId: '222'}];
      if (sql.includes('DISTINCT "details"->>\'supplierId\'')) return [];
      if (sql.includes('FROM "Company" c JOIN "Store"')) return [{name: 'ΕΤΑΙΡΕΙΑ', taxId: '999', storeName: 'Κ1'}];
      throw Error('unexpected sql ' + sql.slice(0, 80));
    },
    async $executeRaw(strings, ...values) {const sql = strings.join('?'); (sql.includes('INSERT') ? inserts : updates).push(values); return 1;}};
}

test('26/12: requests go only to suppliers with activity and email, recorded before sending', async () => {
  const db = fakeDb(), sent = [];
  const r = await sendStatementRequests(db, {companyId: 'c1', storeId: 'st1', month: '2026-12', supplierIds: ['s1', 's2', 's3'], send: async m => {sent.push(m); return {accepted: [m.to]};}});
  assert.equal(r.sent, 1);
  assert.equal(sent[0].to, 'orders@alfa.gr');
  assert.match(sent[0].subject, TOKEN_RE);
  assert.equal(db.inserts[0][4], STATEMENT_REQUESTED);
  assert.match(db.inserts[0][5], /"emailStatus":"ATTEMPTING"/);
  assert.deepEqual(r.skipped.map(s => [s.supplierId, s.reason]), [['s2', 'Χωρίς email'], ['s3', 'Χωρίς κίνηση τον μήνα']]);
});

test('26/12: statement requests wired (owner-only routes, scheduler with kill switch, Claude prepare + confirm)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/supplier-statement-requests",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createStatementPlanHandler\(\)\)/);
  assert.match(index, /app\.post\("\/api\/commerce\/supplier-statement-requests",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createStatementSendHandler\(\)\)/);
  assert.match(index, /SUPPLIER_STATEMENTS_ENABLED!=="false"\)supplierStatementScheduler\.start\(\)/);
  assert.match(index, /const supplierStatementScheduler=createStatementScheduler\(\{db:prisma,work:backgroundDrain,moduleGate:createReadinessModuleGate\(\{db:prisma\}\),\n  send:\(\{companyId,storeId,\.\.\.message\}\)=>createAutomaticReportSmtpTransport\(\{companyId,storeId\}\)\.sendMail\(message\)\}\);/);
  const tools = readFileSync(new URL('../src/integrations/claude-workstation/supplier-reconciliation-tools.js', import.meta.url), 'utf8');
  assert.match(tools, /name: 'mws_prepare_supplier_statement_requests'/);
  assert.match(tools, /async SEND_SUPPLIER_STATEMENT_REQUESTS/);
});

import {storeAlias, aliasSlug, aliasList} from '../src/services/store-alias.js';
test('26/12: store email address = Papaki alias per store, on unless switched off', () => {
  const env = {MAIL_FROM: 'support@myworkstation.gr'};
  assert.equal(storeAlias({id: 'cmulmjjoc000qqlbf2bn2ifj0', name: 'Περίπτερο Διαδόχου Παύλου'}, env), 'diadoxou@myworkstation.gr');
  assert.equal(storeAlias({id: 'new', name: 'Περίπτερο Ριζαρείου — Χαλάνδρι'}, env), null);
  assert.equal(storeAlias({id: 'cmulmjjoc000qqlbf2bn2ifj0', name: 'x'}, {...env, STORE_EMAIL_ALIASES_ENABLED: 'false'}), null);
  assert.equal(storeAlias({id: 'x', name: 'x'}, {MAIL_FROM: 'Name <a@b.gr>'}), null);
  assert.equal(aliasSlug('Κυλικείο ΚΑΤ'), 'kat');
  assert.deepEqual(aliasList([{id: 'kat-store', name: 'Κυλικείο ΚΑΤ'}], env), [{storeId: 'kat-store', storeName: 'Κυλικείο ΚΑΤ', alias: 'kat@myworkstation.gr'}]);
  const m = statementRequestEmail({companyName: 'Χ', companyTaxId: '1', storeName: 'Κ', supplierName: 'Α', month: '2026-12', token: 'AB12CD34', replyTo: 'diadoxou@myworkstation.gr'});
  assert.match(m.text, /Η διεύθυνση email του καταστήματος είναι diadoxou@myworkstation\.gr\./);
});

test('26/12: every store email also goes once to the store address (copy)', async () => {
  const {storeCopyPlan} = await import('../src/services/mail.js');
  const env = {MAIL_FROM: 'support@myworkstation.gr'}, id = 'cmulmjjoc000qqlbf2bn2ifj0', now = Date.parse('2026-12-26T15:00:00Z');
  const first = storeCopyPlan({storeId: id, subject: 'Κλείσιμο ταμείου · Δ · 26/12', recipients: ['a@x.gr'], env, now});
  assert.equal(first.to, 'diadoxou@myworkstation.gr');
  assert.match(first.note, /στάλθηκε σε: a@x\.gr/);
  assert.equal(storeCopyPlan({storeId: id, subject: 'Κλείσιμο ταμείου · Δ · 26/12', recipients: ['b@x.gr'], env, now: now + 60000}), null);
  assert.ok(storeCopyPlan({storeId: id, subject: 'Κλείσιμο ταμείου · Δ · 26/12', recipients: ['b@x.gr'], env, now: now + 16 * 60000}));
  assert.equal(storeCopyPlan({storeId: 'unknown', subject: 's', recipients: ['a@x.gr'], env, now}), null);
  assert.equal(storeCopyPlan({storeId: id, subject: 'άλλο', recipients: ['diadoxou@myworkstation.gr'], env, now}), null);
  assert.equal(storeCopyPlan({storeId: id, subject: 'τρίτο', recipients: ['a@x.gr'], env: {...env, STORE_EMAIL_REPORT_COPY_ENABLED: 'false'}, now}), null);
});
