// Κεντρικός κανόνας ιδιοκτήτη 30/12/2026: κάθε είδος με συνταγή (ρόφημα, σάντουιτς, σαλάτα, οτιδήποτε) κοστίζει όσο τα υλικά του.
// Το κόστος της κάρτας (Product.costPrice) γράφεται από εδώ, ώστε αναφορές, περιθώρια και κατάλογοι να βλέπουν όλα το ίδιο.
// Όταν λείπει έστω ένα κόστος δεν μαντεύει: μένει το παλιό κόστος και το είδος φαίνεται στη λίστα με όσα λείπουν.
import {randomUUID} from 'node:crypto';

export const RECIPE_COST_UPDATED = 'RECIPE_COST_UPDATED';
const FREE = /^(MWS|DB)-PREP-(WATER|ICE)$/, PIECES = ['PIECE', 'PCS', 'PACKAGE'], MEASURED = {KG: 'GR', LITER: 'ML'};
const r6 = v => Math.round((v + Number.EPSILON) * 1e6) / 1e6, num = v => Number(v ?? 0);

// Καθαρός υπολογισμός, ίδιοι κανόνες με το απόθεμα (mws_preparation_stock_card / mws_preparation_stock_quantity):
// «automatic» = δόση συνταγής, αλλιώς «περιεχόμενο» = τι έχει μέσα ένα τεμάχιο της κάρτας αγοράς.
export function recipeCosts({products, lines}) {
  const byId = new Map(products.map(p => [p.id, p])), doses = new Map(), cards = new Map(), contents = new Map();
  const push = (map, key, value) => map.has(key) ? map.get(key).push(value) : map.set(key, [value]);
  for (const l of lines) {
    if (l.automatic) push(doses, l.productId, l);
    else {push(contents, l.ingredientProductId, l); if (l.productId !== l.ingredientProductId) push(cards, l.productId, l);}
  }
  const price = id => {const v = num(byId.get(id)?.costPrice); return v > 0 && Number.isFinite(v) ? v : null;};
  const contentOf = (id, unit) => [...(contents.get(id) ?? [])].filter(l => l.unit === unit && num(l.quantity) > 0)
    .sort((a, b) => (b.productId === id) - (a.productId === id) || (a.productId < b.productId ? -1 : 1))[0];
  function ingredient(id, quantity, unit, path) {
    const p = byId.get(id), name = p?.name ?? 'υλικό που δεν υπάρχει';
    if (!p) return {name, cost: null, why: 'δεν υπάρχει το υλικό'};
    if (FREE.test(p.sku ?? '')) return {name, cost: 0};
    if (path.includes(id)) return {name, cost: null, why: 'η συνταγή περιέχει τον εαυτό της'};
    if (doses.has(id)) {
      if (unit !== 'PCS') return {name, cost: null, why: 'έχει δική του συνταγή και μετριέται σε τεμάχια'};
      const inner = recipe(id, [...path, id]); return inner.cost === null ? {name, cost: null, why: `λείπει κόστος: ${inner.missing.map(m => m.name).join(', ')}`} : {name, cost: inner.cost * quantity};
    }
    const linked = [...new Map((cards.get(id) ?? []).filter(l => l.unit === unit && num(l.quantity) > 0 && byId.get(l.ingredientProductId)?.active).map(l => [l.ingredientProductId, l])).values()];
    if (linked.length > 1) return {name, cost: null, why: 'πάνω από μία κάρτα αγοράς'};
    if (linked.length) {const l = linked[0], card = byId.get(l.ingredientProductId), v = price(card.id); return v === null ? {name, card: card.name, cost: null, why: 'η κάρτα αγοράς δεν έχει τιμή'} : {name, card: card.name, cost: v * quantity / num(l.quantity)};}
    const v = price(id); if (v === null) return {name, cost: null, why: /^(MWS|DB)-PREP-/.test(p.sku ?? '') ? 'δεν είναι δεμένο με κάρτα αγοράς' : 'δεν έχει τιμή αγοράς'};
    if (MEASURED[p.unit] === unit) return {name, cost: v * quantity / 1000};
    if (PIECES.includes(p.unit)) {const c = contentOf(id, unit); if (c) return {name, cost: v * quantity / num(c.quantity)}; if (unit === 'PCS') return {name, cost: v * quantity};}
    else if (p.unit === unit) return {name, cost: v * quantity};
    return {name, cost: null, why: `δεν ξέρω πόσα ${unit} έχει μία μονάδα της κάρτας`};
  }
  function recipe(id, path) {
    const out = (doses.get(id) ?? []).map(l => ({ingredientProductId: l.ingredientProductId, quantity: num(l.quantity), unit: l.unit, ...ingredient(l.ingredientProductId, num(l.quantity), l.unit, path)}));
    const missing = out.filter(x => x.cost === null).map(({name, why}) => ({name, why}));
    return {lines: out.map(x => ({...x, cost: x.cost === null ? null : r6(x.cost)})), missing, cost: missing.length || !out.length ? null : r6(out.reduce((s, x) => s + x.cost, 0))};
  }
  return {
    recipes: new Map([...doses.keys()].filter(id => byId.has(id)).map(id => [id, recipe(id, [id])])),
    of: (id, quantity, unit) => {const x = ingredient(id, num(quantity), unit, []); return {...x, cost: x.cost === null ? null : r6(x.cost)};},
  };
}

