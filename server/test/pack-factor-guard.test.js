import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {packSizeFromDescription, totalUnitsMistake, piecesBilledAsPackage, assertPackFactor} from '../src/lib/pack-factor-guard.js';
import {sanitizePackMapping} from '../src/mydata-original.js';

// 22/12/2026 Λυκόβρυση: «τεμάχια ανά κιβώτιο» γράφτηκε ως σύνολο τεμαχίων της γραμμής.
test('pack size is read from real supplier descriptions', () => {
  const cases = [
    ['24PACK ΚΟΚΑ ΚΟΛΑ 330ML', 24], ['ΝΥΜΦΗ ΚΟΥΤΙ 330ML 6PACK 24T', 24], ['PILS ΜΠΥΡΑ KOYTI 4X500MLΧ6', 24],
    ['ΚΟΚΑ ΚΟΛΑ ΖΕΡΟ 1.5LT (1 x6PACK)', 6], ['ΝΕΡΟ ΖΑΓΟΡΙ 500ΜΛ   (1Χ24Ρ)', 24], ['ΑΛΦΑ ΦΙΑΛΗ 500ML     Κ/Β (20Φ)', 20],
    ['ΑΜΙΤΑ ΑΝΑΝΑΣ 1LT         (12Τ)', 12], ['ΒΙΚΟΣ COLA 330ml 6PACK', 6], ['FIX ΚΟΥΤΙ 500ML 4PACK (3+1) (24T)', 24],
    ['ΚΟΚΚΙΝΗ ΧΕΝΙΓΚΕΡ ΚΟΥΤΙ 500γρ 3+1 (24τεμ)', 24], ['ΝΕΡΟ ΒΙΚΟΣ 6Χ1,5LT', 6], ['GREEN COLA 330ml (4x6pack)', 24],
    ['ΝΗΣΟΣ PILSNER ΚΟΥΤΙ 330 24Τ (5+1)', 24], ['ΣΟΔΑ SCHWEPPES 0,33LTx6pack ΚΟΥΤΙ', 6], ['ΑΛΦΑ ΚΟΥΤΙ 6PACK Χ4Χ0.33 (5+1)', 24],
    ['MONSTER ULTRA RED 500( 24 ΤΕΜ )', 24], ['ΜΥΘΟΣ ICE ΦΙΑΛΗ 330ML OW (X/K 24T)', 24],
    ['ΝΟΥΝΟΥ ΓΑΛΑ ΕΒΑΠΟΡΕ (6*400g)*8/ L 6KB', null], ['Σοκοφρέτα γάλακτος 38g.', null], ['Pringles 165g', null], ['', null],
  ];
  for (const [d, want] of cases) assert.equal(packSizeFromDescription(d), want, d);
});

test('total-of-line factors are caught; correct factors are not', () => {
  const mistake = (description, quantity, factor) => totalUnitsMistake({description, quantity, factor});
  assert.equal(mistake('24PACK ΚΟΚΑ ΚΟΛΑ 330ML', 2, 48).expected, 24);
  assert.equal(mistake('ΝΕΡΟ ΖΑΓΟΡΙ 500ΜΛ (1Χ24Ρ)', 70, 70).expected, 24);
  assert.equal(mistake('24PACK SCHWEPPES ORANGE 330ML', 0.5, 12).expected, 24);
  assert.equal(mistake('ΚΟΚΑ ΚΟΛΑ 1.5LT (1X6PACK)', 6, 36).expected, 6);
  for (const [d, q, f] of [['24PACK ΚΟΚΑ ΚΟΛΑ 330ML', 2, 24], ['ΝΕΡΟ ΖΑΓΟΡΙ 500ΜΛ (1Χ24Ρ)', 4, 24], ['24PACK SCHWEPPES ORANGE 330ML', 0.5, 24],
    ['ΝΥΜΦΗ ΚΟΥΤΙ 330ML 6PACK 24T', 4, 24], ['PILS ΜΠΥΡΑ KOYTI 4X500MLΧ6', 6, 24], ['ΜΠΥΡΑ PILS (24T)', 1, 1], ['Σοκοφρέτα 38g', 2, 40], ['24PACK ΚΟΚΑ', 1, 24]])
    assert.equal(mistake(d, q, f), null, `${d} ${q} ${f}`);
});

