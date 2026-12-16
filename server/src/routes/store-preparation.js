import {productionPrinting} from "./production-printers.js";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";

import {resolveModifierInventoryPrices,validatePreparationInventoryPrices} from "../lib/modifier-inventory-price.js";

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
 await prisma.$executeRawUnsafe(`ALTER TABLE "StorePreparationBatch" ADD COLUMN IF NOT EXISTS "consumptionEvidence" JSONB`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationSaleConsumption" ("companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"saleId" TEXT NOT NULL,"batchIds" TEXT[] NOT NULL,PRIMARY KEY ("companyId","storeId","saleId"))`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StorePreparationBatch_scope_sale_idx" ON "StorePreparationBatch"("companyId","storeId","saleId") WHERE "saleId" IS NOT NULL`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StorePreparationBatch_store_created_idx" ON "StorePreparationBatch"("storeId","createdAt" DESC)`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationStockConsumption" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"saleId" TEXT NOT NULL,"batchId" TEXT NOT NULL,"sourceProductId" TEXT NOT NULL,"ingredientProductId" TEXT NOT NULL,"modifierId" TEXT,"quantity" NUMERIC(14,4) NOT NULL,"unit" TEXT NOT NULL DEFAULT 'PCS',"kind" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PreparationStockConsumption_sale_idx" ON "PreparationStockConsumption"("companyId","storeId","saleId")`);
 await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PreparationStockConsumption_once_idx" ON "PreparationStockConsumption"("batchId","sourceProductId","ingredientProductId",COALESCE("modifierId",''),"kind")`);
 await prisma.$executeRawUnsafe(`
   CREATE OR REPLACE FUNCTION mws_preparation_stock_quantity(
     ingredient_id TEXT, company_id TEXT, recipe_quantity NUMERIC, recipe_unit TEXT
   ) RETURNS TABLE (quantity NUMERIC, unit TEXT) AS $$
   DECLARE stock_unit TEXT;
   BEGIN
     SELECT p."unit" INTO stock_unit FROM "Product" p
       WHERE p."id"=ingredient_id AND p."companyId"=company_id;
     IF recipe_quantity IS NULL OR recipe_quantity < 0 OR recipe_quantity = 'NaN'::numeric OR
        recipe_quantity = 'Infinity'::numeric THEN
       RAISE EXCEPTION 'Μη έγκυρη ποσότητα υλικού παρασκευής (%).',ingredient_id USING ERRCODE='P0001';
     END IF;
     IF stock_unit IS NULL OR recipe_unit IS NULL OR
        (recipe_unit <> stock_unit AND NOT ((recipe_unit='GR' AND stock_unit='KG') OR (recipe_unit='ML' AND stock_unit='LITER'))) THEN
       RAISE EXCEPTION 'Ασυμφωνία μονάδας αποθέματος και συνταγής (%).',ingredient_id USING ERRCODE='P0001';
     END IF;
     RETURN QUERY SELECT CASE
       WHEN recipe_unit='GR' AND stock_unit='KG' THEN ROUND(recipe_quantity/1000,4)
       WHEN recipe_unit='ML' AND stock_unit='LITER' THEN ROUND(recipe_quantity/1000,4)
       ELSE ROUND(recipe_quantity,4)
     END, stock_unit;
   END;
   $$ LANGUAGE plpgsql STABLE
 `);
 await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION mws_record_preparation_stock_movement() RETURNS trigger AS $$ BEGIN INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","sourceType","sourceId","note","createdByUserId") VALUES (gen_random_uuid()::text,NEW."storeId",NEW."ingredientProductId",'RECIPE_CONSUMPTION',-NEW."quantity",'POS_PREPARATION',NEW."saleId",'Κατανάλωση συνταγής / modifier από ολοκληρωμένη πώληση POS',NULL); RETURN NEW; END; $$ LANGUAGE plpgsql`);
 await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "mws_record_preparation_stock_movement_after_insert" ON "PreparationStockConsumption"`);
 await prisma.$executeRawUnsafe(`CREATE TRIGGER "mws_record_preparation_stock_movement_after_insert" AFTER INSERT ON "PreparationStockConsumption" FOR EACH ROW EXECUTE FUNCTION mws_record_preparation_stock_movement()`);
 await prisma.$executeRawUnsafe(`
 CREATE OR REPLACE FUNCTION mws_consume_preparation_stock_from_pos_audit() RETURNS trigger AS $$
 DECLARE
   sale_id TEXT;
   requested_batch_ids TEXT[];
   existing_batch_ids TEXT[];
   witnessed_batch_ids TEXT[];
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
   pending_consumption JSONB;
   ledger_evidence JSONB;
 BEGIN
   IF NEW."eventType" <> 'POS_SALE_COMPLETED' THEN RETURN NEW; END IF;
   sale_id := COALESCE(NEW."details"->>'saleId','');
   IF BTRIM(sale_id) = '' THEN
     IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) x
                WHERE COALESCE(x->>'overrideReason','') LIKE 'PREPARATION:%') THEN
       RAISE EXCEPTION 'Λείπει το αναγνωριστικό πώλησης για παρασκευή.' USING ERRCODE='P0001';
     END IF;
     RETURN NEW;
   END IF;

   -- Serialize the scoped sale independently of batch order. Record the complete
   -- set once; no replay can omit or append a batch, including recipe-free batches.
   PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(NEW."companyId",NEW."storeId",sale_id)::text,0));
   IF EXISTS (
     SELECT 1 FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) x
     WHERE COALESCE(x->>'overrideReason','') LIKE 'PREPARATION:%' AND
       (split_part(x->>'overrideReason',':',2)='' OR x->>'overrideReason' IS DISTINCT FROM 'PREPARATION:'||split_part(x->>'overrideReason',':',2))
   ) THEN RAISE EXCEPTION 'Λείπει η παραγγελία παρασκευής.' USING ERRCODE='P0001'; END IF;
   SELECT COALESCE(array_agg(DISTINCT split_part(x->>'overrideReason',':',2) ORDER BY split_part(x->>'overrideReason',':',2)),ARRAY[]::text[])
   INTO requested_batch_ids
   FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) x
   WHERE COALESCE(x->>'overrideReason','') LIKE 'PREPARATION:%';
   SELECT "batchIds" INTO witnessed_batch_ids FROM "PreparationSaleConsumption"
     WHERE "companyId"=NEW."companyId" AND "storeId"=NEW."storeId" AND "saleId"=sale_id FOR UPDATE;
   SELECT COALESCE(array_agg("id" ORDER BY "id"),ARRAY[]::text[]) INTO existing_batch_ids
     FROM "StorePreparationBatch" WHERE "companyId"=NEW."companyId" AND "storeId"=NEW."storeId" AND "saleId"=sale_id;
   IF witnessed_batch_ids IS NOT NULL THEN
     IF witnessed_batch_ids IS DISTINCT FROM requested_batch_ids OR witnessed_batch_ids IS DISTINCT FROM existing_batch_ids
        OR EXISTS (SELECT 1 FROM "StorePreparationBatch" WHERE "id"=ANY(witnessed_batch_ids) AND "status" IS DISTINCT FROM 'CONSUMED')
        OR EXISTS (SELECT 1 FROM "PreparationStockConsumption" l WHERE l."companyId"=NEW."companyId" AND l."storeId"=NEW."storeId" AND l."saleId"=sale_id AND NOT (l."batchId"=ANY(witnessed_batch_ids))) THEN
       RAISE EXCEPTION 'Η πλήρης λίστα παρασκευών της πώλησης δεν συμφωνεί με το ιστορικό.' USING ERRCODE='P0001';
     END IF;
   ELSIF cardinality(existing_batch_ids)>0 OR
      EXISTS (SELECT 1 FROM "PreparationStockConsumption" WHERE "companyId"=NEW."companyId" AND "storeId"=NEW."storeId" AND "saleId"=sale_id)
      OR EXISTS (SELECT 1 FROM "StockMovement" WHERE "storeId"=NEW."storeId" AND "sourceId"=sale_id AND "movementType"='RECIPE_CONSUMPTION' AND "sourceType"='POS_PREPARATION') THEN
     RAISE EXCEPTION 'Λείπει το πλήρες τεκμήριο παρασκευών της πώλησης.' USING ERRCODE='P0001';
   END IF;
   IF cardinality(requested_batch_ids)=0 THEN RETURN NEW; END IF;
   -- Acquire all batch locks in canonical order and validate each distinct batch once.
   FOREACH batch_id IN ARRAY requested_batch_ids LOOP
       SELECT * INTO batch_row FROM "StorePreparationBatch"
       WHERE "id"=batch_id AND "companyId"=NEW."companyId" AND "storeId"=NEW."storeId"
       FOR UPDATE;
       IF NOT FOUND THEN
         RAISE EXCEPTION 'Δεν βρέθηκε παραγγελία παρασκευής στο κατάστημα.' USING ERRCODE='P0001';
       END IF;
       -- A consumed batch may replay only the same sale, and only with the same
       -- prepared product quantities. Validate the incoming audit before skipping stock.
       IF (batch_row."status" NOT IN ('SENT','READY') AND
           (batch_row."status" IS DISTINCT FROM 'CONSUMED' OR batch_row."saleId" IS DISTINCT FROM sale_id)) OR batch_row."status" IS NULL THEN
         RAISE EXCEPTION 'Η παραγγελία παρασκευής δεν είναι διαθέσιμη για αυτή την πώληση.' USING ERRCODE='P0001';
       END IF;

       IF batch_row."status" IN ('SENT','READY') AND
          (batch_row."saleId" IS NOT NULL OR batch_row."consumedAt" IS NOT NULL OR batch_row."consumptionEvidence" IS NOT NULL) THEN
         RAISE EXCEPTION 'Η μη καταναλωμένη παρασκευή φέρει παλιό τεκμήριο πώλησης.' USING ERRCODE='P0001';
       END IF;

       -- Restored and replayed lines must be individually positive and finite, not
       -- merely net-equal after silently discarding malformed lines.
       IF EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(batch_row."itemsJson",'[]'::jsonb)) x
         WHERE COALESCE((x->>'quantity')::numeric,0)<=0 OR (x->>'quantity')::numeric IN ('NaN'::numeric,'Infinity'::numeric)
       ) OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(NEW."details"->'items','[]'::jsonb)) x
         WHERE CASE WHEN COALESCE(x->>'overrideReason','')='PREPARATION:'||batch_id THEN
           COALESCE((x->>'quantity')::numeric,0)<=0 OR (x->>'quantity')::numeric IN ('NaN'::numeric,'Infinity'::numeric)
         ELSE FALSE END
       ) THEN
         RAISE EXCEPTION 'Η ποσότητα γραμμής παρασκευής πρέπει να είναι θετική και πεπερασμένη.' USING ERRCODE='P0001';
       END IF;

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
       -- A restored pre-consumption batch carrying any ledger entry has an
       -- ambiguous stock history, even if its key differs from the current recipe.
       -- For a consumed replay check the stored ledger identity and quantity without
       -- recalculating a historical sale from today's potentially changed recipes.
       IF EXISTS (
         SELECT 1 FROM "PreparationStockConsumption" l WHERE l."batchId"=batch_id AND
           (batch_row."status" IS DISTINCT FROM 'CONSUMED' OR
            l."companyId" IS DISTINCT FROM NEW."companyId" OR
            l."storeId" IS DISTINCT FROM NEW."storeId" OR
            l."saleId" IS DISTINCT FROM sale_id OR
            l."quantity" IS NULL OR l."quantity"<=0 OR l."quantity" IN ('NaN'::numeric,'Infinity'::numeric) OR
            NOT EXISTS (SELECT 1 FROM jsonb_array_elements(batch_row."itemsJson") x WHERE x->>'productId'=l."sourceProductId"))
       ) THEN
         RAISE EXCEPTION 'Ασυνεπές ιστορικό κατανάλωσης παρασκευής.' USING ERRCODE='P0001';
       END IF;
       IF batch_row."status"='CONSUMED' THEN
         -- A transaction-time witness distinguishes empty recipes from missing history.
         -- Legacy NULL evidence is unresolved, never backfilled from a potentially partial restore.
         SELECT COALESCE(jsonb_agg(jsonb_build_object('id',l."id",'sourceProductId',l."sourceProductId",
           'ingredientProductId',l."ingredientProductId",'modifierId',l."modifierId",'quantity',l."quantity",
           'unit',l."unit",'kind',l."kind") ORDER BY l."id"),'[]'::jsonb) INTO ledger_evidence
         FROM "PreparationStockConsumption" l WHERE l."batchId"=batch_id;
         IF batch_row."consumptionEvidence" IS DISTINCT FROM ledger_evidence OR EXISTS (
           SELECT 1 FROM (
             SELECT "ingredientProductId" AS product_id,"quantity",COUNT(*) AS n
             FROM "PreparationStockConsumption" WHERE "companyId"=NEW."companyId" AND "storeId"=NEW."storeId" AND "saleId"=sale_id
             GROUP BY "ingredientProductId","quantity"
           ) l FULL OUTER JOIN (
             SELECT "productId" AS product_id,-"quantity" AS "quantity",COUNT(*) AS n
             FROM "StockMovement" WHERE "storeId"=NEW."storeId" AND "sourceId"=sale_id AND
               "movementType"='RECIPE_CONSUMPTION' AND "sourceType"='POS_PREPARATION'
             GROUP BY "productId","quantity"
           ) m USING(product_id,"quantity") WHERE l.n IS DISTINCT FROM m.n
         ) THEN
           RAISE EXCEPTION 'Λείπει τεκμήριο ή υπάρχει ασυμφωνία ιστορικού κατανάλωσης παρασκευής.' USING ERRCODE='P0001';
         END IF;
         CONTINUE;
       END IF;

       -- One batch can contain several lines for the same product (different notes/modifiers).
       -- Stage ledger rows so the final unique key records the total of every stock decrement.
       pending_consumption := '[]'::jsonb;
       FOR prep_item IN SELECT value FROM jsonb_array_elements(COALESCE(batch_row."itemsJson",'[]'::jsonb)) LOOP
         product_qty := GREATEST(0,COALESCE((prep_item->>'quantity')::numeric,0));
         IF product_qty <= 0 THEN CONTINUE; END IF;

         source_product_sku:=NULL;milk_qty:=0;
         SELECT p."sku" INTO source_product_sku FROM "Product" p WHERE p."id"=prep_item->>'productId' AND p."companyId"=NEW."companyId" AND p."active"=TRUE LIMIT 1;
         IF NOT FOUND THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό εταιρικό προϊόν παρασκευής.' USING ERRCODE='P0001'; END IF;
         -- Restored modifiers must still belong to active scoped catalogue groups.
         IF EXISTS (
           SELECT 1 FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) j
           WHERE COALESCE(j->>'id','') NOT LIKE 'synthetic-%'
             AND NOT EXISTS (
               SELECT 1 FROM "ManagementModifier" m JOIN "ManagementModifierGroup" g
                 ON g."id"=m."groupId" AND g."companyId"=m."companyId"
               WHERE m."id"=j->>'id' AND m."companyId"=NEW."companyId" AND m."active"=TRUE AND g."active"=TRUE
             )
         ) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό εταιρικό modifier παρασκευής.' USING ERRCODE='P0001'; END IF;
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

         milk_modifier_id:=NULL;milk_target_ingredient_id:=NULL;milk_target_sku:=NULL;milk_target_unit:='ML';milk_fallback_qty:=NULL;milk_base_qty:=0;
         SELECT m."id",CASE UPPER(TRIM(m."description"))
           WHEN 'ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK' WHEN 'ΦΡΕΣΚΟ ΓΑΛΑ' THEN 'MWS-PREP-MILK' WHEN 'ΓΑΛΑ ΦΡΕΣΚΟ' THEN 'MWS-PREP-MILK'
           WHEN 'ΓΑΛΑ ΕΒΑΠΟΡΕ' THEN 'MWS-PREP-MILK-EVAP' WHEN 'ΧΩΡΙΣ ΛΑΚΤΟΖΗ' THEN 'MWS-PREP-MILK-LF'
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
           SELECT r."ingredientProductId",r."quantity",r."unit",p."sku" AS ingredient_sku,p."id" AS ingredient_id,p."active" AS ingredient_active
           FROM "PreparationRecipeLine" r LEFT JOIN "Product" p ON p."id"=r."ingredientProductId" AND p."companyId"=r."companyId"
           WHERE r."companyId"=NEW."companyId" AND r."productId"=prep_item->>'productId' AND r."automatic"=TRUE AND NOT EXISTS(SELECT 1 FROM "StoreBakingPolicy" bp WHERE bp."companyId"=NEW."companyId" AND bp."storeId"=NEW."storeId" AND bp."productId"=r."productId" AND bp."mode"='BAKED') AND NOT EXISTS(SELECT 1 FROM "StoreBakedBalance" bs WHERE bs."companyId"=NEW."companyId" AND bs."storeId"=NEW."storeId" AND bs."productId"=r."productId" AND bs."enabled"=TRUE)
         LOOP
           IF recipe_row.ingredient_id IS NULL OR recipe_row.ingredient_active IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό εταιρικό υλικό συνταγής (%).',recipe_row."ingredientProductId" USING ERRCODE='P0001'; END IF;
           IF recipe_row."quantity" IS NULL OR recipe_row."quantity" < 0 OR recipe_row."quantity" = 'NaN'::numeric THEN
             RAISE EXCEPTION 'Μη έγκυρη ποσότητα υλικού συνταγής (%).',recipe_row."ingredientProductId" USING ERRCODE='P0001';
           END IF;
           IF milk_modifier_id IS NOT NULL AND recipe_row.ingredient_sku LIKE 'MWS-PREP-MILK%' AND recipe_row."unit" IS DISTINCT FROM 'ML' THEN
             RAISE EXCEPTION 'Ασυμφωνία μονάδας γάλακτος παρασκευής.' USING ERRCODE='P0001';
           END IF;
           IF (ice_target_qty IS NOT NULL AND recipe_row.ingredient_sku='MWS-PREP-ICE' OR recipe_row.ingredient_sku IN ('MWS-PREP-COFFEE-BEANS','MWS-PREP-DECAF')) AND recipe_row."unit" IS DISTINCT FROM 'GR' THEN
             RAISE EXCEPTION 'Ασυμφωνία μονάδας καφέ/πάγου παρασκευής.' USING ERRCODE='P0001';
           END IF;
           IF milk_modifier_id IS NOT NULL AND recipe_row.ingredient_sku LIKE 'MWS-PREP-MILK%' THEN milk_base_qty:=milk_base_qty+recipe_row."quantity";CONTINUE; END IF;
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
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=recipe_row."ingredientProductId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',recipe_row."ingredientProductId" USING ERRCODE='P0001'; END IF;
           pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',recipe_row."ingredientProductId",'modifierId',NULL,'quantity',consume_qty,'unit',consume_unit,'kind','RECIPE'));
         END LOOP;

         IF coffee_base_qty>0 AND coffee_base_ingredient_id IS NULL THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό υλικό για τον επιλεγμένο καφέ.' USING ERRCODE='P0001'; END IF;
         IF coffee_base_qty>0 AND coffee_base_ingredient_id IS NOT NULL THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(coffee_base_ingredient_id, NEW."companyId", product_qty*coffee_base_qty, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=coffee_base_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=coffee_base_ingredient_id AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',coffee_base_ingredient_id USING ERRCODE='P0001'; END IF;
           pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',coffee_base_ingredient_id,'modifierId',decaf_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind',CASE WHEN decaf_modifier_id IS NULL THEN 'RECIPE' ELSE 'MODIFIER_SUBSTITUTION' END));
         END IF;
         IF extra_modifier_id IS NOT NULL AND coffee_base_ingredient_id IS NOT NULL THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(coffee_base_ingredient_id, NEW."companyId", product_qty*9, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=coffee_base_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=coffee_base_ingredient_id AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',coffee_base_ingredient_id USING ERRCODE='P0001'; END IF;
           pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',coffee_base_ingredient_id,'modifierId',extra_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER'));
         END IF;
         -- MODIFIER-ONLY MILK: one selected milk, product-specific ML, one stock write.
         IF milk_qty>0 AND milk_target_sku IS NOT NULL THEN
           SELECT p."id" INTO milk_target_ingredient_id FROM "Product" p WHERE p."companyId"=NEW."companyId" AND p."sku"=milk_target_sku AND p."active"=TRUE LIMIT 1;
           IF milk_target_ingredient_id IS NULL THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό υλικό για το επιλεγμένο γάλα (%).',milk_target_sku USING ERRCODE='P0001'; END IF;
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(milk_target_ingredient_id, NEW."companyId", product_qty*milk_qty, 'ML') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=milk_target_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=milk_target_ingredient_id AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',milk_target_ingredient_id USING ERRCODE='P0001'; END IF;
           pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',milk_target_ingredient_id,'modifierId',milk_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER_MILK'));
         END IF;
         IF ice_target_qty IS NOT NULL AND ice_target_ingredient_id IS NOT NULL AND ice_target_qty>0 THEN
           SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(ice_target_ingredient_id, NEW."companyId", product_qty*ice_target_qty, 'GR') c;
           UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=ice_target_ingredient_id AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=ice_target_ingredient_id AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',ice_target_ingredient_id USING ERRCODE='P0001'; END IF;
           pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',ice_target_ingredient_id,'modifierId',ice_modifier_id,'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER_SUBSTITUTION'));
         END IF;

         FOR modifier_json IN SELECT value FROM jsonb_array_elements(COALESCE(prep_item->'modifiers','[]'::jsonb)) LOOP
           IF COALESCE(modifier_json->>'id','') = '' OR COALESCE(modifier_json->>'id','') LIKE 'synthetic-%' THEN CONTINUE; END IF;
           FOR modifier_row IN SELECT c."modifierId",c."ingredientProductId",c."quantity",c."unit",c."multiplierMode",g."description" AS group_name,m."description" AS modifier_name,p."sku" AS ingredient_sku,p."id" AS ingredient_id,p."active" AS ingredient_active FROM "PreparationModifierConsumption" c JOIN "ManagementModifier" m ON m."id"=c."modifierId" AND m."companyId"=c."companyId" JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" LEFT JOIN "Product" p ON p."id"=c."ingredientProductId" AND p."companyId"=c."companyId" WHERE c."companyId"=NEW."companyId" AND c."modifierId"=modifier_json->>'id' LOOP
             IF UPPER(modifier_row.group_name)='ΓΑΛΑ' THEN CONTINUE; END IF;
             IF UPPER(modifier_row.group_name)='ΠΑΓΟΣ' OR modifier_row.ingredient_sku LIKE 'MWS-PREP-MILK-%' THEN CONTINUE; END IF;
             IF UPPER(modifier_row.modifier_name) IN ('DECAF','EXTRA ΔΟΣΗ') THEN CONTINUE; END IF;
             IF modifier_row.ingredient_id IS NULL OR modifier_row.ingredient_active IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό εταιρικό υλικό modifier (%).',modifier_row."ingredientProductId" USING ERRCODE='P0001'; END IF;
             SELECT c.quantity, c.unit INTO consume_qty, consume_unit
             FROM mws_preparation_stock_quantity(modifier_row."ingredientProductId", NEW."companyId", product_qty * modifier_row."quantity", modifier_row."unit") c;
             UPDATE "StoreProduct" sp SET "currentStock"=COALESCE(sp."currentStock",0)-consume_qty FROM "Product" p WHERE sp."storeId"=NEW."storeId" AND sp."productId"=modifier_row."ingredientProductId" AND sp."active"=TRUE AND p."id"=sp."productId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE;
           IF NOT FOUND AND EXISTS (SELECT 1 FROM "Product" p WHERE p."id"=modifier_row."ingredientProductId" AND p."companyId"=NEW."companyId" AND p."trackStock"=TRUE) THEN RAISE EXCEPTION 'Δεν βρέθηκε ενεργό απόθεμα καταστήματος για υλικό παρασκευής (%).',modifier_row."ingredientProductId" USING ERRCODE='P0001'; END IF;
             pending_consumption := pending_consumption || jsonb_build_array(jsonb_build_object('sourceProductId',prep_item->>'productId','ingredientProductId',modifier_row."ingredientProductId",'modifierId',modifier_row."modifierId",'quantity',consume_qty,'unit',consume_unit,'kind','MODIFIER'));
           END LOOP;
         END LOOP;
       END LOOP;

       -- A mismatched unit under the same ledger key cannot be silently merged.
       IF EXISTS (
         SELECT 1 FROM jsonb_to_recordset(pending_consumption) AS r("sourceProductId" TEXT,"ingredientProductId" TEXT,"modifierId" TEXT,quantity NUMERIC,unit TEXT,kind TEXT)
         GROUP BY r."sourceProductId",r."ingredientProductId",r."modifierId",r.kind HAVING COUNT(DISTINCT r.unit)>1
       ) THEN RAISE EXCEPTION 'Ασυμφωνία μονάδων κατανάλωσης παρασκευής.' USING ERRCODE='P0001'; END IF;
       -- Batch status/row lock ensure idempotent replay. A stale/conflicting ledger
       -- now rolls back instead of allowing an unrecorded stock decrement.
       INSERT INTO "PreparationStockConsumption" ("id","companyId","storeId","saleId","batchId","sourceProductId","ingredientProductId","modifierId","quantity","unit","kind")
       SELECT gen_random_uuid()::text,NEW."companyId",NEW."storeId",sale_id,batch_id,r."sourceProductId",r."ingredientProductId",r."modifierId",SUM(r.quantity),r.unit,r.kind
       FROM jsonb_to_recordset(pending_consumption) AS r("sourceProductId" TEXT,"ingredientProductId" TEXT,"modifierId" TEXT,quantity NUMERIC,unit TEXT,kind TEXT)
       GROUP BY r."sourceProductId",r."ingredientProductId",r."modifierId",r.unit,r.kind;

       SELECT COALESCE(jsonb_agg(jsonb_build_object('id',l."id",'sourceProductId',l."sourceProductId",
           'ingredientProductId',l."ingredientProductId",'modifierId',l."modifierId",'quantity',l."quantity",
           'unit',l."unit",'kind',l."kind") ORDER BY l."id"),'[]'::jsonb) INTO ledger_evidence
         FROM "PreparationStockConsumption" l WHERE l."batchId"=batch_id;
       UPDATE "StorePreparationBatch" SET "status"='CONSUMED',"saleId"=sale_id,"consumedAt"=NOW(),"consumptionEvidence"=ledger_evidence WHERE "id"=batch_id AND ("status"='SENT' OR "status"='READY');
   END LOOP;
   INSERT INTO "PreparationSaleConsumption" ("companyId","storeId","saleId","batchIds")
     VALUES (NEW."companyId",NEW."storeId",sale_id,requested_batch_ids) ON CONFLICT DO NOTHING;
   RETURN NEW;
 END;
 $$ LANGUAGE plpgsql;
 `);
 await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "mws_consume_preparation_stock_after_pos_sale" ON "StoreOperatorAudit"`);
 await prisma.$executeRawUnsafe(`CREATE TRIGGER "mws_consume_preparation_stock_after_pos_sale" AFTER INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION mws_consume_preparation_stock_from_pos_audit()`);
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
 const settings=productId?(await prisma.$queryRaw`SELECT "preparationEnabled","environmentalFee","productionStation","autoPrint" FROM "PreparationProductSettings" WHERE "companyId"=${req.user.companyId} AND "productId"=${productId} LIMIT 1`)[0]:null;
 res.json({productId:productId||null,settings:settings?{...settings,environmentalFee:money(settings.environmentalFee)}:null,groups:groups.map(g=>({...g,minSelections:Number(g.minSelections||0),maxSelections:Number(g.maxSelections||1),sequence:Number(g.sequence||0),items:(g.items||[]).map(x=>({...x,price:money(x.price)}))}))});
 }catch(e){next(e)}});

