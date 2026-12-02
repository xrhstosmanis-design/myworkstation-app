import assert from "node:assert/strict";
import test from "node:test";
import {canonicalEpc, isRfidSalePaid, rfidQuantitiesFit, rfidReadOutcome} from "../src/services/rfid-exit.js";

const confirmed = {
  status: "COMPLETED", source: "POS", transactionMode: "NORMAL", total: "12.50",
  payments: [{method: "CARD", amount: 10}, {method: "CASH", amount: 2.5}],
};

test("same product can yield different paid and unpaid EPC outcomes", () => {
  const paid = {productId: "same-sku", saleId: "sale-1", salePaid: true};
  const unpaid = {productId: "same-sku", saleId: null};
  assert.equal(rfidReadOutcome(paid), "PAID_TAG");
  assert.equal(rfidReadOutcome(unpaid), "UNPAID_TAG");
  assert.equal(rfidReadOutcome(null), "UNKNOWN_TAG");
  assert.equal(rfidReadOutcome({...paid, salePaid: false}), "REVIEW_SALE");
  assert.equal(rfidQuantitiesFit([paid], [{productId: "same-sku", quantity: "1"}]), true);
  assert.equal(rfidQuantitiesFit([paid, unpaid], [{productId: "same-sku", quantity: "1"}]), false);
});

test("paid RFID status requires a completed, unreversed retail sale and fully covered payment", () => {
  assert.equal(isRfidSalePaid(confirmed), true);
  for (const invalid of [
    {status: "PENDING"}, {source: "ONLINE_POS"}, {transactionMode: "CREDIT"},
    {reversalState: "RETURN"}, {total: "12.51"}, {payments: []},
    {payments: [{method: "CREDIT", amount: 12.5}]},
  ]) assert.equal(isRfidSalePaid({...confirmed, ...invalid}), false);
});

test("the registry accepts normalized hex EPCs and rejects ordinary product barcodes", () => {
  assert.equal(canonicalEpc(" 3034abcd0000000000000001 "), "3034ABCD0000000000000001");
  assert.throws(() => canonicalEpc("5201234567890"), {status: 400});
  assert.throws(() => canonicalEpc("tag-1"), {status: 400});
});