export async function readRecipeCosts(db, {companyId}) {
  const lines = await db.$queryRaw`SELECT "productId","ingredientProductId","quantity"::float8 AS "quantity","unit","automatic" FROM "PreparationRecipeLine" WHERE "companyId"=${companyId} ORDER BY "id"`;
  // Οι γενικές συνταγές (σάντουιτς, σαλάτες) γράφονται για όλη την παρτίδα: εδώ γίνονται ποσότητα ανά τεμάχιο.
  const own = new Set(lines.filter(l => l.automatic).map(l => l.productId)), base = {KG: ['GR', 1000], LITER: ['ML', 1000], GR: ['GR', 1], ML: ['ML', 1]};
  for (const l of await db.$queryRaw`SELECT r."productId",i."ingredientProductId",(i."quantity"/NULLIF(r."yieldQuantity",0))::float8 AS "quantity",UPPER(COALESCE(i."unit",'PCS')) AS "unit" FROM "RecipeItem" i JOIN "Recipe" r ON r."id"=i."recipeId" WHERE r."companyId"=${companyId} AND r."active"=TRUE ORDER BY i."id"`)
    if (!own.has(l.productId) && num(l.quantity) > 0) {const [unit, times] = base[l.unit] ?? ['PCS', 1]; lines.push({...l, unit, quantity: num(l.quantity) * times, automatic: true});}
  const ids = [...new Set(lines.flatMap(l => [l.productId, l.ingredientProductId]))];
  const modifiers = await db.$queryRaw`SELECT m."id",g."description" AS "group",m."description",c."ingredientProductId",c."quantity"::float8 AS "quantity",c."unit" FROM "ManagementModifier" m JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" AND g."active"=TRUE LEFT JOIN "PreparationModifierConsumption" c ON c."modifierId"=m."id" AND c."companyId"=m."companyId" WHERE m."companyId"=${companyId} AND m."active"=TRUE AND EXISTS(SELECT 1 FROM "PreparationProductModifierGroup" pg WHERE pg."companyId"=m."companyId" AND pg."groupId"=g."id") ORDER BY g."description",m."sequence",m."id"`;
  for (const m of modifiers) if (m.ingredientProductId) ids.push(m.ingredientProductId);
  const products = await db.$queryRaw`SELECT "id","sku","name","unit","active","costPrice"::float8 AS "costPrice","salePrice"::float8 AS "salePrice","vatRate"::float8 AS "vatRate" FROM "Product" WHERE "companyId"=${companyId} AND "id"=ANY(${[...new Set(ids)]}::text[])`;
  const calc = recipeCosts({products, lines}), byId = new Map(products.map(p => [p.id, p]));
  const items = [...calc.recipes].filter(([id]) => byId.get(id).active).map(([id, r]) => {
    const p = byId.get(id), net = num(p.salePrice) > 0 ? num(p.salePrice) / (1 + num(p.vatRate) / 100) : null;
    // Υλικά ακριβότερα από την ίδια την πώληση: σχεδόν πάντα πακέτο που μετριέται για τεμάχιο. Δεν γράφεται, το βλέπει ο ιδιοκτήτης.
    const suspect = r.cost !== null && net !== null && r.cost >= net;
    return {productId: id, sku: p.sku, name: p.name, salePrice: p.salePrice, netSale: net === null ? null : r6(net), cardCost: num(p.costPrice), recipeCost: r.cost, missing: r.missing, suspect, lines: r.lines};
  }).sort((a, b) => a.name.localeCompare(b.name, 'el'));
  return {items, modifiers: modifiers.map(m => {
    if (!m.ingredientProductId) return {id: m.id, group: m.group, name: m.description, cost: null, quantity: 0, unit: null, ingredient: null};
    const x = calc.of(m.ingredientProductId, m.quantity, m.unit); return {id: m.id, group: m.group, name: m.description, ingredient: x.name, quantity: m.quantity, unit: m.unit, cost: x.cost, ...(x.why ? {why: x.why} : {})};
  })};
}