test('assertPackFactor raises 422 for packages unless explicitly confirmed', () => {
  assert.throws(() => assertPackFactor({description: '24PACK ΚΟΚΑ ΚΟΛΑ 330ML', quantity: 2, factor: 48, invoiceUnit: 'PACKAGE'}),
    e => e.status === 422 && e.code === 'PACK_FACTOR_TOTAL_UNITS' && e.expected === 24 && /ΕΝΟΣ κιβωτίου/.test(e.message));
  assert.doesNotThrow(() => assertPackFactor({description: '24PACK ΚΟΚΑ ΚΟΛΑ 330ML', quantity: 2, factor: 48, invoiceUnit: 'PACKAGE', confirmed: true}));
  assert.doesNotThrow(() => assertPackFactor({description: '24PACK ΚΟΚΑ ΚΟΛΑ 330ML', quantity: 2, factor: 1, invoiceUnit: 'PIECE'}));
});

test('single pieces billed below their own retail price are never a carton', () => {
  const line = {description: 'ΟΥΡΑΝΙΟ ΤΟΞΟ ΜΑΣΜΕΛΟΣ 12Χ80ΓΡ.', quantity: 3, factor: 12, invoiceUnit: 'PACKAGE', netAmount: 1.92, salePrice: 1.4};
  for (const factor of [12, 36]) assert.throws(() => assertPackFactor({...line, factor}), e => e.status === 422 && e.code === 'PACK_FACTOR_PIECES' && e.expected === 1 && /ΤΕΜΑΧΙΑ/.test(e.message));
  assert.doesNotThrow(() => assertPackFactor({...line, factor: 1, invoiceUnit: 'PIECE'}));
  assert.doesNotThrow(() => assertPackFactor({...line, confirmed: true}));
  // Κανονικό κιβώτιο, δώρο με συμβολική αξία, άγνωστη λιανική, πολυσυσκευασία 4 τεμαχίων.
  for (const ok of [{netAmount: 23.04}, {netAmount: 0.03}, {netAmount: 0}, {salePrice: 0}, {salePrice: undefined}, {factor: 4}])
    assert.equal(piecesBilledAsPackage({...line, ...ok}), false, JSON.stringify(ok));
});

test('poisoned saved mappings are repaired only when the source line confirms the total pattern', () => {
  const water = {supplierItemCode: '003007020001', unitsPerPackage: '70', mappingDescription: 'ΝΕΡΟ ΖΑΓΟΡΙ 500ΜΛ   (1Χ24Ρ)', mappingQuantity: '70', productId: 'p'};
  assert.equal(sanitizePackMapping(water).unitsPerPackage, 24);
  assert.equal(sanitizePackMapping({...water, unitsPerPackage: '48', mappingQuantity: '2'}).unitsPerPackage, 24);
  assert.equal(sanitizePackMapping({...water, unitsPerPackage: '24', mappingQuantity: '70'}).unitsPerPackage, '24');
  // Κεντρικός κανόνας χωρίς ποσότητα γραμμής: δεν μαντεύουμε.
  assert.equal(sanitizePackMapping({...water, unitsPerPackage: '48', mappingQuantity: undefined}).unitsPerPackage, '48');
  // «4X500MLΧ6» = 24: σωστός κανόνας 24 δεν αλλάζει.
  assert.equal(sanitizePackMapping({unitsPerPackage: '24', mappingDescription: 'PILS ΜΠΥΡΑ KOYTI 4X500MLΧ6', mappingQuantity: '3'}).unitsPerPackage, '24');
});

