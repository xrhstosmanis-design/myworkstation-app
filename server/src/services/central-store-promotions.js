import { storeAmountOfferPrice, storePercentageOfferPrice } from "../bundle-promotion-pricing.js";

export function centralPromotionRequest(method, url) {
  const path = String(url || "").split("?")[0];
  return (method === "GET" && ["/api/central-promotions/stores", "/api/central-promotions/products"].includes(path))
    || (method === "POST" && ["/api/central-promotions", "/api/central-promotions/workbook/preview", "/api/central-promotions/workbook/publish"].includes(path));
}

export const centralPromotionCapability = "promotions.publish";

export function centralPromotionError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export async function publishCentralPromotion({
  db, user, offer, listStores, requireStore, findProducts, writeBatch,
}) {
  return db.$transaction(async (tx) => {
    const allowed = await listStores(tx, user);
    const source = allowed.find(store => store.id === offer.sourceStoreId);
    if (!source) throw centralPromotionError("Το κατάστημα επιλογής προϊόντων δεν είναι εξουσιοδοτημένο.", 403);
    const selected = offer.allStores
      ? allowed
      : allowed.filter(store => offer.storeIds.includes(store.id));
    if (!selected.length || (!offer.allStores && selected.length !== new Set(offer.storeIds).size)) {
      throw centralPromotionError("Επίλεξε καταστήματα στα οποία έχεις δικαίωμα δημοσίευσης.", 403);
    }
    if (!selected.some(store => store.id === source.id)) {
      await requireStore(tx, user, source, offer.generations[source.id]);
    }
    const productIds = [...new Set(offer.productIds)];
    if (selected.length * productIds.length > 10000) {
      throw centralPromotionError("Η προσφορά ξεπερνά τους 10.000 συνδυασμούς προϊόντος και καταστήματος.");
    }
    const companies = new Map();
    const prices = [];
    for (const store of selected.sort((a, b) => a.id.localeCompare(b.id))) {
      await requireStore(tx, user, store, offer.generations[store.id]);
      const products = await findProducts(tx, source, store, productIds);
      const mapped = productIds.map(sourceId => {
        const matches = products.filter(product => product.sourceId === sourceId);
        if (matches.length !== 1) {
          throw centralPromotionError(`Δεν υπάρχει μοναδική αντιστοίχιση για ένα ή περισσότερα προϊόντα στο κατάστημα «${store.name}».`);
        }
        const product = matches[0];
        const retail = Number(product.retail);
        if (product.retail == null || !Number.isFinite(retail) || retail <= 0) {
          throw centralPromotionError(`Λείπει έγκυρη λιανική για «${product.name}» στο κατάστημα «${store.name}».`);
        }
        const price = offer.offerMode === "DISCOUNT_PERCENT"
          ? storePercentageOfferPrice(retail, offer.discountPercent)
          : storeAmountOfferPrice(retail, offer.discountAmount);
        if (price >= retail) {
          throw centralPromotionError(`Η στρογγυλοποιημένη τιμή για «${product.name}» στο κατάστημα «${store.name}» πρέπει να είναι μικρότερη από τη λιανική.`);
        }
        prices.push({ storeId: store.id, productId: product.id, retail, price });
        return product.id;
      });
      if (new Set(mapped).size !== mapped.length) {
        throw centralPromotionError(`Πολλά επιλεγμένα προϊόντα αντιστοιχούν στο ίδιο είδος στο κατάστημα «${store.name}».`);
      }
      const batches = companies.get(store.companyId) || new Map();
      const key = JSON.stringify([...mapped].sort());
      const batch = batches.get(key) || { ...offer, promotionType: "LEAFLET", productIds: mapped, storeIds: [] };
      batch.storeIds.push(store.id);
      batches.set(key, batch);
      companies.set(store.companyId, batches);
    }
    // Each store check binds its own generation. Restore the complete set
    // before inserting rows protected by the lifecycle trigger.
    const generations = Object.fromEntries(selected.map(store => [store.id, offer.generations[store.id]]));
    await tx.$queryRaw`SELECT set_config('mws.lifecycle_generations',${JSON.stringify(generations)},true)`;
    for (const companyId of [...companies.keys()].sort()) {
      await writeBatch({ ...user, companyId }, [...companies.get(companyId).values()], tx);
    }
    return { storeIds: selected.map(store => store.id), prices, productCount: productIds.length };
  }, { timeout: 30000 });
}
