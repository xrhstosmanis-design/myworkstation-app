import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isQuickCorrection, flagAction, flagBursts, flagShift, returnValue, cashGuardEmail, runCashGuard, CASH_GUARD_ALERT} from '../src/services/cash-guard.js';

const at = '2026-12-23T20:00:00Z';
const act = (id, actionType, details, extra = {}) => ({id, actionType, details, actorId: 'op1', actorName: 'ΛΕΩΝΙΔΑΣ', createdAt: at, ...extra});

test('23/12: single POS actions above the limits are flagged, small ones are not', () => {
  assert.equal(flagAction(act('1', 'CART_CANCEL', {total: 25, items: [{}, {}]})).kind, 'CANCEL');
  assert.equal(flagAction(act('2', 'CART_CANCEL', {total: 4.5})), null);
  assert.equal(flagAction(act('3', 'CART_ITEM_REMOVE', {difference: -16, productName: 'TEREA'})).text, 'Αφαίρεση 16.00 € · TEREA');
  assert.equal(flagAction(act('4', 'CART_QTY_CHANGE', {difference: -1.2})), null);
  assert.equal(flagAction(act('5', 'PRICE_CHANGE', {difference: -6, oldPrice: 10, newPrice: 4})).kind, 'PRICE_DOWN');
  assert.equal(flagAction(act('6', 'PRICE_CHANGE', {difference: -1})), null);
  assert.equal(returnValue({items: [{lineTotal: 1.7}, {lineTotal: 20}]}), 21.7);
  assert.equal(returnValue({items: [{totalCents: 640}]}), 6.4);
  assert.equal(flagAction(act('7', 'RETURN_ITEMS', {items: [{lineTotal: 1.7}, {lineTotal: 20}]})).kind, 'RETURN');
  assert.equal(flagAction(act('8', 'CART_ITEM_REMOVE', {difference: '-20'})).amount, 20);
});

test('23/12: burst of removals by one operator within 60 minutes; shift variance ≥ 10 €', () => {
  const now = new Date('2026-12-23T20:30:00Z');
  const list = Array.from({length: 6}, (_, i) => act('r' + i, 'CART_ITEM_REMOVE', {difference: -2}, {createdAt: new Date(now.getTime() - i * 5 * 60_000)}));
  const b = flagBursts(list, now);
  assert.equal(b.length, 1); assert.match(b[0].text, /6 αφαιρέσεις\/ακυρώσεις σε 60′ \(12\.00 €\)/);
  assert.equal(flagBursts(list.slice(0, 5), now).length, 0);
  assert.equal(flagShift({id: 's', variance: -12.5, closedAt: at, closedByName: 'Χ', terminalPos: 'POS 1'}).text, 'Κλείσιμο βάρδιας POS 1 με έλλειμμα 12.50 €');
  assert.equal(flagShift({id: 's', variance: 3}), null);
});

test('23/12: alert email says indications are not proof and mentions video', () => {
  const {subject, text} = cashGuardEmail({storeName: 'Διαδόχου', alerts: [{at, operator: 'ΛΕΩΝΙΔΑΣ', text: 'Αφαίρεση 16.00 €', video: true}]});
  assert.equal(subject, 'Διαδόχου · Ασφάλεια ταμείου · 1 ένδειξη');
  assert.match(text, /ΛΕΩΝΙΔΑΣ · Αφαίρεση 16\.00 € · 🎥 υπάρχει βίντεο/);
  assert.match(text, /δεν αποδεικνύουν λάθος ή κακή πρόθεση/);
});

function fakeDb({actions = [], shifts = [], seen = [], videos = []}) {
  const inserts = [];
  return {inserts,
    async $queryRaw(strings) {
      const sql = strings.join('?');
      if (sql.includes('"PosSaleActionAudit"')) return actions;
      if (sql.includes('"CashShiftSession"')) return shifts;
      if (sql.includes('jsonb_array_elements_text')) return seen.map(k => ({k}));
      if (sql.includes('"VideoOperationalEvent"')) return videos.map(sourceId => ({sourceId}));
      if (sql.includes('"User" u')) return [{email: 'owner@example.invalid'}];
      throw Error('unexpected sql');
    },
    async $executeRaw(strings, ...v) {if (strings.join('?').includes('INSERT')) inserts.push(v); return 1;}};
}

