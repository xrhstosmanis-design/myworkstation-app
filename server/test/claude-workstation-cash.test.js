import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {countingErrorPairs, paperArithmetic, sameOperator, resolveStores} from '../src/integrations/claude-workstation/cash-tools.js';

// Production values of 18/12/2026 (read-only, CashShiftSession + Sale), used as fixtures.
const ACH = 'cmw0pwyvo000uokg2jrjm1p0c', DIA = 'cmulmjjoc000qqlbf2bn2ifj0';
const S = (id, op, opened, closed, cash, card, eftpos, exp, variance) => ({id, status: 'CLOSED', terminalPos: 'POS-01', shiftLabel: 'Βάρδια',
  openedByName: op, closedByName: op, openedAt: opened, closedAt: closed, cashSales: cash, cardSales: card, eftposTotal: eftpos, expenses: exp,
  variance, effectiveVariance: variance, cardVariance: card - eftpos, openingVariance: 0, closeReconciliationStatus: null});
const sessions = {
  [ACH]: [S('a1', 'ΘΕΟΔΩΡΗΣ ΖΩΗΣ', '2026-12-17T21:06:00Z', '2026-12-18T05:15:00Z', 422.4, 237.8, 237.8, 0, 14.2),
    S('a2', 'Θεόφιλος', '2026-12-18T05:15:00Z', '2026-12-18T13:22:00Z', 685, 272.4, 272.4, 2291.54, -5.36),
    S('a3', 'ΒΙΟΛΕΤΑ ΣΑΜΙΩΤΗ', '2026-12-18T13:22:00Z', '2026-12-18T20:56:00Z', 807.4, 445.5, 445, 0, 3.9)],
  [DIA]: [S('d1', 'ΝΤΙΝΟΣ ΠΑΝΑΓΙΩΤ', '2026-12-17T20:00:00Z', '2026-12-18T03:51:00Z', 289, 258.5, 258.5, 0, 3.3),
    S('d2', 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ', '2026-12-18T03:52:00Z', '2026-12-18T12:09:00Z', 290.4, 124.1, 124.1, 1008.69, 0),
    S('d3', 'ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ', '2026-12-18T12:09:00Z', '2026-12-18T20:01:00Z', 406.9, 285.1, 285.1, 0, -2.26)],
};
const employees = {
  // Business-day window 18/12 (morning → evening shift; the night shifts opened on 17/12 belong to 17/12).
  [ACH]: [{employee: 'ΒΙΟΛΕΤΑ ΣΑΜΙΩΤΗ', sales: 250, revenue: '1252.90'}, {employee: 'Θεόφιλος', sales: 219, revenue: '957.40'}],
  [DIA]: [{employee: 'ΑΝΤΡΕΑΣ ΑΧΤΥΠΗΣ', sales: 129, revenue: '692.00'}, {employee: 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ', sales: 74, revenue: '414.50'}],
};
const eleniPaper = {status: 'EXTRACTED_UNVERIFIED', actorName: 'Χρήστος', readAt: '2026-12-19T08:00:00Z', extraction: {dateText: '18/12', documentDate: '2026-12-18', operatorText: 'ΕΛΕΝΗ', shiftText: 'ΑΠΟΓΕΥΜΑ',
  lines: [{kind: 'CLOSING_CASH', label: 'ΦΥΛΑΞΗ', amountText: '200,00', uncertain: false}, {kind: 'CLOSING_CASH', label: 'ΚΕΡΜΑΤΑ', amountText: '35,50', uncertain: false},
    {kind: 'CLOSING_CASH', label: 'ΣΥΡΤΑΡΙ', amountText: '64,50', uncertain: false}, {kind: 'CLOSING_CASH', label: 'ΑΦΗΣΑ', amountText: '306,00', uncertain: false}], notes: []}};

function ctxFor(kind = 'OWNER') {
  const calls = [];
  const native = async (grant, r) => {
    calls.push(r);
    const store = (r.path.match(/stores\/([^/]+)/) || [])[1] || r.query?.storeId;
    if (r.path === '/api/stores') return {ok: true, status: 200, data: [{id: ACH, name: 'Αχαρνών 309'}, {id: DIA, name: 'Περίπτερο Διαδόχου Παύλου'}]};
    if (r.path.endsWith('/daily-summary') || r.path.endsWith('/cash-daily-summary'))
      return {ok: true, status: 200, data: {store: {id: store, name: store === ACH ? 'Αχαρνών 309' : 'Περίπτερο Διαδόχου Παύλου'}, sessions: sessions[store], alerts: [], expenseChecks: [], status: 'NEEDS_REVIEW', reconciliation: {issues: [], sales: new Array(500).fill({})}}};
    if (r.path === '/api/commerce/sales/advanced-report') return {ok: true, status: 200, data: {employees: employees[store]}};
    if (r.path.endsWith('/pos-submission')) {
      if (store === ACH) return {ok: true, status: 200, data: {photos: []}};
      return {ok: true, status: 200, data: {photos: [{messageId: 'm1', checksum: 'c'.repeat(64), filename: 'x.jpg', mimeType: 'image/jpeg', uploadedAt: '2026-12-18T20:10:00Z', data: 'AAAA', reading: eleniPaper}]}};
    }
    return {ok: false, status: 404};
  };
  return {calls, ctx: {native}, grant: {kind, displayName: 'Δ', identity: {userId: 'u', companyId: 'c', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}}};
}

test('cash shifts for business day 18/12: variances, card difference sign, night shift of 17/12 excluded, totals', async () => {
  const {ctx, grant, calls} = ctxFor();
  const r = await callClaudeTool(grant, 'mws_cash_shifts', {storeIds: [ACH, DIA], from: '2026-12-18', to: '2026-12-18'}, ctx);
  const ach = r.stores.find(s => s.store.storeId === ACH), dia = r.stores.find(s => s.store.storeId === DIA);
  const by = (st, op) => st.shifts.find(s => s.operator === op);
  assert.equal(by(ach, 'Θεόφιλος').cashVariance, -5.36);
  assert.equal(by(ach, 'ΒΙΟΛΕΤΑ ΣΑΜΙΩΤΗ').cashVariance, 3.9);
  assert.equal(by(ach, 'ΒΙΟΛΕΤΑ ΣΑΜΙΩΤΗ').cardDifference, -0.5);
  assert.equal(by(dia, 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ').cashVariance, 0);
  assert.equal(by(dia, 'ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ').cashVariance, -2.26);
  // Opened 17/12 23:06 Athens → business day 17/12 (owner rule), so not part of 18/12.
  assert.equal(by(ach, 'ΘΕΟΔΩΡΗΣ ΖΩΗΣ'), undefined);
  assert.equal(by(ach, 'Θεόφιλος').cashDay, '2026-12-18');
  assert.equal(ach.totals.shortage, -5.36); assert.equal(ach.totals.surplus, 3.9); assert.equal(ach.totals.turnover, 2210.3);
  const q = calls.find(c => c.path.endsWith('/daily-summary')).query;
  assert.deepEqual(q, {period: 'CUSTOM', date: '2026-12-19', from: '2026-12-18', to: '2026-12-19'});
});

test('reconciliation 18/12: sales as Αχτύπης in Ελένη shift, paper addition error 6€, missing paper, no false pairs', async () => {
  const {ctx, grant, calls} = ctxFor();
  const r = await callClaudeTool(grant, 'mws_cash_reconciliation', {storeIds: [ACH, DIA], from: '2026-12-18', to: '2026-12-18'}, ctx);
  assert.ok(calls.some(c => c.path === '/api/commerce/sales/advanced-report' && c.query.storeId === DIA && c.query.from === '2026-12-18T03:52:00.000Z' && c.query.to === '2026-12-18T20:01:00.000Z'));
  const ach = r.stores.find(s => s.store.storeId === ACH), dia = r.stores.find(s => s.store.storeId === DIA);
  const other = dia.findings.filter(f => f.rule === 'SALES_UNDER_OTHER_OPERATOR');
  assert.equal(other.length, 1); assert.equal(other[0].posAccount, 'ΑΝΤΡΕΑΣ ΑΧΤΥΠΗΣ'); assert.equal(other[0].sales, 129);
  assert.equal(ach.findings.filter(f => f.rule === 'SALES_UNDER_OTHER_OPERATOR').length, 0);
  const paper = dia.findings.find(f => f.rule === 'PAPER_ARITHMETIC');
  assert.equal(paper.difference, 6); assert.equal(paper.sum, 300); assert.equal(paper.left, 306);
  assert.ok(ach.findings.some(f => f.rule === 'PAPER_MISSING' && f.cashDay === '2026-12-18'));
  assert.equal(ach.findings.filter(f => f.rule === 'COUNTING_ERROR_PAIR').length, 0);
  assert.ok(ach.findings.some(f => f.rule === 'CARD_DIFFERENCE' && f.amount === -0.5));
  assert.equal(dia.byOperator.find(o => o.operator === 'ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ').cashVariance, -2.26);
  assert.equal(JSON.stringify(r).includes('"sales":[{'), false); // native per-sale list not copied
  assert.deepEqual(dia.businessDay.window, {from: '2026-12-18T03:52:00.000Z', to: '2026-12-18T20:01:00.000Z'});
});

test('staff: no paper reading, staff cash route with store header', async () => {
  const {ctx, grant, calls} = ctxFor('STAFF');
  await callClaudeTool(grant, 'mws_cash_reconciliation', {storeId: DIA, from: '2026-12-18', to: '2026-12-18'}, ctx);
  assert.ok(calls.some(c => c.path === `/api/backoffice-staff/passive/stores/${DIA}/cash-daily-summary` && c.storeId === DIA));
  assert.equal(calls.some(c => c.path.endsWith('/pos-submission')), false);
});

test('rules: counting pairs within 10%, operator name matching, paper arithmetic parsing', () => {
  const pairs = countingErrorPairs([{sessionId: 'x', cashDay: 'd', operator: 'A', cashVariance: 10}, {sessionId: 'y', cashDay: 'd', operator: 'B', cashVariance: -9.2},
    {sessionId: 'z', cashDay: 'e', operator: 'C', cashVariance: 10}, {sessionId: 'w', cashDay: 'e', operator: 'D', cashVariance: -8}]);
  assert.equal(pairs.length, 1); assert.equal(pairs[0].net, 0.8);
  assert.ok(sameOperator('ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ', 'Ελένη Τσιτσίκα')); assert.ok(sameOperator('Θεόφιλος', 'ΘΕΟΦΙΛΟΣ'));
  assert.ok(!sameOperator('ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ', 'ΑΝΤΡΕΑΣ ΑΧΤΥΠΗΣ'));
  assert.deepEqual(paperArithmetic([{label: 'Φύλαξη', amountText: '1.200,00€'}, {label: 'κέρματα', amountText: '50'}, {label: 'Συρτάρι', amountText: '100,5'}, {label: 'Άφησα', amountText: '1350,50'}]),
    {custody: 1200, coins: 50, drawer: 100.5, left: 1350.5, sum: 1350.5, difference: 0, ok: true});
  assert.equal(paperArithmetic([{label: 'Φύλαξη', amountText: '10'}]), null);
});

test('store selection: exactly one of storeId/storeIds/all, period limits', async () => {
  const {ctx, grant} = ctxFor();
  await assert.rejects(resolveStores(grant, ctx, {storeId: ACH, all: true}), {code: 'MWS_INVALID_ARGUMENTS'});
  assert.equal((await resolveStores(grant, ctx, {all: true})).length, 2);
  await assert.rejects(callClaudeTool(grant, 'mws_cash_shifts', {all: true, from: '2026-10-01', to: '2026-12-18'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
  await assert.rejects(callClaudeTool(grant, 'mws_cash_reconciliation', {all: true, from: '2026-11-01', to: '2026-12-18'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
});

test('paper sheets: readings returned; images only as MCP content when sharp can decode', async () => {
  const {ctx, grant} = ctxFor();
  const r = await callClaudeTool(grant, 'mws_cash_paper_sheets', {storeId: DIA, cashDay: '2026-12-18', images: false}, ctx);
  assert.equal(r.count, 1); assert.equal(r.photos[0].reading.arithmetic.difference, 6);
  assert.equal(r.photos[0].data, undefined); assert.equal(r._content, undefined);
});
