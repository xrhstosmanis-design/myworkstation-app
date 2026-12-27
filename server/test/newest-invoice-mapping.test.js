import test from 'node:test';
import assert from 'node:assert/strict';
import {newestInvoiceMapping, readConfirmedInvoiceMappings} from '../src/mydata-original.js';

// 27/12/2026 Λυκόβρυση: ο παλιός κανόνας του προσωπικού νικούσε τη νεότερη διόρθωση.
const supplier = {supplierItemCode: '8010', productId: 'p', unitsPerPackage: '20', confirmedAt: new Date('2026-12-27T04:49:15Z')};
const store = {supplierItemCode: '8010', productId: 'p', unitsPerPackage: '40', confirmedAt: new Date('2026-12-23T11:49:51Z')};

test('the newest confirmation wins, whoever made it', () => {
  assert.equal(newestInvoiceMapping(supplier, store), supplier);
  const newerStore = {...store, confirmedAt: new Date('2026-12-28T08:00:00Z')};
  assert.equal(newestInvoiceMapping(supplier, newerStore), newerStore);
  const otherProduct = {...supplier, productId: 'q'};
  assert.equal(newestInvoiceMapping(otherProduct, store), otherProduct);
});

test('the store rule stays when the supplier rule cannot replace it', () => {
  assert.equal(newestInvoiceMapping(undefined, store), store);
  assert.equal(newestInvoiceMapping(supplier, undefined), supplier);
  assert.equal(newestInvoiceMapping({...supplier, productId: null}, store), store, 'είδος ανενεργό στο κατάστημα');
  assert.equal(newestInvoiceMapping({...supplier, unitsPerPackage: null}, store), store, 'ίδιο είδος χωρίς τεμάχια');
  assert.equal(newestInvoiceMapping({...supplier, confirmedAt: undefined}, store), store, 'χωρίς ημερομηνία');
  assert.equal(newestInvoiceMapping(supplier, {...store, confirmedAt: supplier.confirmedAt}).unitsPerPackage, '40', 'ισοπαλία');
});

const fakeTx = (supplierRows, storeRows) => {
  const calls = [];
  return {calls, $queryRaw: async (strings, ...values) => {
    const sql = strings.join('?');
    calls.push({sql, values});
    if (sql.includes('pg_attribute')) return [{available: true}];
    return sql.includes('FROM "SupplierProductMapping"') ? supplierRows : storeRows;
  }};
};

test('the reader returns the newest rule per code', async () => {
  const tx = fakeTx([supplier, {...supplier, supplierItemCode: 'A', confirmedAt: new Date('2026-12-01T00:00:00Z')}],
    [store, {...store, supplierItemCode: 'A'}, {...store, supplierItemCode: 'B'}]);
  const rules = await readConfirmedInvoiceMappings(tx, {companyId: 'c', storeId: 's', supplierId: 'v', supplierCodes: ['8010', 'A', 'B']});
  assert.deepEqual([...rules].map(([code, rule]) => [code, rule.unitsPerPackage]), [['8010', '20'], ['A', '40'], ['B', '40']]);
  assert.match(tx.calls[0].sql, /m\."confirmedAt"/);
  assert.match(tx.calls[2].sql, /a\."createdAt" AS "confirmedAt"/);
});

test('a placeholder code like «-» never picks a product', async () => {
  const tx = fakeTx([supplier], [store]);
  assert.equal((await readConfirmedInvoiceMappings(tx, {companyId: 'c', storeId: 's', supplierId: 'v', supplierCodes: ['-', '.', '—']})).size, 0);
  assert.equal(tx.calls.length, 0);
  await readConfirmedInvoiceMappings(tx, {companyId: 'c', storeId: 's', supplierId: 'v', supplierCodes: ['-', '8010', 'ΚΩΔ']});
  assert.deepEqual(tx.calls[0].values.at(-1), ['8010', 'ΚΩΔ']);
});