test('every line write path and the mapping reader use the guard', async () => {
  const route = await readFile(new URL('../src/routes/purchase-orders.js', import.meta.url), 'utf8');
  assert.match(route, /import \{assertPackFactor,pieceLinePackSize\} from "\.\.\/lib\/pack-factor-guard\.js"/);
  assert.equal((route.match(/assertPackFactor\(\{/g) || []).length, 2, 'addPurchaseLine + patchPurchaseLine');
  assert.match(route, /lineSchema=z\.object\(\{packFactorConfirmed:z\.boolean\(\)\.optional\(\)/);
  const resolution = await readFile(new URL('../src/routes/purchase-order-ocr-resolution.js', import.meta.url), 'utf8');
  assert.equal((resolution.match(/assertPackFactor\(\{/g) || []).length, 1, 'create-product');
  const reader = await readFile(new URL('../src/mydata-original.js', import.meta.url), 'utf8');
  assert.match(reader, /mapping\.supplierItemCode, sanitizePackMapping\(mapping\)/);
  // 23/12: κιβώτιο δηλωμένο «τεμάχιο» — δημιουργία προχείρου και αποθηκευμένες αντιστοιχίσεις.
  assert.match(reader, /pieceLinePackSize\(\{quantity:line\.quantity,grossValue:/);
  assert.match(reader, /AS "salePrice"/);
  assert.match(route, /pieceLinePackSize\(line,mapping\)/);
  assert.match(route, /"invoiceUnit"=\$\{line\.invoiceUnit\},"stockUnitsPerInvoiceUnit"/);
});

import {pieceLinePackSize} from "../src/lib/pack-factor-guard.js";
test("23/12: κιβώτιο δηλωμένο ως τεμάχιο παίρνει N από την αντιστοίχιση μόνο όταν το δείχνει η λιανική",()=>{
  const henninger={productId:"p",unitsPerPackage:4,salePrice:1.3};
  assert.equal(pieceLinePackSize({quantity:6,grossValue:20.44},henninger),4);
  const terea={productId:"p",unitsPerPackage:"10.0000",salePrice:"4.00"};
  assert.equal(pieceLinePackSize({quantity:4,grossValue:"148.01"},terea),10);
  // Μεμονωμένα πακέτα (κόστος κάτω από τη λιανική) μένουν τεμάχια.
  assert.equal(pieceLinePackSize({quantity:5,grossValue:18.5},terea),null);
  // Ακόμα και ως κιβώτιο ακριβότερο από τη λιανική: δεν μαντεύουμε.
  assert.equal(pieceLinePackSize({quantity:1,grossValue:60},terea),null);
  // Χωρίς λιανική, δώρο, N=1 ή χωρίς είδος: τίποτα.
  assert.equal(pieceLinePackSize({quantity:4,grossValue:148},{...terea,salePrice:0}),null);
  assert.equal(pieceLinePackSize({quantity:4,grossValue:0},terea),null);
  assert.equal(pieceLinePackSize({quantity:4,grossValue:148},{...terea,unitsPerPackage:1}),null);
  assert.equal(pieceLinePackSize({quantity:4,grossValue:148},{...terea,productId:null}),null);
});

test('finalization names cartons left as single pieces and leaves real pieces alone', async () => {
  const {cartonLinesAsPieces} = await import('../src/lib/pack-factor-guard.js');
  const louks = {description: 'ΛΟΥΞ ΛΕΜΟΝΙ 12*330ml', quantity: '1', grossValue: '5.80', productId: 'p', unitsPerPackage: '12', salePrice: '1.10'};
  const run = rows => cartonLinesAsPieces({$queryRaw: async () => rows}, {orderId: 'o', companyId: 'c'});
  assert.deepEqual(await run([louks]), [{description: 'ΛΟΥΞ ΛΕΜΟΝΙ 12*330ml', quantity: 1, units: 12}]);
  // Καπνικά κάτω από το κόστος, κανονικό τεμάχιο, δώρο, άγνωστη λιανική.
  for (const row of [{grossValue: '3.69', salePrice: '3', unitsPerPackage: '10'}, {grossValue: '0.60'}, {grossValue: '0'}, {salePrice: '0'}])
    assert.deepEqual(await run([{...louks, ...row}]), [], JSON.stringify(row));
  const guard = await readFile(new URL('../src/routes/purchase-order-unresolved-guard.js', import.meta.url), 'utf8');
  assert.ok(guard.indexOf('await cartonLinesAsPieces(') > 0 && guard.indexOf('await cartonLinesAsPieces(') < guard.indexOf('const originalJson'));
});
