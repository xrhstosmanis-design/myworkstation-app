import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketChecks} from '../src/integrations/claude-workstation/cash-tools.js';

const grant = {kind: 'OWNER', identity: {userId: 'u1', companyId: 'c1', kind: 'OWNER', authorization: 'Bearer n'}};
const reading = lines => ({lines: lines.map(l => ({uncertain: false, quantityText: null, timeText: null, ...l}))});
const prevClose = reading([{kind: 'OTHER', label: 'ΟΑΣΑ ΗΜΕΡΗΣΙΟ ΚΛΕΙΣΙΜΟ', amountText: '120.00', quantityText: '70', timeText: '14/12/2026 04:50:02'}]);
const dayReadings = [
  reading([{kind: 'OTHER', label: 'ΟΑΣΑ ΗΜΕΡΗΣΙΟ ΚΛΕΙΣΙΜΟ', amountText: '144.50', quantityText: '78', timeText: '15/12/2026 04:52:18'}]),
  reading([{kind: 'OTHER', label: 'ΟΑΣΑ ΛΗΞΗ ΕΡΓΑΣΙΑΣ', amountText: '144.50', timeText: '14/12/2026 04:53:17 15/12/2026 02:38:00'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS90M', quantityText: '67', amountText: '80.40'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 2T', quantityText: '5', amountText: '11.50'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 5D', quantityText: '1', amountText: '8.20'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ AIRP 90', quantityText: '1', amountText: '9.00'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 5T', quantityText: '2', amountText: '11.40'},
    {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 10+1T', quantityText: '2', amountText: '24.00'}]),
  reading([{kind: 'EXPENSE', label: 'ΕΙΣΙΤΗΡΙΑ', amountText: '140,00'}]),
];
function ctx(fares) {
  const calls = [];
  return {calls, native: async (g, r) => {calls.push(r);
    if (r.path.endsWith('/pos-submission')) return {ok: true, data: {photos: (r.query.cashDay === '2026-12-13' ? [prevClose] : []).map(x => ({reading: {extraction: x}}))}};
    if (r.path.endsWith('/fare-sales')) return {ok: true, data: {fares}};
    return {ok: false, status: 404};}};
}

test('ticket check: machine close vs POS in the machine window, missing tickets by unit price', async () => {
  const c = ctx([{name: 'ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ', quantity: 60, amount: 72}, {name: 'ΕΙΣΙΤΗΡΙΟ 2 ΔΙΑΔΡΟΜΩΝ', quantity: 5, amount: 11.5}, {name: 'ΕΙΣΙΤΗΡΙΟ 5 ΗΜΕΡΩΝ', quantity: 1, amount: 8.2},
    {name: 'ΕΙΣΙΤΗΡΙΟ ΜΕΤΡΟ ΑΕΡΟΔΡΟΜΙΟΥ', quantity: 1, amount: 9}, {name: 'ΕΙΣΙΤΗΡΙΟ 10 ΔΙΑΔΡΟΜΩΝ', quantity: 2, amount: 24}]);
  const findings = [];
  const out = await ticketChecks(grant, c, {storeId: 'st1'}, ['2026-12-14'], {'2026-12-14': {available: true, readings: dayReadings.map(r => r)}}, [], findings);
  const d = out['2026-12-14'];
  assert.equal(d.source, 'MACHINE');
  assert.deepEqual(d.window, {from: '2026-12-14T04:50:02', to: '2026-12-15T04:52:18', exact: true});
  assert.equal(d.machineTotal, 144.5); assert.equal(d.posTotal, 124.7); assert.equal(d.difference, 19.8); assert.equal(d.handwritten, 140);
  const fare = c.calls.find(x => x.path.endsWith('/fare-sales'));
  assert.deepEqual(fare.query, {from: '2026-12-14T04:50:02', to: '2026-12-15T04:52:18'});
  const diff = findings.find(f => f.rule === 'TICKET_MACHINE_DIFFERENCE');
  assert.deepEqual(diff.missing.map(m => [m.unitPrice, m.quantity]), [[1.2, 7], [5.7, 2]]);
  assert.ok(findings.some(f => f.rule === 'TICKET_PAPER_VS_MACHINE' && f.handwritten === 140));
});

test('ticket check: without a machine receipt the handwritten amount is compared over the business day', async () => {
  const c = ctx([{name: 'ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ', quantity: 100, amount: 120}]);
  const findings = [];
  const shifts = [{cashDay: '2026-12-20', openedAtIso: '2026-12-20T05:00:00.000Z', closedAtIso: '2026-12-21T05:00:00.000Z'}];
  const out = await ticketChecks(grant, c, {storeId: 'st1'}, ['2026-12-20'], {'2026-12-20': {available: true, readings: [dayReadings[2]]}}, shifts, findings);
  assert.equal(out['2026-12-20'].source, 'HANDWRITTEN');
  assert.deepEqual(out['2026-12-20'].window, {from: '2026-12-20T07:00:00', to: '2026-12-21T07:00:00', exact: false});
  assert.equal(out['2026-12-20'].difference, 20);
  assert.equal(findings[0].rule, 'TICKET_MACHINE_DIFFERENCE');
});
