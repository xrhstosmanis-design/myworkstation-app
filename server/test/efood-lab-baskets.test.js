import test from 'node:test';
import assert from 'node:assert/strict';
import { efoodLabBasket, efoodLabPayload } from '../src/integrations/efood/lab-basket.js';
import { planEfoodLabOrder } from '../src/integrations/efood/lab-order.js';

const context = { companyName: 'MYWORKSTATION LAB', storeName: 'ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ', environment: 'SANDBOX' };
const vendorId = '9344842';
function inputs(scenario) {
  const { products, grossCents } = efoodLabBasket(scenario);
  return { context, vendorId, products, payload: efoodLabPayload(vendorId, 'sample', 'accept', scenario),
    syntheticPayment: { state: 'PREPAID', grossCents } };
}

for (const [scenario, cents, quantities] of [['full', 920, [2,3,1]], ['partial', 788, [0,2,1]]]) {
  test('LAB basket ' + scenario + ' restores each SKU once', () => {
    const input = inputs(scenario);
    const accepted = planEfoodLabOrder(input);
    assert.equal(accepted.order.grossCents, cents);
    assert.equal(accepted.chargeCents, 0);
    assert.deepEqual(accepted.order.lines.map(l => l.quantity), quantities);
    assert.deepEqual(accepted.order.lines.map(l => l.stock), quantities.map(q => 5 - q));
    assert.equal(planEfoodLabOrder({ ...input, order: accepted.order, appliedEvent: accepted.receipt }).stockDelta, 0);
    const cancel = { ...input, order: accepted.order, payload: efoodLabPayload(vendorId, 'sample', 'cancel', scenario) };
    const cancelled = planEfoodLabOrder(cancel);
    assert.equal(cancelled.stockDelta, -accepted.stockDelta);
    assert.deepEqual(cancelled.order.lines.map(l => l.stock), [5,5,5]);
    assert.equal(planEfoodLabOrder({ ...cancel, order: cancelled.order, appliedEvent: cancelled.receipt }).stockDelta, 0);
  });
}

test('LAB basket rejects wrong scope, duplicate SKU, missing mapping, excess quantity and wrong total', () => {
  for (const change of [
    i => { i.context = { ...context, environment: 'LIVE' }; },
    i => { i.context = { ...context, storeName: 'Other' }; },
    i => { i.payload.store_id = 'other'; },
    i => { i.payload.items[1] = i.payload.items[0]; },
    i => { i.products.pop(); },
    i => { i.products[0].availableStock = 1; },
    i => { i.payload.items[0].quantity = 3; },
    i => { i.syntheticPayment.grossCents = 1; },
  ]) {
    const input = inputs('full');
    change(input);
    assert.throws(() => planEfoodLabOrder(input));
  }
});
