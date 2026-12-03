import {Router} from "express";
import jwt from "jsonwebtoken";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {assertCustomerDemoOutboundAllowed} from "../customer-demo-runtime.js";
import {companyModuleState} from "../middleware/module-access.js";
import {ensureRfidExitSchema} from "../rfid-exit-bootstrap.js";
import {canonicalEpc, isRfidSalePaid, rfidQuantitiesFit, rfidReadOutcome} from "../services/rfid-exit.js";
import {ensureCloudTables} from "./cloud-v1.js";

const devicePlatform = "MWS_RFID_EXIT";
const managerRoles = new Set(["OWNER", "ADMIN", "MANAGER"]);
const rfidRouter = Router();
const rfidDeviceRouter = Router();
const epcList = z.array(z.string().max(80)).min(1).max(100);

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

function endpoint(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); }
    catch (error) { next(error); }
  };
}

async function pilotStore(storeId, companyId) {
  if (!process.env.MWS_RFID_STORE_IDS?.split(",").map(id => id.trim()).includes(storeId)) return null;
  return prisma.store.findFirst({where: {id: storeId, companyId, active: true}, select: {id: true, companyId: true}});
}

async function requireStore(req, needsManager = false) {
  const {companyId, storeId: operatorStore, tokenType, staffAccess, role} = req.user;
  const storeId = req.params.storeId;
  const operator = tokenType === "STORE_OPERATOR";
  if (!companyId || staffAccess || (operator ? operatorStore !== storeId || needsManager : !managerRoles.has(role))) {
    fail(403, "Δεν επιτρέπεται η πρόσβαση στο RFID του καταστήματος.");
  }
  const store = await pilotStore(storeId, companyId);
  if (!store) fail(404, "Το RFID δεν είναι ενεργό για αυτό το κατάστημα.");
  await ensureRfidExitSchema();
  return store.id;
}

async function findSale(db, storeId, saleId) {
  const [sale] = await db.$queryRaw`
    SELECT s."id", s."status", s."source", s."total", s."occurredAt",
      to_jsonb(s)->>'clientTransactionId' AS "clientTransactionId",
      to_jsonb(s)->>'transactionMode' AS "transactionMode", to_jsonb(s)->>'reversalState' AS "reversalState",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('method', p."method", 'amount', p."amount"))
        FROM "Payment" p WHERE p."saleId" = s."id"), '[]'::jsonb) AS "payments"
    FROM "Sale" s WHERE s."id" = ${saleId} AND s."storeId" = ${storeId}
  `;
  return sale;
}

rfidRouter.get("/stores/:storeId/status", endpoint(async (req, res) => {
  const {companyId, storeId, tokenType, staffAccess, role} = req.user;
  if (!companyId || staffAccess || (tokenType === "STORE_OPERATOR" ? storeId !== req.params.storeId : !managerRoles.has(role))) {
    return res.json({enabled: false});
  }
  res.json({enabled: Boolean(await pilotStore(req.params.storeId, companyId)), canEnroll: tokenType !== "STORE_OPERATOR"});
}));

rfidRouter.post("/stores/:storeId/tags", endpoint(async (req, res) => {
  const storeId = await requireStore(req, true);
  const body = z.object({epc: z.string().max(80), productId: z.string().min(1).max(80)}).parse(req.body);
  const epc = canonicalEpc(body.epc);
  const [tag] = await prisma.$queryRaw`
    INSERT INTO "RetailRfidTag" ("storeId", "epc", "productId", "enrolledBy")
    SELECT sp."storeId", ${epc}, sp."productId", ${req.user.id}
    FROM "StoreProduct" sp JOIN "Product" p ON p."id" = sp."productId"
    WHERE sp."storeId" = ${storeId} AND sp."productId" = ${body.productId} AND p."companyId" = ${req.user.companyId} AND sp."active" AND p."active"
    ON CONFLICT ("storeId", "epc") DO NOTHING RETURNING "epc", "productId"
  `;
  if (tag) return res.status(201).json(tag);
  const [existing] = await prisma.$queryRaw`
    SELECT "epc", "productId" FROM "RetailRfidTag" WHERE "storeId" = ${storeId} AND "epc" = ${epc}
  `;
  if (existing?.productId === body.productId) return res.json(existing);
  fail(existing ? 409 : 404, existing ? "Η ετικέτα αντιστοιχεί ήδη σε διαφορετικό είδος." : "Το είδος δεν είναι ενεργό στο κατάστημα.");
}));

