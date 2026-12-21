import {markShelfLabelsPrinted} from "./shelf-label-tracker.js";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {calculateUnitPrice} from "../price-compliance-rules.js";
import {readPriceCheckerCatalogChanges} from "./price-checker-catalog-watch.js";
import {ensurePriceCheckerBackground} from "./price-checker-background-schema.js";

const barcode = z.string().regex(/^\d{6,18}$/);
const observed = z.object({barcode, cents: z.number().int().min(0).max(99999999)}).strict();
const limit = 30;
const labelMeasurement = z.union([
  z.object({exempt: z.literal(true)}).strict(),
  z.object({quantity: z.number().positive().max(999999),
    unit: z.enum(["g", "kg", "ml", "L", "piece", "wash"])}).strict()
]);
const batchRequest = z.object({items: z.array(z.object({
  barcode, measurement: labelMeasurement, expectedCents: z.number().int().min(0).max(99999999)
}).strict()).min(1).max(limit).refine(items => new Set(items.map(item => item.barcode)).size === items.length)}).strict();
const placement = z.object({barcode, printId: z.string().uuid()}).strict();
function isPrintableBarcode(value) {
  return /^\d{13}$/.test(value) && [...value].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10 === 0;
}

const shelfTables = new WeakMap();
export function ensurePriceCheckerShelf(db) {
  if (!shelfTables.has(db)) {
    const ready = (async () => {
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
    })().catch(error => { shelfTables.delete(db); throw error; });
    shelfTables.set(db, ready);
  }
  return shelfTables.get(db);
}


