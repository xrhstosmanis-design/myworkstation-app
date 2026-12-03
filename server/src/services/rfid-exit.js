const allowedPayments = new Set(["CASH", "CARD", "IRIS"]);

export function canonicalEpc(value) {
  const epc = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^(?:[A-F0-9]{4}){3,16}$/.test(epc)) {
    throw Object.assign(new Error("Μη έγκυρος κωδικός RFID."), {status: 400});
  }
  return epc;
}

export function isRfidSalePaid(sale) {
  return sale?.status === "COMPLETED" && sale.source === "POS" &&
    sale.transactionMode === "NORMAL" && !sale.reversalState &&
    Number(sale.total) > 0 && sale.payments?.length > 0 &&
    sale.payments.every(({method, amount}) => allowedPayments.has(method) && Number(amount) > 0) &&
    Math.abs(sale.payments.reduce((total, {amount}) => total + Number(amount), 0) - Number(sale.total)) < 0.005;
}

export function rfidQuantitiesFit(tags, lines) {
  const remaining = new Map();
  for (const {productId, quantity} of lines) {
    if (!productId) continue;
    if (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0) return false;
    remaining.set(productId, (remaining.get(productId) || 0) + Number(quantity));
  }
  for (const {productId} of tags) {
    if (!remaining.get(productId)) return false;
    remaining.set(productId, remaining.get(productId) - 1);
  }
  return true;
}

export function rfidReadOutcome(tag) {
  if (!tag) return "UNKNOWN_TAG";
  if (!tag.saleId) return "UNPAID_TAG";
  if (!tag.salePaid) return "REVIEW_SALE";
  return "PAID_TAG";
}