rfidRouter.post("/stores/:storeId/sales/:saleId/tags", endpoint(async (req, res) => {
  const storeId = await requireStore(req);
  const {saleId} = z.object({saleId: z.string().uuid()}).parse(req.params);
  const body = z.object({clientTransactionId: z.string().uuid(), epcs: epcList}).parse(req.body);
  const epcs = [...new Set(body.epcs.map(canonicalEpc))];
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Sale" WHERE "id" = ${saleId} AND "storeId" = ${storeId} FOR UPDATE`;
    const sale = await findSale(tx, storeId, saleId);
    if (!isRfidSalePaid(sale) || sale.clientTransactionId !== body.clientTransactionId) {
      fail(409, "Απαιτείται η αντίστοιχη ολοκληρωμένη εξοφλημένη πώληση POS.");
    }
    const candidates = await tx.$queryRaw`
      SELECT "epc", "productId", "saleId" FROM "RetailRfidTag" WHERE "storeId" = ${storeId}
        AND ("epc" = ANY(${epcs}::text[]) OR "saleId" = ${saleId}) ORDER BY "epc" FOR UPDATE
    `;
    const selected = candidates.filter(tag => epcs.includes(tag.epc));
    if (Date.now() - new Date(sale.occurredAt).getTime() > 10 * 60_000 && selected.some(tag => !tag.saleId)) {
      fail(409, "Έληξε το χρονικό περιθώριο αντιστοίχισης της πώλησης RFID.");
    }
    if (selected.length !== epcs.length || selected.some(tag => tag.saleId && tag.saleId !== saleId)) {
      fail(409, "Βρέθηκε άγνωστη ή ήδη εξοφλημένη ετικέτα RFID.");
    }
    const lines = await tx.$queryRaw`SELECT "productId", "quantity" FROM "SaleLine" WHERE "saleId" = ${saleId}`;
    if (!rfidQuantitiesFit(candidates, lines)) fail(409, "Οι ετικέτες δεν συμφωνούν με τα είδη και τις ποσότητες της απόδειξης.");
    await tx.$executeRaw`
      UPDATE "RetailRfidTag" SET "saleId" = ${saleId}, "linkedBy" = ${req.user.id}, "linkedAt" = NOW()
      WHERE "storeId" = ${storeId} AND "saleId" IS NULL AND "epc" = ANY(${epcs}::text[])
    `;
  });
  res.json({saleId, epcs});
}));

rfidRouter.get("/stores/:storeId/reads", endpoint(async (req, res) => {
  const history = req.query.history === "1";
  const storeId = await requireStore(req, history);
  const cursor = z.string().regex(/^(0|[1-9]\d{0,17})$/).optional().parse(req.query.after);
  const rows = cursor === undefined ? await prisma.$queryRaw`
    SELECT "sequence"::text, "epc", "state", "productName", "exitName", "occurredAt"
    FROM "RetailRfidExitRead" WHERE "storeId" = ${storeId} AND (${history} OR "state" = 'UNPAID_TAG')
    ORDER BY "sequence" DESC LIMIT 50
  ` : await prisma.$queryRaw`
    SELECT "sequence"::text, "epc", "state", "productName", "exitName", "occurredAt"
    FROM "RetailRfidExitRead" WHERE "storeId" = ${storeId} AND (${history} OR "state" = 'UNPAID_TAG') AND "sequence" > ${BigInt(cursor)}
    ORDER BY "sequence" LIMIT 50
  `;
  res.json({reads: rows});
}));

