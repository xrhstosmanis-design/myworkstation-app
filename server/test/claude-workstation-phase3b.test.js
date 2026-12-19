import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {summarizeExpenses} from '../src/integrations/claude-workstation/phase3b-tools.js';

const grant = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u', companyId: 'c', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}};
// Διαδόχου, βάρδια Λεωνίδα 18/12/2026 (production StoreTransaction, read-only): 5 supplier payments = 1.008,69 €.
const T = (amount, supplier, at, type = 'SUPPLIER_PAYMENT') => ({id: supplier + at, sessionId: 'd2', type, amount, supplierName: supplier, description: 'x', actorName: 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ', occurredAt: at, reversedAt: null});
const data = {store: {name: 'Περίπτερο Διαδόχου Παύλου'}, recent: [{id: 'd2', openedByName: 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ', openedAt: '2026-12-18T03:52:00Z'}, {id: 'd0', openedByName: 'Χ', openedAt: '2026-12-10T05:00:00Z'}],
  recentTransactions: [T(126.17, 'PEPSICO', '2026-12-18T04:37:14Z'), T(8, null, '2026-12-18T03:59:27Z', 'SALE_CASH'), T(21.57, 'ΦΟΡΤΙΣ', '2026-12-18T06:17:11Z'),
    T(189.61, 'ΠΑΠΑΔΟΠΟΥΛΟΣ', '2026-12-18T10:59:32Z'), T(171.34, 'FRESH SNACK', '2026-12-18T11:11:30Z'), T(500, 'ΜΑΝΤΖΙΛΑΣ', '2026-12-18T11:58:00Z'),
    {...T(50, 'ΑΚΥΡΩΜΕΝΟ', '2026-12-18T12:00:00Z'), reversedAt: '2026-12-18T12:05:00Z'}]};

test('expenses: Λεωνίδας 18/12 = 1.008,69 €, sales and reversed rows excluded, by supplier and operator', () => {
  const e = summarizeExpenses(data, {from: '2026-12-18', to: '2026-12-18'});
  assert.equal(e.total, 1008.69); assert.equal(e.count, 5);
  assert.equal(e.bySupplier[0].key, 'ΜΑΝΤΖΙΛΑΣ'); assert.equal(e.byOperator[0].key, 'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ');
  assert.equal(e.coverage.complete, true);
});

test('expenses: a capped native list (500 rows) reports its real covered window', () => {
  const many = Array.from({length: 500}, (_, i) => T(1, null, `2026-12-18T${String(10 + (i % 10)).padStart(2, '0')}:00:00Z`, 'SALE_CASH'));
  const e = summarizeExpenses({recent: data.recent, recentTransactions: many}, {from: '2026-12-15', to: '2026-12-18'});
  assert.equal(e.coverage.complete, false); assert.equal(e.coverage.coveredFrom, '2026-12-18');
});

test('supplier reports and myDATA map to native routes with strict arguments', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return r.path === '/api/stores' ? {ok: true, status: 200, data: [{id: 's1', name: 'A'}]} : {ok: true, status: 200, data: {rows: []}};};
  await callClaudeTool(grant, 'mws_supplier_reports', {storeId: 's1', report: 'balances', from: '2026-12-01', to: '2026-12-18'}, {native});
  assert.equal(calls[0].path, '/api/supplier-control/reports/balances'); assert.deepEqual(calls[0].query, {from: '2026-12-01', to: '2026-12-18'});
  await assert.rejects(callClaudeTool(grant, 'mws_supplier_reports', {storeId: 's1', report: 'export', from: '2026-12-01', to: '2026-12-18'}, {native}));
  await callClaudeTool(grant, 'mws_mydata_status', {all: true}, {native});
  assert.equal(calls.at(-1).path, '/api/commerce/documents/mydata/status'); assert.equal(calls.at(-1).query.storeId, 's1');
  const ex = await callClaudeTool(grant, 'mws_expenses', {storeId: 's1', from: '2026-12-18', to: '2026-12-18'}, {native});
  assert.equal(calls.at(-1).path, '/api/cash/stores/s1/reporting-overview'); assert.equal(ex.stores[0].total, 0);
});
