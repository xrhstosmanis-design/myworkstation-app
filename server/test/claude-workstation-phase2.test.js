import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {evaluateHealth, HEALTH} from '../src/integrations/claude-workstation/phase2-tools.js';

const grant = kind => ({kind, displayName: 'Δ', identity: {userId: 'u', companyId: 'c', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}});
// 2026-12-18 is a Friday; history has previous Fridays.
const fridays = ['2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11'].map(day => ({day, sales: 300}));

test('health: zero sales on a normally busy weekday is an alert (Δράκου case)', () => {
  const h = evaluateHealth({today: '2026-12-18', nowHour: 12, todaySummary: {sales: 0, revenue: null}, todayHours: [], history: fridays, terminals: [], devices: []});
  assert.equal(h.status, 'ALERT'); assert.equal(h.findings[0].rule, 'ZERO_SALES_UNUSUAL'); assert.equal(h.sameWeekdayAverage, 300);
  // Δράκου 19/12/2026 (production): only 17/12 = 115 sales in the last weeks, none on 18-19.
  const drakou = evaluateHealth({today: '2026-12-19', nowHour: 12, todaySummary: {sales: 0}, todayHours: [], history: [{day: '2026-12-07', sales: 2}, {day: '2026-12-17', sales: 115}]});
  assert.equal(drakou.status, 'ALERT'); assert.equal(drakou.findings[0].lastSaleDay, '2026-12-17'); assert.equal(drakou.last7DaysAverage, 16.43);
  const early = evaluateHealth({today: '2026-12-18', nowHour: 7, todaySummary: {sales: 0}, todayHours: [], history: fridays});
  assert.equal(early.status, 'OK');
  const quiet = evaluateHealth({today: '2026-12-18', nowHour: 12, todaySummary: {sales: 0}, todayHours: [], history: fridays.map(d => ({...d, sales: 2}))});
  assert.equal(quiet.status, 'OK');
});

test('health: silence, long open shift, offline sync and offline device', () => {
  const h = evaluateHealth({today: '2026-12-18', nowHour: 18, todaySummary: {sales: 50, revenue: '400.5'}, todayHours: [{hour: 9, sales: 20}, {hour: 13, sales: 30}], history: fridays,
    terminals: [{terminalPos: 'POS-01', openSession: {operator: 'Χ', hoursOpen: HEALTH.openShiftHours + 1}, offlineSync: {pending: 2, failed: 0}}, {terminalPos: 'POS-02', openSession: null, offlineSync: {pending: 0, failed: 1}}],
    devices: [{terminalPos: 'POS-02', active: true, health: 'OFFLINE', lastSeenMs: Date.now() - 3 * 3600_000}, {terminalPos: 'POS-03', active: false, health: 'DISABLED'},
      {terminalPos: 'POS-04', active: true, health: 'OFFLINE', lastSeenMs: Date.now() - 8 * 60_000}, {terminalPos: 'POS-05', active: true, health: 'OFFLINE', lastSeenMs: null}]});
  const rules = h.findings.map(f => f.rule).sort();
  assert.deepEqual(rules, ['DEVICE_OFFLINE', 'NO_RECENT_SALES', 'OFFLINE_SYNC_FAILED', 'OFFLINE_SYNC_PENDING', 'OPEN_SHIFT_LONG']);
  assert.equal(h.lastSalesHour, 13); assert.equal(h.revenueToday, 400.5); assert.equal(h.status, 'ALERT');
  assert.equal(h.findings.filter(f => f.rule === 'DEVICE_OFFLINE').length, 1); // 8' gap and never-activated are not alerts
  assert.equal(h.findings.find(f => f.rule === 'DEVICE_OFFLINE').severity, 'HIGH'); // no sales in the last 3 hours
});

test('health: offline sales silent for 24h are possibly lost, not waiting', () => {
  const run = offlineSync => evaluateHealth({today: '2026-12-22', nowHour: 11, todaySummary: {sales: 73}, todayHours: [{hour: 11, sales: 5}], history: [],
    terminals: [{terminalPos: 'POS-01', openSession: null, offlineSync}]}).findings;
  const old = run({pending: 2, failed: 0, stalePending: 2, staleFailed: 0, oldestStaleAt: '2026-10-16 01:38'});
  assert.deepEqual(old.map(f => [f.rule, f.count, f.since]), [['OFFLINE_SALE_POSSIBLY_LOST', 2, '2026-10-16 01:38']]);
  const mixed = run({pending: 3, failed: 1, stalePending: 2, staleFailed: 1});
  assert.deepEqual(mixed.map(f => [f.rule, f.count ?? f.pending]), [['OFFLINE_SALE_POSSIBLY_LOST', 3], ['OFFLINE_SYNC_PENDING', 1]]);
});

test('operator anomalies reads the native module per store and reports module denial', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/stores') return {ok: true, status: 200, data: [{id: 's1', name: 'A'}, {id: 's2', name: 'B'}]};
    if (r.query?.storeId === 's1') return {ok: true, status: 200, data: {operators: [{operatorName: 'Λεωνίδας', items: 1439}], flags: []}};
    return {ok: false, status: 403, message: 'Το module δεν είναι ενεργό.'};
  };
  const r = await callClaudeTool(grant('OWNER'), 'mws_operator_anomalies', {all: true, from: '2026-12-13', to: '2026-12-19'}, {native});
  assert.equal(r.stores[0].operators[0].items, 1439);
  assert.equal(r.stores[1].ok, false); assert.match(r.stores[1].reason, /δεν είναι ενεργό/);
  assert.ok(calls.every(c => c.path !== '/api/commerce/operator-anomalies' || (c.query.from === '2026-12-13' && c.query.to === '2026-12-19')));
});

test('store health: owner path uses native sales, cash overview per terminal header', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/sales/advanced-report') return {ok: true, status: 200, data: r.query.from === r.query.to ? {summary: {sales: 10, revenue: '50'}, hours: [{hour: 8, sales: 10}]} : {daily: fridays}};
    if (r.path.endsWith('/daily-summary')) return {ok: true, status: 200, data: {sessions: [{id: 'x', terminalPos: 'POS-01', closedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), openedAt: new Date(Date.now() - 2 * 86_400_000 - 8 * 3600_000).toISOString()}]}};
    if (r.path.endsWith('/overview')) return {ok: true, status: 200, data: {openSession: {openedByName: 'Ν', openedAt: new Date(Date.now() - 2 * 3600_000).toISOString()}, offlineSync: {counts: {pending: 0, failed: 0}}}};
    return {ok: false, status: 404};
  };
  const r = await callClaudeTool(grant('OWNER'), 'mws_store_health', {storeId: 's1'}, {native});
  const ov = calls.find(c => c.path.endsWith('/overview'));
  assert.equal(ov.terminalPos, 'POS-01');
  assert.equal(r.stores[0].terminals[0].openSession.operator, 'Ν');
  assert.ok(r.stores[0].terminals[0].openSession.hoursOpen < 3);
  assert.equal(typeof r.summary.ok, 'number');
});