export function registerPriceCheckerShelf(router, db, readQuote, readLabelSettings) {
  const path = "/stores/:storeId/shelf-checks";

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

  router.get(path + "/catalog-changes", async (req, res, next) => {
    try {
      await ensurePriceCheckerShelf(db);
      const {id: storeId, companyId} = req.priceCheckerStore;
      return res.json(await readPriceCheckerCatalogChanges(db, {companyId, storeId}));
    } catch (error) { next(error); }
  });

  router.get(path, async (req, res, next) => {
    try {
      await ensurePriceCheckerShelf(db);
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
      await ensurePriceCheckerShelf(db);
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

  async function prepareLabels({companyId, id: storeId}, items) {
    const scope = {companyId, storeId};
    const prepared = [];
    for (const {barcode: code, measurement, expectedCents} of items) {
      if (!isPrintableBarcode(code)) return {status: 400, error: `Το barcode ${code} δεν είναι έγκυρο EAN-13.`};
      const quote = await readQuote(scope, code);
      if (!quote) return {status: 404, error: `Δεν βρέθηκε ενεργή τιμή για το barcode ${code}.`};
      const cents = Math.round(quote.price * 100);
      if (expectedCents !== undefined && expectedCents !== cents) {
        return {status: 409, error: `Η ενεργή τιμή άλλαξε για το barcode ${code}. Ανανέωσε τη λίστα.`};
      }
      const unit = measurement.exempt ? null : calculateUnitPrice(cents, measurement.quantity, measurement.unit);
      if (!measurement.exempt && !unit) return {status: 400, error: `Δεν υπολογίζεται η τιμή μονάδας για το barcode ${code}.`};
      const unitPrice = unit ? {price: unit.cents / 100, unit: {piece: "τεμ.", wash: "δόση"}[unit.unit] ?? unit.unit} : null;
      prepared.push({code, quote, cents, label: {barcode: code, productName: quote.name, price: quote.price, unitPrice, uniformPriceText: true}});
    }
    await ensurePriceCheckerShelf(db);
    const settings = await readLabelSettings(companyId, storeId);
    const rows = new Map();
    const ordered = [...prepared].sort((a, b) => a.code.localeCompare(b.code));
    try {
      await db.$transaction(async tx => {
        for (const {code, quote, cents} of ordered) {
          const printId = randomUUID();
          const [row] = await tx.$queryRaw`UPDATE "PriceCheckerShelfCheck" SET "printId" = ${printId}::uuid,
              "printCents" = ${cents}, "printName" = ${quote.name}
            WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${code}
              AND "observedCents" <> ${cents}
            RETURNING "barcode", "observedCents", "observedAt", "printId", "printCents", "printName", "placedAt"`;
          if (!row) throw Object.assign(new Error(`Το καρτελάκι ${code} δεν είναι πλέον σε εκκρεμότητα. Ανανέωσε τη λίστα.`), {code: "SHELF_PRINT_CONFLICT"});
          rows.set(code, withQuote(row, quote));
        }
      });
    } catch (error) {
      if (error.code !== "SHELF_PRINT_CONFLICT") throw error;
      return {status: 409, error: error.message};
    }
    return {settings, labels: prepared.map(item => item.label), checks: prepared.map(item => rows.get(item.code))};
  }

  router.post(path + "/print-batch", async (req, res, next) => {
    try {
      const input = batchRequest.safeParse(req.body);
      if (!input.success) return res.status(400).json({error: "Έλεγξε τις επιλεγμένες ετικέτες και τα στοιχεία τιμής μονάδας."});
      const result = await prepareLabels(req.priceCheckerStore, input.data.items);
      if (result.error) return res.status(result.status).json({error: result.error});
      return res.json(result);
    } catch (error) { next(error); }
  });

  router.post(path + "/:barcode/print", async (req, res, next) => {
    try {
      const input = labelMeasurement.safeParse(req.body);
      if (!input.success) return res.status(400).json({error: "Συμπλήρωσε τιμή μονάδας ή επιβεβαίωσε την εξαίρεση."});
      const result = await prepareLabels(req.priceCheckerStore, [{barcode: req.params.barcode, measurement: input.data}]);
      if (result.error) return res.status(result.status).json({error: result.error});
      return res.json({check: result.checks[0], settings: result.settings, label: result.labels[0]});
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
      await ensurePriceCheckerShelf(db);
      const [row] = await db.$queryRaw`UPDATE "PriceCheckerShelfCheck" SET "observedCents" = ${cents},
        "observedAt" = NOW(), "placedAt" = NOW(), "observedBy" = ${req.user?.id ?? null}, "printId" = NULL, "printCents" = NULL, "printName" = NULL
        WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${code}
          AND "printId" = ${input.data.printId}::uuid AND "printCents" = ${cents} AND "printName" = ${quote.name}
        RETURNING "barcode", "observedCents", "observedAt", "placedAt"`;
      if (!row) return res.status(409).json({error: "Η ενεργή τιμή ή η έκδοση ετικέτας άλλαξε. Έλεγξε τη λίστα και εκτύπωσε ξανά."});
      // 21/12/2026: η τοποθετημένη ετικέτα μετρά και ως τυπωμένη στην παρακολούθηση ετικετών ραφιού.
      try {await markShelfLabelsPrinted(db, {companyId, storeId}, req.user || {}, {items: [{barcode: code, cents}], source: "PRICE_CHECKER"});}
      catch (error) {console.warn("shelf label tracker (placed)", error?.message);}
      return res.json(withQuote(row, quote));
    } catch (error) { next(error); }
  });

  router.delete(path + "/:barcode", async (req, res, next) => {
    try {
      const parsed = barcode.safeParse(req.params.barcode);
      if (!parsed.success) return res.sendStatus(400);
      await ensurePriceCheckerShelf(db);
      const {id: storeId, companyId} = req.priceCheckerStore;
      await db.$executeRaw`DELETE FROM "PriceCheckerShelfCheck" WHERE "companyId" = ${companyId}
        AND "storeId" = ${storeId} AND "barcode" = ${parsed.data}`;
      return res.sendStatus(204);
    } catch (error) { next(error); }
  });
}
