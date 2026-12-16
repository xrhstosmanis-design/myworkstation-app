import { assertEfoodLabContext, normalizeEfoodWebhook } from './foundation.js';

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

// This planner accepts only synthetic LAB payment data. It makes no external calls.
export function planEfoodLabOrder({ context, vendorId, payload, order, appliedEvent, product, products, syntheticPayment }) {
  assertEfoodLabContext(context);
  const event = normalizeEfoodWebhook(payload);
  requireCondition(context.environment === 'SANDBOX' && vendorId && event.providerStoreId === vendorId,
    'Expected the configured SANDBOX vendor');
  requireCondition(!order || order.externalOrderId === event.externalOrderId, 'Unexpected order identity');

  if (appliedEvent) {
    requireCondition(appliedEvent.idempotencyKey === event.idempotencyKey &&
      appliedEvent.payloadHash === event.payloadHash, 'Conflicting event replay');
    return { action: 'NONE', stockDelta: 0, chargeCents: 0 };
  }

  const receipt = { idempotencyKey: event.idempotencyKey, payloadHash: event.payloadHash };
  if (event.status === 'CANCELLED') {
    requireCondition(order?.status === 'ACCEPTED' || order?.status === 'CANCELLED',
      'Cancellation requires a recorded LAB order');
    const alreadyCancelled = order.status === 'CANCELLED';
    return {
      action: alreadyCancelled ? 'NONE' : 'CANCEL',
      receipt,
      order: {
        ...order, status: 'CANCELLED',
        ...(order.lines ? { lines: order.lines.map(line => ({
          ...line, stock: line.stock + line.quantity,
        })) } : {}),
      },
      stockDelta: alreadyCancelled ? 0 : order.quantity,
      chargeCents: 0,
    };
  }

  requireCondition(event.status === 'READY_FOR_PICKUP' && !order, 'Unsupported LAB order transition');
  if (products) {
    requireCondition(products.length > 0 && products.length === event.productRefs.length,
      'Expected one mapping per LAB line');
    const seen = new Set();
    const lines = event.productRefs.map(item => {
      const matches = products.filter(p => p.externalProductId === item.externalProductId);
      const mapped = matches[0];
      requireCondition(matches.length === 1 && item.externalProductId && mapped.id && !seen.has(mapped.id),
        'Missing or duplicate LAB product');
      seen.add(mapped.id);
      const { availableStock, unitGrossCents, requested } = mapped;
      requireCondition([availableStock, unitGrossCents, requested, item.quantity].every(Number.isSafeInteger) &&
        unitGrossCents > 0 && requested > 0 && item.quantity >= 0 &&
        item.quantity <= requested && item.quantity <= availableStock, 'Invalid LAB line');
      return {
        productId: mapped.id, requested, quantity: item.quantity,
        grossCents: unitGrossCents * item.quantity, stock: availableStock - item.quantity,
      };
    });
    const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    const grossCents = lines.reduce((sum, line) => sum + line.grossCents, 0);
    requireCondition(Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(grossCents) &&
      syntheticPayment?.state === 'PREPAID' && syntheticPayment.grossCents === grossCents,
      'Synthetic prepaid amount does not match the LAB basket');
    return {
      action: 'ACCEPT', receipt, chargeCents: 0, stockDelta: -quantity,
      order: { externalOrderId: event.externalOrderId, lines, quantity, grossCents,
        paymentState: 'PREPAID', status: 'ACCEPTED' },
    };
  }
  const [item] = event.productRefs;
  requireCondition(event.productRefs.length === 1 && product?.id && item.externalProductId &&
    item.externalProductId === product.externalProductId, 'Expected one explicitly mapped LAB product');
  requireCondition(Number.isSafeInteger(item.quantity) && item.quantity > 0 &&
    Number.isSafeInteger(product.availableStock) && product.availableStock >= item.quantity,
  'Invalid quantity or insufficient LAB stock');

  const grossCents = product.unitGrossCents * item.quantity;
  requireCondition(Number.isSafeInteger(product.unitGrossCents) && Number.isSafeInteger(grossCents) &&
    grossCents > 0 && syntheticPayment?.state === 'PREPAID' && syntheticPayment.grossCents === grossCents,
  'Synthetic prepaid amount does not match the LAB order');

  return {
    action: 'ACCEPT',
    receipt,
    order: {
      externalOrderId: event.externalOrderId,
      productId: product.id,
      quantity: item.quantity,
      grossCents,
      paymentState: 'PREPAID',
      status: 'ACCEPTED',
    },
    stockDelta: -item.quantity,
    chargeCents: 0,
  };
}
