import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import {prisma} from "../src/prisma.js";
import priceCheckerRoutes from "../src/routes/price-checker.js";

test("paired and BackOffice lookup share the active POS price and respect store access", async () => {
  const credential = "A".repeat(43);
  const companyId = "fixture-company";
  const storeId = "fixture-store";
  const barcode = "0400123456789";
  const device = {id: "device", companyId, storeId, name: "Ψυγεία", storeName: "Δοκιμή"};
  const oldSecret = process.env.JWT_SECRET;
  const secret = "isolated-price-checker-test-secret";
  process.env.JWT_SECRET = secret;
  const ownerToken = jwt.sign({role: "OWNER", companyId}, secret);
  const foreignToken = jwt.sign({role: "OWNER", companyId: "foreign-company"}, secret);
  const managerToken = jwt.sign({role: "MANAGER", companyId, storeId: "other-store"}, secret);
  const operatorToken = jwt.sign({
    tokenType: "STORE_OPERATOR", operatorSessionId: "session", operatorId: "operator",
    employeeId: "employee", storeId, companyId, role: "EMPLOYEE"
  }, secret);
  const original = {
    query: prisma.$queryRaw,
    execute: prisma.$executeRaw,
    unsafe: prisma.$executeRawUnsafe,
    store: prisma.store.findUnique,
    activeStore: prisma.store.findFirst,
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
  prisma.store.findFirst = async ({where}) => where.id === storeId ? {id: storeId, companyId} : null;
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
    if (sql.includes('FROM "StoreOperatorCredential" c')) {
      return [{id: "operator", employeeId: "employee", storeId, companyId, role: "EMPLOYEE",
        active: true, employeeActive: true, storeActive: true, companyActive: true,
        operatorSessionExpiresAt: new Date(Date.now() + 60000)}];
    }
    if (sql.includes("unnest(")) {
      assert.deepEqual(values, [storeId, ["χυμοσ"], companyId]);
      return [{name: "Χυμός", barcode}];
    }
    if (sql.includes('AS "fridges"')) return [{fridges: false}];
    if (sql.includes('AS "placement"')) {
      assert.deepEqual(values.slice(-2), [companyId, storeId]);
      return [{reprint: 2, review: 1, placement: 3}];
    }
    if (sql.includes('FROM "PriceCheckerCatalogCursor"')) return [];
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
  const base = "http://127.0.0.1:" + server.address().port + "/api/price-checker";
  const managedQuote = `/stores/${storeId}/quote`;
  const post = (path, body, bearer = credential) => fetch(base + path, {
    method: "POST",
    headers: {"Content-Type": "application/json", Authorization: "Bearer " + bearer},
    body: JSON.stringify(body)
  });

  const posAlerts = (bearer, requestedStore = storeId) => fetch(base + `/stores/${requestedStore}/pos-alerts`, {
    headers: {Authorization: "Bearer " + bearer}
  });

  try {
    assert.equal((await posAlerts(credential)).status, 401);
    assert.equal((await posAlerts(operatorToken, "other-store")).status, 403);
    assert.equal((await posAlerts(foreignToken)).status, 404);
    const alerts = await posAlerts(operatorToken);
    assert.equal(alerts.status, 200);
    assert.equal(alerts.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await alerts.json(), {storeId, reprint: 2, review: 1, placement: 3, catalog: 0,
      catalogHasMore: false, catalogReady: false, fridges: 0, fridgeReview: 0});
    assert.equal((await post(managedQuote, {barcode}, operatorToken)).status, 403);
    const productSearch = `/stores/${storeId}/fridges/product-search`;
    assert.equal((await post(productSearch, {text: "Χυμός"}, operatorToken)).status, 403);
    assert.equal((await post(productSearch, {text: "Χυμός"}, foreignToken)).status, 404);
    assert.equal((await post(productSearch, {text: "XY"}, ownerToken)).status, 400);
    const matches = await post(productSearch, {text: "ΧΥΜΟΣ"}, ownerToken);
    assert.equal(matches.status, 200);
    assert.deepEqual(await matches.json(), {matches: [{name: "Χυμός", barcode}]});
    assert.equal((await post("/kiosk/price", {barcode}, "B".repeat(43))).status, 401);
    assert.equal((await post("/kiosk/price", {barcode, storeId: "foreign"})).status, 400);
    assert.equal(lastLookup, null);
    const status = await post("/kiosk/status", {});
    assert.deepEqual(await status.json(), {name: "Ψυγεία", storeName: "Δοκιμή"});
    const offered = await post("/kiosk/price", {barcode});
    assert.equal(offered.status, 200);
    assert.equal(offered.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await offered.json(), {name: "Χυμός", price: 2, regularPrice: 3, onOffer: true});

    for (const [bearer, code] of [[credential, 401], [foreignToken, 404], [managerToken, 403]]) {
      assert.equal((await post(managedQuote, {barcode}, bearer)).status, code);
    }
    assert.equal((await post(managedQuote, {barcode, storeId: "foreign"}, ownerToken)).status, 400);
    assert.equal((await post(managedQuote, {barcode: "123"}, ownerToken)).status, 400);
    const backoffice = await post(managedQuote, {barcode}, ownerToken);
    assert.equal(backoffice.status, 200);
    assert.equal(backoffice.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await backoffice.json(), {barcode, name: "Χυμός", price: 2, regularPrice: 3, onOffer: true});

    barcodePrice = 2.5;
    const override = await post("/kiosk/price", {barcode});
    assert.deepEqual(await override.json(), {name: "Χυμός", price: 2.5, regularPrice: null, onOffer: false});

    matchMode = "ambiguous";
    assert.equal((await post("/kiosk/price", {barcode})).status, 404);
    assert.equal((await post(managedQuote, {barcode}, ownerToken)).status, 404);
    scopeEnabled = false;
    assert.equal((await posAlerts(operatorToken)).status, 403);
    assert.equal((await post(managedQuote, {barcode}, ownerToken)).status, 403);
    assert.equal((await post("/kiosk/price", {barcode})).status, 403);
    assert.equal((await post("/kiosk/status", {})).status, 403);
    assert.equal((await post("/kiosk/pair", {pairing: credential})).status, 403);
  } finally {
    prisma.$queryRaw = original.query;
    prisma.$executeRaw = original.execute;
    prisma.$executeRawUnsafe = original.unsafe;
    prisma.store.findUnique = original.store;
    prisma.store.findFirst = original.activeStore;
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
    prisma.company.findUnique = original.company;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
