import test from "node:test";
import assert from "node:assert/strict";
import {createShelfLabelTrackerHandlers} from "../src/routes/shelf-label-tracker.js";

const dates = {validFrom: new Date("2026-12-31T22:00:00Z"), validUntil: new Date("2027-01-31T21:59:00Z")};
const row = extra => ({id: "pr1", name: "Α · Β · Γ", productId: "p1", productName: "ΑΛΦΑ ΚΟΥΤΙ 500ML", sku: "5201", price: "2.10", ...dates, ...extra});

test("route: POS of the same store gets tags, another store is refused, no Price Checker needed", async () => {
  const db = {store: {findFirst: async ({where}) => where.id === "s1" ? {id: "s1", companyId: "c1"} : null},
    $queryRaw: async () => [row({promotionType: "LEAFLET", offerMode: "DISCOUNT_AMOUNT", discountAmount: "0.40"})]};
  const h = createShelfLabelTrackerHandlers({db, priceCheckerEnabled: async () => false, labelSettings: async () => ({widthMm: 60, heightMm: 38})});
  const res = () => {const r = {status: 200, set() {}, json(b) {r.body = b; return r;}, sendStatus(s) {r.status = s; return r;}}; return r;};
  const ok = res();
  await h.promotions({user: {tokenType: "STORE_OPERATOR", storeId: "s1", companyId: "c1"}, params: {storeId: "s1"}}, ok, e => {throw e;});
  assert.equal(ok.body.tags.length, 1); assert.equal(ok.body.settings.widthMm, 60);
  const denied = res();
  await h.promotions({user: {tokenType: "STORE_OPERATOR", storeId: "s2", companyId: "c1"}, params: {storeId: "s1"}}, denied, e => {throw e;});
  assert.equal(denied.status, 403);
});