rfidDeviceRouter.post("/reads", endpoint(async (req, res) => {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || !process.env.JWT_SECRET) fail(401, "Απαιτείται διαπιστευτήριο συσκευής.");
  let payload;
  try { payload = jwt.verify(token, `${process.env.JWT_SECRET}:STORE_DEVICE`, {algorithms: ["HS256"]}); }
  catch { fail(401, "Μη έγκυρο διαπιστευτήριο συσκευής."); }
  if (payload?.tokenType !== "STORE_DEVICE") fail(401, "Μη έγκυρο διαπιστευτήριο συσκευής.");
  await ensureCloudTables();
  const [device] = await prisma.$queryRaw`
    SELECT "id", "companyId", "storeId", "name", "tokenVersion" FROM "CloudDevice"
    WHERE "id" = ${payload.deviceId} AND "platform" = ${devicePlatform} AND "status" = 'ACTIVE'
  `;
  if (!device || device.tokenVersion !== payload.tokenVersion || device.companyId !== payload.companyId || device.storeId !== payload.storeId) {
    fail(401, "Η συσκευή RFID δεν είναι ενεργή.");
  }
  assertCustomerDemoOutboundAllowed(device);
  const moduleState = await companyModuleState(device.companyId);
  if (!moduleState?.licenseAllowed || !moduleState.activeModules.includes("STORE_MODE") || !await pilotStore(device.storeId, device.companyId)) {
    fail(403, "Το RFID δεν είναι ενεργό για αυτό το κατάστημα.");
  }
  await ensureRfidExitSchema();
  const body = z.object({eventId: z.string().uuid(), epc: z.string().max(80), occurredAt: z.string().datetime({offset: true})}).parse(req.body);
  const occurredAt = new Date(body.occurredAt);
  const epc = canonicalEpc(body.epc);
  if (occurredAt.getTime() > Date.now() + 60_000) fail(400, "Μη έγκυρη ώρα ανάγνωσης RFID.");
  const outcome = await prisma.$transaction(async tx => {
    const [existing] = await tx.$queryRaw`
      SELECT "epc", "state" FROM "RetailRfidExitRead" WHERE "storeId" = ${device.storeId}
      AND "deviceId" = ${device.id} AND "eventId" = ${body.eventId}
    `;
    if (existing) {
      if (existing.epc !== epc) fail(409, "Το αναγνωριστικό ανάγνωσης RFID χρησιμοποιήθηκε ήδη.");
      return existing.state;
    }
    const [tag] = await tx.$queryRaw`
      SELECT t."saleId", t."linkedAt", t."productId", p."name" FROM "RetailRfidTag" t JOIN "Product" p ON p."id" = t."productId"
      WHERE t."storeId" = ${device.storeId} AND t."epc" = ${epc}
    `;
    const salePaid = tag?.saleId && tag.linkedAt <= occurredAt && isRfidSalePaid(await findSale(tx, device.storeId, tag.saleId));
    const state = rfidReadOutcome(tag && {...tag, salePaid});
    const [saved] = await tx.$queryRaw`
      INSERT INTO "RetailRfidExitRead" ("storeId", "deviceId", "eventId", "epc", "state", "productId", "productName", "exitName", "occurredAt")
      VALUES (${device.storeId}, ${device.id}, ${body.eventId}, ${epc}, ${state}, ${tag?.productId ?? null}, ${tag?.name ?? null}, ${device.name}, ${occurredAt})
      ON CONFLICT ("storeId", "deviceId", "eventId") DO UPDATE SET "deviceId" = EXCLUDED."deviceId"
      RETURNING "epc", "state"
    `;
    if (saved.epc !== epc) fail(409, "Το αναγνωριστικό ανάγνωσης RFID χρησιμοποιήθηκε ήδη.");
    return saved.state;
  });
  res.json({state: outcome});
}));

export {rfidRouter, rfidDeviceRouter};