// Γράφει το κόστος στην κάρτα μόνο όπου βγαίνει ολόκληρο και άλλαξε. Κάθε αλλαγή μένει στο ιστορικό με το πριν και το μετά.
export async function applyRecipeCosts(db, {companyId}) {
  const {items} = await readRecipeCosts(db, {companyId});
  const due = items.filter(i => i.recipeCost > 0 && !i.suspect && Math.abs(i.recipeCost - i.cardCost) > 0.00005); if (!due.length) return {changed: []};
  return db.$transaction(async tx => {
    const changed = [];
    for (const i of due) {
      const n = await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${i.recipeCost},"updatedAt"=NOW() WHERE "id"=${i.productId} AND "companyId"=${companyId} AND "costPrice" IS NOT DISTINCT FROM ${String(i.cardCost)}::numeric`;
      if (n) changed.push({productId: i.productId, name: i.name, before: i.cardCost, after: i.recipeCost});
    }
    if (changed.length) await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      SELECT ${randomUUID()},${companyId},s."id",NULL,'SYSTEM_RECIPE_COST',${RECIPE_COST_UPDATED},${JSON.stringify({items: changed})}::jsonb FROM "Store" s WHERE s."companyId"=${companyId} AND s."active"=TRUE ORDER BY s."id" LIMIT 1`;
    return {changed};
  });
}

export function createRecipeCostScheduler({db, work, intervalMs = 5 * 60_000}) {
  let timer = null, inflight = false; work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping) return; inflight = true;
    try {
      const [ready] = await db.$queryRaw`SELECT to_regclass('"PreparationRecipeLine"') IS NOT NULL AND to_regclass('"PreparationModifierConsumption"') IS NOT NULL AND to_regclass('"PreparationProductModifierGroup"') IS NOT NULL AND to_regclass('"RecipeItem"') IS NOT NULL AS ok`; if (!ready?.ok) return;
      for (const {companyId} of await db.$queryRaw`SELECT c."id" AS "companyId" FROM "Company" c WHERE c."active"=TRUE AND (EXISTS(SELECT 1 FROM "PreparationRecipeLine" r WHERE r."companyId"=c."id") OR EXISTS(SELECT 1 FROM "Recipe" r WHERE r."companyId"=c."id" AND r."active"=TRUE)) ORDER BY 1 LIMIT 2000`) {
        if (work.stopping) break;
        try {await applyRecipeCosts(db, {companyId});} catch (error) {console.error('RECIPE_COST_COMPANY_FAILED', companyId, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {if (timer || work.stopping) return; timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('RECIPE_COST_SWEEP_FAILED'));}, intervalMs); timer.unref?.();}};
}