test('23/12: one email per new finding; already alerted keys are skipped; nothing → no email', async () => {
  const store = {id: 's1', name: 'Διαδόχου', companyId: 'c1'}, now = new Date('2026-12-23T20:10:00Z');
  const sends = []; const send = async m => {sends.push(m); return {accepted: [m.to]};};
  const actions = [act('a1', 'CART_ITEM_REMOVE', {difference: -16}), act('a2', 'CART_CANCEL', {total: 30})];
  const db = fakeDb({actions, videos: ['a1']});
  assert.deepEqual(await runCashGuard(db, {store, send, now}), {alerts: 2, sent: 1});
  assert.equal(db.inserts[0][3], CASH_GUARD_ALERT);
  assert.match(sends[0].text, /🎥/);
  assert.deepEqual(await runCashGuard(fakeDb({actions, seen: ['A:a1', 'A:a2']}), {store, send, now}), {alerts: 0});
  assert.deepEqual(await runCashGuard(fakeDb({actions: [act('x', 'CART_QTY_CHANGE', {difference: -1})]}), {store, send, now}), {alerts: 0});
  assert.equal(sends.length, 1);
});

test('23/12: cash guard scheduler wired', () => {
  assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /cashGuardScheduler\.start\(\)/);
});

test('23/12: automations also email the store\'s VERIFIED report recipients (stores without an owner user)', async () => {
  const {automationRecipients} = await import('../src/services/automation-recipients.js');
  let sql = '', values = [];
  const db = {async $queryRaw(strings, ...v) {sql = strings.join('?'); values = v; return [{email: 'xrhstosmanis@gmail.com'}];}};
  assert.deepEqual(await automationRecipients(db, {companyId: 'c1', storeId: 's1'}), ['xrhstosmanis@gmail.com']);
  assert.match(sql, /"AutomaticReportRecipient" r[\s\S]*r\."verifiedAt" IS NOT NULL AND r\."revokedAt" IS NULL/);
  assert.match(sql, /r\."companyId"=\?[\s\S]*r\."storeId"=\?/);
  assert.ok(values.includes('c1') && values.includes('s1'));
  for (const f of ['profit-guard', 'invoice-readiness', 'cheaper-supplier', 'weekly-order', 'cash-guard'])
    assert.match(readFileSync(new URL(`../src/services/${f}.js`, import.meta.url), 'utf8'), /automationRecipients\(db, \{companyId: store\.companyId, storeId: store\.id\}\)/, f);
});

test('25/12: double-scan corrections (same item reduced within 10″ of its scan) do not count as a burst', () => {
  const now = new Date('2026-12-25T18:31:00Z'), op = {actorId: 'op1', actorName: 'ΝΤΙΝΟΣ'};
  const list = [];
  for (let i = 0; i < 8; i++) {
    const t0 = now.getTime() - (i + 1) * 4 * 60_000;
    list.push(act('a' + i, 'CART_ITEM_ADD', {productId: 'p' + i, difference: 1.6}, {...op, createdAt: new Date(t0)}));
    list.push(act('b' + i, 'CART_ITEM_ADD', {productId: 'p' + i, difference: 1.6}, {...op, createdAt: new Date(t0)}));
    list.push(act('c' + i, 'CART_QTY_CHANGE', {productId: 'p' + i, difference: -1.6}, {...op, createdAt: new Date(t0 + 3000)}));
  }
  assert.equal(flagBursts(list, now).length, 0);
  // the same removals 30″ after the scan still count
  const late = list.map(a => a.id.startsWith('c') ? {...a, createdAt: new Date(new Date(a.createdAt).getTime() + 30_000)} : a);
  assert.equal(flagBursts(late, now).length, 1);
  // a big single removal is still flagged on its own, quick or not
  assert.equal(flagAction(act('x', 'CART_ITEM_REMOVE', {productId: 'p', difference: -20})).kind, 'REMOVAL');
  assert.equal(isQuickCorrection(act('y', 'CART_CANCEL', {total: 30}), new Map()), false);
});
