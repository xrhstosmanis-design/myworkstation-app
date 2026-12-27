// 27/12/2026: «Ταμπελάκια προσφορών» — οι προσφορές POS (PriceCatalogPromotion) ενός καταστήματος,
// ενεργές τώρα ή που ξεκινούν μέσα στις επόμενες ημέρες, έτοιμες για εκτύπωση στον εκτυπωτή ετικετών.
// Μόνο ανάγνωση· η τιμή προσφοράς υπολογίζεται όπως στο POS από την τρέχουσα τιμή του καταστήματος.
const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const euro = value => `${Number(value).toLocaleString("el-GR", {minimumFractionDigits: 2, maximumFractionDigits: 2})} €`;
// Το όνομα μιας προσφοράς γράφεται «Εταιρεία · Τίτλος · Είδος»· στο ταμπελάκι μένει η εταιρεία.
const companyOf = name => {const parts = String(name || "").split(" · "); return parts.length >= 3 ? parts[0].trim() : "";};

export function promoShelfTag(row) {
  const price = Number(row.price) || 0;
  const base = {promotionId: row.id, productId: row.productId, productName: row.productName, sku: row.sku || null,
    company: companyOf(row.name), validFrom: row.validFrom, validUntil: row.validUntil, price: round2(price)};
  if (row.promotionType === "GIFT") {
    const buy = Math.max(1, Math.round(Number(row.saleQuantity) || 1)), free = Math.max(1, Math.round(Number(row.bonusQuantity) || 1));
    return {...base, offerPrice: null, badge: `${buy}+${free} ΔΩΡΟ`};
  }
  if (row.offerMode === "DISCOUNT_PERCENT") {
    const percent = Number(row.discountPercent) || 0;
    return {...base, offerPrice: round2(Math.max(0, price * (1 - percent / 100))), badge: `-${Number(percent.toFixed(2)).toLocaleString("el-GR")}%`};
  }
  if (row.offerMode === "DISCOUNT_AMOUNT") {
    const amount = Number(row.discountAmount) || 0;
    return {...base, offerPrice: round2(Math.max(0, price - amount)), badge: `-${euro(amount)}`};
  }
  const offer = row.offerPrice == null ? price : Number(row.offerPrice);
  return {...base, offerPrice: round2(offer), badge: "ΠΡΟΣΦΟΡΑ"};
}

export async function readPromoShelfTags(db, {companyId, storeId}, {now = new Date(), days = 14} = {}) {
  const horizon = new Date(now.getTime() + days * 86400000);
  const rows = await db.$queryRaw`SELECT p."id",p."name",p."promotionType",p."offerMode",p."offerPrice",p."discountPercent",p."discountAmount",
      p."saleQuantity",p."bonusQuantity",p."validFrom",p."validUntil",pr."id" AS "productId",pr."name" AS "productName",pr."sku",
      COALESCE(sp."salePrice",pr."salePrice") AS "price"
    FROM "PriceCatalogPromotion" p
    JOIN "PriceCatalogPromotionStore" ps ON ps."promotionId"=p."id" AND ps."storeId"=${storeId}
    JOIN "Product" pr ON pr."id"=p."productId" AND pr."companyId"=${companyId}
    LEFT JOIN "StoreProduct" sp ON sp."productId"=pr."id" AND sp."storeId"=${storeId}
    WHERE p."companyId"=${companyId} AND p."active"=TRUE AND p."validFrom"<=${horizon} AND (p."validUntil" IS NULL OR p."validUntil">=${now})
    ORDER BY p."validFrom",pr."name" LIMIT 200`;
  return rows.map(promoShelfTag).filter(tag => tag.price > 0);
}
