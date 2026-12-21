import test from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierMerge, applySupplierMerge, SUPPLIER_TABLES} from '../src/services/supplier-merge.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

// Μικρή ψεύτικη βάση: πίνακες σε μνήμη, ερμηνεία μόνο των ερωτημάτων της υπηρεσίας.
function fakeDb(tables) {
  const audit = [];
  const t = name => tables[name] || (tables[name] = []);
  const db = {audit,
    async $queryRawUnsafe(sql, ...p) {
      if (sql.includes('to_regclass')) return [{ok: true}];
      const m = sql.match(/FROM "(\w+)"/); const rows = t(m[1]).filter(r => r.companyId === p[0] && r.supplierId === p[1]);
      if (sql.includes('COUNT(*)')) return [{n: rows.length}];
      if (sql.includes('DISTINCT "storeId"')) return [...new Set(rows.map(r => r.storeId).filter(Boolean))].map(storeId => ({storeId}));
      return [];
    },
    async $executeRawUnsafe(sql, target, companyId, source) {
      const m = sql.match(/UPDATE "(\w+)"/); let n = 0;
      for (const r of t(m[1])) if (r.companyId === companyId && r.supplierId === source) {r.supplierId = target; n++;}
      return n;
    },
    async $queryRaw(strings, ...v) {
      const sql = strings.join('?');
      if (sql.includes('FROM "Supplier"') && sql.includes('FOR UPDATE')) return [];
      if (sql.includes('FROM "Supplier"')) return t('Supplier').filter(s => s.companyId === v[0] && [v[1], v[2]].includes(s.id));
      if (sql.includes('FROM "PurchaseDocument"') && sql.includes('"documentNumber" IS NOT NULL'))
        return t('PurchaseDocument').filter(d => d.companyId === v[0] && [v[1], v[2]].includes(d.supplierId) && d.documentNumber);
      if (sql.includes('FROM "SupplierProductMapping" s JOIN')) {
        const [target, companyId, source] = v;
        return t('SupplierProductMapping').filter(s => s.companyId === companyId && s.supplierId === source).flatMap(s => {
          const o = t('SupplierProductMapping').find(x => x.supplierId === target && x.supplierItemCode === s.supplierItemCode);
          return o ? [{supplierItemCode: s.supplierItemCode, sourceProductId: s.productId, targetProductId: o.productId}] : [];
        });
      }
      if (sql.includes('SUM(CASE')) return [{documents: t('PurchaseDocument').filter(d => d.companyId === v[0] && d.supplierId === v[1] && d.status === 'APPROVED')
        .reduce((a, d) => a + (d.documentType === 'CREDIT_NOTE' ? -Math.abs(d.totalGross) : d.totalGross), 0)}];
      return [];
    },
    async $executeRaw(strings, ...v) {
      const sql = strings.join('?');
      if (sql.includes('pg_advisory')) return 1;
      if (sql.includes('DELETE FROM "SupplierProductMapping"')) {
        const [companyId, source, target] = v, all = t('SupplierProductMapping'); const before = all.length;
        tables.SupplierProductMapping = all.filter(s => !(s.companyId === companyId && s.supplierId === source && all.some(x => x.supplierId === target && x.supplierItemCode === s.supplierItemCode && x.productId === s.productId)));
        return before - tables.SupplierProductMapping.length;
      }
      if (sql.includes('UPDATE "SupplierProductMapping"')) {let n = 0; for (const r of t('SupplierProductMapping')) if (r.companyId === v[1] && r.supplierId === v[2]) {r.supplierId = v[0]; n++;} return n;}
      if (sql.includes('DELETE FROM "SupplierProductLink"') || sql.includes('UPDATE "SupplierProductLink"')) return 0;
      if (sql.includes('UPDATE "Supplier"')) {const s = t('Supplier').find(x => x.id === v[1]); s.active = false; s.notes = v[0]; return 1;}
      if (sql.includes('"StoreOperatorAudit"')) {audit.push({storeId: v[2], eventType: 'SUPPLIER_MERGED', details: JSON.parse(v[5])}); return 1;}
      return 0;
    },
  };
  db.$transaction = async fn => fn(db);
  return db;
}
const base = () => ({
  Supplier: [{id: 'A', companyId: 'c', name: 'ΜΑΝΤΖΙΛΑΣ ΧΡΗΣΤΟΣ ΚΑΙ ΣΙΑ ΕΕ', taxId: '081565488', active: true},
    {id: 'B', companyId: 'c', name: 'ΜΑΝΤΖΙΛΑΣ ΧΡΗΣΤΟΣ ΚΑΙ ΣΙΑ ΟΕ', taxId: null, active: true}],
  PurchaseOrder: [{companyId: 'c', storeId: 's1', supplierId: 'B'}, {companyId: 'c', storeId: 's2', supplierId: 'B'}, {companyId: 'c', storeId: 's1', supplierId: 'A'}],
  PurchaseDocument: [{companyId: 'c', storeId: 's1', supplierId: 'B', documentType: 'INVOICE', documentNumber: '00ΤΔΓ 1', status: 'APPROVED', totalGross: 100},
    {companyId: 'c', storeId: 's1', supplierId: 'A', documentType: 'INVOICE', documentNumber: '00ΤΔΓ 2', status: 'APPROVED', totalGross: 50}],
  SupplierPaymentSettlement: [{companyId: 'c', storeId: 's1', supplierId: 'B'}],
  SupplierProductMapping: [{companyId: 'c', supplierId: 'B', supplierItemCode: '061', productId: 'p1'}, {companyId: 'c', supplierId: 'A', supplierItemCode: '061', productId: 'p1'},
    {companyId: 'c', supplierId: 'B', supplierItemCode: '099', productId: 'p9'}],
  Other: [{companyId: 'x', supplierId: 'B'}],
});

