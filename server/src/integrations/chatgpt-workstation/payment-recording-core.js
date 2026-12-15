import {createHash, randomBytes} from 'node:crypto';
import {deny} from './errors.js';

export const PAYMENT_RECORDING_SCOPE = 'mws:payments:record';
const plain = v => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const exact = (v, keys) => plain(v) && Object.keys(v).every(k => keys.includes(k)) && keys.every(k => Object.hasOwn(v, k));
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(v);
const cents = v => Number.isSafeInteger(v) && v > 0 && v <= 99_999_999_900;
// PostgreSQL jsonb changes object key order. Confirmation/version comparisons
// must bind values, including every nested allocation, rather than key order.
const canonical = v => Array.isArray(v) ? v.map(canonical) : plain(v)
  ? Object.fromEntries(Object.keys(v).sort().map(key => [key, canonical(v[key])])) : v;
const hash = v => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const binding = g => hash([g.actorId, g.sessionId, g.sessionVersion, g.grantId, g.companyId, g.storeId, g.actorKind]);
const clone = v => JSON.parse(JSON.stringify(v));

export function parsePaymentRecording(input) {
  if (!exact(input, ['companyId', 'storeId', 'supplierId', 'paymentMethod', 'paidAt', 'amountCents', 'allocations', 'paymentReference', 'proofFileId'])) deny('MWS_PAYMENT_INPUT', 422);
  if (![input.companyId, input.storeId, input.supplierId, input.proofFileId].every(id) ||
      !['BANK_TRANSFER', 'CORPORATE_CARD', 'EMPLOYEE_REIMBURSEMENT'].includes(input.paymentMethod) || !cents(input.amountCents) ||
      typeof input.paymentReference !== 'string' || input.paymentReference.trim() !== input.paymentReference ||
      input.paymentReference.length < 3 || input.paymentReference.length > 180 || /[\u0000-\u001f\u007f]/.test(input.paymentReference) ||
      typeof input.paidAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.paidAt) ||
      !Number.isFinite(Date.parse(input.paidAt)) || new Date(input.paidAt).toISOString() !== input.paidAt ||
      !Array.isArray(input.allocations) || input.allocations.length < 1 || input.allocations.length > 80) deny('MWS_PAYMENT_INPUT', 422);
  const allocations = input.allocations.map(a => {
    if (!exact(a, ['purchaseDocumentId', 'amountCents']) || !id(a.purchaseDocumentId) || !cents(a.amountCents)) deny('MWS_PAYMENT_INPUT', 422);
    return {...a};
  }).sort((a, b) => a.purchaseDocumentId.localeCompare(b.purchaseDocumentId));
  if (new Set(allocations.map(a => a.purchaseDocumentId)).size !== allocations.length ||
      allocations.reduce((n, a) => n + a.amountCents, 0) !== input.amountCents) deny('MWS_PAYMENT_ALLOCATION', 422);
  return {...clone(input), allocations};
}

