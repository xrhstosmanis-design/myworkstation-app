import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { companyModuleState, effectiveModuleEnabled } from "../middleware/module-access.js";
import { liveStaff, requireStaffGrant } from "../services/backoffice-staff-access.js";
import { assertLifecycleMutation, readLifecycleGeneration } from "../services/store-lifecycle-generation.js";
import { centralPromotionCapability, centralPromotionError, publishCentralPromotion } from "../services/central-store-promotions.js";
import { planCentralPromotionWorkbook, readCentralPromotionWorkbook } from "../services/central-promotion-workbook.js";
import { createScopedPromotionBatch, prepareScopedPromotions } from "./price-catalog-promotion-guard.js";

const router = Router();
const id = z.string().min(1).max(200);
const targetFields = {
  storeIds: z.array(id).max(200),
  allStores: z.boolean(),
  generations: z.record(z.string().regex(/^(0|[1-9][0-9]{0,18})$/)),
  validFrom: z.string().datetime({ offset: true }),
  validUntil: z.string().datetime({ offset: true }),
};
const validDates = offer => new Date(offer.validUntil) > new Date(offer.validFrom);
const request = z.object({
  ...targetFields,
  sourceStoreId: id,
  productIds: z.array(id).min(1).max(200),
  offerMode: z.enum(["DISCOUNT_PERCENT", "DISCOUNT_AMOUNT"]),
  discountPercent: z.number().min(0.01).max(100).optional(),
  discountAmount: z.number().min(0.01).max(999999).optional(),
}).strict().refine(offer => offer.offerMode === "DISCOUNT_PERCENT" ? offer.discountPercent != null : offer.discountAmount != null)
  .refine(validDates);

router.use((req, res, next) => {
  const user = req.user;
  res.setHeader("Cache-Control", "private, no-store");
  if (user?.tokenType !== "BACKOFFICE_USER" || !user.sessionId || user.supportContext || user.isSuperAdmin ||
      (user.role !== "OWNER" && user.staffAccess !== true)) {
    return next(centralPromotionError("Η δημοσίευση απαιτεί δικαιώματα ιδιοκτήτη ή υπευθύνου.", 403));
  }
  next();
});

async function permittedStores(db, user) {
  if (user.staffAccess) {
    const account = await liveStaff(db, user);
    if (account.mustChangePassword) throw centralPromotionError("Απαιτείται αλλαγή κωδικού.", 403);
    const license = await companyModuleState(user.companyId, { db });
    if (!license?.licenseAllowed) return [];
    const stores = await db.$queryRaw`
      SELECT s."id",s."name",s."companyId",c."name" AS "companyName",
        m."id" IS NOT NULL AS "overrideConfigured",m."active" AS "overrideActive",m."startsAt",m."endsAt"
      FROM "BackofficeStaffGrant" g
      JOIN "Store" s ON s."id"=g."storeId" AND s."companyId"=g."companyId"
      JOIN "Company" c ON c."id"=s."companyId"
      LEFT JOIN "StorePaidModule" m ON m."storeId"=s."id" AND m."moduleKey"='INVENTORY'
      WHERE g."userId"=${user.id} AND g."companyId"=${user.companyId}
        AND g."active" AND s."active" AND c."active"
        AND g."capabilities" ? ${centralPromotionCapability}
      ORDER BY s."name",s."id" FOR SHARE OF g,s,c`;
    return stores.filter(store => effectiveModuleEnabled(license.activeModules.includes("INVENTORY"), {
      configured: store.overrideConfigured, active: store.overrideActive, startsAt: store.startsAt, endsAt: store.endsAt,
    }));
  }
  const owners = await db.$queryRaw`SELECT "companyId" FROM "User" WHERE "id"=${user.id} AND "role"::text='OWNER' FOR SHARE`;
  if (!owners[0]) throw centralPromotionError("Η πρόσβαση ιδιοκτήτη δεν είναι ενεργή.", 403);
  const grants = await db.$queryRaw`SELECT "companyId" FROM "OwnerCompanyAccess" WHERE "ownerId"=${user.id} FOR SHARE`;
  const companies = [owners[0].companyId, ...grants.map(grant => grant.companyId)];
  const stores = await db.$queryRaw`
    SELECT s."id",s."name",s."companyId",c."name" AS "companyName"
    FROM "Store" s JOIN "Company" c ON c."id"=s."companyId"
    WHERE s."companyId"=ANY(${companies}::text[]) AND s."active" AND c."active"
    ORDER BY s."name",s."id" FOR SHARE OF s,c`;
  const licensed = new Set();
  for (const companyId of new Set(stores.map(store => store.companyId))) {
    const license = await companyModuleState(companyId, { db });
    if (license?.licenseAllowed && license.activeModules.includes("INVENTORY")) licensed.add(companyId);
  }
  return stores.filter(store => licensed.has(store.companyId));
}

