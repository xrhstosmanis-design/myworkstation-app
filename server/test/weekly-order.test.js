import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {weeklyForecast, proposeQuantity, weeklyOrderEmail} from '../src/services/weekly-order.js';

test('23/12: forecast weights the last two weeks double; quantity in whole packs', () => {
  // Διαδόχου 23/12: ΝΕΡΟ 500ML 743/640/562/495 τεμ., κιβώτιο 24, απόθεμα -100 (αναξιόπιστο).
  assert.equal(Math.round(weeklyForecast([743, 640, 562, 495])), 637);
  const q = proposeQuantity({weeks: [743, 640, 562, 495], stock: -100, unitsPerPack: 24});
  assert.deepEqual({packs: q.packs, units: q.units, negativeStock: q.negativeStock}, {packs: 32, units: 768, negativeStock: true});
  assert.equal(proposeQuantity({weeks: [10, 10, 10, 10], stock: 30, unitsPerPack: 1}), null); // 12 - 30 < 0
  assert.equal(proposeQuantity({weeks: [0, 0, 1, 0], stock: 0, unitsPerPack: 1}), null);       // < 1 την εβδομάδα
  assert.equal(proposeQuantity({weeks: [10, 10, 10, 10], stock: 5, unitsPerPack: 1}).units, 7);
});

test('23/12: email per supplier, says nothing is ordered automatically', () => {
  const r = {items: 1, negativeStockItems: 1, suppliers: [{supplierName: 'ΑΦΟΙ ΣΩΤΗΡΟΠΟΥΛΟΙ', estimatedNet: 52.8, items: [
    {name: 'ΝΕΡΟ 500ML', packs: 32, unitsPerPack: 24, units: 768, forecast: 637, stock: -100, negativeStock: true}]}]};
  const {subject, text} = weeklyOrderEmail({storeName: 'Διαδόχου', date: '27/12/2026', r});
  assert.equal(subject, 'Διαδόχου · Παραγγελία εβδομάδας 27/12/2026 · 1 είδη · 1 προμηθευτές');
  assert.match(text, /■ ΑΦΟΙ ΣΩΤΗΡΟΠΟΥΛΟΙ — 1 είδη · ~52,80 € χωρίς ΦΠΑ/);
  assert.match(text, /ΝΕΡΟ 500ML: 32 κιβ\. × 24 = 768 τεμ\. \(πουλάτε ~637\/εβδ\., απόθεμα -100 — ελέγξτε απόθεμα\)/);
  assert.match(text, /Τίποτα δεν παραγγέλνεται αυτόματα/);
});

test('23/12: weekly order wired (owner-only route, read-only Claude tool, Sunday scheduler)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/weekly-order",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createWeeklyOrderHandler\(\)\)/);
  assert.match(index, /weeklyOrderScheduler\.start\(\)/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/tools.js', import.meta.url), 'utf8'), /\.\.\.weeklyOrderTools[,\]]/);
});
