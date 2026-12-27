import {productionPrinting} from "./production-printers.js";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";

import {resolveModifierInventoryPrices,validatePreparationInventoryPrices} from "../lib/modifier-inventory-price.js";
import {replaceTriggerIfChanged} from "../hot-table-schema.js";

const router=Router();
const money=v=>Number(v||0);
let preparationBatchReady=false;
function assertStore(req,storeId){if(req.user?.tokenType==="STORE_OPERATOR"&&req.user.storeId!==storeId){const e=new Error("Η πρόσβαση ισχύει μόνο για το δικό σου κατάστημα.");e.status=403;throw e}}
async function storeFor(req,id){const store=await prisma.store.findFirst({where:{id,companyId:req.user.companyId,active:true},select:{id:true,companyId:true}});if(!store){const e=new Error("Δεν βρέθηκε ενεργό κατάστημα.");e.status=404;throw e}return store}
export async function ensurePreparationBatchTable(){
 if(preparationBatchReady)return;
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StorePreparationBatch" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"operatorName" TEXT,"productionStation" TEXT NOT NULL DEFAULT 'ΠΑΡΑΓΩΓΗ',"priority" TEXT NOT NULL DEFAULT 'NORMAL',"note" TEXT,"itemsJson" JSONB NOT NULL DEFAULT '[]'::jsonb,"status" TEXT NOT NULL DEFAULT 'SENT',"saleId" TEXT,"consumedAt" TIMESTAMPTZ,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`ALTER TABLE "StorePreparationBatch" ADD COLUMN IF NOT EXISTS "saleId" TEXT`);
 await prisma.$executeRawUnsafe(`ALTER TABLE "StorePreparationBatch" ADD COLUMN IF NOT EXISTS "consumedAt" TIMESTAMPTZ`);
 await prisma.$executeRawUnsafe(`ALTER TABLE "StorePreparationBatch" ADD COLUMN IF NOT EXISTS "tableOrderId" TEXT`);
 await prisma.$executeRawUnsafe(`ALTER TABLE "StorePreparationBatch" ADD COLUMN IF NOT EXISTS "readyAt" TIMESTAMPTZ`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StorePreparationBatch_store_created_idx" ON "StorePreparationBatch"("storeId","createdAt" DESC)`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationStockConsumption" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"saleId" TEXT NOT NULL,"batchId" TEXT NOT NULL,"sourceProductId" TEXT NOT NULL,"ingredientProductId" TEXT NOT NULL,"modifierId" TEXT,"quantity" NUMERIC(14,4) NOT NULL,"unit" TEXT NOT NULL DEFAULT 'PCS',"kind" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PreparationStockConsumption_sale_idx" ON "PreparationStockConsumption"("companyId","storeId","saleId")`);
 await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PreparationStockConsumption_once_idx" ON "PreparationStockConsumption"("batchId","sourceProductId","ingredientProductId",COALESCE("modifierId",''),"kind")`);
 // Κάρτα αγοράς σε τεμάχια: το «περιεχόμενο ανά τεμάχιο» είναι γραμμή PreparationRecipeLine με
 // "automatic"=FALSE (υλικό → κάρτα αγοράς, π.χ. 1500 ML ανά τεμάχιο). Οι πωλήσεις διαβάζουν μόνο automatic=TRUE.
 await prisma.$executeRawUnsafe(`
   CREATE OR REPLACE FUNCTION mws_preparation_stock_quantity(
     ingredient_id TEXT, company_id TEXT, recipe_quantity NUMERIC, recipe_unit TEXT
   ) RETURNS TABLE (quantity NUMERIC, unit TEXT) AS $$
   DECLARE card_unit TEXT; content NUMERIC;
   BEGIN
     SELECT p."unit" INTO card_unit FROM "Product" p WHERE p."id"=ingredient_id AND p."companyId"=company_id;
     IF recipe_unit='GR' AND card_unit='KG' THEN RETURN QUERY SELECT ROUND(recipe_quantity/1000,4),'KG'::text; RETURN; END IF;
     IF recipe_unit='ML' AND card_unit='LITER' THEN RETURN QUERY SELECT ROUND(recipe_quantity/1000,4),'LITER'::text; RETURN; END IF;
     IF card_unit IN ('PIECE','PCS','PACKAGE') THEN
       SELECT r."quantity" INTO content FROM "PreparationRecipeLine" r
       WHERE r."companyId"=company_id AND r."ingredientProductId"=ingredient_id AND r."automatic"=FALSE AND r."unit"=recipe_unit AND r."quantity">0
       ORDER BY (r."productId"=ingredient_id) DESC,r."productId" LIMIT 1;
       IF content IS NOT NULL THEN RETURN QUERY SELECT ROUND(recipe_quantity/content,4),'PCS'::text; RETURN; END IF;
     END IF;
     RETURN QUERY SELECT recipe_quantity,recipe_unit;
   END;
   $$ LANGUAGE plpgsql STABLE
 `);
 // Γενικό υλικό (π.χ. «ΚΑΦΕΣ ΣΕ ΚΟΚΚΟΥΣ») → η μία ενεργή κάρτα αγοράς του καταστήματος. Αν είναι καμία ή πάνω από μία, δεν μαντεύει.
 await prisma.$executeRawUnsafe(`
   CREATE OR REPLACE FUNCTION mws_preparation_stock_card(
     company_id TEXT, store_id TEXT, material_id TEXT, used_quantity NUMERIC, used_unit TEXT
   ) RETURNS TABLE (card_id TEXT, quantity NUMERIC, unit TEXT) AS $$
   DECLARE base_quantity NUMERIC; base_unit TEXT;
   BEGIN
     base_quantity:=CASE WHEN used_unit IN ('KG','LITER') THEN used_quantity*1000 ELSE used_quantity END;
     base_unit:=CASE used_unit WHEN 'KG' THEN 'GR' WHEN 'LITER' THEN 'ML' ELSE used_unit END;
     RETURN QUERY SELECT x.id,ROUND(base_quantity/x.content,4),x.stock_unit FROM (
       SELECT p."id" AS id,r."quantity" AS content,CASE WHEN p."unit" IN ('KG','LITER') THEN p."unit" ELSE 'PCS' END AS stock_unit,COUNT(*) OVER () AS cards
       FROM "PreparationRecipeLine" r
       JOIN "Product" p ON p."id"=r."ingredientProductId" AND p."companyId"=r."companyId" AND p."active"=TRUE
       JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=store_id AND sp."active"=TRUE
       WHERE r."companyId"=company_id AND r."productId"=material_id AND r."ingredientProductId"<>material_id
         AND r."automatic"=FALSE AND r."unit"=base_unit AND r."quantity">0
     ) x WHERE x.cards=1;
   END;
   $$ LANGUAGE plpgsql STABLE
 `);
 await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION mws_record_preparation_stock_movement() RETURNS trigger AS $$ BEGIN INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","sourceType","sourceId","note","createdByUserId") VALUES (gen_random_uuid()::text,NEW."storeId",NEW."ingredientProductId",'RECIPE_CONSUMPTION',-NEW."quantity",'POS_PREPARATION',NEW."saleId",'Κατανάλωση συνταγής / modifier από ολοκληρωμένη πώληση POS',NULL); RETURN NEW; END; $$ LANGUAGE plpgsql`);
 await replaceTriggerIfChanged(prisma,`DROP TRIGGER IF EXISTS "mws_record_preparation_stock_movement_after_insert" ON "PreparationStockConsumption"`,`CREATE TRIGGER "mws_record_preparation_stock_movement_after_insert" AFTER INSERT ON "PreparationStockConsumption" FOR EACH ROW EXECUTE FUNCTION mws_record_preparation_stock_movement()`,{lockTimeout:"3s"});
 await prisma.$executeRawUnsafe(`
 CREATE OR REPLACE FUNCTION mws_consume_preparation_stock_from_pos_audit() RETURNS trigger AS $$
 DECLARE
   sale_id TEXT;
   sale_item JSONB;
   batch_id TEXT;
   batch_row RECORD;
   prep_item JSONB;
   recipe_row RECORD;
   modifier_json JSONB;
   modifier_row RECORD;
   product_qty NUMERIC;
   consume_qty NUMERIC;
   consume_unit TEXT;
   mismatch BOOLEAN;
   milk_modifier_id TEXT;
   milk_target_ingredient_id TEXT;
   milk_target_sku TEXT;
   source_product_sku TEXT;
   milk_qty NUMERIC;
   milk_target_unit TEXT;
   milk_fallback_qty NUMERIC;
   milk_base_qty NUMERIC;
   ice_modifier_id TEXT;
   ice_target_ingredient_id TEXT;
   ice_base_qty NUMERIC;
   ice_target_qty NUMERIC;
   ice_description TEXT;
   decaf_modifier_id TEXT;
   decaf_ingredient_id TEXT;
   coffee_base_qty NUMERIC;
   coffee_base_ingredient_id TEXT;
   extra_modifier_id TEXT;
   pending JSONB;
   linked JSONB;
   pending_item JSONB;
   card_row RECORD;
   milk_own BOOLEAN;
 BEGIN
   IF NEW."eventType" <> 'POS_SALE_COMPLETED' THEN RETURN NEW; END IF;
   sale_id := COALESCE(NEW."details"->>'saleId','');
   IF sale_id = '' THEN RETURN NEW; END IF;

   FOR sale_item IN SELECT value FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) LOOP
     IF COALESCE(sale_item->>'overrideReason','') LIKE 'PREPARATION:%' THEN
       batch_id := split_part(sale_item->>'overrideReason',':',2);
       IF batch_id = '' THEN CONTINUE; END IF;

       SELECT * INTO batch_row FROM "StorePreparationBatch"
       WHERE "id"=batch_id AND "companyId"=NEW."companyId" AND "storeId"=NEW."storeId" AND ("status"='SENT' OR "status"='READY')
       FOR UPDATE;
       IF NOT FOUND THEN CONTINUE; END IF;

       SELECT EXISTS(
         SELECT 1 FROM (
           SELECT x->>'productId' AS product_id,SUM(GREATEST(0,COALESCE((x->>'quantity')::numeric,0))) AS qty
           FROM jsonb_array_elements(COALESCE(batch_row."itemsJson",'[]'::jsonb)) x GROUP BY x->>'productId'
         ) b
         FULL OUTER JOIN (
           SELECT x->>'productId' AS product_id,SUM(GREATEST(0,COALESCE((x->>'quantity')::numeric,0))) AS qty
           FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) x
           WHERE COALESCE(x->>'overrideReason','')='PREPARATION:'||batch_id GROUP BY x->>'productId'
         ) s USING(product_id)
         WHERE b.product_id IS NULL OR s.product_id IS NULL OR b.qty IS DISTINCT FROM s.qty
       ) INTO mismatch;
       IF mismatch THEN RAISE EXCEPTION 'Η παραγγελία παρασκευής δεν συμφωνεί με τα προϊόντα/ποσότητες της πώλησης.' USING ERRCODE='P0001'; END IF;

       pending := '[]'::jsonb;
       FOR prep_item IN SELECT value FROM jsonb_array_elements(COALESCE(batch_row."itemsJson",'[]'::jsonb)) LOOP
         product_qty := GREATEST(0,COALESCE((prep_item->>'quantity')::numeric,0));
         IF product_qty <= 0 THEN CONTINUE; END IF;

         source_product_sku:=NULL;milk_qty:=0;
         SELECT p."sku" INTO source_product_sku FROM "Product" p WHERE p."id"=prep_item->>'productId' AND p."companyId"=NEW."companyId" LIMIT 1;
         milk_qty:=CASE
           WHEN source_product_sku='MWS-KAT-BEV-FREDDO-CAP-LATTE' THEN 140
           WHEN source_product_sku IN ('MWS-KAT-BEV-FREDDO-CAP','MWS-KAT-BEV-DECAF-FREDDO-CAP') THEN 70
           WHEN source_product_sku='MWS-KAT-BEV-ICED-LATTE' THEN 160
           WHEN source_product_sku='MWS-KAT-BEV-FRAPPE-MILK' THEN 30
           WHEN source_product_sku='MWS-KAT-BEV-MOCHA-COLD' THEN 160
           WHEN source_product_sku='MWS-KAT-BEV-MACCHIATO-DOUBLE' THEN 25
           WHEN source_product_sku='MWS-KAT-BEV-MACCHIATO' THEN 17.5
           WHEN source_product_sku='MWS-KAT-BEV-CAP-LATTE-DOUBLE' THEN 180
           WHEN source_product_sku='MWS-KAT-BEV-CAP-LATTE-SINGLE' THEN 170
           WHEN source_product_sku='MWS-KAT-BEV-CAP-DOUBLE' THEN 120
           WHEN source_product_sku IN ('MWS-KAT-BEV-CAP-SINGLE','MWS-KAT-BEV-DECAF-CAP') THEN 100
           WHEN source_product_sku='MWS-KAT-BEV-FLAT-WHITE' THEN 120
           WHEN source_product_sku='MWS-KAT-BEV-CORTADO' THEN 60
           WHEN source_product_sku='MWS-KAT-BEV-MOCHA-HOT' THEN 160
           WHEN source_product_sku IN ('MWS-KAT-BEV-LATTE-HOT','MWS-KAT-BEV-DECAF-LATTE') THEN 180
           WHEN source_product_sku IN ('MWS-KAT-BEV-CHOC-HOT','MWS-KAT-BEV-CHOC-WHITE-HOT','MWS-KAT-BEV-CHOC-HAZ-HOT','MWS-KAT-BEV-CHOC-CARAMEL-HOT') THEN 200
           WHEN source_product_sku IN ('MWS-KAT-BEV-CHOC-COLD','MWS-KAT-BEV-CHOC-WHITE-COLD','MWS-KAT-BEV-CHOC-HAZ-COLD','MWS-KAT-BEV-CHOC-CARAMEL-COLD') THEN 220
           WHEN source_product_sku='MWS-KAT-BEV-MATCHA-HOT' THEN 200
           WHEN source_product_sku='MWS-KAT-BEV-MATCHA-COLD' THEN 220
           ELSE 0 END;

         milk_modifier_id:=NULL;milk_target_ingredient_id:=NULL;milk_target_sku:=NULL;milk_target_unit:='ML';milk_fallback_qty:=NULL;milk_base_qty:=0;milk_own:=FALSE;
         SELECT m."id",CASE UPPER(TRIM(m."description"))
           WHEN 'ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK' WHEN 'ΦΡΕΣΚΟ ΓΑΛΑ' THEN 'MWS-PREP-MILK' WHEN 'ΓΑΛΑ ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK'
           WHEN 'ΓΑΛΑ ΕΒΑΠΟΡΕ' THEN 'MWS-PREP-MILK-EVAP' WHEN 'ΧΩΡΙΣ ΛΑΚΤΟΖΗ' THEN 'MWS-PREP-MILK-LF' WHEN 'ΓΑΛΑ 0%' THEN 'MWS-PREP-MILK-0'
           WHEN 'ΓΑΛΑ ΑΜΥΓΔΑΛΟΥ' THEN 'MWS-PREP-ALMOND' WHEN 'ΓΑΛΑ ΒΡΩΜΗΣ' THEN 'MWS-PREP-OAT' WHEN 'ΓΑΛΑ ΣΟΓΙΑΣ' THEN 'MWS-PREP-SOY' END
         INTO milk_modifier_id,milk_target_sku
         FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j
         JOIN "ManagementModifier" m ON m."id"=j->>'id' AND m."companyId"=NEW."companyId" AND m."active"=TRUE
         JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" AND g."active"=TRUE
         WHERE UPPER(g."description")='ΓΑΛΑ' LIMIT 1;

         ice_modifier_id:=NULL;ice_description:=NULL;ice_target_qty:=NULL;ice_base_qty:=0;ice_target_ingredient_id:=NULL;
         SELECT UPPER(j->>'description') INTO ice_description FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j
         WHERE COALESCE(j->>'id','') LIKE 'synthetic-ΠΑΓΟΣ ΠΟΣΟΤΗΤΑ-%' LIMIT 1;
         IF ice_description IS NULL THEN
           SELECT m."id",UPPER(m."description") INTO ice_modifier_id,ice_description
           FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j
           JOIN "ManagementModifier" m ON m."id"=j->>'id' AND m."companyId"=NEW."companyId" AND m."active"=TRUE
           JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" AND g."active"=TRUE
           WHERE UPPER(g."description")='ΠΑΓΟΣ' LIMIT 1;
         END IF;
         IF ice_description LIKE '%ΧΩΡΙΣ ΠΑΓΟ%' OR ice_description LIKE '%ΠΟΣΟΤΗΤΑ 0%' THEN ice_target_qty:=0;
         ELSIF ice_description LIKE '%ΛΙΓΟΣ ΠΑΓΟΣ%' OR ice_description LIKE '%ΠΟΣΟΤΗΤΑ 1%' THEN ice_target_qty:=50;
         ELSIF ice_description LIKE '%ΚΑΝΟΝΙΚΟΣ ΠΑΓΟΣ%' OR ice_description LIKE '%ΠΟΣΟΤΗΤΑ 2%' THEN ice_target_qty:=100;
         ELSIF ice_description LIKE '%ΠΟΛΥΣ ΠΑΓΟΣ%' OR ice_description LIKE '%ΠΟΣΟΤΗΤΑ 3%' THEN ice_target_qty:=150; END IF;

         decaf_modifier_id:=NULL;decaf_ingredient_id:=NULL;coffee_base_qty:=0;coffee_base_ingredient_id:=NULL;extra_modifier_id:=NULL;
         SELECT m."id" INTO decaf_modifier_id FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j JOIN "ManagementModifier" m ON m."id"=j->>'id' AND m."companyId"=NEW."companyId" AND m."active"=TRUE WHERE UPPER(m."description")='DECAF' LIMIT 1;
         SELECT m."id" INTO extra_modifier_id FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j JOIN "ManagementModifier" m ON m."id"=j->>'id' AND m."companyId"=NEW."companyId" AND m."active"=TRUE JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" WHERE UPPER(g."description")='EXTRA' AND UPPER(m."description")='EXTRA ΔΟΣΗ' LIMIT 1;
         SELECT p."id" INTO decaf_ingredient_id FROM "Product" p WHERE p."companyId"=NEW."companyId" AND p."sku"='MWS-PREP-DECAF' AND p."active"=TRUE LIMIT 1;

         FOR recipe_row IN
           SELECT r."ingredientProductId",r."quantity",r."unit",p."sku" AS ingredient_sku,
             EXISTS(SELECT 1 FROM "PreparationRecipeLine" mc JOIN "Product" mp ON mp."id"=mc."productId" AND mp."companyId"=mc."companyId"
               WHERE mc."companyId"=r."companyId" AND mc."ingredientProductId"=r."ingredientProductId" AND mc."automatic"=FALSE AND mp."sku" LIKE 'MWS-PREP-MILK%') AS is_milk_card
           FROM "PreparationRecipeLine" r JOIN "Product" p ON p."id"=r."ingredientProductId" AND p."companyId"=r."companyId"
           WHERE r."companyId"=NEW."companyId" AND r."productId"=prep_item->>'productId' AND r."automatic"=TRUE AND NOT EXISTS(SELECT 1 FROM "StoreBakingPolicy" bp WHERE bp."companyId"=NEW."companyId" AND bp."storeId"=NEW."storeId" AND bp."productId"=r."productId" AND bp."mode"='BAKED') AND NOT EXISTS(SELECT 1 FROM "StoreBakedBalance" bs WHERE bs."companyId"=NEW."companyId" AND bs."storeId"=NEW."storeId" AND bs."productId"=r."productId" AND bs."enabled"=TRUE)
         LOOP
           IF milk_modifier_id IS NOT NULL AND (recipe_row.ingredient_sku LIKE 'MWS-PREP-MILK%' OR recipe_row.is_milk_card) THEN
             milk_base_qty:=milk_base_qty+recipe_row."quantity";
             -- Κανονικό γάλα: μένει το γάλα και η δόση της συνταγής. Άλλο γάλα: το αντικαθιστά.
             IF NOT recipe_row.is_milk_card OR COALESCE(milk_target_sku,'MWS-PREP-MILK')<>'MWS-PREP-MILK' THEN CONTINUE; END IF;
             milk_own:=TRUE;
           END IF;
           IF ice_target_qty IS NOT NULL AND recipe_row.ingredient_sku='MWS-PREP-ICE' THEN ice_base_qty:=ice_base_qty+recipe_row."quantity";ice_target_ingredient_id:=recipe_row."ingredientProductId";CONTINUE; END IF;
           IF recipe_row.ingredient_sku IN ('MWS-PREP-COFFEE-BEANS','MWS-PREP-DECAF') THEN
             coffee_base_qty:=coffee_base_qty+recipe_row."quantity";
             IF recipe_row.ingredient_sku='MWS-PREP-DECAF' OR decaf_modifier_id IS NOT NULL THEN coffee_base_ingredient_id:=decaf_ingredient_id; ELSE coffee_base_ingredient_id:=recipe_row."ingredientProductId"; END IF;
             CONTINUE;
           END IF;
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(recipe_row."ingredientProductId", NEW."companyId", product_qty * recipe_row."quantity", recipe_row."unit") c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p
           WHERE sp."storeId"=NEW."storeId" AND sp."productId"=recipe_row."ingredientProductId" AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',recipe_row."ingredientProductId",'modifier',NULL,'quantity',consume_qty,'unit',consume_unit,'kind','RECIPE'));
         END LOOP;

         IF coffee_base_qty>0 AND coffee_base_ingredient_id IS NOT NULL THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(coffee_base_ingredient_id, NEW."companyId", product_qty*coffee_base_qty, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=coffee_base_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',coffee_base_ingredient_id,'modifier',decaf_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind',CASE WHEN decaf_modifier_id IS NULL THEN 'RECIPE' ELSE 'MODIFIER_SUBSTITUTION' END));
         END IF;
         IF extra_modifier_id IS NOT NULL AND coffee_base_ingredient_id IS NOT NULL THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(coffee_base_ingredient_id, NEW."companyId", product_qty*9, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=coffee_base_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',coffee_base_ingredient_id,'modifier',extra_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER'));
         END IF;
         -- MODIFIER-ONLY MILK: one selected milk, product-specific ML, one stock write.
         -- Στα κρύα το άλλο γάλα παίρνει τη δόση της συνταγής. Στα ζεστά μένει η δόση του ροφήματος, γιατί το γάλα μηχανής έχει άλλη.
         IF milk_own THEN milk_qty:=0;
         ELSIF milk_qty=0 OR (milk_base_qty>0 AND source_product_sku ~ '(FREDDO|ICED|COLD|FRAPPE)') THEN milk_qty:=milk_base_qty; END IF;
         IF milk_qty>0 AND milk_target_sku IS NOT NULL THEN
           SELECT p."id" INTO milk_target_ingredient_id FROM "Product" p WHERE p."companyId"=NEW."companyId" AND p."sku" IN (milk_target_sku,REPLACE(milk_target_sku,'MWS-PREP-','MWS-PREP-MILK-')) AND p."active"=TRUE ORDER BY (p."sku"=milk_target_sku) DESC LIMIT 1;
           IF milk_target_ingredient_id IS NULL THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό υλικό για το επιλεγμένο γάλα (%).',milk_target_sku USING ERRCODE='P0001'; END IF;
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(milk_target_ingredient_id, NEW."companyId", product_qty*milk_qty, 'ML') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=milk_target_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',milk_target_ingredient_id,'modifier',milk_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER_MILK'));
         END IF;
         IF ice_target_qty IS NOT NULL AND ice_target_ingredient_id IS NOT NULL AND ice_target_qty>0 THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(ice_target_ingredient_id, NEW."companyId", product_qty*ice_target_qty, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=ice_target_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',ice_target_ingredient_id,'modifier',ice_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER_SUBSTITUTION'));
         END IF;

         FOR modifier_json IN SELECT value FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) LOOP
           IF COALESCE(modifier_json->>'id','') = '' OR COALESCE(modifier_json->>'id','') LIKE 'synthetic-%' THEN CONTINUE; END IF;
           FOR modifier_row IN SELECT c."modifierId",c."ingredientProductId",c."quantity",c."unit",c."multiplierMode",g."description" AS group_name,m."description" AS modifier_name,p."sku" AS ingredient_sku FROM "PreparationModifierConsumption" c JOIN "ManagementModifier" m ON m."id"=c."modifierId" AND m."companyId"=c."companyId" JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" JOIN "Product" p ON p."id"=c."ingredientProductId" AND p."companyId"=c."companyId" WHERE c."companyId"=NEW."companyId" AND c."modifierId"=modifier_json->>'id' LOOP
             IF UPPER(modifier_row.group_name)='ΓΑΛΑ' THEN CONTINUE; END IF;
             IF UPPER(modifier_row.group_name)='ΠΑΓΟΣ' OR modifier_row.ingredient_sku LIKE 'MWS-PREP-MILK-%' THEN CONTINUE; END IF;
             IF UPPER(modifier_row.modifier_name) IN ('DECAF','EXTRA ΔΟΣΗ') THEN CONTINUE; END IF;
             SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(modifier_row."ingredientProductId", NEW."companyId", product_qty * modifier_row."quantity", modifier_row."unit") c;
             UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=modifier_row."ingredientProductId" AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
             pending := pending || jsonb_build_array(jsonb_build_object('source',prep_item->>'productId','ingredient',modifier_row."ingredientProductId",'modifier',modifier_row."modifierId",'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER'));
           END LOOP;
         END LOOP;
       END LOOP;

       -- Γενικό υλικό με κάρτα αγοράς στο κατάστημα: απόθεμα, κατανάλωση και κίνηση πάνε στην κάρτα αγοράς.
       linked := '[]'::jsonb;
       FOR pending_item IN SELECT value FROM jsonb_array_elements(pending) LOOP
         SELECT c.card_id,c.quantity,c.unit INTO card_row FROM mws_preparation_stock_card(NEW."companyId",NEW."storeId",pending_item->>'ingredient',(pending_item->>'quantity')::numeric,pending_item->>'unit') c;
         IF card_row.card_id IS NOT NULL THEN
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)+(pending_item->>'quantity')::numeric FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=pending_item->>'ingredient' AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-card_row.quantity FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=card_row.card_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           pending_item:=pending_item||jsonb_build_object('ingredient',card_row.card_id,'quantity',card_row.quantity,'unit',card_row.unit);
         END IF;
         linked := linked || jsonb_build_array(pending_item);
       END LOOP;
       pending := linked;

       -- Το ίδιο υλικό μπορεί να ζητηθεί από δύο γραμμές της παραγγελίας (ίδιο προϊόν, άλλη σημείωση).
       -- Γράφεται μία γραμμή με το άθροισμα, ώστε κατανάλωση, κίνηση και απόθεμα να συμφωνούν.
       INSERT INTO "PreparationStockConsumption" ("id","companyId","storeId","saleId","batchId","sourceProductId","ingredientProductId","modifierId","quantity","unit","kind")
       SELECT gen_random_uuid()::text,NEW."companyId",NEW."storeId",sale_id,batch_id,x->>'source',x->>'ingredient',x->>'modifier',SUM((x->>'quantity')::numeric),MIN(x->>'unit'),x->>'kind'
       FROM jsonb_array_elements(pending) x GROUP BY x->>'source',x->>'ingredient',x->>'modifier',x->>'kind' ON CONFLICT DO NOTHING;

       UPDATE "StorePreparationBatch" SET "status"='CONSUMED',"saleId"=sale_id,"consumedAt"=NOW() WHERE "id"=batch_id AND ("status"='SENT' OR "status"='READY');
     END IF;
   END LOOP;
   RETURN NEW;
 END;
 $$ LANGUAGE plpgsql;
 `);
 await replaceTriggerIfChanged(prisma,`DROP TRIGGER IF EXISTS "mws_consume_preparation_stock_after_pos_sale" ON "StoreOperatorAudit"`,`CREATE TRIGGER "mws_consume_preparation_stock_after_pos_sale" AFTER INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION mws_consume_preparation_stock_from_pos_audit()`,{lockTimeout:"3s"});
 preparationBatchReady=true;
}

router.get("/stores/:storeId/modifiers",async(req,res,next)=>{try{assertStore(req,req.params.storeId);await storeFor(req,req.params.storeId);await ensurePreparationBatchTable();const productId=String(req.query.productId||"").trim();let groups=[];if(productId){groups=await prisma.$queryRaw`
 SELECT g."id",g."description",pg."required",pg."minSelections",pg."maxSelections",pg."sequence",
 COALESCE(json_agg(json_build_object('id',m."id",'description',m."description",'price',m."price") ORDER BY m."sequence",m."description") FILTER (WHERE m."id" IS NOT NULL AND m."active"=true),'[]') AS "items"
 FROM "PreparationProductModifierGroup" pg JOIN "ManagementModifierGroup" g ON g."id"=pg."groupId" AND g."companyId"=pg."companyId" AND g."active"=true LEFT JOIN "ManagementModifier" m ON m."groupId"=g."id" AND m."companyId"=g."companyId" AND m."active"=true
 WHERE pg."companyId"=${req.user.companyId} AND pg."productId"=${productId} GROUP BY g."id",g."description",pg."required",pg."minSelections",pg."maxSelections",pg."sequence" ORDER BY pg."sequence",g."description"`;}else{groups=await prisma.$queryRaw`
 SELECT g."id",g."description",false AS "required",0 AS "minSelections",1 AS "maxSelections",0 AS "sequence",COALESCE(json_agg(json_build_object('id',m."id",'description',m."description",'price',m."price") ORDER BY m."sequence",m."description") FILTER (WHERE m."id" IS NOT NULL AND m."active"=true),'[]') AS "items" FROM "ManagementModifierGroup" g LEFT JOIN "ManagementModifier" m ON m."groupId"=g."id" AND m."companyId"=g."companyId" AND m."active"=true WHERE g."companyId"=${req.user.companyId} AND g."active"=true GROUP BY g."id",g."description" ORDER BY g."description"`;}
 const resolved=await resolveModifierInventoryPrices(prisma,req.user.companyId,req.params.storeId,groups.flatMap(g=>g.items||[]));
 const resolvedById=new Map(resolved.map(x=>[x.id,x]));groups=groups.map(g=>({...g,items:(g.items||[]).map(x=>resolvedById.get(x.id)||x)}));
 // «ΓΑΛΑ 0%» φαίνεται μόνο στα καταστήματα που έχουν συνδέσει κάρτα αγοράς.
 if(groups.some(g=>(g.items||[]).some(x=>x.description==="ΓΑΛΑ 0%"))&&!(await prisma.$queryRaw`SELECT r."id" FROM "PreparationRecipeLine" r JOIN "Product" m ON m."id"=r."productId" AND m."companyId"=r."companyId" AND m."sku"='MWS-PREP-MILK-0' JOIN "StoreProduct" sp ON sp."productId"=r."ingredientProductId" AND sp."storeId"=${req.params.storeId} AND sp."active"=TRUE WHERE r."companyId"=${req.user.companyId} AND r."automatic"=FALSE LIMIT 1`).length)groups=groups.map(g=>({...g,items:g.items.filter(x=>x.description!=="ΓΑΛΑ 0%")}));
 const settings=productId?(await prisma.$queryRaw`SELECT "preparationEnabled","environmentalFee","productionStation","autoPrint" FROM "PreparationProductSettings" WHERE "companyId"=${req.user.companyId} AND "productId"=${productId} LIMIT 1`)[0]:null;
 res.json({productId:productId||null,settings:settings?{...settings,environmentalFee:money(settings.environmentalFee)}:null,groups:groups.map(g=>({...g,minSelections:Number(g.minSelections||0),maxSelections:Number(g.maxSelections||1),sequence:Number(g.sequence||0),items:(g.items||[]).map(x=>({...x,price:money(x.price)}))}))});
 }catch(e){next(e)}});

const preparationSchema=z.object({requestId:z.string().uuid().optional(),lifecycleGeneration:z.string().regex(/^(0|[1-9][0-9]{0,18})$/).optional(),items:z.array(z.object({productId:z.string().min(1),quantity:z.coerce.number().positive().max(999),note:z.string().trim().max(1000).optional().nullable(),allergens:z.array(z.string().trim().max(80)).max(14).optional().default([]),modifiers:z.array(z.object({id:z.string().min(1),description:z.string().trim().max(200).optional().default(""),price:z.coerce.number().min(-9999).max(9999).optional().default(0)})).max(30).optional().default([])})).min(1).max(100),note:z.string().trim().max(1000).optional().nullable(),priority:z.enum(["NORMAL","DOCTOR","NURSE","STAFF"]).optional().default("NORMAL"),productionStation:z.string().trim().min(1).max(120).optional().default("ΠΑΡΑΓΩΓΗ")});
router.post("/stores/:storeId/preparation",async(req,res,next)=>{try{assertStore(req,req.params.storeId);const store=await storeFor(req,req.params.storeId),body=preparationSchema.parse(req.body||{});await ensurePreparationBatchTable();const productIds=[...new Set(body.items.map(x=>x.productId))];const products=await prisma.$queryRaw`SELECT p."id",p."name",p."sku" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${store.id} AND sp."active"=true JOIN "PreparationProductSettings" ps ON ps."companyId"=p."companyId" AND ps."productId"=p."id" AND ps."preparationEnabled"=true WHERE p."companyId"=${req.user.companyId} AND p."active"=true AND p."id"=ANY(${productIds}::text[])`;if(products.length!==productIds.length)return res.status(400).json({error:"Ένα ή περισσότερα προϊόντα δεν είναι ενεργά για παρασκευή στο κατάστημα."});const realModifierIds=[...new Set(body.items.flatMap(x=>x.modifiers||[]).map(x=>x.id).filter(id=>!id.startsWith("synthetic-")))];if(realModifierIds.length){const valid=await prisma.$queryRaw`SELECT "id" FROM "ManagementModifier" WHERE "companyId"=${req.user.companyId} AND "active"=true AND "id"=ANY(${realModifierIds}::text[])`;if(valid.length!==realModifierIds.length)return res.status(400).json({error:"Ένα ή περισσότερα Modifiers δεν είναι ενεργά στην εταιρεία."});}const result=await productionPrinting.dispatch({companyId:req.user.companyId,storeId:store.id,requestId:body.requestId,body,products,operatorName:req.user.fullName||req.user.name||"Πωλητής",operatorId:req.user.id||null,validate:tx=>validatePreparationInventoryPrices(tx,req.user.companyId,store.id,body.items)});res.status(result.replayed?200:201).json(result);}catch(e){if(e?.name==="ZodError")return res.status(400).json({error:"Έλεγξε τα προϊόντα και τις επιλογές παρασκευής.",details:e.issues});next(e)}});

export default router;