async function listStores(db, user) {
  const available = [];
  for (const { id, name, companyId, companyName } of await permittedStores(db, user)) {
    const status = await readLifecycleGeneration(db, { companyId, storeId: id });
    if (!status.maintenance && !status.retired) {
      available.push({ id, name, companyId, companyName, generation: status.generation });
    }
  }
  return available;
}

async function requireStore(db, user, store, generation) {
  if (generation == null) throw centralPromotionError("Ανανέωσε τα διαθέσιμα καταστήματα πριν από τη δημοσίευση.", 409);
  if (user.staffAccess) {
    await requireStaffGrant(db, user, store.id, centralPromotionCapability, {
      additionalModules: ["INVENTORY"], lifecycleGeneration: generation,
    });
  } else {
    await assertLifecycleMutation(db, { companyId: store.companyId, storeId: store.id }, generation);
  }
}

async function findProducts(db, source, store, productIds) {
  return db.$queryRaw`
    SELECT origin."id" AS "sourceId", target."id", target."name",
      COALESCE(retail."salePrice", target."salePrice") AS "retail"
    FROM "Product" origin
    JOIN "StoreProduct" source_stock ON source_stock."productId"=origin."id"
      AND source_stock."storeId"=${source.id} AND source_stock."active"
    JOIN "Product" target ON target."companyId"=${store.companyId} AND target."active"
      AND (CASE WHEN origin."companyId"=target."companyId" THEN origin."id"=target."id"
        ELSE (origin."masterProductId" IS NOT NULL AND origin."masterProductId"=target."masterProductId")
          OR (origin."masterProductId" IS NULL OR target."masterProductId" IS NULL) AND EXISTS (
            SELECT 1 FROM "ProductBarcode" ob JOIN "ProductBarcode" tb ON tb."barcode"=ob."barcode"
            WHERE ob."productId"=origin."id" AND tb."productId"=target."id"
          ) END)
    JOIN "StoreProduct" retail ON retail."productId"=target."id"
      AND retail."storeId"=${store.id} AND retail."active"
    WHERE origin."companyId"=${source.companyId} AND origin."active" AND origin."id"=ANY(${productIds}::text[])
    FOR SHARE OF origin,source_stock,target,retail`;
}

router.get("/stores", async (req, res, next) => {
  try {
    res.json({ stores: await listStores(prisma, req.user) });
  } catch (error) { next(error); }
});

router.get("/products", async (req, res, next) => {
  try {
    const query = z.object({ sourceStoreId: id, q: z.string().trim().min(2).max(120) }).parse(req.query);
    const store = (await listStores(prisma, req.user)).find(row => row.id === query.sourceStoreId);
    if (!store) throw centralPromotionError("Το κατάστημα επιλογής προϊόντων δεν είναι εξουσιοδοτημένο.", 403);
    const search = `%${query.q}%`;
    const products = await prisma.$queryRaw`
      SELECT p."id",p."name",p."sku"
      FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${store.id}
      WHERE p."companyId"=${store.companyId} AND p."active" AND sp."active"
        AND (p."name" ILIKE ${search} OR p."sku" ILIKE ${search}
          OR EXISTS(SELECT 1 FROM "ProductBarcode" b WHERE b."productId"=p."id" AND b."barcode"=${query.q}))
      ORDER BY p."name",p."id" LIMIT 100`;
    res.json({ products });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: "Γράψε τουλάχιστον δύο χαρακτήρες για αναζήτηση." });
    next(error);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const offer = request.parse(req.body);
    // Verify the live principal before invoking the shared promotion schema initializer.
    const available = await listStores(prisma, req.user);
    if (!available.length) throw centralPromotionError("Δεν υπάρχει κατάστημα με δικαίωμα δημοσίευσης.", 403);
    await prepareScopedPromotions();
    const result = await publishCentralPromotion({
      db: prisma, user: req.user, offer, listStores, requireStore, findProducts,
      writeBatch: createScopedPromotionBatch,
    });
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: "Έλεγξε την έκπτωση, τις ημερομηνίες και τα καταστήματα." });
    if (error.code === "PROMOTION_STORE_OVERLAP") {
      return res.status(409).json({ error: "Υπάρχει ενεργή προσφορά που επικαλύπτεται σε τουλάχιστον ένα επιλεγμένο κατάστημα." });
    }
    next(error);
  }
});

const workbookFields = {
  ...targetFields,
  keepOverlaps: z.boolean().optional(),
  base64: z.string().min(1).max(1398104),
};

