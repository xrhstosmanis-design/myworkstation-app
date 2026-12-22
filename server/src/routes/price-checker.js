import {Router} from "express";
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {z} from "zod";
import {auth} from "../middleware/auth.js";
import {isPlatformSuperAdmin, requireStoreModule} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {searchPriceCheckerProducts} from "../services/price-checker-product-search.js";
import {readPriceCheckerPosAlerts} from "../services/price-checker-pos-alerts.js";
import {latestPriceCheckerDailyReport} from "../services/price-checker-daily-report.js";
import {getStoreLabelSettings} from "../services/store-label-settings.js";
import {registerPriceCheckerShelf} from "../services/price-checker-shelf.js";
import {registerPriceCheckerFridges} from "../services/price-checker-fridges.js";
import {readStorePriceCheckerQuote} from "./store-pos.js";

const router = Router();
const maximumDevices = 4;
const requirePriceChecker = requireStoreModule("PRICE_CHECKER", {superAdminBypass: false});
const staffRoles = new Set(["OWNER", "ADMIN", "MANAGER"]);
const quoteRequest = z.object({barcode: z.string().regex(/^\d{6,18}$/)}).strict();
const credential = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const token = () => randomBytes(32).toString("base64url");
const hash = value => createHash("sha256").update(value).digest("hex");
const noStore = (_request, response, next) => {
  response.set("Cache-Control", "private, no-store");
  next();
};