test('supplier merge: preview counts per table and stores; apply moves everything, removes identical mappings, deactivates the duplicate, audits per store', async () => {
  const tables = base(), db = fakeDb(tables);
  const p = await planSupplierMerge(db, {companyId: 'c', targetId: 'A', sourceId: 'B'});
  assert.equal(p.ok, true); assert.equal(p.counts.PurchaseOrder, 2); assert.equal(p.counts.SupplierPaymentSettlement, 1);
  assert.deepEqual(p.stores, ['s1', 's2']); assert.equal(p.sameMappings, 1); assert.deepEqual(p.approvedDocumentsGross, {target: 50, source: 100});
  const r = await applySupplierMerge(db, {companyId: 'c', targetId: 'A', sourceId: 'B', reason: 'ίδιος ΑΦΜ, διπλή εγγραφή', actorId: 'u', storeId: 's1'});
  assert.equal(r.ok, true);
  for (const table of SUPPLIER_TABLES) assert.ok(!(tables[table] || []).some(x => x.companyId === 'c' && x.supplierId === 'B'), table);
  assert.deepEqual(tables.SupplierProductMapping.map(m => [m.supplierId, m.supplierItemCode]).sort(), [['A', '061'], ['A', '099']]);
  assert.equal(tables.Supplier.find(s => s.id === 'B').active, false); assert.match(tables.Supplier.find(s => s.id === 'B').notes, /Συγχωνεύτηκε/);
  assert.deepEqual(db.audit.map(a => a.storeId).sort(), ['s1', 's2']); assert.equal(db.audit[0].details.stockChanged, false);
  assert.equal(tables.Other[0].supplierId, 'B', 'other companies untouched');
});

test('supplier merge refuses different VAT, duplicate document numbers and conflicting code mappings — nothing changes', async () => {
  let tables = base(); tables.Supplier[1].taxId = '999999999';
  assert.equal((await planSupplierMerge(fakeDb(tables), {companyId: 'c', targetId: 'A', sourceId: 'B'})).reason, 'DIFFERENT_TAX_ID');
  tables = base(); tables.PurchaseDocument[1].documentNumber = '00ΤΔΓ  1';
  let db = fakeDb(tables);
  const r = await applySupplierMerge(db, {companyId: 'c', targetId: 'A', sourceId: 'B', reason: 'δοκιμή άρνησης', actorId: 'u', storeId: 's1'});
  assert.equal(r.reason, 'DUPLICATE_DOCUMENTS'); assert.equal(tables.PurchaseOrder.filter(o => o.supplierId === 'B').length, 2); assert.equal(db.audit.length, 0);
  tables = base(); tables.SupplierProductMapping[1].productId = 'p2';
  assert.equal((await planSupplierMerge(fakeDb(tables), {companyId: 'c', targetId: 'A', sourceId: 'B'})).reason, 'MAPPING_CONFLICTS');
  assert.equal((await planSupplierMerge(fakeDb(base()), {companyId: 'c', targetId: 'A', sourceId: 'A'})).reason, 'SAME_SUPPLIER');
});

test('connector: merge preview → confirm; staff refused; refusal reason in Greek', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/merge/preview')) return {ok: true, status: 200, data: r.body.sourceId === 'X'
      ? {ok: false, reason: 'DIFFERENT_TAX_ID', target: {id: 'A', name: 'Α'}, source: {id: 'X', name: 'Χ'}}
      : {ok: true, target: {id: 'A', name: 'Α', active: true}, source: {id: 'B', name: 'Β', active: true}, counts: {PurchaseOrder: 2, Expense: 0}, stores: ['s1'], sameMappings: 1}};
    if (r.path.endsWith('/suppliers/merge')) return {ok: true, status: 200, data: {ok: true, target: {name: 'Α'}, source: {name: 'Β'}, moved: {PurchaseOrder: 2, Expense: 0}}};
    return {ok: false, status: 404};};
  const grant = kind => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
  const ctx = {native, confirmations: createConfirmations()};
  const args = {storeId: 's1', targetSupplierId: 'A', sourceSupplierId: 'B', reason: 'διπλή εγγραφή ίδιου ΑΦΜ'};
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_merge_suppliers', args, ctx)).ok, false);
  const bad = await callClaudeTool(grant('OWNER'), 'mws_prepare_merge_suppliers', {...args, sourceSupplierId: 'X'}, ctx);
  assert.match(bad.reason, /διαφορετικό ΑΦΜ/);
  const p = await callClaudeTool(grant('OWNER'), 'mws_prepare_merge_suppliers', args, ctx);
  assert.equal(p.ok, true); assert.deepEqual(p.moves, {PurchaseOrder: 2}); assert.ok(!calls.some(c => c.path.endsWith('/suppliers/merge')));
  const done = await callClaudeTool(grant('OWNER'), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true); assert.deepEqual(done.moved, {PurchaseOrder: 2});
  assert.deepEqual(calls.find(c => c.path.endsWith('/suppliers/merge')).body, {storeId: 's1', targetId: 'A', sourceId: 'B', reason: 'διπλή εγγραφή ίδιου ΑΦΜ'});
});
