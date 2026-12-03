import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import express from "express";
import {prisma} from "../src/prisma.js";
import priceCheckerRoutes from "../src/routes/price-checker.js";

test("paired lookup is limited to the assigned store and uses the public one-item POS price", async () => {
  const credential = "A".repeat(43);
  const companyId = "fixture-company";
  const storeId = "fixture-store";
  const barcode = "0400123456789";
  const device = {id: "device", companyId, storeId, name: "Ψυγεία", storeName: "Δοκιμή"};
  const original = {
    query: prisma.$queryRaw,
    execute: prisma.$executeRaw,
    unsafe: prisma.$executeRawUnsafe,
    store: prisma.store.findUnique,
    company: prisma.company.findUnique,
  };
  let matchMode = "unique";
  let scopeEnabled = true;
  let barcodePrice = null;
  let lastLookup = null;
  prisma.store.findUnique = async ({where}) => {
    assert.equal(where.id, storeId);
    return {id: storeId, companyId};
  };
  prisma.company.findUnique = async ({where}) => {
    assert.equal(where.id, companyId);
    return {active: true, licenseStatus: "ACTIVE", modules: [{moduleKey: "STORE_MODE", active: true}, {moduleKey: "PRICE_CHECKER", active: scopeEnabled}]};
  };
  prisma.$executeRaw = async () => 1;
  prisma.$executeRawUnsafe = async () => 1;
  prisma.$queryRaw = async (strings, ...values) => {
    const sql = strings.join("?");
    if (sql.includes('FROM "PriceCheckerDevice" d')) {
      const expected = createHash("sha256").update(credential).digest("hex");
      return values[0] === expected ? [device] : [];
    }
    if (sql.includes('FROM "StorePaidModule"')) return [];
    if (sql.includes("SELECT DISTINCT ON")) {
      assert.deepEqual(values.slice(0, 2), [companyId, storeId]);
      assert.ok(values[2].includes(barcode.slice(1)));
      lastLookup = values;
      const match = {productId: "product", barcode, catalogPrice: 3, barcodePrice};
      return matchMode === "unique" ? [match] : [match, {...match, productId: "other"}];
    }
    if (sql.includes("to_regclass")) return [];
    if (sql.includes('FROM "StoreProduct" sp')) {
      assert.ok(values.includes(companyId));
      assert.ok(values.includes(storeId));
      return [{id: "product", name: "Χυμός", retailPrice: 3, currentStock: 80}];
    }
    if (sql.includes('FROM "PriceCatalogPromotion"')) {
      assert.deepEqual(values.slice(0, 2), [companyId, storeId]);
      return [{id: "offer", productId: "product", promotionType: "LEAFLET", offerPrice: 2}];
    }
    if (sql.includes('FROM "ManagementParameters"')) return [];
    if (sql.includes('FROM "ProductBarcode" pb')) {
      return [{productId: "product", barcode, salePrice: barcodePrice}];
    }
    assert.fail(sql);
  };

  const app = express();
  app.use(express.json());
  app.use("/api/price-checker", priceCheckerRoutes);
  app.use((error, _req, res, _next) => res.status(500).json({error: error.message}));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/api/price-checker/kiosk";
  const post = (path, body, bearer = credential) => fetch(base + path, {
    method: "POST",
    headers: {"Content-Type": "application/json", Authorization: "Bearer " + bearer},
    body: JSON.stringify(body)
  });

  try {
    assert.equal((await post("/price", {barcode}, "B".repeat(43))).status, 401);
    assert.equal((await post("/price", {barcode, storeId: "foreign"})).status, 400);
    assert.equal(lastLookup, null);
    const status = await post("/status", {});
    assert.deepEqual(await status.json(), {name: "Ψυγεία", storeName: "Δοκιμή"});
    const offered = await post("/price", {barcode});
    assert.equal(offered.status, 200);
    assert.equal(offered.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await offered.json(), {name: "Χυμός", price: 2, regularPrice: 3, onOffer: true});

    barcodePrice = 2.5;
    const override = await post("/price", {barcode});
    assert.deepEqual(await override.json(), {name: "Χυμός", price: 2.5, regularPrice: null, onOffer: false});

    matchMode = "ambiguous";
    assert.equal((await post("/price", {barcode})).status, 404);
    scopeEnabled = false;
    assert.equal((await post("/price", {barcode})).status, 403);
    assert.equal((await post("/status", {})).status, 403);
    assert.equal((await post("/pair", {pairing: credential})).status, 403);
  } finally {
    prisma.$queryRaw = original.query;
    prisma.$executeRaw = original.execute;
    prisma.$executeRawUnsafe = original.unsafe;
    prisma.store.findUnique = original.store;
    prisma.company.findUnique = original.company;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