let tableReady;
function ensureDeviceTable() {
  tableReady ||= prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerDevice" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pairingHash" TEXT UNIQUE,
    "pairingExpiresAt" TIMESTAMPTZ NOT NULL,
    "deviceHash" TEXT UNIQUE,
    "lastSeenAt" TIMESTAMPTZ,
    "revokedAt" TIMESTAMPTZ
  )`.catch(error => {
    tableReady = undefined;
    throw error;
  });
  return tableReady;
}

function mayManage(user, storeId, ownerAction) {
  if ((user?.staffAccess && ownerAction !== 'price-checker.manage') || user?.tokenType === "STORE_OPERATOR") return false;
  if (isPlatformSuperAdmin(user)) return true;
  return staffRoles.has(user?.role) && (!user.storeId || user.storeId === storeId) &&
    (user.role !== "MANAGER" || user.storeId === storeId);
}

router.use(noStore);
router.use(["/stores/:storeId/devices", "/stores/:storeId/quote", "/stores/:storeId/fridges", "/stores/:storeId/shelf-checks", "/stores/:storeId/daily-report"], auth, async (req, res, next) => {
  try {
    if (req.body?.storeId !== undefined) return res.sendStatus(400);
    if (!mayManage(req.user, req.params.storeId, req.staffOwnerAction)) return res.sendStatus(403);
    const store = await prisma.store.findFirst({
      where: {id: req.params.storeId, active: true, company: {active: true}},
      select: {id: true, companyId: true}
    });
    if (!store || (!isPlatformSuperAdmin(req.user) && req.user.companyId !== store.companyId)) return res.sendStatus(404);
    req.priceCheckerStore = store;
    return requirePriceChecker(req, res, next);
  } catch (error) {
    next(error);
  }
});

registerPriceCheckerFridges(router, prisma, readStorePriceCheckerQuote);
registerPriceCheckerShelf(router, prisma, readStorePriceCheckerQuote, getStoreLabelSettings);

router.get("/stores/:storeId/pos-alerts", auth, (req, res, next) => {
  const {storeId} = req.params;
  if (req.body?.storeId !== undefined) return res.sendStatus(400);
  const allowed = req.user?.tokenType === "STORE_OPERATOR"
    ? req.user.storeId === storeId
    : mayManage(req.user, storeId);
  if (!allowed) return res.sendStatus(403);
  return requirePriceChecker(req, res, next);
}, async (req, res, next) => {
  try {
    const {id: storeId, companyId} = req.targetStore;
    if (req.user.tokenType !== "STORE_OPERATOR") {
      const activeStore = await prisma.store.findFirst({
        where: {id: storeId, companyId, active: true, company: {active: true}},
        select: {id: true}
      });
      if (!activeStore) return res.sendStatus(404);
    }
    return res.json(await readPriceCheckerPosAlerts(prisma, {companyId, storeId}));
  } catch (error) { next(error); }
});

router.get("/stores/:storeId/daily-report", async (req, res, next) => {
  try {
    const {id: storeId, companyId} = req.priceCheckerStore;
    return res.json({daily: await latestPriceCheckerDailyReport(prisma, {companyId, storeId})});
  } catch (error) { next(error); }
});

router.post("/stores/:storeId/fridges/product-search", async (req, res, next) => {
  try {
    const input = z.object({text: z.string().trim().min(3).max(240)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Πληκτρολόγησε από 3 έως 240 χαρακτήρες."});
    const {id: storeId, companyId} = req.priceCheckerStore;
    const matches = await searchPriceCheckerProducts(prisma, {companyId, storeId}, input.data.text);
    return res.json({matches});
  } catch (error) { next(error); }
});

router.post("/stores/:storeId/quote", async (req, res, next) => {
  try {
    const request = quoteRequest.safeParse(req.body);
    if (!request.success) return res.status(400).json({error: "Σκάναρε ή πληκτρολόγησε έγκυρο barcode."});
    const {barcode} = request.data;
    const {id: storeId, companyId} = req.priceCheckerStore;
    const quote = await readStorePriceCheckerQuote({companyId, storeId}, barcode);
    if (!quote) return res.status(404).json({error: "Δεν βρέθηκε μοναδικό προϊόν με ενεργή τιμή σε αυτό το κατάστημα."});
    return res.json({barcode, ...quote});
  } catch (error) {
    next(error);
  }
});

router.get("/stores/:storeId/devices", async (req, res, next) => {
  try {
    await ensureDeviceTable();
    const {id, companyId} = req.priceCheckerStore;
    const devices = await prisma.$queryRaw`
      SELECT "id", "name", "lastSeenAt", "pairingExpiresAt", CASE
        WHEN "deviceHash" IS NULL THEN 'PAIRING'
        WHEN "lastSeenAt" >= NOW() - INTERVAL '75 seconds' THEN 'ONLINE'
        ELSE 'OFFLINE'
      END AS "status"
      FROM "PriceCheckerDevice" WHERE "companyId" = ${companyId} AND "storeId" = ${id}
        AND "revokedAt" IS NULL AND ("deviceHash" IS NOT NULL OR "pairingExpiresAt" > NOW())
      ORDER BY "name", "id"`;
    res.json({devices, maximumDevices});
  } catch (error) {
    next(error);
  }
});

router.post("/stores/:storeId/devices", async (req, res, next) => {
  try {
    const {name} = z.object({name: z.string().trim().min(1).max(64)}).strict().parse(req.body);
    const {id: storeId, companyId} = req.priceCheckerStore;
    await ensureDeviceTable();
    const pairing = token();
    const device = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"price-checker:"+storeId}))`;
      const [{count}] = await tx.$queryRaw`
        SELECT COUNT(*)::integer AS count FROM "PriceCheckerDevice"
        WHERE "storeId" = ${storeId} AND "companyId" = ${companyId}
          AND "revokedAt" IS NULL AND ("deviceHash" IS NOT NULL OR "pairingExpiresAt" > NOW())`;
      if (count >= maximumDevices) return null;
      const [row] = await tx.$queryRaw`
        INSERT INTO "PriceCheckerDevice" ("id", "companyId", "storeId", "name", "pairingHash", "pairingExpiresAt")
        VALUES (${randomUUID()}, ${companyId}, ${storeId}, ${name}, ${hash(pairing)}, NOW() + INTERVAL '15 minutes')
        RETURNING "id", "name", "pairingExpiresAt"`;
      return row;
    });
    if (!device) return res.status(409).json({error: "Το κατάστημα έχει ήδη τέσσερα Price Checker."});
    return res.status(201).json({...device, pairing});
  } catch (error) {
    next(error);
  }
});

