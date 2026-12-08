import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {greeceRangeDate} from "../../../shared/greece-time.mjs";
import {Router} from "express";
import {prisma} from "../prisma.js";
import {companyModuleState,effectiveModuleEnabled,isPlatformSuperAdmin,requireCompanyModule} from "../middleware/module-access.js";
import {storePaidModuleState} from "../store-paid-modules.js";

const router=Router();
const n=value=>Number(value||0);
const reconciliationEntitlement=async(req,companyId,storeId)=>{
  if(req.user?.staffAccess===true){
    const [company,rows]=await Promise.all([companyModuleState(companyId),prisma.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${storeId} AND "moduleKey"='LOSS_DETECTION' LIMIT 1`]);
    const storeModule=rows[0]?{...rows[0],configured:true}:{configured:false};
    return {allowed:Boolean(company?.licenseAllowed&&effectiveModuleEnabled(company.activeModules.includes("LOSS_DETECTION"),storeModule)),moduleKey:"LOSS_DETECTION",moduleName:"Έλεγχος Απωλειών"};
  }
  if(isPlatformSuperAdmin(req.user))return {allowed:true,moduleKey:"LOSS_DETECTION",superAdminBypass:true};
  const [company,storeModule]=await Promise.all([companyModuleState(companyId),storePaidModuleState(storeId,"LOSS_DETECTION")]);
  return {
    allowed:Boolean(company?.licenseAllowed&&effectiveModuleEnabled(company.activeModules.includes("LOSS_DETECTION"),storeModule)),
    moduleKey:"LOSS_DETECTION",
    moduleName:"Έλεγχος Απωλειών"
  };
};

router.get("/:productId/movements",requireCompanyModule("INVENTORY"),async(req,res,next)=>{
  try{
    const companyId=req.user?.companyId;
    const productId=String(req.params.productId||"");
    const storeId=String(req.query.storeId||"");
    if(!companyId||!storeId)return res.status(400).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
    const delegated=req.user?.staffAccess===true;
    if(delegated){
      if(req.query.storeId!==req.user.storeId||req.staffGrant?.capability!=='stock.read')throw staffError();
      await requireStaffGrant(prisma,req.user,storeId,'stock.read');
    }
    const from=req.query.from?greeceRangeDate(req.query.from):new Date(Date.now()-30*86400000);
    const to=req.query.to?greeceRangeDate(req.query.to,true):new Date();
    if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>to)return res.status(400).json({error:"Μη έγκυρο διάστημα ημερομηνιών."});

    const productRows=await prisma.$queryRaw`
      SELECT p."id",p."name",p."sku",COALESCE(sp."currentStock",0) AS "currentStock"
      FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id"
      JOIN "Store" st ON st."id"=sp."storeId"
      WHERE p."companyId"=${companyId} AND st."companyId"=${companyId}
        AND p."id"=${productId} AND sp."storeId"=${storeId} LIMIT 1`;
    const product=productRows[0];
    if(!product)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν στο συγκεκριμένο κατάστημα."});
    const reconciliationAccess=await reconciliationEntitlement(req,companyId,storeId);

    const [manual,purchases,sales,onlineRecipe,ledgerTotals,duplicateRows]=await Promise.all([
      prisma.$queryRaw`
        SELECT sm."id",sm."createdAt",sm."movementType",sm."quantity",sm."unitCost",NULL::numeric AS "salePrice",sm."note",
               COALESCE(u."fullName",'—') AS "actorName",sm."sourceType",sm."sourceId"
        FROM "StockMovement" sm LEFT JOIN "User" u ON u."id"=sm."createdByUserId"
        WHERE sm."storeId"=${storeId} AND sm."productId"=${productId}
          AND sm."createdAt">=${from} AND sm."createdAt"<=${to}
          AND (COALESCE(sm."movementType",'') NOT IN ('SALE','PURCHASE') OR
            (sm."movementType"='PURCHASE' AND sm."sourceType"='PURCHASE_ORDER' AND EXISTS (
              SELECT 1 FROM "PurchaseOrder" reopened WHERE reopened."id"=sm."sourceId"
                AND reopened."companyId"=${companyId} AND reopened."storeId"=${storeId}
                AND (reopened."reopenVersion">0 OR EXISTS (
                  SELECT 1 FROM "PurchaseOrderLine" measure WHERE measure."orderId"=reopened."id"
                    AND to_jsonb(measure)->>'stockMeasureUnit' IS NOT NULL)))))`,
      prisma.$queryRaw`
        SELECT l."id",d."documentDate" AS "createdAt",'PURCHASE'::text AS "movementType",
               CASE WHEN l."unit"='PACKAGE' THEN l."quantity"*COALESCE(NULLIF(l."unitsPerPackage",0),1) ELSE l."quantity" END AS "quantity",
               CASE WHEN l."unit"='PACKAGE' THEN l."unitCost"/COALESCE(NULLIF(l."unitsPerPackage",0),1) ELSE l."unitCost" END AS "unitCost",
               NULL::numeric AS "salePrice",
               CONCAT('Αγορά ',COALESCE(d."documentNumber",''),CASE WHEN sup."name" IS NULL THEN '' ELSE CONCAT(' · ',sup."name") END) AS "note",
               COALESCE(u."fullName",'—') AS "actorName",'PURCHASE_DOCUMENT'::text AS "sourceType",d."id" AS "sourceId"
        FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
        LEFT JOIN "Supplier" sup ON sup."id"=d."supplierId" LEFT JOIN "User" u ON u."id"=d."createdByUserId"
        WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED'
          AND NOT EXISTS (SELECT 1 FROM "PurchaseOrder" reopened
            WHERE reopened."companyId"=${companyId} AND reopened."storeId"=${storeId}
              AND (reopened."id"=d."id" AND reopened."reopenVersion">0 OR
                (reopened."id"=d."id" OR (d."documentType"='CREDIT_NOTE' AND reopened."sourceDocumentId"=d."id"))
                AND EXISTS (SELECT 1 FROM "PurchaseOrderLine" measure WHERE measure."orderId"=reopened."id"
                  AND to_jsonb(measure)->>'stockMeasureUnit' IS NOT NULL)))
          AND l."productId"=${productId} AND d."documentDate">=${from} AND d."documentDate"<=${to}`,
      prisma.$queryRaw`
        SELECT sl."id",s."occurredAt" AS "createdAt",
               CASE WHEN s."source"='POS_REVERSAL' AND s."reversalKind"='RETURN' THEN 'RETURN'
                    WHEN s."source"='POS_REVERSAL' AND s."reversalKind"='CANCEL' THEN 'CANCEL'
                    WHEN s."source"='SELF_CONSUMPTION' THEN 'ΠΡΟΣΩΠΙΚΗ ΚΑΤΑΝΑΛΩΣΗ'
                    WHEN s."source"='PRODUCT_DESTRUCTION' THEN 'ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ'
                    ELSE 'SALE' END::text AS "movementType",
               CASE WHEN s."source"='POS_REVERSAL' THEN ABS(sl."quantity") ELSE -ABS(sl."quantity") END AS "quantity",
               0::numeric AS "unitCost",ABS(sl."unitPrice") AS "salePrice",
               CASE WHEN oo."id" IS NOT NULL THEN CONCAT('ONLINE ΠΑΡΑΓΓΕΛΙΑ · ',oo."orderNumber",' · Πώληση ',COALESCE(s."receiptNumber",s."id"))
                    ELSE CONCAT(CASE WHEN s."source"='POS_REVERSAL' AND s."reversalKind"='RETURN' THEN 'Επιστροφή '
                           WHEN s."source"='POS_REVERSAL' AND s."reversalKind"='CANCEL' THEN 'Ακύρωση '
                           WHEN s."source"='SELF_CONSUMPTION' THEN 'Προσωπική κατανάλωση '
                           WHEN s."source"='PRODUCT_DESTRUCTION' THEN 'Καταστροφή προϊόντων '
                           ELSE 'Πώληση ' END,COALESCE(s."receiptNumber",s."id")) END AS "note",
               COALESCE(e."fullName",'POS') AS "actorName",
               CASE WHEN oo."id" IS NOT NULL THEN 'ONLINE_ORDER' ELSE s."source" END AS "sourceType",
               COALESCE(oo."id",s."id") AS "sourceId"
        FROM "SaleLine" sl JOIN "Sale" s ON s."id"=sl."saleId"
        LEFT JOIN "Employee" e ON e."id"=s."operatorEmployeeId"
        LEFT JOIN "OnlineOrder" oo ON oo."saleId"=s."id"
        WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
          AND sl."productId"=${productId} AND s."occurredAt">=${from} AND s."occurredAt"<=${to}`,
      prisma.$queryRaw`
        SELECT CONCAT(ool."id",':',r."ingredientProductId") AS "id",COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt") AS "createdAt",
               'RECIPE_CONSUMPTION'::text AS "movementType",
               -(ABS(ool."quantity")*ABS(r."quantity")) AS "quantity",
               0::numeric AS "unitCost",NULL::numeric AS "salePrice",
               CONCAT('ONLINE ΠΑΡΑΓΓΕΛΙΑ · ',o."orderNumber",' · Κατανάλωση συνταγής ',ool."productName") AS "note",
               COALESCE(e."fullName",'POS') AS "actorName",'ONLINE_ORDER_RECIPE'::text AS "sourceType",o."id" AS "sourceId"
        FROM "OnlineOrder" o
        JOIN "OnlineOrderLine" ool ON ool."orderId"=o."id"
        JOIN "PreparationRecipeLine" r ON r."companyId"=o."companyId" AND r."productId"=ool."productId" AND r."automatic"=TRUE
        LEFT JOIN "Sale" s ON s."id"=o."saleId"
        LEFT JOIN "Employee" e ON e."id"=s."operatorEmployeeId"
        WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='DELIVERED'
          AND r."ingredientProductId"=${productId}
          AND COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt")>=${from}
          AND COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt")<=${to}
          AND NOT EXISTS (
            SELECT 1 FROM "StockMovement" sm
            WHERE sm."storeId"=o."storeId"
              AND sm."productId"=r."ingredientProductId"
              AND sm."sourceType"='ONLINE_ORDER_RECIPE'
              AND sm."sourceId"=o."id"
          )`,
      reconciliationAccess.allowed?prisma.$queryRaw`
        SELECT COUNT(*)::int AS "movementCount",COALESCE(SUM(x."quantity"),0) AS "ledgerStock"
        FROM (
          SELECT sm."id"::text AS "id",sm."quantity" AS "quantity"
          FROM "StockMovement" sm
          JOIN "Store" st ON st."id"=sm."storeId"
          JOIN "Product" p ON p."id"=sm."productId"
          WHERE sm."storeId"=${storeId} AND sm."productId"=${productId}
            AND st."companyId"=${companyId} AND p."companyId"=${companyId}
            AND (COALESCE(sm."movementType",'') NOT IN ('SALE','PURCHASE') OR
            (sm."movementType"='PURCHASE' AND sm."sourceType"='PURCHASE_ORDER' AND EXISTS (
              SELECT 1 FROM "PurchaseOrder" reopened WHERE reopened."id"=sm."sourceId"
                AND reopened."companyId"=${companyId} AND reopened."storeId"=${storeId}
                AND (reopened."reopenVersion">0 OR EXISTS (
                  SELECT 1 FROM "PurchaseOrderLine" measure WHERE measure."orderId"=reopened."id"
                    AND to_jsonb(measure)->>'stockMeasureUnit' IS NOT NULL)))))
          UNION ALL
          SELECT l."id"::text,
            CASE WHEN l."unit"='PACKAGE' THEN l."quantity"*COALESCE(NULLIF(l."unitsPerPackage",0),1) ELSE l."quantity" END
          FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
          WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED'
          AND NOT EXISTS (SELECT 1 FROM "PurchaseOrder" reopened
            WHERE reopened."companyId"=${companyId} AND reopened."storeId"=${storeId}
              AND (reopened."id"=d."id" AND reopened."reopenVersion">0 OR
                (reopened."id"=d."id" OR (d."documentType"='CREDIT_NOTE' AND reopened."sourceDocumentId"=d."id"))
                AND EXISTS (SELECT 1 FROM "PurchaseOrderLine" measure WHERE measure."orderId"=reopened."id"
                  AND to_jsonb(measure)->>'stockMeasureUnit' IS NOT NULL))) AND l."productId"=${productId}
          UNION ALL
          SELECT sl."id"::text,
            CASE WHEN s."source"='POS_REVERSAL' THEN ABS(sl."quantity") ELSE -ABS(sl."quantity") END
          FROM "SaleLine" sl JOIN "Sale" s ON s."id"=sl."saleId"
          WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED' AND sl."productId"=${productId}
          UNION ALL
          SELECT CONCAT(ool."id",':',r."ingredientProductId"),-(ABS(ool."quantity")*ABS(r."quantity"))
          FROM "OnlineOrder" o
          JOIN "OnlineOrderLine" ool ON ool."orderId"=o."id"
          JOIN "PreparationRecipeLine" r ON r."companyId"=o."companyId" AND r."productId"=ool."productId" AND r."automatic"=TRUE
          WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='DELIVERED'
            AND r."ingredientProductId"=${productId}
            AND NOT EXISTS (
              SELECT 1 FROM "StockMovement" sm
              WHERE sm."storeId"=o."storeId" AND sm."productId"=r."ingredientProductId"
                AND sm."sourceType"='ONLINE_ORDER_RECIPE' AND sm."sourceId"=o."id"
            )
        ) x`:Promise.resolve([]),
      reconciliationAccess.allowed?prisma.$queryRaw`
        SELECT sm."sourceType",sm."sourceId",sm."movementType",sm."quantity",COUNT(*)::int AS "count"
        FROM "StockMovement" sm
        JOIN "Store" st ON st."id"=sm."storeId"
        JOIN "Product" p ON p."id"=sm."productId"
        WHERE sm."storeId"=${storeId} AND sm."productId"=${productId}
          AND st."companyId"=${companyId} AND p."companyId"=${companyId}
          AND sm."sourceType" IS NOT NULL AND sm."sourceId" IS NOT NULL
          -- PRODUCT_CARD sourceId identifies a reusable product, not a posting operation.
          AND sm."sourceType" NOT IN ('PRODUCT_CARD','PURCHASE_ORDER_REOPEN')
          AND NOT (sm."sourceType"='PURCHASE_ORDER' AND EXISTS (SELECT 1 FROM "PurchaseOrder" reopened
            WHERE reopened."id"=sm."sourceId" AND reopened."companyId"=${companyId}
              AND reopened."storeId"=${storeId} AND reopened."reopenVersion">0))
        GROUP BY sm."sourceType",sm."sourceId",sm."movementType",sm."quantity"
        HAVING COUNT(*)>1
        ORDER BY COUNT(*) DESC`:Promise.resolve([])
    ]);

    const combined=[...manual,...purchases,...sales,...onlineRecipe].map(row=>({...row,quantity:n(row.quantity),unitCost:n(row.unitCost),salePrice:row.salePrice===null?null:n(row.salePrice)})).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
    let running=n(product.currentStock);
    const movements=combined.map(row=>{
      const delta=n(row.quantity),stockAfter=running;
      running-=delta;
      return {...row,inQty:delta>0?delta:0,outQty:delta<0?Math.abs(delta):0,stockAfter};
    });
    const currentStock=n(product.currentStock);
    let reconciliation=null;
    if(reconciliationAccess.allowed){
      const ledgerStock=n(ledgerTotals[0]?.ledgerStock),difference=currentStock-ledgerStock;
      reconciliation={status:Math.abs(difference)<0.0001&&duplicateRows.length===0?"AGREEMENT":"NEEDS_REVIEW",currentStock,ledgerStock,difference,movementCount:Number(ledgerTotals[0]?.movementCount||0),duplicateCandidates:duplicateRows.map(row=>({...row,quantity:n(row.quantity),count:Number(row.count||0)}))};
    }
    if(delegated){
      await requireStaffGrant(prisma,req.user,storeId,'stock.read');
      const currentAccess=await reconciliationEntitlement(req,companyId,storeId);
      if(currentAccess.allowed!==reconciliationAccess.allowed)throw staffError(409,'STAFF_SOURCE_CHANGED','Άλλαξε η πρόσβαση στην αναφορά. Κάνε ανανέωση.');
    }
    res.json({...(delegated?{companyId,storeId}:{}),product:{id:product.id,name:product.name,sku:product.sku,currentStock},reconciliationAccess,reconciliation,movements});
  }catch(error){next(error)}
});

export default router;
