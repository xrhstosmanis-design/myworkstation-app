import {createHash, randomBytes, randomUUID} from "node:crypto";
import {z} from "zod";

const barcode = z.string().regex(/^\d{6,18}$/);
const unique = codes => new Set(codes).size === codes.length;
const product = z.object({
  barcode,
  measure: z.enum(["", "g", "kg", "ml", "L", "δόσεις", "τεμ.", "exempt"]),
  amount: z.string().regex(/^(?:\d{1,6}(?:[.,]\d{1,3})?)?$/)
}).strict();
const catalog = z.object({
  title: z.string().trim().min(1).max(70),
  items: z.array(product).min(1).max(12).refine(items => unique(items.map(item => item.barcode))),
  revision: z.number().int().positive().max(2147483646).optional()
}).strict();
const id = z.string().uuid();
const transfer = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  codes: z.array(barcode).min(1).max(12).refine(unique)
}).strict();
const digest = value => createHash("sha256").update(value).digest("hex");

export function registerPriceCheckerFridges(router, db) {
  let ready;
  function ensureTables() {
    ready ||= (async () => {
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerFridge" (
        "id" UUID PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
        "title" TEXT NOT NULL, "items" JSONB NOT NULL, "revision" INTEGER NOT NULL DEFAULT 1,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
      await db.$executeRaw`CREATE INDEX IF NOT EXISTS "PriceCheckerFridge_scope_idx"
        ON "PriceCheckerFridge" ("companyId", "storeId", "updatedAt")`;
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerFridgeTransfer" (
        "id" UUID PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
        "tokenHash" TEXT NOT NULL UNIQUE, "expiresAt" TIMESTAMPTZ NOT NULL, "codes" JSONB
      )`;
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  }

  const base = "/stores/:storeId/fridges";
  router.get(base, async (req, res, next) => {
    try {
      await ensureTables();
      const {id: storeId, companyId} = req.priceCheckerStore;
      const fridges = await db.$queryRaw`SELECT "id", "title", "items", "revision"
        FROM "PriceCheckerFridge" WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}
        ORDER BY "updatedAt" DESC, "id" LIMIT 25`;
      res.json({fridges});
    } catch (error) { next(error); }
  });

  async function save(req, res, next) {
    try {
      const input = catalog.safeParse(req.body);
      const current = req.params.fridgeId ? id.safeParse(req.params.fridgeId) : null;
      if (!input.success || (current && !current.success) || Boolean(current) !== (input.data.revision !== undefined)) {
        return res.status(400).json({error: "Έλεγξε το όνομα και τα προϊόντα του ψυγείου."});
      }
      await ensureTables();
      const {id: storeId, companyId} = req.priceCheckerStore;
      const {title, items, revision} = input.data;
      const serialized = JSON.stringify(items);
      if (current) {
        const [updated] = await db.$queryRaw`UPDATE "PriceCheckerFridge" SET "title" = ${title},
          "items" = ${serialized}::jsonb, "revision" = "revision" + 1, "updatedAt" = NOW()
          WHERE "id" = ${current.data}::uuid AND "companyId" = ${companyId} AND "storeId" = ${storeId}
            AND "revision" = ${revision} RETURNING "id", "title", "items", "revision"`;
        if (!updated) return res.status(409).json({error: "Ο κατάλογος άλλαξε ή δεν είναι διαθέσιμος. Φόρτωσέ τον ξανά."});
        return res.json(updated);
      }
      const saved = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"price-checker-fridge:" + storeId}))`;
        const [{count}] = await tx.$queryRaw`SELECT COUNT(*)::integer AS count FROM "PriceCheckerFridge"
          WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}`;
        if (count >= 25) return null;
        const [row] = await tx.$queryRaw`INSERT INTO "PriceCheckerFridge" ("id", "companyId", "storeId", "title", "items")
          VALUES (${randomUUID()}::uuid, ${companyId}, ${storeId}, ${title}, ${serialized}::jsonb)
          RETURNING "id", "title", "items", "revision"`;
        return row;
      });
      if (!saved) return res.status(409).json({error: "Έως 25 τιμοκατάλογοι ανά κατάστημα."});
      return res.status(201).json(saved);
    } catch (error) { next(error); }
  }
  router.post(base, save);
  router.put(base + "/:fridgeId", save);

  router.post(base + "/transfer", async (req, res, next) => {
    try {
      await ensureTables();
      const {id: storeId, companyId} = req.priceCheckerStore;
      const transferId = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const hash = digest(token);
      const created = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"price-checker-transfer:" + storeId}))`;
        await tx.$executeRaw`DELETE FROM "PriceCheckerFridgeTransfer" WHERE "companyId" = ${companyId}
          AND "storeId" = ${storeId} AND "expiresAt" <= NOW()`;
        const [{count}] = await tx.$queryRaw`SELECT COUNT(*)::integer AS count FROM "PriceCheckerFridgeTransfer"
          WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}`;
        if (count >= 12) return false;
        await tx.$executeRaw`INSERT INTO "PriceCheckerFridgeTransfer" ("id", "companyId", "storeId", "tokenHash", "expiresAt")
          VALUES (${transferId}::uuid, ${companyId}, ${storeId}, ${hash}, NOW() + INTERVAL '10 minutes')`;
        return true;
      });
      if (!created) return res.status(429).json({error: "Υπάρχουν ήδη ενεργά QR για το κατάστημα. Δοκίμασε αργότερα."});
      res.status(201).json({transferId, token});
    } catch (error) { next(error); }
  });

  router.get(base + "/transfer/:transferId", async (req, res, next) => {
    try {
      const parsed = id.safeParse(req.params.transferId);
      if (!parsed.success) return res.sendStatus(400);
      await ensureTables();
      const {id: storeId, companyId} = req.priceCheckerStore;
      const [row] = await db.$queryRaw`SELECT "codes" FROM "PriceCheckerFridgeTransfer"
        WHERE "id" = ${parsed.data}::uuid AND "companyId" = ${companyId} AND "storeId" = ${storeId} AND "expiresAt" > NOW()`;
      if (!row) return res.status(404).json({error: "Το QR έληξε ή δεν είναι διαθέσιμο."});
      return res.json(row);
    } catch (error) { next(error); }
  });

  router.post("/fridge-transfer", async (req, res, next) => {
    try {
      const parsed = transfer.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({error: "Έλεγξε τα barcode και τον σύνδεσμο QR."});
      await ensureTables();
      const {token, codes} = parsed.data;
      const hash = digest(token);
      const serialized = JSON.stringify(codes);
      const [row] = await db.$queryRaw`UPDATE "PriceCheckerFridgeTransfer" SET "codes" = ${serialized}::jsonb
        WHERE "tokenHash" = ${hash} AND "expiresAt" > NOW() AND "codes" IS NULL RETURNING "id"`;
      if (row) return res.sendStatus(204);
      const [prior] = await db.$queryRaw`SELECT "id" FROM "PriceCheckerFridgeTransfer"
        WHERE "tokenHash" = ${hash} AND "expiresAt" > NOW() AND "codes" = ${serialized}::jsonb`;
      return res.sendStatus(prior ? 204 : 410);
    } catch (error) { next(error); }
  });
}
