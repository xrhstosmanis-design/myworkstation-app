import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {comparePeriod, trimLists} from '../src/integrations/claude-workstation/report-tools.js';
import {evaluateHealth} from '../src/integrations/claude-workstation/phase2-tools.js';

const grant = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u', companyId: 'c', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}};

test('compare periods', () => {
  assert.deepEqual(comparePeriod({from: '2026-12-01', to: '2026-12-18'}, 'previous_period'), {compareFrom: '2026-11-13', compareTo: '2026-11-30'});
  assert.deepEqual(comparePeriod({from: '2026-12-18', to: '2026-12-18'}, 'same_weekday_last_week'), {compareFrom: '2026-12-11', compareTo: '2026-12-11'});
  assert.deepEqual(comparePeriod({from: '2028-02-29', to: '2028-03-01'}, 'last_year'), {compareFrom: '2027-02-28', compareTo: '2027-03-01'});
  assert.equal(comparePeriod({from: '2026-12-01', to: '2026-12-02'}), null);
  assert.throws(() => comparePeriod({from: '2026-12-01', to: '2026-12-02'}, 'x'));
});

test('long lists are cut with an explicit marker', () => {
  const t = trimLists({rows: Array.from({length: 250}, (_, i) => ({i})), small: [1, 2]});
  assert.equal(t.rows.truncated, true); assert.equal(t.rows.total, 250); assert.equal(t.rows.items.length, 200);
  assert.deepEqual(t.small, [1, 2]);
});

test('sales report sends compare dates to the native report; inventory report maps to its path', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return r.path === '/api/stores' ? {ok: true, status: 200, data: [{id: 's1', name: 'A'}]} : {ok: true, status: 200, data: {summary: {revenue: 10}}};};
  const s = await callClaudeTool(grant, 'mws_sales_report', {storeId: 's1', from: '2026-12-18', to: '2026-12-18', compareTo: 'last_year', basis: 'calendar'}, {native});
  assert.deepEqual(calls[0].query, {storeId: 's1', from: '2026-12-18', to: '2026-12-18', timeZone: 'Europe/Athens', includeHourly: '1', compareFrom: '2025-12-18', compareTo: '2025-12-18'});
  assert.equal(s.compare.from, '2025-12-18');
  await assert.rejects(callClaudeTool(grant, 'mws_sales_report', {storeId: 's1', from: '2099-01-01', to: '2099-01-01', compareTo: 'previous_period', basis: 'calendar'}, {native}), {code: 'MWS_COMPARE_INCOMPLETE_DAY'});
  await assert.rejects(callClaudeTool(grant, 'mws_sales_report', {storeId: 's1', from: '2099-01-01', to: '2099-01-01', compareTo: 'previous_period'}, {native}), {code: 'MWS_COMPARE_INCOMPLETE_DAY'});
  await callClaudeTool(grant, 'mws_inventory_report', {all: true, report: 'stocktakes', from: '2026-12-01', to: '2026-12-18'}, {native});
  assert.equal(calls.at(-1).path, '/api/reports/stocktakes');
  await assert.rejects(callClaudeTool(grant, 'mws_inventory_report', {storeId: 's1', report: 'sql', from: '2026-12-01', to: '2026-12-18'}, {native}));
});

test('device alert only after 60 minutes of silence (Αχαρνών 19/12: 8 minutes, selling)', () => {
  const h = evaluateHealth({today: '2026-12-19', nowHour: 23, todaySummary: {sales: 534}, todayHours: [{hour: 23, sales: 10}], history: [],
    devices: [{terminalPos: 'ACHARNON-POS-01', active: true, health: 'OFFLINE', lastSeenMs: Date.now() - 8 * 60_000}]});
  assert.equal(h.status, 'OK');
});

// Production values, Περίπτερο Διαδόχου Παύλου, business day Saturday 19/12/2026 (owner rule:
// the day starts with the first morning shift and ends with the night shift closing on 20/12).
test('sales report business day 19/12 Διαδόχου: morning + afternoon + night shift, exact window, prev-week comparison', async () => {
  const S = (id, op, o, c, cash, card) => ({id, status: 'CLOSED', openedByName: op, openedAt: o, closedAt: c, cashSales: cash, cardSales: card, eftposTotal: card, variance: 0, effectiveVariance: 0});
  const sessions = [S('n18', 'ΝΤΙΝΟΣ', '2026-12-18T20:01:00Z', '2026-12-19T03:50:00Z', 576.8, 379.7),
    S('l19', 'ΛΕΩΝΙΔΑΣ', '2026-12-19T03:51:00Z', '2026-12-19T11:57:00Z', 365.8, 230.7),
    S('k19', 'ΝΙΚΟΣ', '2026-12-19T11:57:00Z', '2026-12-19T19:57:00Z', 346.1, 311.7),
    S('n19', 'ΝΤΙΝΟΣ', '2026-12-19T19:57:00Z', '2026-12-20T03:53:00Z', 601.4, 361.1),
    S('t20', 'ΤΣΙΑΚΑΛΟΣ', '2026-12-20T03:53:00Z', '2026-12-20T11:55:00Z', 156.1, 105.4),
    S('n11', 'ΑΝΤΩΝΗΣ', '2026-12-11T20:08:00Z', '2026-12-12T03:55:00Z', 415.3, 256.1),
    S('l12', 'ΛΕΩΝΙΔΑΣ', '2026-12-12T03:56:00Z', '2026-12-12T12:02:00Z', 171.9, 227.5),
    S('k12', 'ΝΙΚΟΣ', '2026-12-12T12:03:00Z', '2026-12-12T19:58:00Z', 338.7, 226.8),
    S('n12', 'ΝΤΙΝΟΣ', '2026-12-12T19:59:00Z', '2026-12-13T03:51:00Z', 495, 306.6)];
  const calls = [];
  const native = async (g, r) => {
    calls.push(r);
    if (r.path === '/api/stores') return {ok: true, status: 200, data: [{id: 'dia', name: 'Διαδόχου'}]};
    if (r.path.endsWith('/daily-summary')) return {ok: true, status: 200, data: {store: {name: 'Διαδόχου'}, sessions}};
    if (r.path === '/api/commerce/sales/advanced-report') return {ok: true, status: 200, data: {summary: {revenue: '2300.00', sales: 470}, categories: [{category: 'ΚΑΠΝΙΚΑ', quantity: '10', revenue: '800.2'}]}};
    return {ok: false, status: 404};
  };
  const r = await callClaudeTool(grant, 'mws_sales_report', {storeId: 'dia', from: '2026-12-19', to: '2026-12-19', compareTo: 'same_weekday_last_week'}, {native});
  const st = r.stores[0];
  assert.equal(r.basis, 'business_day');
  assert.equal(st.current.shifts, 3);
  assert.equal(st.current.shiftTurnover, 2216.8);
  assert.deepEqual(st.current.window, {from: '2026-12-19T03:51:00.000Z', to: '2026-12-20T03:53:00.000Z'});
  assert.equal(st.previous.shiftTurnover, 1766.5);
  assert.equal(st.comparison.shiftTurnover.change, 450.3);
  assert.equal(st.comparison.shiftTurnover.changePercent, 25.49);
  const adv = calls.filter(c => c.path === '/api/commerce/sales/advanced-report');
  assert.deepEqual(adv[0].query, {storeId: 'dia', from: '2026-12-19T03:51:00.000Z', to: '2026-12-20T03:53:00.000Z'});
  assert.equal(st.current.categories[0].revenue, 800.2);
});