const preparationSchema=z.object({requestId:z.string().uuid().optional(),lifecycleGeneration:z.string().regex(/^(0|[1-9][0-9]{0,18})$/).optional(),items:z.array(z.object({productId:z.string().min(1),quantity:z.coerce.number().positive().max(999),note:z.string().trim().max(1000).optional().nullable(),allergens:z.array(z.string().trim().max(80)).max(14).optional().default([]),modifiers:z.array(z.object({id:z.string().min(1),description:z.string().trim().max(200).optional().default(""),price:z.coerce.number().min(-9999).max(9999).optional().default(0)})).max(30).optional().default([])})).min(1).max(100),note:z.string().trim().max(1000).optional().nullable(),priority:z.enum(["NORMAL","DOCTOR","NURSE","STAFF"]).optional().default("NORMAL"),productionStation:z.string().trim().min(1).max(120).optional().default("ΠΑΡΑΓΩΓΗ")});
router.post("/stores/:storeId/preparation",async(req,res,next)=>{try{assertStore(req,req.params.storeId);const store=await storeFor(req,req.params.storeId),body=preparationSchema.parse(req.body||{});await ensurePreparationBatchTable();const productIds=[...new Set(body.items.map(x=>x.productId))];const products=await prisma.$queryRaw`SELECT p."id",p."name",p."sku" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${store.id} AND sp."active"=true JOIN "PreparationProductSettings" ps ON ps."companyId"=p."companyId" AND ps."productId"=p."id" AND ps."preparationEnabled"=true WHERE p."companyId"=${req.user.companyId} AND p."active"=true AND p."id"=ANY(${productIds}::text[])`;if(products.length!==productIds.length)return res.status(400).json({error:"Ένα ή περισσότερα προϊόντα δεν είναι ενεργά για παρασκευή στο κατάστημα."});const realModifierIds=[...new Set(body.items.flatMap(x=>x.modifiers||[]).map(x=>x.id).filter(id=>!id.startsWith("synthetic-")))];if(realModifierIds.length){const valid=await prisma.$queryRaw`SELECT "id" FROM "ManagementModifier" WHERE "companyId"=${req.user.companyId} AND "active"=true AND "id"=ANY(${realModifierIds}::text[])`;if(valid.length!==realModifierIds.length)return res.status(400).json({error:"Ένα ή περισσότερα Modifiers δεν είναι ενεργά στην εταιρεία."});}const result=await productionPrinting.dispatch({companyId:req.user.companyId,storeId:store.id,requestId:body.requestId,body,products,operatorName:req.user.fullName||req.user.name||"Πωλητής",operatorId:req.user.id||null,validate:tx=>validatePreparationInventoryPrices(tx,req.user.companyId,store.id,body.items)});res.status(result.replayed?200:201).json(result);}catch(e){if(e?.name==="ZodError")return res.status(400).json({error:"Έλεγξε τα προϊόντα και τις επιλογές παρασκευής.",details:e.issues});next(e)}});

export default router;
