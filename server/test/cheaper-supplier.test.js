import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findCheaper, cheaperSupplierEmail} from '../src/services/cheaper-supplier.js';

const now = new Date('2026-12-23T12:00:00Z');
const row = (productId, supplierId, lastCost, at, extra = {}) => ({productId, productName: 'RED BULL 250ML', supplierId, supplierName: supplierId.toUpperCase(),
  lastCost, bestCost: lastCost, lastPurchaseAt: at, lastDocumentNumber: 'Τ' + supplierId, unitLabel: 'τεμ.', ...extra});

test('23/12: cheaper other supplier → annual saving with sales 90d × 4', () => {
  const rows = [row('p1', 'a', 1.20, '2026-12-20'), row('p1', 'b', 1.08, '2026-11-15')];
  const [i] = findCheaper(rows, new Map([['p1', 300]]), {now});
  assert.equal(i.currentSupplier, 'A');
  assert.equal(i.cheaper.kind, 'OTHER_SUPPLIER');
  assert.equal(i.cheaper.supplierName, 'B');
  assert.equal(i.diffPerUnit, 0.12);
  assert.equal(i.diffPercent, 10);
  assert.equal(i.annualUnits, 1200);
  assert.equal(i.annualSaving, 144);
});

test('23/12: same supplier was cheaper before; old/irrelevant/suspect cases are skipped', () => {
  const same = findCheaper([row('p1', 'a', 1.20, '2026-12-20', {bestCost: 1.10, bestPurchaseAt: '2026-09-01', bestDocumentNumber: 'X'})], new Map([['p1', 300]]), {now});
  assert.equal(same[0].cheaper.kind, 'SAME_SUPPLIER_BEFORE');
  assert.equal(same[0].annualSaving, 120);
  // Ο φθηνότερος αγοράστηκε πριν από 6+ μήνες → δεν μετρά.
  assert.equal(findCheaper([row('p1', 'a', 1.20, '2026-12-20'), row('p1', 'b', 1.0, '2026-03-01')], new Map([['p1', 300]]), {now}).length, 0);
  // Διαφορά < 2% ή ετήσια < 10 € → όχι.
  assert.equal(findCheaper([row('p1', 'a', 1.20, '2026-12-20'), row('p1', 'b', 1.19, '2026-12-01')], new Map([['p1', 3000]]), {now}).length, 0);
  assert.equal(findCheaper([row('p1', 'a', 1.20, '2026-12-20'), row('p1', 'b', 1.0, '2026-12-01')], new Map([['p1', 5]]), {now}).length, 0);
  // > 30% φθηνότερο = πιθανό λάθος συσκευασίας/αντιστοίχισης → όχι (Διαδόχου 24/12: HEINEKEN 1,24 vs 0,68, KARELIA 4,10 vs 1,99).
  assert.equal(findCheaper([row('p1', 'a', 9.90, '2026-12-20'), row('p1', 'b', 0.41, '2026-12-01')], new Map([['p1', 300]]), {now}).length, 0);
  assert.equal(findCheaper([row('p1', 'a', 1.2438, '2026-12-20', {bestCost: 0.6788, bestPurchaseAt: '2026-11-01'})], new Map([['p1', 300]]), {now}).length, 0);
  assert.equal(findCheaper([row('p1', 'a', 4.102, '2026-12-20'), row('p1', 'b', 1.985, '2026-12-01')], new Map([['p1', 300]]), {now}).length, 0);
});

test('23/12: email shows where it was cheaper and how much per year', () => {
  const [i] = findCheaper([row('p1', 'a', 1.20, '2026-12-20'), row('p1', 'b', 1.08, '2026-11-15')], new Map([['p1', 300]]), {now});
  const {subject, text} = cheaperSupplierEmail({storeName: 'ΔΡΑΚΟΥ', date: '28/12/2026', items: [i], total: i.annualSaving});
  assert.equal(subject, 'ΔΡΑΚΟΥ · Φθηνότερος προμηθευτής 28/12/2026 · 1 είδη · έως 144,00 €/χρόνο');
  assert.match(text, /πληρώνετε 1\.2000 €\/τεμ\. στον A/);
  assert.match(text, /Ο B σας το έδωσε 1\.0800 € .* −10%/);
  assert.match(text, /Διαφορά ~144,00 €\/χρόνο/);
});

test('23/12: cheaper supplier wired (owner-only route, read-only Claude tool, Monday scheduler)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/cheaper-suppliers",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createCheaperSupplierHandler\(\)\)/);
  assert.match(index, /cheaperSupplierScheduler\.start\(\)/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/tools.js', import.meta.url), 'utf8'), /\.\.\.cheaperSupplierTools[,\]]/);
});

test('25/12: fixed-price items (VAT 0, e.g. cigarettes) are not offered as cheaper-supplier opportunities', () => {
  const src = readFileSync(new URL('../src/services/cheaper-supplier.js', import.meta.url), 'utf8');
  assert.match(src, /COALESCE\(p\."vatRate",0\)>0/);
  assert.match(src, /const rows = all\.filter\(r => priced\.has\(r\.productId\)\)/);
});
