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
  const s = await callClaudeTool(grant, 'mws_sales_report', {storeId: 's1', from: '2026-12-18', to: '2026-12-18', compareTo: 'last_year'}, {native});
  assert.deepEqual(calls[0].query, {storeId: 's1', from: '2026-12-18', to: '2026-12-18', timeZone: 'Europe/Athens', includeHourly: '1', compareFrom: '2025-12-18', compareTo: '2025-12-18'});
  assert.equal(s.compare.from, '2025-12-18');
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
