import {randomUUID} from "node:crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";

export const EAS_PLATFORM = "EAS_EXIT_GATE_V1";

const router = Router();
const recentWindowMinutes = 15;
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const eventBody = z.object({
  eventId: identifier,
  occurredAt: z.string().datetime({offset: true}),
}).strict();
const resolutionBody = z.object({
  resolution: z.enum(["PAID_TAG_ACTIVE", "CHECKED_NO_FINDING", "NEEDS_REVIEW"]),
}).strict();

let schemaReady;
function ensureSchema() {
  schemaReady ||= (async () => {
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "EasExitAlarm" (
      "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
      "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,
      "deviceId" TEXT NOT NULL, "eventId" TEXT NOT NULL, "gateName" TEXT NOT NULL,
      "occurredAt" TIMESTAMPTZ NOT NULL, "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "shiftId" TEXT, "resolution" TEXT, "resolvedAt" TIMESTAMPTZ, "resolvedBy" TEXT,
      UNIQUE ("deviceId", "eventId")
    )`;
    await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "EasExitAlarm_scope_time_idx"
      ON "EasExitAlarm" ("companyId", "storeId", "occurredAt" DESC, "id" DESC)`;
  })().catch(error => {
    schemaReady = undefined;
    throw error;
  });
  return schemaReady;
}

function route(handler) {
  return async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      await handler(req, res, next);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({error: "Μη έγκυρα στοιχεία συμβάντος."});
      next(error);
    }
  };
}

export const ingestEasAlarm = route(async (req, res) => {
  const {companyId, storeId, id: deviceId, name: gateName, platform} = req.device;
  if (platform !== EAS_PLATFORM) return res.status(403).json({error: "Απαιτείται καταχωρισμένη πύλη EAS."});

  const {eventId, occurredAt: timestamp} = eventBody.parse(req.body);
  const occurredAt = new Date(timestamp);
  if (occurredAt.getTime() > Date.now() + 60_000 || occurredAt.getTime() < Date.now() - 7 * 86_400_000) {
    return res.status(400).json({error: "Η ώρα του συναγερμού είναι εκτός επιτρεπτού διαστήματος."});
  }
  const store = await prisma.store.findFirst({where: {id: storeId, companyId, active: true, company: {active: true}}, select: {id: true}});
  if (!store) return res.status(403).json({error: "Το κατάστημα δεν είναι ενεργό."});

  await ensureSchema();
  const inserted = await prisma.$queryRaw`
    INSERT INTO "EasExitAlarm" ("id", "companyId", "storeId", "deviceId", "eventId", "gateName", "occurredAt", "shiftId")
    VALUES (${randomUUID()}, ${companyId}, ${storeId}, ${deviceId}, ${eventId}, ${gateName}, ${occurredAt},
      (SELECT CASE WHEN COUNT(*) = 1 THEN MIN("id") END FROM "CashShiftSession"
       WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}
         AND "openedAt" <= ${occurredAt} AND ("closedAt" IS NULL OR "closedAt" >= ${occurredAt})))
    ON CONFLICT ("deviceId", "eventId") DO NOTHING RETURNING "id"`;
  if (inserted[0]) return res.status(201).json({id: inserted[0].id, replay: false});

  const [existing] = await prisma.$queryRaw`SELECT "id", "occurredAt" FROM "EasExitAlarm"
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "deviceId" = ${deviceId} AND "eventId" = ${eventId}`;
  if (!existing || existing.occurredAt.getTime() !== occurredAt.getTime()) {
    return res.status(409).json({error: "Ο κωδικός συμβάντος χρησιμοποιήθηκε ήδη με άλλη ώρα."});
  }
  return res.json({id: existing.id, replay: true});
});

router.use("/stores/:storeId", route(async (req, res, next) => {
  const {companyId, storeId: operatorStoreId, operatorId, role} = req.user;
  const {storeId} = req.params;
  if (operatorId ? operatorStoreId !== storeId : !["OWNER", "ADMIN"].includes(role)) {
    return res.status(403).json({error: "Δεν επιτρέπεται η πρόσβαση σε αυτή την πύλη."});
  }
  const store = await prisma.store.findFirst({where: {id: storeId, companyId, active: true}, select: {id: true}});
  if (!store) return res.status(404).json({error: "Δεν βρέθηκε ενεργό κατάστημα."});
  next();
}));


router.get("/stores/:storeId/recent", route(async (req, res) => {
  const {storeId} = req.params;
  const {companyId} = req.user;
  const [tables] = await prisma.$queryRaw`SELECT to_regclass('"CloudDevice"')::text AS devices`;
  if (!tables.devices) return res.json({configured: false, alarms: []});
  const [configured] = await prisma.$queryRaw`SELECT EXISTS (SELECT 1 FROM "CloudDevice"
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "platform" = ${EAS_PLATFORM} AND "status" = 'ACTIVE') AS active`;
  if (!configured.active) return res.json({configured: false, alarms: []});
  await ensureSchema();
  const alarms = await prisma.$queryRaw`SELECT "id", "gateName", "occurredAt", "shiftId"
    FROM "EasExitAlarm" WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "resolution" IS NULL
      AND "occurredAt" >= NOW() - make_interval(mins => ${recentWindowMinutes}::int)
    ORDER BY "occurredAt" DESC, "id" DESC LIMIT 20`;
  return res.json({configured: true, alarms});
}));

router.get("/stores/:storeId/history", route(async (req, res) => {
  if (req.user.operatorId) return res.status(403).json({error: "Απαιτείται ιδιοκτήτης ή διαχειριστής."});
  await ensureSchema();
  const alarms = await prisma.$queryRaw`SELECT a."id", a."gateName", a."occurredAt", a."shiftId", s."shiftLabel", a."resolution", a."resolvedAt"
    FROM "EasExitAlarm" a LEFT JOIN "CashShiftSession" s ON s."id" = a."shiftId" AND s."storeId" = a."storeId" AND s."companyId" = a."companyId"
    WHERE a."companyId" = ${req.user.companyId} AND a."storeId" = ${req.params.storeId}
    ORDER BY a."occurredAt" DESC, a."id" DESC LIMIT 100`;
  return res.json({alarms});
}));

router.post("/stores/:storeId/alarms/:id/resolve", route(async (req, res) => {
  const {resolution} = resolutionBody.parse(req.body);
  const {storeId, id} = req.params;
  const {companyId} = req.user;
  await ensureSchema();
  const [updated] = await prisma.$queryRaw`UPDATE "EasExitAlarm"
    SET "resolution" = ${resolution}, "resolvedAt" = NOW(), "resolvedBy" = ${req.user.id}
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "id" = ${id} AND "resolution" IS NULL RETURNING "id"`;
  if (updated) return res.json({ok: true});
  const [existing] = await prisma.$queryRaw`SELECT "resolution" FROM "EasExitAlarm"
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "id" = ${id}`;
  if (!existing) return res.status(404).json({error: "Δεν βρέθηκε συμβάν."});
  if (existing.resolution !== resolution) return res.status(409).json({error: "Το συμβάν έχει ήδη καταγραφεί."});
  return res.json({ok: true});
}));

export default router;
