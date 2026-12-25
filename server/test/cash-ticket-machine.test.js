import test from 'node:test';
import assert from 'node:assert/strict';
import {machineFromReadings, handwrittenTickets, compareByUnitPrice, machineWindow, posTicketLines, isTicketMachineDocument, printedStamps} from '../src/services/cash-ticket-machine.js';

// Πραγματικές αποδείξεις Αχαρνών 309, 15/12/2026 (μηχάνημα 1000000688).
const closeReading = {lines: [{kind: 'OTHER', label: 'ΟΑΣΑ ΗΜΕΡΗΣΙΟ ΚΛΕΙΣΙΜΟ', amountText: '144.50', quantityText: '78', timeText: '15/12/2026 04:52:18', uncertain: false}]};
const sessionReading = {lines: [
  {kind: 'OTHER', label: 'ΟΑΣΑ ΛΗΞΗ ΕΡΓΑΣΙΑΣ', amountText: '144.50', timeText: '14/12/2026 04:53:17 - 15/12/2026 02:38:00', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS90M', quantityText: '67', amountText: '80.40', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 2T', quantityText: '5', amountText: '11.50', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 5D', quantityText: '1', amountText: '8.20', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ AIRP 90', quantityText: '1', amountText: '9.00', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 5T', quantityText: '2', amountText: '11.40', uncertain: false},
  {kind: 'OTHER', label: 'ΟΑΣΑ ΕΙΔΟΣ ATHENS 10+1T', quantityText: '2', amountText: '24.00', uncertain: false},
]};
const emptySession = {lines: [{kind: 'OTHER', label: 'ΟΑΣΑ ΛΗΞΗ ΕΡΓΑΣΙΑΣ', amountText: '0.00', timeText: '15/12/2026 02:51:03 15/12/2026 02:58:00', uncertain: false}]};

test('machine receipts: daily close, sessions and items; duplicate photo counts once', () => {
  const m = machineFromReadings([closeReading, sessionReading, emptySession, sessionReading]);
  assert.deepEqual(m.closes, [{at: '2026-12-15T04:52:18', amountCents: 14450, count: 78}]);
  assert.equal(m.sessions.length, 2);
  assert.equal(m.items.length, 6);
  assert.equal(m.items.reduce((a, i) => a + i.amountCents, 0), 14450);
  assert.ok(isTicketMachineDocument(sessionReading));
  assert.equal(isTicketMachineDocument({lines: [{kind: 'CLOSING_CASH', label: 'Άφησα', amountText: '100'}, ...closeReading.lines]}), false);
  assert.deepEqual(printedStamps('14/12/2026 04:53:17 - 15/12/2026 02:38:00'), ['2026-12-14T04:53:17', '2026-12-15T02:38:00']);
});

test('machine window: previous close to this close; otherwise first session start (not exact)', () => {
  const m = machineFromReadings([closeReading, sessionReading]);
  assert.deepEqual(machineWindow(m, [{at: '2026-12-14T04:50:02'}]), {from: '2026-12-14T04:50:02', to: '2026-12-15T04:52:18', exact: true});
  assert.deepEqual(machineWindow(m, []), {from: '2026-12-14T04:53:17', to: '2026-12-15T04:52:18', exact: false});
  assert.equal(machineWindow(machineFromReadings([closeReading]), []), null);
});

test('comparison by unit price names the tickets missing on the POS', () => {
  const m = machineFromReadings([sessionReading]);
  const pos = posTicketLines([
    {description: 'ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ', quantity: 60, revenue: 72},
    {description: 'ΕΙΣΙΤΗΡΙΟ 2 ΔΙΑΔΡΟΜΩΝ', quantity: 5, revenue: 11.5},
    {description: 'ΕΙΣΙΤΗΡΙΟ 10 ΔΙΑΔΡΟΜΩΝ', quantity: 2, revenue: 24},
    {description: 'ΚΑΡΤΑ ΣΙΜ VODAFONE', quantity: 1, revenue: 5},
  ]);
  assert.equal(pos.length, 3);
  const rows = compareByUnitPrice(m.items, pos);
  const at = c => rows.find(r => r.unitCents === c);
  assert.equal(at(120).missingOnPos, 7);
  assert.equal(at(230).missingOnPos, 0);
  assert.equal(at(570).missingOnPos, 2);
  assert.equal(at(900).missingOnPos, 1);
  assert.equal(at(1200).missingOnPos, 0);
});

test('handwritten «ΕΙΣΙΤΗΡΙΑ» counts; a ticket payment to the bank does not', () => {
  const hw = handwrittenTickets([{lines: [
    {kind: 'EXPENSE', label: 'ΕΙΣΗΤΗΡΙΑ — ΤΡΑΠΕΖΑ', amountText: '100 — 2600', uncertain: false},
    {kind: 'EXPENSE', label: 'ΕΙΣΗΤΗΡΙΑ', amountText: '236,20', uncertain: false},
    {kind: 'EXPENSE', label: 'Νυχτερινή βάρδια — ΕΙΣΙΤΗΡΙΑ', amountText: '96,40', uncertain: true},
    ...closeReading.lines,
  ]}]);
  assert.deepEqual(hw.map(h => [h.amountCents, h.uncertain]), [[23620, false], [9640, true]]);
});
