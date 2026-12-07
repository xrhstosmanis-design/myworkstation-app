import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import {PrismaClient} from "@prisma/client";
import {capturePriceCheckerDailyReports, latestPriceCheckerDailyReport} from "../src/services/price-checker-daily-report.js";
import {searchPriceCheckerProducts} from "../src/services/price-checker-product-search.js";
import {readPriceCheckerPosAlerts} from "../src/services/price-checker-pos-alerts.js";
import {scanPriceCheckerCatalog} from "../src/services/price-checker-catalog-watch.js";
import {sweepPriceCheckerBackground} from "../src/services/price-checker-background.js";
import {registerPriceCheckerShelf} from "../src/services/price-checker-shelf.js";
import {registerPriceCheckerFridges} from "../src/services/price-checker-fridges.js";

const wasm = process.env.MWS_FINANCIAL_PGLITE_MODULE;
const native = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return ["localhost", "127.0.0.1", "postgres"].includes(url.hostname) && /test/i.test(url.pathname);
  } catch { return false; }
})();

test("saved fridges, one-time QR and shelf price changes stay scoped to the store", {skip: !wasm && !native}, async () => {
  let db, close;
  if (wasm) {
    const {PGlite} = await import(wasm);
    const pg = new PGlite();
    const statement = sql => sql.map((part, i) => i ? `$${i}${part}` : part).join("");
    const adapt = client => ({
      $executeRaw: (sql, ...args) => client.query(statement(sql), args),
      $queryRaw: async (sql, ...args) => (await client.query(statement(sql), args)).rows,
      $transaction: operation => client.transaction(tx => operation(adapt(tx)))
    });
    db = adapt(pg);
    close = () => pg.close();
  } else {
    const admin = new PrismaClient();
    const schema = "price_fridge_test_" + randomUUID().replaceAll("-", "");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set("schema", schema);
    db = new PrismaClient({datasourceUrl: url.toString()});
    close = async () => {
      await db.$disconnect();
      await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.$disconnect();
    };
  }
  const app = express();
  app.use(express.json());
  app.use(["/stores/:storeId/fridges", "/stores/:storeId/shelf-checks"], (req, res, next) => {
    const companyId = req.get("x-test-company");
    if (!companyId) return res.sendStatus(401);
    req.priceCheckerStore = {id: req.params.storeId, companyId};
    next();
  });
  await db.$executeRaw`CREATE TABLE "Store" ("id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "active" BOOLEAN NOT NULL)`;
  await db.$executeRaw`INSERT INTO "Store" VALUES ('first', 'alpha', TRUE), ('second', 'alpha', FALSE)`;
  let activeQuote = {name: "Χυμός", price: 1.5};
  const readQuote = async () => activeQuote;
  registerPriceCheckerFridges(app, db, readQuote);
  registerPriceCheckerShelf(app, db, readQuote, async () => ({widthMm: 60, heightMm: 38}));
  const runBackground = () => sweepPriceCheckerBackground({db, readQuote, enabled: async scope => {
    assert.deepEqual(scope, {companyId: "alpha", storeId: "first"});
    return true;
  }, onError: error => { throw error; }});
  const listener = app.listen(0, "127.0.0.1");
  await new Promise(resolve => listener.once("listening", resolve));
  const request = (path, method = "GET", body, company = "alpha") => fetch(`http://127.0.0.1:${listener.address().port}${path}`, {
    method, headers: {"content-type": "application/json", "x-test-company": company},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  const base = "/stores/first/fridges";
  const items = [{barcode: "0012345678905", measure: "ml", amount: "500"}];
  try {
    const created = await request(base, "POST", {title: "Ψυγείο ποτών", items});
    assert.equal(created.status, 201);
    const row = await created.json();
    assert.deepEqual(row.items, items);
    assert.equal(row.revision, 1);
    assert.deepEqual(await (await request(base)).json(), {fridges: [row]});
    assert.deepEqual(await runBackground(), {checked: 1});
    assert.equal((await (await request(base)).json()).fridges[0].needsReprint, false);
    assert.deepEqual(await (await request(base, "GET", undefined, "other")).json(), {fridges: []});
    assert.deepEqual(await (await request("/stores/second/fridges")).json(), {fridges: []});
    const update = {title: "Ψυγείο νερών", items, revision: 1};
    assert.equal((await request(base + "/" + row.id, "PUT", update, "other")).status, 409);
    const updated = await request(base + "/" + row.id, "PUT", update);
    assert.equal((await updated.json()).revision, 2);
    assert.equal((await request(base + "/" + row.id, "PUT", update)).status, 409);
    assert.equal((await request(base, "POST", {title: "Διπλό", items: [...items, ...items]})).status, 400);
    const issued = await request(base + "/transfer", "POST", {});
    assert.equal(issued.status, 201);
    const {token, transferId} = await issued.json();
    const receive = base + "/transfer/" + transferId;
    assert.deepEqual(await (await request(receive)).json(), {codes: null});
    const codes = [items[0].barcode, "5201222667919"];
    assert.equal((await request("/fridge-transfer", "POST", {token, codes}, "")).status, 204);
    assert.equal((await request("/fridge-transfer", "POST", {token, codes}, "")).status, 204);
    assert.equal((await request("/fridge-transfer", "POST", {token, codes: ["111111"]}, "")).status, 410);
    assert.equal((await request(receive, "GET", undefined, "other")).status, 404);
    assert.deepEqual(await (await request(receive)).json(), {codes});
    await db.$executeRaw`UPDATE "PriceCheckerFridgeTransfer" SET "expiresAt" = NOW() - INTERVAL '1 second'`;
    assert.equal((await request(receive)).status, 404);
    assert.equal((await request("/fridge-transfer", "POST", {token, codes}, "")).status, 410);

    const shelf = "/stores/first/shelf-checks";
    const observation = {barcode: items[0].barcode, cents: 150};
    assert.equal((await request(shelf, "PUT", observation, "")).status, 401);
    assert.equal((await (await request(shelf, "PUT", observation)).json()).status, "MATCH");
    assert.deepEqual(await (await request(shelf, "GET", undefined, "other")).json(), {checks: []});
    assert.deepEqual(await (await request("/stores/second/shelf-checks")).json(), {checks: []});
    activeQuote = {name: "Χυμός", price: 1.25};
    await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET "dueAt" = NOW() - INTERVAL '1 second'`;
    assert.deepEqual(await runBackground(), {checked: 1});
    assert.equal((await (await request(base)).json()).fridges[0].needsReprint, true);
    const repriced = await (await request(shelf)).json();
    assert.equal(repriced.checks[0].status, "PRINT_REQUIRED");
    assert.equal(repriced.checks[0].activeCents, 125);
    assert.equal(repriced.checks[0].observedCents, 150);
    assert.ok(repriced.checks[0].backgroundCheckedAt);
    assert.equal(repriced.checks[0].backgroundStatus, "PRINT_REQUIRED");
    assert.equal((await (await request(shelf, "PUT", {...observation, cents: 125})).json()).status, "MATCH");
    activeQuote = {name: "Χυμός", price: 1.5};
    await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET "dueAt" = NOW() - INTERVAL '1 second'`;
    assert.deepEqual(await runBackground(), {checked: 1});
    assert.equal((await (await request(base)).json()).fridges[0].needsReprint, false);
    assert.equal((await (await request(shelf)).json()).checks[0].backgroundStatus, "PRINT_REQUIRED");
    const labelPath = `${shelf}/${observation.barcode}`;
    assert.equal((await request(labelPath + "/print", "POST", {})).status, 400);
    const preparedResponse = await request(labelPath + "/print", "POST", {unit: "ml", quantity: 500});
    const prepared = await preparedResponse.json();
    assert.equal(preparedResponse.status, 200, JSON.stringify(prepared));
    assert.deepEqual(prepared.label.unitPrice, {price: 3, unit: "L"});
    assert.equal(prepared.label.uniformPriceText, true);
    assert.equal(prepared.check.status, "PRINT_REQUIRED");
    assert.equal(prepared.check.placedAt, null);
    assert.ok(prepared.check.printId);
    assert.equal((await request(labelPath + "/placed", "POST", {barcode: "5201222667919", printId: prepared.check.printId})).status, 400);
    activeQuote = {name: "Χυμός", price: 2};
    assert.equal((await request(labelPath + "/placed", "POST", {barcode: observation.barcode, printId: prepared.check.printId})).status, 409);
    const next = await (await request(labelPath + "/print", "POST", {unit: "ml", quantity: 500})).json();
    assert.notEqual(next.check.printId, prepared.check.printId);
    assert.equal((await request(labelPath + "/placed", "POST", {barcode: observation.barcode, printId: next.check.printId}, "other")).status, 409);
    const result = await (await request(labelPath + "/placed", "POST", {barcode: observation.barcode, printId: next.check.printId})).json();
    assert.equal(result.observedCents, 200);
    assert.equal(result.status, "MATCH");
    assert.ok(result.placedAt);
    assert.equal(result.printId, null);
    const secondCode = "5201222667919";
    await request(shelf, "PUT", {...observation, cents: 150});
    await request(shelf, "PUT", {barcode: secondCode, cents: 200});
    const batch = {items: [
      {barcode: observation.barcode, measurement: {unit: "ml", quantity: 500}, expectedCents: 200},
      {barcode: secondCode, measurement: {exempt: true}, expectedCents: 200}
    ]};
    const batchPath = shelf + "/print-batch";
    assert.equal((await request(batchPath, "POST", batch)).status, 409);
    const rolledBack = (await (await request(shelf)).json()).checks.find(row => row.barcode === observation.barcode);
    assert.equal(rolledBack.printId, null);
    await request(shelf, "PUT", {barcode: secondCode, cents: 125});
    assert.equal((await request(batchPath, "POST", {items: [...batch.items, batch.items[0]]})).status, 400);
    const stale = {items: [batch.items[0], {...batch.items[1], expectedCents: 150}]};
    assert.equal((await request(batchPath, "POST", stale)).status, 409);
    const written = await request(batchPath, "POST", batch);
    assert.equal(written.status, 200);
    const labels = await written.json();
    assert.deepEqual(labels.labels.map(row => row.barcode), [observation.barcode, secondCode]);
    assert.deepEqual(labels.labels.map(row => row.unitPrice), [{price: 4, unit: "L"}, null]);
    assert.notEqual(labels.checks[0].printId, labels.checks[1].printId);
    assert.deepEqual(labels.checks.map(row => row.status), ["PRINT_REQUIRED", "PRINT_REQUIRED"]);
    const placed = await request(labelPath + "/placed", "POST", {barcode: observation.barcode, printId: labels.checks[0].printId});
    assert.equal(placed.status, 200);
    const independentlyPending = (await (await request(shelf)).json()).checks.find(row => row.barcode === secondCode);
    assert.equal(independentlyPending.status, "PRINT_REQUIRED");
    assert.equal(independentlyPending.printId, labels.checks[1].printId);
    await request(`${shelf}/${secondCode}`, "DELETE");
    activeQuote = null;
    assert.equal((await (await request(shelf)).json()).checks[0].status, "REVIEW");
    assert.equal((await request(`${shelf}/${observation.barcode}`, "DELETE")).status, 204);
    assert.deepEqual(await (await request(shelf)).json(), {checks: []});
    await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET "dueAt" = NOW() - INTERVAL '1 second'`;
    assert.deepEqual(await sweepPriceCheckerBackground({db, enabled: async () => false, readQuote: async () => assert.fail("Disabled store queried")}), {checked: 0});
    assert.equal((await (await request(base)).json()).fridges[0].needsReprint, null);

    await db.$executeRaw`CREATE TABLE "Company" ("id" TEXT, "active" BOOLEAN, "licenseStatus" TEXT DEFAULT 'ACTIVE', "subscriptionEndsAt" TIMESTAMPTZ)`;
    await db.$executeRaw`CREATE TABLE "CompanyModule" ("companyId" TEXT, "moduleKey" TEXT, "active" BOOLEAN, "startsAt" TIMESTAMPTZ, "endsAt" TIMESTAMPTZ)`;
    await db.$executeRaw`CREATE TABLE "StorePaidModule" ("companyId" TEXT, "storeId" TEXT, "moduleKey" TEXT, "active" BOOLEAN, "startsAt" TIMESTAMPTZ, "endsAt" TIMESTAMPTZ)`;
    await db.$executeRaw`CREATE TABLE "Product" ("id" TEXT, "companyId" TEXT, "active" BOOLEAN)`;
    await db.$executeRaw`CREATE TABLE "ProductBarcode" ("productId" TEXT, "barcode" TEXT)`;
    await db.$executeRaw`CREATE TABLE "StoreProduct" ("productId" TEXT, "storeId" TEXT, "active" BOOLEAN)`;
    await db.$executeRaw`INSERT INTO "Company" VALUES ('alpha', TRUE), ('other', TRUE)`;
    await db.$executeRaw`INSERT INTO "CompanyModule" VALUES ('alpha', 'PRICE_CHECKER', TRUE)`;
    await db.$executeRaw`INSERT INTO "Store" VALUES ('outsider', 'other', TRUE)`;
    await db.$executeRaw`INSERT INTO "Product" VALUES ('juice', 'alpha', TRUE), ('hidden', 'alpha', FALSE), ('foreign', 'other', TRUE)`;
    await db.$executeRaw`INSERT INTO "ProductBarcode" VALUES ('juice', ${observation.barcode}), ('juice', ${observation.barcode}), ('hidden', '111111'), ('foreign', '222222')`;
    await db.$executeRaw`INSERT INTO "StoreProduct" VALUES ('juice', 'first', TRUE), ('juice', 'second', TRUE), ('hidden', 'first', TRUE), ('foreign', 'outsider', TRUE)`;
    const scope = {companyId: "alpha", storeId: "first"};
    await db.$executeRaw`ALTER TABLE "Product" ADD COLUMN "name" TEXT DEFAULT 'Χυμός Πορτοκάλι'`;
    assert.deepEqual(await searchPriceCheckerProducts(db, scope, "ΧΥΜΟΣ ΠΟΡΤΟΚΑΛΙ 500"), [
      {name: "Χυμός Πορτοκάλι", barcode: observation.barcode}
    ]);
    assert.deepEqual(await searchPriceCheckerProducts(db, {...scope, companyId: "other"}, "χυμος"), []);
    assert.deepEqual(await searchPriceCheckerProducts(db, scope, "500 100"), []);
    const changes = () => request(`${shelf}/catalog-changes`).then(response => response.json());
    const scan = () => scanPriceCheckerCatalog({db, enabled: async scope => {
      assert.deepEqual(scope, {companyId: "alpha", storeId: "first"});
      return true;
    }, readQuote, onError: error => { throw error; }});
    const nextScan = () => db.$executeRaw`UPDATE "PriceCheckerCatalogCursor" SET "nextAt" = NOW() - INTERVAL '1 second'`;
    activeQuote = {name: "Χυμός", price: 2};
    assert.deepEqual(await changes(), {changes: [], completedAt: null, hasMore: false});
    assert.deepEqual(await scan(), {checked: 1});
    const baseline = await changes();
    assert.ok(baseline.completedAt);
    assert.deepEqual(baseline.changes, []);
    assert.deepEqual(await scan(), {checked: 0});
    activeQuote.price = 1.75;
    await nextScan();
    assert.deepEqual(await scan(), {checked: 1});
    const review = await changes();
    assert.equal(review.changes.length, 1);
    assert.equal((await readPriceCheckerPosAlerts(db, scope)).catalog, 1);
    assert.equal((await readPriceCheckerPosAlerts(db, {...scope, companyId: "other"})).catalog, 0);
    assert.equal(review.changes[0].barcode, observation.barcode);
    assert.equal(review.changes[0].previousCents, 200);
    assert.equal(review.changes[0].currentCents, 175);
    assert.deepEqual((await (await request(`${shelf}/catalog-changes`, "GET", undefined, "other")).json()).changes, []);
    activeQuote = null;
    await nextScan();
    assert.deepEqual(await scan(), {checked: 0});
    assert.deepEqual((await changes()).changes, []);
    activeQuote = {name: "Χυμός", price: 2};
    await nextScan();
    assert.deepEqual(await scan(), {checked: 1});
    assert.equal((await changes()).changes[0].currentCents, 200);
    await request(shelf, "PUT", {...observation, cents: 175});
    assert.deepEqual((await changes()).changes, []);

    await db.$executeRaw`INSERT INTO "ProductBarcode" SELECT 'juice', '530000' || LPAD(v::text, 7, '0') FROM generate_series(1, 25) v`;
    await nextScan();
    assert.deepEqual(await scan(), {checked: 24});
    await nextScan();
    assert.deepEqual(await scan(), {checked: 2});

    const capture = time => capturePriceCheckerDailyReports({db, now: new Date(time), enabled: async scope => {
      assert.deepEqual(scope, {companyId: "alpha", storeId: "first"});
      return true;
    }});
    const reportTime = new Date("2026-12-07T06:00:00Z");
    // Keep the synthetic observation before the fixed report, independent of the host date.
    const observationTime = new Date(reportTime.getTime() - 60_000);
    await db.$executeRaw`UPDATE "PriceCheckerShelfCheck" SET "observedAt" = ${observationTime}
      WHERE "companyId" = ${scope.companyId} AND "storeId" = ${scope.storeId} AND "barcode" = ${observation.barcode}`;
    await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET "checkedAt" = ${reportTime}, "quotedCents" = 200, "quotedName" = 'Χυμός'`;
    assert.deepEqual(await capture("2026-12-07T05:59:59Z"), {captured: 0});
    assert.equal(await latestPriceCheckerDailyReport(db, scope), null);
    assert.deepEqual(await capture(reportTime), {captured: 1});
    const firstReport = await latestPriceCheckerDailyReport(db, scope);
    assert.equal(firstReport.reportDay, "2026-12-07");
    assert.equal(firstReport.snapshot.checks[0].name, "Χυμός");
    assert.equal(firstReport.snapshot.checks[0].status, "PRINT_REQUIRED");
    const alerts = await readPriceCheckerPosAlerts(db, scope, reportTime);
    assert.equal(alerts.storeId, "first");
    assert.equal(alerts.reprint, 1);
    assert.equal(alerts.placement, 0);
    assert.equal(alerts.catalogReady, true);
    await db.$executeRaw`UPDATE "PriceCheckerShelfCheck" SET "printId" = ${randomUUID()}::uuid, "printCents" = 200, "printName" = 'Χυμός'`;
    assert.equal((await readPriceCheckerPosAlerts(db, scope, reportTime)).placement, 1);
    assert.equal((await readPriceCheckerPosAlerts(db, scope, new Date("2026-12-07T06:16:00Z"))).review, 1);
    await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET "quotedCents" = 175`;
    assert.deepEqual(await capture("2026-12-07T06:05:00Z"), {captured: 0});
    assert.deepEqual(await latestPriceCheckerDailyReport(db, scope), firstReport);
    assert.equal(await latestPriceCheckerDailyReport(db, {...scope, companyId: "other"}), null);
    assert.deepEqual(await capture("2026-12-08T06:00:00Z"), {captured: 1});
    assert.equal((await latestPriceCheckerDailyReport(db, scope)).snapshot.checks[0].status, "REVIEW");
  } finally {
    listener.closeAllConnections();
    await new Promise(resolve => listener.close(resolve));
    await close();
  }
});
