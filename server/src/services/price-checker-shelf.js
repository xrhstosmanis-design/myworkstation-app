import {z} from "zod";
import {ensurePriceCheckerBackground} from "./price-checker-background.js";

const barcode = z.string().regex(/^\d{6,18}$/);
const observed = z.object({barcode, cents: z.number().int().min(0).max(99999999)}).strict();
const limit = 30;

export function registerPriceCheckerShelf(router, db, readQuote) {
  const path = "/stores/:storeId/shelf-checks";
  let ready;
  function ensureTable() {
    ready ||= db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerShelfCheck" (
      "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
      "observedCents" INTEGER NOT NULL, "observedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "observedBy" TEXT,
      PRIMARY KEY ("companyId", "storeId", "barcode")
    )`.catch(error => { ready = undefined; throw error; });
    return ready;
  }

  function withQuote(row, quote) {
    const activeCents = quote ? Math.round(quote.price * 100) : null;
    return {
      barcode: row.barcode, name: quote?.name ?? null, observedCents: row.observedCents,
      observedAt: row.observedAt, activeCents,
      backgroundCheckedAt: row.backgroundCheckedAt ?? null, backgroundStatus: row.backgroundStatus ?? null,
      status: activeCents === null ? "REVIEW" : activeCents === row.observedCents ? "MATCH" : "PRINT_REQUIRED"
    };
  }

  router.get(path, async (req, res, next) => {
    try {
      await ensureTable();
      const {id: storeId, companyId} = req.priceCheckerStore;
      await ensurePriceCheckerBackground(db);
      const rows = await db.$queryRaw`SELECT s."barcode", s."observedCents", s."observedAt", p."checkedAt" AS "backgroundCheckedAt",
        CASE WHEN p."checkedAt" IS NULL OR p."checkedAt" < s."observedAt" THEN NULL
          WHEN p."quotedCents" IS NULL THEN 'REVIEW'
          WHEN p."quotedCents" = s."observedCents" THEN 'MATCH'
          ELSE 'PRINT_REQUIRED' END AS "backgroundStatus"
        FROM "PriceCheckerShelfCheck" s LEFT JOIN "PriceCheckerBackgroundPrice" p USING ("companyId", "storeId", "barcode")
        WHERE s."companyId" = ${companyId} AND s."storeId" = ${storeId}
        ORDER BY s."observedAt" DESC, s."barcode" LIMIT ${limit}`;
      const checks = [];
      for (let offset = 0; offset < rows.length; offset += 5) {
        checks.push(...await Promise.all(rows.slice(offset, offset + 5).map(async row =>
          withQuote(row, await readQuote({companyId, storeId}, row.barcode)))));
      }
      res.json({checks});
    } catch (error) { next(error); }
  });

  router.put(path, async (req, res, next) => {
    try {
      const input = observed.safeParse(req.body);
      if (!input.success) return res.status(400).json({error: "Έλεγξε το barcode και την τιμή στο ράφι."});
      const {id: storeId, companyId} = req.priceCheckerStore;
      const {barcode, cents} = input.data;
      const quote = await readQuote({companyId, storeId}, barcode);
      if (!quote) return res.status(404).json({error: "Δεν βρέθηκε μοναδικό προϊόν με ενεργή τιμή."});
      await ensureTable();
      const row = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"price-checker-shelf:" + storeId}))`;
        const [result] = await tx.$queryRaw`INSERT INTO "PriceCheckerShelfCheck"
          ("companyId", "storeId", "barcode", "observedCents", "observedBy")
          SELECT ${companyId}, ${storeId}, ${barcode}, ${cents}, ${req.user?.id ?? null}
          WHERE EXISTS (SELECT 1 FROM "PriceCheckerShelfCheck" WHERE "companyId" = ${companyId}
            AND "storeId" = ${storeId} AND "barcode" = ${barcode})
            OR (SELECT COUNT(*) FROM "PriceCheckerShelfCheck" WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}) < ${limit}
          ON CONFLICT ("companyId", "storeId", "barcode") DO UPDATE SET
            "observedCents" = EXCLUDED."observedCents", "observedAt" = NOW(), "observedBy" = EXCLUDED."observedBy"
          RETURNING "barcode", "observedCents", "observedAt"`;
        return result;
      });
      if (!row) return res.status(409).json({error: "Παρακολουθούνται έως 30 καρτελάκια. Αφαίρεσε ένα που δεν χρειάζεσαι."});
      return res.json(withQuote(row, quote));
    } catch (error) { next(error); }
  });

  router.delete(path + "/:barcode", async (req, res, next) => {
    try {
      const parsed = barcode.safeParse(req.params.barcode);
      if (!parsed.success) return res.sendStatus(400);
      await ensureTable();
      const {id: storeId, companyId} = req.priceCheckerStore;
      await db.$executeRaw`DELETE FROM "PriceCheckerShelfCheck" WHERE "companyId" = ${companyId}
        AND "storeId" = ${storeId} AND "barcode" = ${parsed.data}`;
      return res.sendStatus(204);
    } catch (error) { next(error); }
  });
}
