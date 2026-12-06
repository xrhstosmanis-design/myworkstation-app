export async function searchPriceCheckerProducts(db, {companyId, storeId}, text) {
  const tokens = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ς", "σ")
    .match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const terms = [...new Set(tokens)].filter(token => /\p{L}/u.test(token)).slice(0, 8);
  if (!terms.length) return [];

  return db.$queryRaw`
    SELECT p."name", b."barcode"
    FROM "Product" p
    JOIN "StoreProduct" sp ON sp."productId" = p."id" AND sp."storeId" = ${storeId} AND sp."active" = TRUE
    JOIN LATERAL (
      SELECT DISTINCT pb."barcode" FROM "ProductBarcode" pb
      WHERE pb."productId" = p."id" AND pb."barcode" ~ '^[0-9]{6,18}$'
      ORDER BY pb."barcode" LIMIT 3
    ) b ON TRUE
    CROSS JOIN LATERAL (
      SELECT COUNT(*) AS hits FROM unnest(${terms}::text[]) AS t(term)
      WHERE strpos(translate(lower(p."name"), 'άέήίϊΐόύϋΰώς', 'αεηιιιουυυωσ'), t.term) > 0
    ) score
    WHERE p."companyId" = ${companyId} AND p."active" = TRUE AND score.hits > 0
    GROUP BY p."name", b."barcode", score.hits
    ORDER BY score.hits DESC, lower(p."name"), b."barcode"
    LIMIT 12`;
}
