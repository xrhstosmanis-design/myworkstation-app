import {lifecycleDemoSeedDisabled,lifecycleDemoSeedExclusions} from "./services/store-lifecycle-demo-seed.js";
import {applyDailyRegulatedOnlinePrice} from "../../shared/daily-regulated-pricing.mjs";
import {prisma} from "./prisma.js";
import {ensureOnlineMemberSchema} from "./online-members.js";
import {replaceTriggerIfChanged} from "./hot-table-schema.js";

const statements=[
`CREATE TABLE IF NOT EXISTS "ModuleCommercialTerms" (
  "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"moduleKey" TEXT NOT NULL,
  "monthlyPrice" DECIMAL(14,2) NOT NULL DEFAULT 0,"setupFee" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',"currency" TEXT NOT NULL DEFAULT 'EUR',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModuleCommercialTerms_company_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE ("companyId","moduleKey")
)`,
`CREATE INDEX IF NOT EXISTS "ModuleCommercialTerms_company_idx" ON "ModuleCommercialTerms"("companyId")`,
`CREATE TABLE IF NOT EXISTS "OnlineOrderingConfig" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "surchargeType" TEXT NOT NULL DEFAULT 'FIXED',
  "surchargeValue" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "deliveryFee" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "pickupEnabled" BOOLEAN NOT NULL DEFAULT true,
  "deliveryEnabled" BOOLEAN NOT NULL DEFAULT true,
  "cashEnabled" BOOLEAN NOT NULL DEFAULT true,
  "cardOnDeliveryEnabled" BOOLEAN NOT NULL DEFAULT true,
  "autoPrintOnAccept" BOOLEAN NOT NULL DEFAULT true,
  "stockCheckEnabled" BOOLEAN NOT NULL DEFAULT false,
  "autoStockCatalogEnabled" BOOLEAN NOT NULL DEFAULT false,
  "minimumOrderRetail" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "minimumOrderStaff" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "minimumOrderPermanentStaff" DECIMAL(14,4) NOT NULL DEFAULT 0,
  "staffDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "permanentStaffDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "publicSlug" TEXT,
  "customDomain" TEXT,
  "timezone" TEXT NOT NULL DEFAULT 'Europe/Athens',
  "weeklyHours" JSONB NOT NULL DEFAULT '{}',
  "brandName" TEXT,
  "brandTagline" TEXT,
  "brandLogoUrl" TEXT,
  "brandPrimaryColor" TEXT NOT NULL DEFAULT '#7b1216',
  "brandSecondaryColor" TEXT NOT NULL DEFAULT '#5d0c0f',
  "brandWelcomeMessage" TEXT,
  "estimatedMinutes" INTEGER NOT NULL DEFAULT 25,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnlineOrderingConfig_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OnlineOrderingConfig_company_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OnlineOrderingConfig_store_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "stockCheckEnabled" BOOLEAN NOT NULL DEFAULT false`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "autoStockCatalogEnabled" BOOLEAN NOT NULL DEFAULT false`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "minimumOrderRetail" DECIMAL(14,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "minimumOrderStaff" DECIMAL(14,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "minimumOrderPermanentStaff" DECIMAL(14,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "staffDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "permanentStaffDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "doctorDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "nurseDiscountPercent" DECIMAL(8,4) NOT NULL DEFAULT 0`,
`CREATE TABLE IF NOT EXISTS "OnlineStoreMember" (
  "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,"phoneNormalized" TEXT NOT NULL,"pinHash" TEXT NOT NULL,"memberType" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "OnlineStoreMember_member_type_check" CHECK ("memberType" IN ('DOCTOR','NURSE')),
  UNIQUE ("storeId","phoneNormalized")
)`,
`ALTER TABLE "OnlineStoreMember" ADD COLUMN IF NOT EXISTS "pinHash" TEXT`,
`CREATE INDEX IF NOT EXISTS "OnlineStoreMember_store_active_idx" ON "OnlineStoreMember"("storeId","active","memberType")`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "publicSlug" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "customDomain" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Europe/Athens'`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "weeklyHours" JSONB NOT NULL DEFAULT '{}'`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandName" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandTagline" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandLogoUrl" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandPrimaryColor" TEXT NOT NULL DEFAULT '#7b1216'`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandSecondaryColor" TEXT NOT NULL DEFAULT '#5d0c0f'`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "brandWelcomeMessage" TEXT`,
`ALTER TABLE "OnlineOrderingConfig" ADD COLUMN IF NOT EXISTS "estimatedMinutes" INTEGER NOT NULL DEFAULT 25`,
`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrderingConfig_public_slug_key" ON "OnlineOrderingConfig"(LOWER("publicSlug")) WHERE "publicSlug" IS NOT NULL`,
`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrderingConfig_custom_domain_key" ON "OnlineOrderingConfig"(LOWER("customDomain")) WHERE "customDomain" IS NOT NULL`,
`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrderingConfig_store_key" ON "OnlineOrderingConfig"("storeId")`,
`CREATE INDEX IF NOT EXISTS "OnlineOrderingConfig_company_idx" ON "OnlineOrderingConfig"("companyId")`,
`CREATE TABLE IF NOT EXISTS "OnlineProductVisibility" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "visible" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnlineProductVisibility_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OnlineProductVisibility_company_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OnlineProductVisibility_store_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OnlineProductVisibility_product_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
)`,
`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineProductVisibility_store_product_key" ON "OnlineProductVisibility"("storeId","productId")`,
`CREATE INDEX IF NOT EXISTS "OnlineProductVisibility_store_visible_idx" ON "OnlineProductVisibility"("storeId","visible")`,
`CREATE TABLE IF NOT EXISTS "OnlineOrder" (
  "id" TEXT NOT NULL,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"orderNumber" TEXT NOT NULL,"channel" TEXT NOT NULL DEFAULT 'ONLINE',"fulfillmentType" TEXT NOT NULL DEFAULT 'DELIVERY',"status" TEXT NOT NULL DEFAULT 'NEW',"paymentMethod" TEXT NOT NULL,"paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',"customerName" TEXT NOT NULL,"customerPhone" TEXT NOT NULL,"building" TEXT,"floor" TEXT,"department" TEXT,"room" TEXT,"deliveryNotes" TEXT,"subtotal" DECIMAL(14,4) NOT NULL DEFAULT 0,"deliveryFee" DECIMAL(14,4) NOT NULL DEFAULT 0,"total" DECIMAL(14,4) NOT NULL DEFAULT 0,"idempotencyKey" TEXT NOT NULL,"assignedEmployeeId" TEXT,"saleId" TEXT,"commercialPostedAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"acceptedAt" TIMESTAMP(3),"readyAt" TIMESTAMP(3),"deliveredAt" TIMESTAMP(3),"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id"),CONSTRAINT "OnlineOrder_company_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "OnlineOrder_store_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "OnlineOrder_employee_fkey" FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
)`,
`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "saleId" TEXT`,`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "commercialPostedAt" TIMESTAMP(3)`,`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3)`,`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "cancelReason" TEXT`,`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "cancellationStage" TEXT`,`ALTER TABLE "OnlineOrder" ADD COLUMN IF NOT EXISTS "cancellationDisposition" TEXT`,`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrder_sale_key" ON "OnlineOrder"("saleId") WHERE "saleId" IS NOT NULL`,`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrder_store_number_key" ON "OnlineOrder"("storeId","orderNumber")`,`CREATE UNIQUE INDEX IF NOT EXISTS "OnlineOrder_store_idempotency_key" ON "OnlineOrder"("storeId","idempotencyKey")`,`CREATE INDEX IF NOT EXISTS "OnlineOrder_store_status_idx" ON "OnlineOrder"("storeId","status","createdAt")`,
`CREATE TABLE IF NOT EXISTS "OnlineOrderLine" (
  "id" TEXT NOT NULL,"orderId" TEXT NOT NULL,"productId" TEXT NOT NULL,"productName" TEXT NOT NULL,"quantity" DECIMAL(14,4) NOT NULL,"storeUnitPrice" DECIMAL(14,4) NOT NULL,"onlineSurcharge" DECIMAL(14,4) NOT NULL DEFAULT 0,"onlineUnitPrice" DECIMAL(14,4) NOT NULL,"lineTotal" DECIMAL(14,4) NOT NULL,"modifiersJson" JSONB,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnlineOrderLine_pkey" PRIMARY KEY ("id"),CONSTRAINT "OnlineOrderLine_order_fkey" FOREIGN KEY ("orderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "OnlineOrderLine_product_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE
)`,`ALTER TABLE "OnlineOrderLine" ALTER COLUMN "onlineSurcharge" SET DEFAULT 0`,`CREATE INDEX IF NOT EXISTS "OnlineOrderLine_order_idx" ON "OnlineOrderLine"("orderId")`,`CREATE INDEX IF NOT EXISTS "OnlineOrderLine_product_idx" ON "OnlineOrderLine"("productId")`,
`CREATE TABLE IF NOT EXISTS "OnlineOrderStatusEvent" (
  "id" TEXT NOT NULL,"orderId" TEXT NOT NULL,"fromStatus" TEXT,"toStatus" TEXT NOT NULL,"userId" TEXT,"employeeId" TEXT,"note" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OnlineOrderStatusEvent_pkey" PRIMARY KEY ("id"),CONSTRAINT "OnlineOrderStatusEvent_order_fkey" FOREIGN KEY ("orderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "OnlineOrderStatusEvent_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,CONSTRAINT "OnlineOrderStatusEvent_employee_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
)`,`CREATE INDEX IF NOT EXISTS "OnlineOrderStatusEvent_order_idx" ON "OnlineOrderStatusEvent"("orderId","createdAt")`
];

