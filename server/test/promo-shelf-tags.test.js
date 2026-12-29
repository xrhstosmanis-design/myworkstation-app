import test from "node:test";
import assert from "node:assert/strict";
import {promoShelfTag, readPromoShelfTags} from "../src/services/promo-shelf-tags.js";

const dates = {validFrom: new Date("2026-12-31T22:00:00Z"), validUntil: new Date("2027-01-31T21:59:00Z")};
const row = extra => ({id: "pr1", name: "Αθηναϊκή Ζυθοποιία · Promo Ιανουαρίου 2027 · ΑΛΦΑ", productId: "p1", productName: "ΑΛΦΑ ΚΟΥΤΙ 500ML", sku: "5201", price: "2.10", ...dates, ...extra});

test("offer price per mode, like the POS", () => {
  const amount = promoShelfTag(row({promotionType: "LEAFLET", offerMode: "DISCOUNT_AMOUNT", discountAmount: "0.40", discountPercent: "100"}));
  assert.equal(amount.offerPrice, 1.7); assert.match(amount.badge, /^-0,40/); assert.equal(amount.company, "Αθηναϊκή Ζυθοποιία");
  const pct = promoShelfTag(row({promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: "25", price: "1.40"}));
  assert.equal(pct.offerPrice, 1.05); assert.equal(pct.badge, "-25%");
  const fixed = promoShelfTag(row({promotionType: "LEAFLET", offerMode: "FIXED_PRICE", offerPrice: "1.99"}));
  assert.equal(fixed.offerPrice, 1.99);
  const gift = promoShelfTag(row({promotionType: "GIFT", offerMode: "FIXED_PRICE", saleQuantity: 2, bonusQuantity: 1}));
  assert.equal(gift.offerPrice, null); assert.equal(gift.badge, "2+1 ΔΩΡΟ");
});

test("query is scoped to company and store, products without price are skipped", async () => {
  let values;
  const db = {$queryRaw: async (strings, ...v) => {values = v; return [row({promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: "25"}), row({id: "pr2", price: null, promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: "25"})];}};
  const tags = await readPromoShelfTags(db, {companyId: "c1", storeId: "s1"}, {now: new Date("2026-12-27T10:00:00Z")});
  assert.equal(tags.length, 1);
  assert.ok(values.includes("c1") && values.includes("s1"));
});

