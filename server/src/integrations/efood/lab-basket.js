// Synthetic fixtures only. These IDs do not refer to products in the POS.
function line(sku, requested, picked, unitGrossCents) {
  return { id: 'LAB-' + sku, externalProductId: sku, requested, picked, unitGrossCents, availableStock: 5 };
}

export function efoodLabBasket(scenario) {
  switch (scenario) {
    case 'single': return null;
    case 'full': return { grossCents: 920, products: [
      line('SLL45E', 2, 2, 150), line('W64373', 3, 3, 150), line('14MHA5', 1, 1, 170),
    ] };
    case 'partial': return { grossCents: 788, products: [
      line('FQDY7O', 2, 0, 290), line('48M85N', 3, 2, 204), line('17X66I', 1, 1, 380),
    ] };
    default: throw new Error('Unknown LAB scenario');
  }
}

export function efoodLabPayload(vendorId, runId, step, scenario) {
  const basket = efoodLabBasket(scenario);
  const items = basket ? basket.products.map(p => ({ sku: p.externalProductId, quantity: p.picked }))
    : [{ sku: 'SLL45E', quantity: 1 }];
  return {
    store_id: vendorId, order_id: basket ? scenario + "-" + runId : runId, event_id: step,
    status: step === 'accept' ? 'READY_FOR_PICKUP' : 'CANCELLED',
    items: step === 'accept' ? items : [],
  };
}