export const onlineUnitPrice=(storePrice,config={},product=null,scope=config)=>{const base=Number(storePrice||0),type=String(config.surchargeType||"FIXED").toUpperCase(),value=Math.max(0,Number(config.surchargeValue||0));const surcharge=type==="PERCENT"?base*(value/100):value;return applyDailyRegulatedOnlinePrice(storePrice,Math.round((base+surcharge)*100)/100,scope,product)};
export const onlineSurchargeAmount=(storePrice,config={},product=null,scope=config)=>Math.round((onlineUnitPrice(storePrice,config,product,scope)-Number(storePrice||0))*100)/100;
export async function getOnlineOrderingConfig(storeId){const rows=await prisma.$queryRaw`SELECT * FROM "OnlineOrderingConfig" WHERE "storeId"=${storeId} LIMIT 1`;return rows[0]||null}

async function ensureRecipeIngredientsTracked(){
  try{
    await prisma.$executeRawUnsafe(`
      UPDATE "Product" p
      SET "trackStock"=TRUE,"updatedAt"=CURRENT_TIMESTAMP
      WHERE p."active"=TRUE
        AND p."trackStock"=FALSE
        AND EXISTS (
          SELECT 1 FROM "PreparationRecipeLine" r
          WHERE r."ingredientProductId"=p."id" AND r."automatic"=TRUE
        )
    `);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "PreparationProductSettings" ("companyId","productId","preparationEnabled","environmentalFee","productionStation","autoPrint","updatedAt")
      SELECT DISTINCT r."companyId",r."productId",TRUE,0,NULL,TRUE,CURRENT_TIMESTAMP
      FROM "PreparationRecipeLine" r
      JOIN "Product" p ON p."id"=r."productId" AND p."companyId"=r."companyId" AND p."active"=TRUE
      WHERE r."automatic"=TRUE
      ON CONFLICT ("companyId","productId") DO UPDATE
      SET "preparationEnabled"=TRUE,"updatedAt"=CURRENT_TIMESTAMP
    `);
  }catch(error){console.warn("Online ordering recipe stock tracking reconcile skipped:",error?.message||error)}
}

async function ensureOnlineActorProtection(){
  try{
    const tables=await prisma.$queryRawUnsafe(`SELECT CAST(to_regclass('"StoreTransaction"') AS TEXT) AS st,CAST(to_regclass('"StoreOperatorAudit"') AS TEXT) AS audit`);
    if(!tables?.[0]?.st||!tables?.[0]?.audit)return;
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION mws_preserve_online_transaction_actor()
      RETURNS trigger AS $$
      DECLARE order_no text; resolved_actor text;
      BEGIN
        order_no := substring(COALESCE(NEW."description",OLD."description",'') from '(KAT-[0-9]+)');
        IF order_no IS NOT NULL THEN
          SELECT a."actorId" INTO resolved_actor
          FROM "StoreOperatorAudit" a
          WHERE a."companyId"=NEW."companyId"
            AND a."storeId"=NEW."storeId"
            AND a."eventType"='ONLINE_SALE_COMPLETED'
            AND a."details"->>'orderNumber'=order_no
          ORDER BY a."createdAt" DESC LIMIT 1;
          IF resolved_actor IS NOT NULL THEN NEW."actorId":=resolved_actor; END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await replaceTriggerIfChanged(prisma,`DROP TRIGGER IF EXISTS mws_preserve_online_transaction_actor_trg ON "StoreTransaction"`,`CREATE TRIGGER mws_preserve_online_transaction_actor_trg BEFORE UPDATE ON "StoreTransaction" FOR EACH ROW EXECUTE FUNCTION mws_preserve_online_transaction_actor()`);
  }catch(error){console.warn("Online ordering actor protection skipped:",error?.message||error)}
}

async function reconcileDeliveredOnlineSales(){
  try{
    await prisma.$transaction(async tx=>{
      const excluded=await lifecycleDemoSeedExclusions(tx);
      await tx.$executeRawUnsafe(`
        WITH delivered AS (
          SELECT o."saleId",
                 COALESCE(ev."employeeId",o."assignedEmployeeId") AS "employeeId",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          LEFT JOIN LATERAL (
            SELECT e."employeeId"
            FROM "OnlineOrderStatusEvent" e
            WHERE e."orderId"=o."id" AND e."toStatus"='DELIVERED' AND e."employeeId" IS NOT NULL
            ORDER BY e."createdAt" DESC LIMIT 1
          ) ev ON TRUE
          WHERE o."status"='DELIVERED' AND o."saleId" IS NOT NULL AND NOT (o."storeId"=ANY($1::text[]))
        )
        UPDATE "Sale" s
        SET "operatorEmployeeId"=COALESCE(d."employeeId",s."operatorEmployeeId"),
            "createdAt"=COALESCE(d."postedAt",s."createdAt")
        FROM delivered d
        WHERE s."id"=d."saleId"
      `,excluded);

      await tx.$executeRawUnsafe(`
        WITH delivered AS (
          SELECT o."id" AS "orderId",o."saleId",o."storeId",o."companyId",o."orderNumber",o."paymentMethod",o."total",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          WHERE o."status"='DELIVERED' AND o."saleId" IS NOT NULL AND NOT (o."storeId"=ANY($1::text[]))
        ), resolved AS (
          SELECT d.*,cs."id" AS "sessionId",COALESCE(oa."actorId",cs."openedBy") AS "actorId",COALESCE(cs."openedByName",'Online') AS "actorName"
          FROM delivered d
          JOIN LATERAL (
            SELECT s."id",s."openedBy",s."openedByName",s."openedAt"
            FROM "CashShiftSession" s
            WHERE s."companyId"=d."companyId"
              AND s."storeId"=d."storeId"
              AND s."status"='OPEN'
              AND s."openedAt"<=d."postedAt"
            ORDER BY s."openedAt" DESC LIMIT 1
          ) cs ON TRUE
          LEFT JOIN LATERAL (
            SELECT a."actorId"
            FROM "StoreOperatorAudit" a
            WHERE a."companyId"=d."companyId" AND a."storeId"=d."storeId"
              AND a."eventType"='ONLINE_SALE_COMPLETED'
              AND a."details"->>'onlineOrderId'=d."orderId"
            ORDER BY a."createdAt" DESC LIMIT 1
          ) oa ON TRUE
        )
        UPDATE "StoreTransaction" t
        SET "sessionId"=r."sessionId",
            "type"=CASE WHEN r."paymentMethod"='CASH' THEN 'SALE_CASH' ELSE 'SALE_CARD' END,
            "amount"=r."total",
            "description"='ONLINE ΠΑΡΑΓΓΕΛΙΑ ' || r."orderNumber",
            "actorId"=r."actorId",
            "actorName"=r."actorName",
            "occurredAt"=r."postedAt"
        FROM resolved r
        WHERE t."companyId"=r."companyId"
          AND t."storeId"=r."storeId"
          AND t."description" ILIKE ('%' || r."orderNumber" || '%')
      `,excluded);

      await tx.$executeRawUnsafe(`
        WITH delivered AS (
          SELECT o."id" AS "orderId",o."saleId",o."storeId",o."companyId",o."orderNumber",o."paymentMethod",o."total",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          WHERE o."status"='DELIVERED' AND o."saleId" IS NOT NULL AND NOT (o."storeId"=ANY($1::text[]))
        ), resolved AS (
          SELECT d.*,cs."id" AS "sessionId",COALESCE(oa."actorId",cs."openedBy") AS "actorId",COALESCE(cs."openedByName",'Online') AS "actorName"
          FROM delivered d
          JOIN LATERAL (
            SELECT s."id",s."openedBy",s."openedByName",s."openedAt"
            FROM "CashShiftSession" s
            WHERE s."companyId"=d."companyId"
              AND s."storeId"=d."storeId"
              AND s."status"='OPEN'
              AND s."openedAt"<=d."postedAt"
            ORDER BY s."openedAt" DESC LIMIT 1
          ) cs ON TRUE
          LEFT JOIN LATERAL (
            SELECT a."actorId"
            FROM "StoreOperatorAudit" a
            WHERE a."companyId"=d."companyId" AND a."storeId"=d."storeId"
              AND a."eventType"='ONLINE_SALE_COMPLETED'
              AND a."details"->>'onlineOrderId'=d."orderId"
            ORDER BY a."createdAt" DESC LIMIT 1
          ) oa ON TRUE
        )
        INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","actorId","actorName","occurredAt","createdAt")
        SELECT 'online-order-' || r."orderId",r."companyId",r."storeId",r."sessionId",
               CASE WHEN r."paymentMethod"='CASH' THEN 'SALE_CASH' ELSE 'SALE_CARD' END,
               r."total",'ONLINE ΠΑΡΑΓΓΕΛΙΑ ' || r."orderNumber",r."actorId",r."actorName",r."postedAt",CURRENT_TIMESTAMP
        FROM resolved r
        WHERE NOT EXISTS (
          SELECT 1
          FROM "StoreTransaction" t
          WHERE t."companyId"=r."companyId"
            AND t."storeId"=r."storeId"
            AND t."description" ILIKE ('%' || r."orderNumber" || '%')
        )
        ON CONFLICT ("id") DO NOTHING
      `,excluded);
    });
  }catch(error){console.warn("Online ordering active-shift reconcile failed:",error?.message||error)}
}

async function ensureKatPilotDefaults(){
  const stores=await prisma.$queryRaw`
    SELECT s."id",s."companyId"
    FROM "Store" s
    JOIN "Company" c ON c."id"=s."companyId"
    WHERE s."active"=TRUE
      AND c."active"=TRUE
      AND LOWER(s."name")=LOWER('Κυλικείο ΚΑΤ')
      AND (
        EXISTS (SELECT 1 FROM "OnlineOrderingConfig" oc WHERE oc."storeId"=s."id")
        OR EXISTS (SELECT 1 FROM "OnlineOrder" oo WHERE oo."storeId"=s."id")
        OR EXISTS (SELECT 1 FROM "User" u WHERE u."companyId"=c."id" AND LOWER(u."email")=LOWER('nikirazatou@hotmail.gr'))
      )
    ORDER BY
      CASE WHEN EXISTS (SELECT 1 FROM "OnlineOrder" oo WHERE oo."storeId"=s."id") THEN 0
           WHEN EXISTS (SELECT 1 FROM "OnlineOrderingConfig" oc WHERE oc."storeId"=s."id") THEN 1
           ELSE 2 END,
      s."createdAt" ASC
    LIMIT 1`;
  const store=stores[0];if(!store){console.warn("KAT online ordering bootstrap: production KAT store not found; module not auto-enabled.");return}
  if(await lifecycleDemoSeedDisabled(prisma,{companyId:store.companyId,storeId:store.id}))return;
  await prisma.$executeRaw`INSERT INTO "CompanyModule" ("id","companyId","moduleKey","active","notes","createdAt","updatedAt") VALUES (${`online-ordering-${store.companyId}`},${store.companyId},'ONLINE_ORDERING',TRUE,'KAT pilot online ordering',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT ("companyId","moduleKey") DO UPDATE SET "active"=TRUE,"notes"='KAT pilot online ordering',"updatedAt"=CURRENT_TIMESTAMP`;
  await prisma.$executeRaw`INSERT INTO "OnlineOrderingConfig" ("id","companyId","storeId","enabled","surchargeType","surchargeValue","deliveryFee","pickupEnabled","deliveryEnabled","cashEnabled","cardOnDeliveryEnabled","autoPrintOnAccept","stockCheckEnabled","publicSlug") VALUES (${`online-config-${store.id}`},${store.companyId},${store.id},TRUE,'FIXED',0.10,1.00,TRUE,TRUE,TRUE,TRUE,TRUE,FALSE,'kat') ON CONFLICT ("storeId") DO UPDATE SET "enabled"=TRUE,"publicSlug"=COALESCE("OnlineOrderingConfig"."publicSlug",'kat'),"updatedAt"=CURRENT_TIMESTAMP`;
  await prisma.$executeRaw`INSERT INTO "OnlineProductVisibility" ("id","companyId","storeId","productId","visible") SELECT md5(${store.id} || ':' || sp."productId"),${store.companyId},${store.id},sp."productId",TRUE FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" WHERE sp."storeId"=${store.id} AND sp."active"=TRUE AND p."companyId"=${store.companyId} AND p."active"=TRUE AND NOT EXISTS (SELECT 1 FROM "OnlineOrderingConfig" oc WHERE oc."companyId"=${store.companyId} AND oc."storeId"=${store.id} AND oc."autoStockCatalogEnabled"=TRUE) ON CONFLICT ("storeId","productId") DO NOTHING`;
}
export async function ensureKatOnlineOrderingSchema(){for(const statement of statements)await prisma.$executeRawUnsafe(statement);await ensureOnlineMemberSchema(prisma);await ensureKatPilotDefaults();await ensureRecipeIngredientsTracked();await ensureOnlineActorProtection();await reconcileDeliveredOnlineSales();console.log("Online ordering schema/config bootstrap completed.")}

