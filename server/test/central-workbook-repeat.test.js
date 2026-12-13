import test from "node:test";
import assert from "node:assert/strict";
import { planCentralPromotionWorkbook as plan } from "../src/services/central-promotion-workbook.js";

const rows = Array.from({ length: 8 }, (_, i) => ({
  barcode: String(i), line: i + 2, offer: i < 3 ? "-30%" : "-20%",
  rule: { promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: i < 3 ? 30 : 20 },
}));
const stores = ["a", "b"].map(id => ({ id, name: id, companyId: id }));
const matches = stores.flatMap(store => rows.map(({ barcode }) => ({
  storeId: store.id, id: store.id + barcode, barcode, retail: 2, name: barcode,
})));
const dates = { validFrom: "2026-12-14T00:00:00Z", validUntil: "2027-01-10T00:00:00Z" };
const prior = matches.map(({ storeId, id, barcode }) => ({
  storeId, productId: id, ...rows[Number(barcode)].rule, exactPeriod: true,
}));
const run = existing => plan(rows, stores, matches, dates, existing);

test("skip only identical store offers and invalidate a stale preview", () => {
  const { preview, companies } = run(prior.slice(0, 3));
  assert.equal(preview.ready, 13);
  assert.deepEqual(preview.problems, []);
  assert.equal(companies.get("a").length, 5);
  assert.equal(companies.get("b").length, 8);
  assert.equal(preview.items.filter(i => i.status === "EXISTING").length, 3);
  assert.notEqual(preview.snapshot, run([]).preview.snapshot);
  assert.equal(run(prior).companies.size, 0);
});

test("different term, partial window or multiple overlaps still block publication", () => {
  for (const existing of [[{ ...prior[0], exactPeriod: false }], [{ ...prior[0], discountPercent: 25 }],
    [{ ...prior[0], offerMode: "DISCOUNT_AMOUNT" }], [prior[0], prior[0]]]) {
    const { preview } = run(existing);
    assert.equal(preview.problems.length, 1);
    assert.equal(preview.items[0].status, "CONFLICT");
  }
});
