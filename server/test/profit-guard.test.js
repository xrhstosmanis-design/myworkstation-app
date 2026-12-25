import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {suggestRetail, evaluateProfitItem, profitGuardEmail, runProfitGuardDigest, PROFIT_GUARD_DIGEST} from '../src/services/profit-guard.js';

test('23/12: suggested retail keeps the previous margin, rounded up to 5 cents', () => {
  // Λιανική 0,80 με ΦΠΑ 13% → καθαρή 0,70796· κόστος 0,40 → περιθώριο 43,5%. Νέο κόστος 0,45.
  const v = evaluateProfitItem({previousCost: 0.40, newCost: 0.45, retail: 0.80, vatRate: 13, units30: 300});
  assert.equal(v.oldMarginPercent, 43.5);
  assert.equal(v.newMarginPercent, 36.44);
  assert.equal(v.monthlyLoss, 15);
  // 0,45 / (1-0,435) × 1,13 = 0,90 → 0,90
  assert.equal(v.suggestedRetail, 0.9);
  assert.equal(v.significant, true);
  assert.equal(v.alreadyRaised, false);
  assert.equal(suggestRetail({newCost: 1, oldMargin: 0.3, vatRate: 24}), 1.8); // 1/0,7×1,24 = 1,7714 → 1,80
});

test('23/12: tiny increases are not significant; already raised price is skipped; below-cost flagged', () => {
  const tiny = evaluateProfitItem({previousCost: 0.48675, newCost: 0.487, retail: 0.80, vatRate: 13, units30: 100});
  assert.equal(tiny.significant, false); // 0,025 €/μήνα, πτώση περιθωρίου 0,04 μονάδες
  // Ο ιδιοκτήτης ανέβασε ήδη 0,80 → 0,90· στόχος το περιθώριο της πρώτης ειδοποίησης (43,5%).
  const raised = evaluateProfitItem({previousCost: 0.40, newCost: 0.45, retail: 0.90, vatRate: 13, units30: 300, targetMargin: 0.435});
  assert.equal(raised.alreadyRaised, true);
  const below = evaluateProfitItem({previousCost: 0.60, newCost: 0.75, retail: 0.80, vatRate: 13, units30: 10});
  assert.equal(below.belowCost, true);
  assert.equal(evaluateProfitItem({previousCost: 0.5, newCost: 0.4, retail: 1, vatRate: 13, units30: 1}), null);
  assert.equal(evaluateProfitItem({previousCost: 0.5, newCost: 0.6, retail: 0, vatRate: 13, units30: 1}), null);
});

test('23/12: email lists only the findings and says prices change only with a yes', () => {
  const item = {name: 'ΝΕΡΟ 500ML', supplierName: 'Μαντζίλας', previousCost: 0.12, newCost: 0.15, retail: 0.5, oldMarginPercent: 72.88,
    newMarginPercent: 66.1, monthlyLoss: 27, units30: 900, suggestedRetail: 0.55, belowCost: false};
  const {subject, text} = profitGuardEmail({storeName: 'ΔΡΑΚΟΥ', items: [item], totalMonthlyLoss: 27, date: '24/12/2026'});
  assert.match(subject, /ΔΡΑΚΟΥ · Φύλακας κέρδους 24\/12\/2026 · 1 είδη · 27,00 €\/μήνα/);
  assert.match(text, /Προτεινόμενη λιανική 0,55 €/);
  assert.match(text, /τίποτα δεν αλλάζει χωρίς το δικό σας «ναι»/);
});

function fakeDb({sentIds = [], already = false, rows = [], emails = ['owner@example.invalid']}) {
  const inserts = [], updates = [];
  return {inserts, updates,
    async $queryRaw(strings) {
      const sql = strings.join('?');
      if (sql.includes('"details"->>\'day\'')) return already ? [{x: 1}] : [];
      if (sql.includes("'snapshot'")) return [];
      if (sql.includes('jsonb_array_elements_text')) return sentIds.map(id => ({id}));
      if (sql.includes('PURCHASE_COST_INCREASED')) return rows;
      if (sql.includes('"User" u')) return emails.map(email => ({email}));
      throw Error('unexpected sql');
    },
    async $executeRaw(strings, ...values) {
      const sql = strings.join('?');
      if (sql.includes('INSERT')) inserts.push(values); else updates.push(values);
      return 1;
    }};
}
const row = (productId, eventIds, extra = {}) => ({productId, eventIds, name: 'Είδος ' + productId, previousCost: 0.40, newCost: 0.45, currentCost: 0.45, retail: 0.80, vatRate: 13, units30: 300, lastAt: new Date(), ...extra});