// Πραγματικό κόστος κάθε πώλησης από ό,τι αφαιρέθηκε εκείνη τη στιγμή: μέτριος, γλυκός, καστανή ζάχαρη, άλλο γάλα, έξτρα δόση.
// Πωλήσεις χωρίς καταγεγραμμένη κατανάλωση, ή με υλικό χωρίς τιμή, κρατούν το κόστος της κάρτας.
export async function readSaleRecipeCosts(db, {companyId, from, to, storeId = null, productIds = null, observedThrough = null}) {
  return db.$queryRaw`
    WITH sold AS (
      SELECT sa."id" AS "saleId",sa."storeId",sl."productId",CASE WHEN sa."source"='POS_REVERSAL' THEN sa."originalSaleId" ELSE sa."id" END AS "consumedBy",SUM(sl."quantity") AS "quantity"
      FROM "SaleLine" sl JOIN "Sale" sa ON sa."id"=sl."saleId" AND sa."companyId"=${companyId} AND sa."status"='COMPLETED' AND COALESCE(sa."transactionMode",'NORMAL')<>'CREDIT'
      WHERE sa."occurredAt">=${from} AND sa."occurredAt"<${to} AND (${observedThrough}::timestamp IS NULL OR sa."occurredAt"<=${observedThrough})
        AND (${storeId}::text IS NULL OR sa."storeId"=${storeId}) AND (${productIds}::text[] IS NULL OR sl."productId"=ANY(${productIds}::text[])) AND sl."productId" IS NOT NULL
      GROUP BY 1,2,3,4
    ), used AS (
      SELECT c."saleId",c."sourceProductId",
        SUM(CASE WHEN i."sku" ~ '^(MWS|DB)-PREP-(WATER|ICE)$' THEN 0 ELSE c."quantity"*i."costPrice" END) AS "cost",
        BOOL_AND(COALESCE(i."sku" ~ '^(MWS|DB)-PREP-(WATER|ICE)$',FALSE) OR (i."costPrice">0 AND (c."unit"=i."unit" OR (c."unit"='PCS' AND i."unit" IN ('PIECE','PCS','PACKAGE'))))) AS "known"
      FROM "PreparationStockConsumption" c JOIN "Product" i ON i."id"=c."ingredientProductId" AND i."companyId"=c."companyId"
      WHERE c."companyId"=${companyId} AND c."saleId" IN (SELECT "consumedBy" FROM sold) GROUP BY 1,2
    )
    SELECT s."saleId",s."storeId",s."productId",s."quantity"::float8 AS "quantity",(u."cost"/NULLIF(o."quantity",0))::float8 AS "unitCost",p."costPrice"::float8 AS "cardCost"
    FROM sold s JOIN used u ON u."saleId"=s."consumedBy" AND u."sourceProductId"=s."productId" AND u."known" AND u."cost">0
    JOIN "Product" p ON p."id"=s."productId" AND p."companyId"=${companyId}
    JOIN LATERAL (SELECT SUM(x."quantity") AS "quantity" FROM "SaleLine" x WHERE x."saleId"=s."consumedBy" AND x."productId"=s."productId") o ON o."quantity">0
    WHERE NOT EXISTS(SELECT 1 FROM "PurchaseDocumentLine" pl JOIN "PurchaseDocument" pd ON pd."id"=pl."purchaseDocumentId" WHERE pl."productId"=s."productId" AND pd."companyId"=${companyId} AND pd."status"='APPROVED')`;
}