function workbookEndpoint(commit) {
  const shape = commit ? { ...workbookFields, snapshot: z.string().regex(/^[a-f0-9]{64}$/) } : workbookFields;
  const schema = z.object(shape).strict().refine(validDates);
  return async (req, res, next) => {
    try {
      const offer = schema.parse(req.body);
      const rows = readCentralPromotionWorkbook(offer.base64);
      if (commit) {
        const available = await listStores(prisma, req.user);
        if (!available.length) throw centralPromotionError("Δεν υπάρχει κατάστημα με δικαίωμα δημοσίευσης.", 403);
        await prepareScopedPromotions();
      }
      const result = await prisma.$transaction(async tx => {
        const allowed = await listStores(tx, req.user);
        const stores = (offer.allStores ? allowed : allowed.filter(store => offer.storeIds.includes(store.id)))
          .sort((a, b) => a.id.localeCompare(b.id));
        if (!stores.length || (!offer.allStores && stores.length !== new Set(offer.storeIds).size)) {
          throw centralPromotionError("Επίλεξε καταστήματα στα οποία έχεις δικαίωμα δημοσίευσης.", 403);
        }
        if (stores.length * rows.length > 10000) {
          throw centralPromotionError("Η εισαγωγή ξεπερνά τους 10.000 συνδυασμούς γραμμής και καταστήματος.");
        }
        if (commit) {
          for (const store of stores) await requireStore(tx, req.user, store, offer.generations[store.id]);
        }
        const matches = await tx.$queryRaw`
          SELECT sp."storeId", b."barcode", p."id", p."name", COALESCE(sp."salePrice",p."salePrice") AS "retail"
          FROM "StoreProduct" sp
          JOIN "Store" s ON s."id"=sp."storeId"
          JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=s."companyId" AND p."active"
          JOIN "ProductBarcode" b ON b."productId"=p."id"
          WHERE sp."active" AND sp."storeId"=ANY(${stores.map(store => store.id)}::text[])
            AND b."barcode"=ANY(${rows.map(row => row.barcode)}::text[])
          ORDER BY sp."storeId", b."barcode", p."id"
          FOR SHARE OF sp,p,b`;
        const dates = { validFrom: offer.validFrom, validUntil: offer.validUntil };
        // Scope by the authorized stores and products. Keep the final locked overlap check for new rows.
        const from = new Date(dates.validFrom);
        const until = new Date(dates.validUntil);
        const existing = matches.length ? await tx.$queryRaw`
          SELECT ps."storeId", p."productId", p."promotionType", p."offerMode", p."validFrom", p."validUntil",
                 p."discountPercent", p."discountAmount", p."saleQuantity", p."bonusQuantity",
                 (p."validFrom" = ${from} AND p."validUntil" = ${until}) AS "exactPeriod",
                 EXISTS (SELECT 1 FROM "PriceCatalogPromotionGiftProduct" g
                         WHERE g."promotionId" = p.id AND g."companyId" = p."companyId") AS "hasGiftProducts"
          FROM "PriceCatalogPromotion" p
          JOIN "PriceCatalogPromotionStore" ps ON ps."promotionId" = p.id AND ps."companyId" = p."companyId"
          JOIN "Store" s ON s.id = ps."storeId" AND s."companyId" = p."companyId"
          WHERE ps."storeId" = ANY(${stores.map(store => store.id)}::text[])
            AND p."productId" = ANY(${[...new Set(matches.map(match => match.id))]}::text[])
            AND p.active AND p."validFrom" <= ${until} AND (p."validUntil" IS NULL OR p."validUntil" >= ${from})
          FOR SHARE OF p, ps` : [];
        const { preview, companies } = planCentralPromotionWorkbook(rows, stores, matches, dates, existing, offer.keepOverlaps);
        if (!commit) return preview;
        if (preview.snapshot !== offer.snapshot || preview.problems.length || !preview.ready) {
          throw centralPromotionError("Η προεπισκόπηση άλλαξε ή έχει εκκρεμότητες. Έλεγξε ξανά το Excel.", 409);
        }
        const generations = Object.fromEntries(stores.map(store => [store.id, offer.generations[store.id]]));
        await tx.$queryRaw`SELECT set_config('mws.lifecycle_generations',${JSON.stringify(generations)},true)`;
        for (const companyId of [...companies.keys()].sort()) {
          await createScopedPromotionBatch({ ...req.user, companyId }, companies.get(companyId), tx, { allowSameProductBundles: true });
        }
        return { published: preview.ready, storeCount: new Set(preview.items.filter(item => item.status === "READY").map(item => item.storeId)).size };
      }, { timeout: 30000 });
      res.status(commit ? 201 : 200).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Έλεγξε το Excel, τις ημερομηνίες και τα καταστήματα." });
      if (error.code === "PROMOTION_STORE_OVERLAP") {
        return res.status(409).json({ error: "Υπάρχει προσφορά που επικαλύπτεται. Δεν δημοσιεύτηκαν γραμμές του Excel." });
      }
      next(error);
    }
  };
}

router.post("/workbook/preview", workbookEndpoint(false));
router.post("/workbook/publish", workbookEndpoint(true));

export default router;
