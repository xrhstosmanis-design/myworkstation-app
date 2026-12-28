import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";

const root = new URL("../", import.meta.url);
const defaultsPath = new URL("src/kat-preparation-defaults.js", root);
const cleanupPath = new URL("src/kat-preparation-cleanup.js", root);
const enginePath = new URL("src/routes/store-preparation.js", root);

function patchFile(url, transform) {
  const path = url.pathname;
  const before = fs.readFileSync(path, "utf8");
  const after = transform(before);
  if (after !== before) fs.writeFileSync(path, after, "utf8");
}

function patchDefaults(source) {
  let s = source;
  s = s.replace(/const RECIPE_PROFILE_VERSION=\d+;/, "const RECIPE_PROFILE_VERSION=7;");

  // Cold recipes never carry ice as a base stock line.
  s = s.replace(
    'const withColdPack=rows=>[...rows,[ingredientSku.ice,100,"GR"],[ingredientSku.cupL,1,"PCS"],[ingredientSku.lidL,1,"PCS"],[ingredientSku.straw,1,"PCS"]];',
    'const withColdPack=rows=>[...rows,[ingredientSku.cupL,1,"PCS"],[ingredientSku.lidL,1,"PCS"],[ingredientSku.straw,1,"PCS"]];'
  );

  // No physical milk, milk slot or evaporated milk is allowed in a base recipe.
  s = s.replace(/,\[ingredientSku\.(?:milk|milkSlot|milkEvap|milkLf|almond|oat|soy),\s*\d+(?:\.\d+)?,\s*"ML"\]/g, "");

  // Never seed fixed milk modifier quantities.
  s = s.replace(/\n await set\("ΓΑΛΑ","ΓΑΛΑ ΕΒΑΠΟΡΕ"[\s\S]*?await set\("ΓΑΛΑ","ΓΑΛΑ ΣΟΓΙΑΣ",ingredientSku\.soy,80,"ML"\);/m, "");
  return s;
}

export function patchCleanup(source) {
  let s = source;

  // Cleanup must never recreate fixed milk mappings.
  s = s.replace(
    'for(const [groupName,modifierName,ingredientSku,quantity,unit] of MODIFIER_TARGETS){',
    'for(const [groupName,modifierName,ingredientSku,quantity,unit] of MODIFIER_TARGETS.filter(row=>row[0]!=="ΓΑΛΑ")){'
  );

  // Most important: cleanup runs AFTER ensureKatPreparationSeed on every server boot.
  // Therefore remove milk and ice again here, after seeding, so BackOffice can never show them in base recipes.
  if (!s.includes('FINAL_KIOSK_MILK_ICE_CLEANUP')) {
    const anchor=' const repairedModifiers=await repairModifierConsumption(store.companyId);';
    const block=` const repairedModifiers=await repairModifierConsumption(store.companyId);\n // FINAL_KIOSK_MILK_ICE_CLEANUP\n await prisma.$executeRawUnsafe(\`\n   DELETE FROM "PreparationRecipeLine" r\n   USING "Product" source, "Product" ingredient\n   WHERE r."companyId"=$1\n     AND source."id"=r."productId" AND source."companyId"=r."companyId"\n     AND ingredient."id"=r."ingredientProductId" AND ingredient."companyId"=r."companyId"\n     AND source."sku" LIKE 'MWS-KAT-BEV-%'\n     AND r."automatic"=TRUE\n     AND ingredient."sku" IN (\n       'MWS-PREP-MILK','MWS-PREP-MILK-SLOT','MWS-PREP-MILK-EVAP','MWS-PREP-MILK-LF',\n       'MWS-PREP-MILK-ALMOND','MWS-PREP-MILK-OAT','MWS-PREP-MILK-SOY','MWS-PREP-ICE'\n     )\n     AND NOT EXISTS (SELECT 1 FROM "PreparationProductSettings" own WHERE own."companyId"=r."companyId" AND own."productId"=r."productId" AND own."recipeProfileVersion">=1000000)\`,store.companyId);\n await prisma.$executeRawUnsafe(\`\n   DELETE FROM "PreparationModifierConsumption" c\n   USING "ManagementModifier" m,"ManagementModifierGroup" g\n   WHERE c."companyId"=$1\n     AND m."id"=c."modifierId" AND m."companyId"=c."companyId"\n     AND g."id"=m."groupId" AND g."companyId"=m."companyId"\n     AND UPPER(TRIM(g."description"))='ΓΑΛΑ'\`,store.companyId);`;
    s=s.replace(anchor,block);
  }
  return s;
}

function patchEngine(source) {
  let s = source;

  if (!s.includes('source_product_name TEXT;')) {
    s = s.replace(
      '      add_ingredient_id TEXT;\n',
      '      add_ingredient_id TEXT;\n      source_product_sku TEXT;\n      source_product_name TEXT;\n      milk_qty NUMERIC;\n'
    );
  }

  s = s.replace(
    "                   WHEN 'ΓΑΛΑ ΕΒΑΠΟΡΕ' THEN 'MWS-PREP-MILK-EVAP'",
    "                   WHEN 'ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK'\n                   WHEN 'ΦΡΕΣΚΟ ΓΑΛΑ' THEN 'MWS-PREP-MILK'\n                   WHEN 'ΓΑΛΑ ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK'\n                   WHEN 'ΓΑΛΑ ΕΒΑΠΟΡΕ' THEN 'MWS-PREP-MILK-EVAP'"
  );
  s = s.replace(/\n\s*AND UPPER\(TRIM\(m\."description"\)\) NOT IN \('ΦΡΕΣΚΟ','ΦΡΕΣΚΟ ΓΑΛΑ','ΓΑΛΑ ΦΡΕΣΚΟ'\)/, "");

  const qtyAnchor = '          IF product_qty <= 0 THEN CONTINUE; END IF;\n';
  if (!s.includes('source_product_name := NULL;')) {
    s = s.replace(qtyAnchor, qtyAnchor + `\n          source_product_sku := NULL;\n          source_product_name := NULL;\n          milk_qty := 0;\n          SELECT p."sku",UPPER(TRIM(p."name")) INTO source_product_sku,source_product_name\n          FROM "Product" p\n          WHERE p."id"=prep_item->>'productId' AND p."companyId"=NEW."companyId"\n          LIMIT 1;\n\n          milk_qty := CASE\n            WHEN source_product_sku='MWS-KAT-BEV-FREDDO-CAP-LATTE' THEN 140\n            WHEN source_product_sku IN ('MWS-KAT-BEV-FREDDO-CAP','MWS-KAT-BEV-DECAF-FREDDO-CAP') THEN 70\n            WHEN source_product_sku='MWS-KAT-BEV-ICED-LATTE' THEN 160\n            WHEN source_product_sku='MWS-KAT-BEV-FRAPPE-MILK' THEN 30\n            WHEN source_product_sku='MWS-KAT-BEV-MOCHA-COLD' THEN 160\n            WHEN source_product_sku='MWS-KAT-BEV-MACCHIATO-DOUBLE' THEN 25\n            WHEN source_product_sku='MWS-KAT-BEV-MACCHIATO' THEN 17.5\n            WHEN source_product_sku='MWS-KAT-BEV-CAP-LATTE-DOUBLE' THEN 180\n            WHEN source_product_sku='MWS-KAT-BEV-CAP-LATTE-SINGLE' THEN 170\n            WHEN source_product_sku='MWS-KAT-BEV-CAP-DOUBLE' THEN 120\n            WHEN source_product_sku IN ('MWS-KAT-BEV-CAP-SINGLE','MWS-KAT-BEV-DECAF-CAP') THEN 100\n            WHEN source_product_sku='MWS-KAT-BEV-FLAT-WHITE' THEN 120\n            WHEN source_product_sku='MWS-KAT-BEV-CORTADO' THEN 60\n            WHEN source_product_sku='MWS-KAT-BEV-MOCHA-HOT' THEN 160\n            WHEN source_product_sku IN ('MWS-KAT-BEV-LATTE-HOT','MWS-KAT-BEV-DECAF-LATTE') THEN 180\n            WHEN source_product_sku IN ('MWS-KAT-BEV-CHOC-HOT','MWS-KAT-BEV-CHOC-WHITE-HOT','MWS-KAT-BEV-CHOC-HAZ-HOT','MWS-KAT-BEV-CHOC-CARAMEL-HOT') THEN 200\n            WHEN source_product_sku IN ('MWS-KAT-BEV-CHOC-COLD','MWS-KAT-BEV-CHOC-WHITE-COLD','MWS-KAT-BEV-CHOC-HAZ-COLD','MWS-KAT-BEV-CHOC-CARAMEL-COLD') THEN 220\n            WHEN source_product_sku='MWS-KAT-BEV-MATCHA-HOT' THEN 200\n            WHEN source_product_sku='MWS-KAT-BEV-MATCHA-COLD' THEN 220\n            ELSE 0\n          END;\n`);
  }

  const addAnchor = '          -- ADD modifiers. Only explicit additions live here; REPLACE modifiers never enter this loop.\n';
  if (!s.includes('-- MODIFIER-ONLY MILK:')) {
    const milkBlock = `          -- MODIFIER-ONLY MILK: selected milk only, quantity by drink.\n          IF milk_qty > 0 AND milk_target_sku IS NOT NULL THEN\n            SELECT p."id" INTO resolved_ingredient_id\n            FROM "Product" p\n            WHERE p."companyId"=NEW."companyId" AND p."sku"=milk_target_sku AND p."active"=TRUE\n            LIMIT 1;\n            IF resolved_ingredient_id IS NULL THEN\n              RAISE EXCEPTION 'Δεν βρέθηκε ενεργό υλικό για το επιλεγμένο γάλα (%).',milk_target_sku USING ERRCODE='P0001';\n            END IF;\n            consume_qty := product_qty * milk_qty;\n            UPDATE "StoreProduct" sp\n            SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty\n            FROM "Product" p\n            WHERE sp."storeId"=NEW."storeId"\n              AND sp."productId"=resolved_ingredient_id\n              AND sp."active"=TRUE\n              AND p."id"=sp."productId"\n              AND p."companyId"=NEW."companyId"\n              AND p."trackStock"=TRUE;\n            INSERT INTO "PreparationStockConsumption"\n              ("id","companyId","storeId","saleId","batchId","sourceProductId","ingredientProductId","modifierId","quantity","unit","kind")\n            VALUES\n              (gen_random_uuid()::text,NEW."companyId",NEW."storeId",sale_id,batch_id,prep_item->>'productId',resolved_ingredient_id,milk_modifier_id,consume_qty,'ML','MODIFIER_MILK');\n          END IF;\n\n`;
    s = s.replace(addAnchor, milkBlock + addAnchor);
  }

  return s;
}

// Recipes the store defined itself (preparation-store-setup.js stores version 1000000) are never reset or trimmed:
// until 28/12/2026 every restart deleted them and put the first template back.
const STORE_RECIPE_VERSION = 1000000;

export async function cleanDatabase(prisma) {
  const companies = await prisma.$queryRawUnsafe(`SELECT "id" FROM "Company"`);
  for (const company of companies) {
    await prisma.$executeRawUnsafe(`
      DELETE FROM "PreparationRecipeLine" r
      USING "Product" source, "Product" ingredient
      WHERE r."companyId"=$1
        AND source."id"=r."productId" AND source."companyId"=r."companyId"
        AND ingredient."id"=r."ingredientProductId" AND ingredient."companyId"=r."companyId"
        AND source."sku" LIKE 'MWS-KAT-BEV-%'
        AND r."automatic"=TRUE
        AND ingredient."sku" IN (
          'MWS-PREP-MILK','MWS-PREP-MILK-SLOT','MWS-PREP-MILK-EVAP','MWS-PREP-MILK-LF',
          'MWS-PREP-MILK-ALMOND','MWS-PREP-MILK-OAT','MWS-PREP-MILK-SOY','MWS-PREP-ICE'
        )
        AND NOT EXISTS (SELECT 1 FROM "PreparationProductSettings" own WHERE own."companyId"=r."companyId"
          AND own."productId"=r."productId" AND own."recipeProfileVersion">=$2)`, company.id, STORE_RECIPE_VERSION);

    await prisma.$executeRawUnsafe(`
      DELETE FROM "PreparationModifierConsumption" c
      USING "ManagementModifier" m, "ManagementModifierGroup" g
      WHERE c."companyId"=$1
        AND m."id"=c."modifierId" AND m."companyId"=c."companyId"
        AND g."id"=m."groupId" AND g."companyId"=m."companyId"
        AND UPPER(TRIM(g."description"))='ΓΑΛΑ'`, company.id);

    await prisma.$executeRawUnsafe(`
      UPDATE "PreparationProductSettings" s
      SET "recipeProfileVersion"=0,"updatedAt"=NOW()
      FROM "Product" p
      WHERE s."companyId"=$1 AND p."id"=s."productId" AND p."companyId"=s."companyId"
        AND p."sku" LIKE 'MWS-KAT-BEV-%' AND s."recipeProfileVersion"<$2`, company.id, STORE_RECIPE_VERSION);
  }
}

async function main(prisma) {
  patchFile(defaultsPath, patchDefaults);
  patchFile(cleanupPath, patchCleanup);
  patchFile(enginePath, patchEngine);
  await cleanDatabase(prisma);
  console.log('Kiosk modifier-only model v7: milk and ice removed before and after KAT seed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const prisma = new PrismaClient();
  main(prisma).catch((error)=>{console.error(error);process.exitCode=1;}).finally(async()=>prisma.$disconnect());
}