// Candidate coordinator only: deliberately NOT mounted by the read-only runtime.
// Native adapters must perform the ORIGINAL operation's authorization/validation;
// a Partner profile or an mws:read grant is never enough to execute a payment.
export function createPaymentRecordingCore({authorize, repository, native, confirmations, now = Date.now}) {
  for (const [object, methods] of [[repository, ['create', 'get', 'claim', 'finish', 'markUnknown', 'markStale']],
    [native, ['prepare', 'verify', 'record', 'reconcile']], [confirmations, ['verify', 'consume']]]) {
    if (methods.some(method => typeof object?.[method] !== 'function')) throw Error('Payment adapter contract required');
  }
  if (typeof authorize !== 'function') throw Error('Payment-specific authorization required');
  async function current(token, input) {
    const g = await authorize(token);
    if (!g || !['OWNER', 'PARTNER'].includes(g.actorKind) || g.scope !== PAYMENT_RECORDING_SCOPE ||
        ![g.actorId, g.sessionId, g.grantId, g.companyId, g.storeId].every(id) ||
        !Number.isSafeInteger(g.sessionVersion) || g.sessionVersion < 0 || !Number.isFinite(g.expiresAt) || g.expiresAt <= now() ||
        g.companyId !== input.companyId || g.storeId !== input.storeId) deny('MWS_PAYMENT_AUTH_REQUIRED', 403);
    return g;
  }
  function plan(value, input) {
    if (!exact(value, ['version', 'companyId', 'storeId', 'supplierId', 'amountCents', 'paymentMethod', 'paidAt', 'allocations', 'proofFileId', 'paymentReference', 'nativeOperationAuthorized', 'storeName', 'supplierName', 'proofDigest']) || typeof value.version !== 'string' || !/^[a-f0-9]{64}$/.test(value.version) ||
        value.companyId !== input.companyId || value.storeId !== input.storeId || value.supplierId !== input.supplierId ||
        value.amountCents !== input.amountCents || value.paymentMethod !== input.paymentMethod || value.paidAt !== input.paidAt ||
        hash(value.allocations) !== hash(input.allocations) || value.proofFileId !== input.proofFileId ||
        value.paymentReference !== input.paymentReference || value.nativeOperationAuthorized !== true ||
        typeof value.storeName !== 'string' || typeof value.supplierName !== 'string' ||
        typeof value.proofDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.proofDigest)) deny('MWS_PAYMENT_NATIVE_PLAN', 409);
    return clone(value);
  }
  function summary(row) {
    const p = row.plan;
    return {intentId: row.id, confirmationDigest: row.confirmationDigest, expiresAt: row.expiresAt,
      operation: 'RECORD_ALREADY_MADE_SUPPLIER_PAYMENT', sendsMoney: false,
      companyId: row.input.companyId, storeId: row.input.storeId, storeName: p.storeName,
      supplierId: row.input.supplierId, supplierName: p.supplierName, amountCents: p.amountCents,
      paymentMethod: p.paymentMethod, paidAt: p.paidAt, allocations: p.allocations,
      paymentReference: p.paymentReference, proofFileId: p.proofFileId, proofDigest: p.proofDigest};
  }
  function receipt(value, row) {
    if (!exact(value, ['transactionId', 'settlementId', 'idempotencyKey', 'inputDigest']) ||
        !id(value.transactionId) || !id(value.settlementId) || value.idempotencyKey !== row.idempotencyKey || value.inputDigest !== row.inputDigest) deny('MWS_PAYMENT_RECEIPT_INVALID', 503);
    return {recorded: true, sendsMoney: false, intentId: row.id, ...value};
  }
  async function bound(token, row) {
    const g = await current(token, row.input);
    if (binding(g) !== row.binding) deny('MWS_PAYMENT_CONTEXT_CHANGED', 403);
    // Must recheck persisted native permissions, proof, company, store, license
    // and lifecycle even for receipt/reconciliation reads after a retry.
    await native.verify(g, clone(row.input));
    return g;
  }
  async function finish(row, result) {
    const verified = receipt(result, row);
    await repository.finish(row.id, clone(result));
    return verified;
  }
  return {
    async prepare(token, args) {
      const input = parsePaymentRecording(args), g = await current(token, input);
      const proposal = plan(await native.prepare(g, clone(input)), input);
      const fresh = await current(token, input);
      if (binding(g) !== binding(fresh)) deny('MWS_PAYMENT_CONTEXT_CHANGED', 403);
      await native.verify(fresh, clone(input));
      const row = {id: randomBytes(24).toString('base64url'), input, plan: proposal, binding: binding(g),
        expiresAt: Math.min(now() + 300_000, g.expiresAt, fresh.expiresAt), state: 'PREPARED', inputDigest: hash([input, proposal.proofDigest])};
      // Same source reference has the SAME native key across actors, grants,
      // restarts and fresh previews. A changed amount must not create a second
      // payment by receiving a new key. Reconciliation checks inputDigest.
      row.idempotencyKey = 'chatgpt_record_' + hash([input.companyId, input.storeId, input.paymentReference]);
      row.confirmationDigest = hash([row.id, row.binding, row.inputDigest, row.expiresAt, proposal]);
      await repository.create(row);
      return summary(row);
    },
    async confirm(token, args) {
      if (!exact(args, ['intentId', 'confirmationDigest', 'approvalReceipt']) || !id(args.intentId) ||
          !/^[a-f0-9]{64}$/.test(args.confirmationDigest || '') || !/^[A-Za-z0-9_-]{43}$/.test(args.approvalReceipt || '')) deny('MWS_PAYMENT_CONFIRMATION_REQUIRED', 422);
      const row = await repository.get(args.intentId);
      if (!row || row.confirmationDigest !== args.confirmationDigest) deny('MWS_PAYMENT_UNAVAILABLE', 404);
      const g = await bound(token, row);
      if (row.state === 'RECORDED') return receipt(row.receipt, row);
      if (['EXECUTING', 'UNKNOWN'].includes(row.state)) {
        const found = await native.reconcile(g, clone(row));
        if (found) return finish(row, found);
        // An unknown write is never resubmitted, including after process death.
        deny('MWS_PAYMENT_RECONCILIATION_REQUIRED', 409);
      }
      if (row.state !== 'PREPARED' || row.expiresAt <= now()) deny('MWS_PAYMENT_PREVIEW_EXPIRED', 409);
      // A model-supplied "confirmed:true" is not human approval. A separate
      // first-party authenticated confirmation channel must issue, verify and
      // atomically consume this exact actor/session/intent/digest receipt.
      const approval = {receipt: args.approvalReceipt, intentId: row.id, binding: row.binding, confirmationDigest: row.confirmationDigest};
      await confirmations.verify(approval);
      const latest = plan(await native.prepare(g, clone(row.input)), row.input);
      if (hash(latest) !== hash(row.plan)) {await repository.markStale(row.id); deny('MWS_PAYMENT_PREVIEW_CHANGED', 409);}
      const fresh = await bound(token, row);
      if (row.expiresAt <= now()) deny('MWS_PAYMENT_PREVIEW_EXPIRED', 409);
      // Atomic persistent compare-and-set: only one worker may invoke record.
      if (!await repository.claim(row.id, row.confirmationDigest, now())) deny('MWS_PAYMENT_BUSY', 409);
      try {
        await confirmations.consume(approval);
        const prior = await native.reconcile(fresh, clone(row));
        if (prior) return await finish(row, prior);
        // Native writer must check version/authority INSIDE its transaction and
        // keep its original ledger/allocation/proof/audit/idempotency controls.
        return await finish(row, await native.record(fresh, clone(row)));
      } catch (error) {
        await repository.markUnknown(row.id);
        deny('MWS_PAYMENT_RECONCILIATION_REQUIRED', 409);
      }
    },
  };
}