router.delete("/stores/:storeId/devices/:deviceId", async (req, res, next) => {
  try {
    const {id: storeId, companyId} = req.priceCheckerStore;
    await ensureDeviceTable();
    const updated = await prisma.$executeRaw`
      UPDATE "PriceCheckerDevice" SET "revokedAt" = NOW(), "pairingHash" = NULL, "deviceHash" = NULL
      WHERE "id" = ${req.params.deviceId} AND "storeId" = ${storeId}
        AND "companyId" = ${companyId} AND "revokedAt" IS NULL`;
    res.sendStatus(updated ? 204 : 404);
  } catch (error) {
    next(error);
  }
});

async function authorizePairing(req, res, next) {
  try {
    const {pairing} = z.object({pairing: credential}).strict().parse(req.body);
    await ensureDeviceTable();
    const pairingHash = hash(pairing);
    const [device] = await prisma.$queryRaw`
      SELECT d."storeId" FROM "PriceCheckerDevice" d
      JOIN "Store" s ON s."id" = d."storeId" AND s."companyId" = d."companyId"
      WHERE d."pairingHash" = ${pairingHash} AND d."pairingExpiresAt" > NOW()
        AND d."revokedAt" IS NULL AND s."active" = TRUE`;
    if (!device) return res.status(410).json({error: "Ο σύνδεσμος σύνδεσης έληξε ή έχει ήδη χρησιμοποιηθεί."});
    req.priceCheckerPairingHash = pairingHash;
    req.params.storeId = device.storeId;
    return requirePriceChecker(req, res, next);
  } catch (error) {
    next(error);
  }
}

router.post("/kiosk/pair", authorizePairing, async (req, res, next) => {
  try {
    const deviceToken = token();
    const changed = await prisma.$executeRaw`
      UPDATE "PriceCheckerDevice" SET "deviceHash" = ${hash(deviceToken)}, "pairingHash" = NULL
      WHERE "pairingHash" = ${req.priceCheckerPairingHash} AND "storeId" = ${req.params.storeId} AND "pairingExpiresAt" > NOW() AND "revokedAt" IS NULL`;
    if (!changed) return res.status(410).json({error: "Ο σύνδεσμος σύνδεσης έληξε ή έχει ήδη χρησιμοποιηθεί."});
    return res.json({deviceToken});
  } catch (error) {
    next(error);
  }
});

async function authorizeDevice(req, res, next) {
  try {
    if (req.body?.storeId !== undefined) return res.sendStatus(400);
    const parsed = credential.safeParse(req.get("authorization")?.match(/^Bearer (.+)$/)?.[1]);
    if (!parsed.success) return res.sendStatus(401);
    await ensureDeviceTable();
    const [device] = await prisma.$queryRaw`
      SELECT d."id", d."companyId", d."storeId", d."name", s."name" AS "storeName"
      FROM "PriceCheckerDevice" d JOIN "Store" s ON s."id" = d."storeId" AND s."companyId" = d."companyId"
      WHERE d."deviceHash" = ${hash(parsed.data)} AND d."revokedAt" IS NULL AND s."active" = TRUE`;
    if (!device) return res.sendStatus(401);
    req.priceCheckerDevice = device;
    req.params.storeId = device.storeId;
    return requirePriceChecker(req, res, next);
  } catch (error) {
    next(error);
  }
}

router.post("/kiosk/status", authorizeDevice, async (req, res, next) => {
  try {
    const {id, name, storeName} = req.priceCheckerDevice;
    const changed = await prisma.$executeRaw`
      UPDATE "PriceCheckerDevice" SET "lastSeenAt" = NOW() WHERE "id" = ${id} AND "revokedAt" IS NULL`;
    if (!changed) return res.sendStatus(401);
    return res.json({name, storeName});
  } catch (error) {
    next(error);
  }
});

router.post("/kiosk/price", authorizeDevice, async (req, res, next) => {
  try {
    const {barcode} = quoteRequest.parse(req.body);
    const {companyId, storeId} = req.priceCheckerDevice;
    const result = await readStorePriceCheckerQuote({companyId, storeId}, barcode);
    if (!result) return res.sendStatus(404);
    return res.json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
