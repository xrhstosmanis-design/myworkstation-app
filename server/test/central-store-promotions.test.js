import assert from "node:assert/strict";
import test from "node:test";
import { storeAmountOfferPrice, storePercentageOfferPrice } from "../src/bundle-promotion-pricing.js";
import { centralPromotionRequest, publishCentralPromotion } from "../src/services/central-store-promotions.js";

const stores = ["Λυκόβρυση", "Αχαρνών 309", "Πανόρμου", "Περίπτερο Ριζαρείου"].map((name, index) => ({
  id: `store-${index}`, name, companyId: `company-${index}`,
}));
const retail = [1.39, 2.50, 3.25, 4.00];
const offer = {
  sourceStoreId: stores[0].id,
  offerMode: "DISCOUNT_PERCENT",
  discountPercent: 10,
  productIds: ["source-product"],
  allStores: true,
  storeIds: [],
  generations: Object.fromEntries(stores.map(store => [store.id, "0"])),
};

function fixtures({ allowed = stores, deniedStore, missingStore, failCompany } = {}) {
  const committed = [];
  const checked = [];
  const tx = {
    pending: [],
    async $queryRaw(parts, generations) {
      assert.match(parts.join("?"), /set_config/);
      this.generations = JSON.parse(generations);
    },
  };
  const db = {
    async $transaction(action) {
      const result = await action(tx);
      committed.push(...tx.pending);
      return result;
    },
  };
  return {
    committed, checked,
    publish(body, user = { role: "OWNER" }) {
      return publishCentralPromotion({
        db, user, offer: body,
        listStores: async db => {
          assert.equal(db, tx);
          return allowed;
        },
        requireStore: async (db, actor, store, generation) => {
          assert.equal(db, tx);
          assert.equal(actor, user);
          assert.equal(generation, "0");
          if (store.id === deniedStore) throw new Error("grant revoked");
          checked.push(store.id);
        },
        findProducts: async (db, source, target, ids) => {
          assert.equal(db, tx);
          assert.equal(source.id, offer.sourceStoreId);
          if (target.id === missingStore) return [];
          return ids.map(sourceId => ({
            sourceId, id: `product-${target.id}`, name: "Sample",
            retail: retail[stores.indexOf(target)],
          }));
        },
        writeBatch: async (actor, batches, db) => {
          assert.equal(db, tx);
          for (const batch of batches) {
            for (const storeId of batch.storeIds) assert.equal(db.generations[storeId], offer.generations[storeId]);
          }
          if (actor.companyId === failCompany) throw new Error("overlap");
          db.pending.push(...batches.map(batch => ({ companyId: actor.companyId, ...batch })));
        },
      });
    },
  };
}

test("owner publishes once to four companies using four retail prices and half-up rounding", async () => {
  const run = fixtures();
  const result = await run.publish(offer);
  assert.deepEqual(result.storeIds, stores.map(store => store.id));
  assert.deepEqual(result.prices.map(row => row.retail), retail);
  assert.deepEqual(result.prices.map(row => row.price), [1.30, 2.30, 2.90, 3.60]);
  assert.deepEqual(run.committed.map(batch => batch.companyId), stores.map(store => store.companyId));
  assert.ok(run.committed.every(batch => batch.offerMode === "DISCOUNT_PERCENT"));
});

test("authorized manager publishes an amount discount to only the selected stores", async () => {
  const run = fixtures();
  const result = await run.publish({
    ...offer, allStores: false, storeIds: [stores[0].id, stores[2].id],
    offerMode: "DISCOUNT_AMOUNT", discountAmount: 0.4,
  }, { role: "EMPLOYEE", staffAccess: true });
  assert.deepEqual(result.storeIds, [stores[0].id, stores[2].id]);
  assert.deepEqual(result.prices.map(row => row.price), [1.00, 2.90]);
  assert.equal(run.committed.length, 2);
});

test("all stores for a manager means all granted stores", async () => {
  const run = fixtures({ allowed: stores.slice(0, 2) });
  const result = await run.publish(offer, { role: "EMPLOYEE", staffAccess: true });
  assert.deepEqual(result.storeIds, [stores[0].id, stores[1].id]);
});

test("rejects a store outside the actor's scope, revoked rights, and missing product matches", async () => {
  const outside = fixtures({ allowed: stores.slice(0, 2) });
  await assert.rejects(outside.publish({ ...offer, allStores: false, storeIds: [stores[0].id, stores[3].id] }), { status: 403 });
  assert.equal(outside.committed.length, 0);
  const revoked = fixtures({ deniedStore: stores[3].id });
  await assert.rejects(revoked.publish(offer), /grant revoked/);
  assert.equal(revoked.committed.length, 0);
  const missing = fixtures({ missingStore: stores[3].id });
  await assert.rejects(missing.publish(offer), /Ριζαρείου/);
  assert.equal(missing.committed.length, 0);
});

test("overlap at the last company rolls back all previous targets", async () => {
  const run = fixtures({ failCompany: stores[3].companyId });
  await assert.rejects(run.publish(offer), /overlap/);
  assert.equal(run.committed.length, 0);
});

test("staff path allowance only opens the dedicated central-promotion operations", () => {
  assert.equal(centralPromotionRequest("GET", "/api/central-promotions/products?q=lacta"), true);
  assert.equal(centralPromotionRequest("POST", "/api/central-promotions"), true);
  assert.equal(centralPromotionRequest("POST", "/api/price-catalog/promotions/scoped/bulk"), false);
  assert.equal(centralPromotionRequest("DELETE", "/api/central-promotions"), false);
});

test("rounds decimal ties up even when arithmetic produces a number just below the tie", () => {
  assert.equal(storePercentageOfferPrice(3, 5), 2.90);
  assert.equal(storePercentageOfferPrice(5, 7), 4.70);
  assert.equal(storeAmountOfferPrice(4.30, 2.05), 2.30);
  assert.equal(storeAmountOfferPrice(4.30, 2.0501), 2.20);
});
