import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {athensMidnight, summarizeWorkforce} from '../src/integrations/claude-workstation/workforce-tools.js';

test('Athens midnight is DST-safe', () => {
  assert.equal(athensMidnight('2026-12-01'), '2026-11-30T22:00:00.000Z');
  assert.equal(athensMidnight('2026-07-01'), '2026-06-30T21:00:00.000Z');
  assert.equal(athensMidnight('2026-03-29'), '2026-03-28T22:00:00.000Z');
  assert.equal(athensMidnight('2026-10-25'), '2026-10-24T21:00:00.000Z');
});

test('summary: hours, cost, labor %, revenue per hour; no cost when remuneration is pending', () => {
  const s = summarizeWorkforce({entries: [{employeeName: 'Α', paymentType: 'HOURLY', actualMinutes: 600, overtimeMinutes: 30, hourlyRate: 6, workDays: 2, grossAmount: 60},
    {employeeName: 'Β', paymentType: 'DAILY', actualMinutes: 960, overtimeMinutes: 0, workDays: 2, grossAmount: 100}], totalAmount: 160, pendingRemunerationCount: 0}, 2000);
  assert.equal(s.totalHours, 26); assert.equal(s.payrollCost, 160); assert.equal(s.laborCostPercent, 8); assert.equal(s.revenuePerHour, 76.92);
  assert.equal(s.employees[0].employee, 'Β'); assert.equal(s.employees[1].overtimeHours, 0.5);
  const pending = summarizeWorkforce({entries: [{employeeName: 'Γ', paymentType: 'UNSET', actualMinutes: 60}], totalAmount: null, pendingRemunerationCount: 1, note: 'Εκκρεμούν αμοιβές'}, 500);
  assert.equal(pending.payrollCost, null); assert.equal(pending.laborCostPercent, null); assert.equal(pending.pendingRemunerationCount, 1);
});

test('native calls: owner company path, Athens bounds, revenue from the sales report', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/payroll/preview')) return {ok: true, status: 200, data: {entries: [], totalAmount: 0, pendingRemunerationCount: 0}};
    return {ok: true, status: 200, data: {summary: {revenue: '1000.00'}}};
  };
  const grant = {kind: 'OWNER', identity: {userId: 'u', companyId: 'c1', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}};
  await callClaudeTool(grant, 'mws_workforce', {storeId: 'st1', from: '2026-12-01', to: '2026-12-19'}, {native});
  assert.equal(calls[0].path, '/api/platform/store-modules/companies/c1/stores/st1/workforce-v2/payroll/preview');
  assert.deepEqual(calls[0].query, {from: '2026-11-30T22:00:00.000Z', to: '2026-12-19T22:00:00.000Z'});
  assert.equal(calls[1].path, '/api/commerce/sales/advanced-report');
});
