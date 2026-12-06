import {randomUUID} from "node:crypto";
import {z} from "zod";
import {calculateUnitPrice} from "../price-compliance-rules.js";
import {ensurePriceCheckerBackground} from "./price-checker-background.js";

const barcode = z.string().regex(/^\d{6,18}$/);
const observed = z.object({barcode, cents: z.number().int().min(0).max(99999999)}).strict();
const limit = 30;
const labelMeasurement = z.union([
  z.object({exempt: z.literal(true)}).strict(),
  z.object({quantity: z.number().positive().max(999999),
    unit: z.enum(["g", "kg", "ml", "L", "piece", "wash"])}).strict()
]);
const placement = z.object({barcode, printId: z.string().uuid()}).strict();
function isPrintableBarcode(value) {
  return /^\d{13}$/.test(value) && [...value].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10 === 0;
}

export function registerPriceCheckerShelf(router, db, readQuote, readLabelSettings) {
  const path = "/stores/:storeId/shelf-checks";
  let ready;
  function ensureTable() {
    ready ||= (async () => {
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerShelfCheck" (
      "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
      "observedCents" INTEGER NOT NULL, "observedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "observedBy" TEXT,
      PRIMARY KEY ("companyId", "storeId", "barcode")
      )`;
      await db.$executeRaw`ALTER TABLE "PriceCheckerShelfCheck"
        ADD COLUMN IF NOT EXISTS "printId" UUID,
        ADD COLUMN IF NOT EXISTS "printCents" INTEGER,
        ADD COLUMN IF NOT EXISTS "printName" TEXT,
        ADD COLUMN IF NOT EXISTS "placedAt" TIMESTAMPTZ`;
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  }

  function withQuote(row, quote) {
    const activeCents = quote ? Math.round(quote.price * 100) : null;
    return {
      barcode: row.barcode, name: quote?.name ?? null, observedCents: row.observedCents,
      observedAt: row.observedAt, activeCents, placedAt: row.placedAt ?? null,
      printId: row.printCents === activeCents && row.printName === quote?.name ? row.printId ?? null : null,
      backgroundCheckedAt: row.backgroundCheckedAt ?? null, backgroundStatus: row.backgroundStatus ?? null,
      status: activeCents === null ? "REVIEW" : activeCents === row.observedCents ? "MATCH" : "PRINT_REQUIRED"
    };
  }

  router.get(path, async (req, res, next) => {
    try {
      await ensureTable();
      const {id: storeId, companyId} = req.priceCheckerStore;
      await ensurePriceCheckerBackground(db);
      const rows = await db.$queryRaw`SELECT s."barcode", s."observedCents", s."observedAt", s."printId", s."printCents", s."printName", s."placedAt", p."checkedAt" AS "backgroundCheckedAt",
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
            "observedCents" = EXCLUDED."observedCents", "observedAt" = NOW(), "observedBy" = EXCLUDED."observedBy",
            "printId" = NULL, "printCents" = NULL, "printName" = NULL, "placedAt" = NULL
          RETURNING "barcode", "observedCents", "observedAt"`;
        return result;
      });
      if (!row) return res.status(409).json({error: "Παρακολουθούνται έως 30 καρτελάκια. Αφαίρεσε ένα που δεν χρειάζεσαι."});
      return res.json(withQuote(row, quote));
    } catch (error) { next(error); }
  });

  router.post(path + "/:barcode/print", async (req, res, next) => {
    try {
      const code = req.params.barcode;
      const input = labelMeasurement.safeParse(req.body);
      if (!input.success || !isPrintableBarcode(code)) {
        return res.status(400).json({error: "Η ετικέτα απαιτεί έγκυρο EAN-13 και στοιχεία τιμής μονάδας ή επιβεβαιωμένη εξαίρεση."});
      }
      const {id: storeId, companyId} = req.priceCheckerStore;
      const quote = await readQuote({companyId, storeId}, code);
      if (!quote) return res.status(404).json({error: "Δεν βρέθηκε ενεργή τιμή για εκτύπωση."});
      const cents = Math.round(quote.price * 100);
      const measurement = input.data;
      const unit = measurement.exempt ? null : calculateUnitPrice(cents, measurement.quantity, measurement.unit);
      if (!measurement.exempt && !unit) return res.status(400).json({error: "Η τιμή μονάδας δεν υπολογίζεται με αυτά τα στοιχεία."});
      await ensureTable();
      const settings = await readLabelSettings(companyId, storeId);
      const printId = randomUUID();
      const [row] = await db.$queryRaw`UPDATE "PriceCheckerShelfCheck" SET "printId" = ${printId}::uuid, "printCents" = ${cents}, "printName" = ${quote.name}
        WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${code}
          AND "observedCents" <> ${cents}
        RETURNING "barcode", "observedCents", "observedAt", "printId", "printCents", "printName", "placedAt"`;
      if (!row) return res.status(409).json({error: "Το καρτελάκι δεν είναι πλέον σε εκκρεμότητα. Ανανέωσε τη λίστα."});
      const unitPrice = unit ? {price: unit.cents / 100, unit: {piece: "τεμ.", wash: "δόση"}[unit.unit] ?? unit.unit} : null;
      res.json({check: withQuote(row, quote), settings, label: {barcode: code, productName: quote.name, price: quote.price, unitPrice, uniformPriceText: true}});
    } catch (error) { next(error); }
  });

  router.post(path + "/:barcode/placed", async (req, res, next) => {
    try {
      const input = placement.safeParse(req.body);
      const code = req.params.barcode;
      if (!input.success || input.data.barcode !== code) return res.status(400).json({error: "Το barcode πρέπει να είναι ίδιο με της ετικέτας."});
      const {id: storeId, companyId} = req.priceCheckerStore;
      const quote = await readQuote({companyId, storeId}, code);
      if (!quote) return res.status(404).json({error: "Δεν βρέθηκε ενεργή τιμή για επιβεβαίωση."});
      const cents = Math.round(quote.price * 100);
      await ensureTable();
      const [row] = await db.$queryRaw`UPDATE "PriceCheckerShelfCheck" SET "observedCents" = ${cents},
        "observedAt" = NOW(), "placedAt" = NOW(), "observedBy" = ${req.user?.id ?? null}, "printId" = NULL, "printCents" = NULL, "printName" = NULL
        WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${code}
          AND "printId" = ${input.data.printId}::uuid AND "printCents" = ${cents} AND "printName" = ${quote.name}
        RETURNING "barcode", "observedCents", "observedAt", "placedAt"`;
      if (!row) return res.status(409).json({error: "Η ενεργή τιμή ή η έκδοση ετικέτας άλλαξε. Έλεγξε τη λίστα και εκτύπωσε ξανά."});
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