test('23/12: daily digest sends once per day, only new increases, recorded before sending', async () => {
  const store = {id: 's1', name: 'ΔΡΑΚΟΥ', companyId: 'c1'};
  const now = new Date('2026-12-24T07:00:00Z'); // 09:00 Ελλάδας
  const sends = [];
  const send = async m => {sends.push(m); return {accepted: [m.to]};};
  const db = fakeDb({sentIds: ['e1'], rows: [row('p1', ['e1']), row('p2', ['e2']),
    // Αχαρνών 22/12: τιμή κιβωτίου αντί τεμαχίου, ήδη διορθωμένη στην καρτέλα → δεν μετρά καθόλου.
    row('p3', ['e3'], {newCost: 9.9, currentCost: 0.4125, previousCost: 0.4125}),
    // Ακόμα λάθος στην καρτέλα → «για έλεγχο», όχι απώλεια.
    row('p4', ['e4'], {newCost: 9.9, currentCost: 9.9, previousCost: 0.4125, name: 'HELL CLASSIC 250ml'})]});
  const r = await runProfitGuardDigest(db, {store, send, now});
  assert.deepEqual(r, {sent: 1, items: 1});
  assert.equal(sends.length, 1);
  assert.match(sends[0].text, /Είδος p2/);
  assert.doesNotMatch(sends[0].text, /Είδος p1/);
  assert.doesNotMatch(sends[0].text, /Είδος p3/);
  assert.match(sends[0].text, /Για έλεγχο[\s\S]*HELL CLASSIC 250ml: 0\.4125 → 9\.9000 €/);
  assert.match(sends[0].subject, /1 για έλεγχο/);
  assert.match(db.inserts[0][4], /"snapshot":\[\{"productId":"p2"/);
  assert.equal(db.inserts.length, 1);
  assert.equal(db.inserts[0][3], PROFIT_GUARD_DIGEST);
  assert.match(db.inserts[0][4], /"day":"2026-12-24"/);
  assert.match(db.inserts[0][4], /"ATTEMPTING"/);
  assert.deepEqual(await runProfitGuardDigest(fakeDb({already: true}), {store, send, now}), {skipped: 'ALREADY_SENT'});
  const quiet = fakeDb({sentIds: ['e1'], rows: [row('p1', ['e1'])]});
  assert.deepEqual(await runProfitGuardDigest(quiet, {store, send, now}), {sent: 0, items: 0});
  assert.match(quiet.inserts[0][4], /NOTHING_NEW/);
  assert.equal(sends.length, 1);
});

test('23/12: profit guard is wired (route owner-only, Claude tool read-only, scheduler started)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/profit-guard",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createProfitGuardHandler\(\)\)/);
  assert.match(index, /profitGuardScheduler\.start\(\)/);
  const tools = readFileSync(new URL('../src/integrations/claude-workstation/tools.js', import.meta.url), 'utf8');
  assert.match(tools, /\.\.\.profitGuardTools[,\]]/);
  const route = readFileSync(new URL('../src/routes/profit-guard.js', import.meta.url), 'utf8');
  assert.match(route, /\["SUPER_ADMIN", "OWNER"\]\.includes\(req\.user\?\.role\)/);
});

test('25/12: fixed-price items (VAT 0) get no retail suggestion, smoking accessories at 24% still do', () => {
  const src = readFileSync(new URL('../src/services/profit-guard.js', import.meta.url), 'utf8');
  assert.match(src, /WHERE COALESCE\(sp\."active",TRUE\) AND COALESCE\(p\."vatRate",0\)>0\n/);
  assert.doesNotMatch(src, /ΚΑΠΝ\|/);
});

test('26/12: cost events whose previous card cost was ~0 (old gift lines) are not price increases', () => {
  const src = readFileSync(new URL('../src/services/profit-guard.js', import.meta.url), 'utf8');
  assert.match(src, /export const PROFIT_GUARD_MIN_PREVIOUS_COST = 0\.02;/);
  assert.match(src, /\(a\."details"->>'previousCost'\)::numeric >= \$\{PROFIT_GUARD_MIN_PREVIOUS_COST\}/);
});
