import {executeHotTableBootstrap} from "../hot-table-schema.js";
import {requireStaffOrderAction,requireStaffAction} from '../services/backoffice-staff-access.js';
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import crypto from "crypto";
import {Router} from "express";
import {prisma} from "../prisma.js";
import purchaseOrderTotalReconciliationGuard from "./purchase-order-total-reconciliation-guard.js";

const router=Router();
const n=value=>Number(value||0);
let schemaReady=false;

const normalizedText=value=>String(value||"")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"")
  .toUpperCase()
  .replace(/\s+/g," ")
  .trim();

// Κανόνες stock σε ΤΜΧ. Η quantity του τιμολογίου παραμένει οικονομική
// ποσότητα (π.χ. κιβώτια). Μόνο το StoreProduct/StockMovement γίνεται ΤΜΧ.
function stockPackSize(description,explicitSize=0){
  const hasExplicit=explicitSize!==null&&explicitSize!==undefined&&String(explicitSize)!=="",selected=Math.max(1,n(explicitSize));
  if(hasExplicit)return {size:selected,rule:selected>1?`Χειροκίνητη μετατροπή · ${selected} τμχ/ΚΒ`:"Χειροκίνητη επιλογή · ήδη σε ΤΜΧ"};
  const text=normalizedText(description);
  if(!text)return {size:1,rule:"Χωρίς μετατροπή"};

  // Ειδικοί κανόνες έχουν προτεραιότητα.
  if(/MONSTER|RED ?BULL/.test(text))return {size:24,rule:"Monster/Red Bull · 24 τμχ/ΚΒ"};
  if(/(ΝΕΡΟ|WATER)/.test(text)&&(/750 ?ML|0[,.]?75 ?L/.test(text)))return {size:12,rule:"Νερό 750ml · 12 τμχ/ΚΒ"};

  // Ρητή φιάλη = 20 τεμάχια, εκτός των ειδικών κανόνων παραπάνω.
  if(/ΦΙΑΛ|FIAL|BOTTLE/.test(text))return {size:20,rule:"Φιάλη · 20 τμχ/ΚΒ"};

  if(/330 ?ML|0[,.]?33 ?L/.test(text))return {size:24,rule:"330ml · 24 τμχ/ΚΒ"};
  if(/500 ?ML|0[,.]?5 ?L/.test(text))return {size:24,rule:"500ml · 24 τμχ/ΚΒ"};
  if(/1[,.]?5 ?L|1500 ?ML/.test(text))return {size:6,rule:"1,5L · 6 τμχ/ΚΒ"};

  return {size:1,rule:"Χωρίς μετατροπή"};
}

async function ensureSchema(){
  if(schemaReady)return;
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "resolutionStatus" TEXT NOT NULL DEFAULT 'MATCHED'`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "stockUnitsPerInvoiceUnit" NUMERIC(14,4)`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PurchaseOrderPackCorrection" (
    "orderId" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "correctedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "correctedByUserId" TEXT,
    "correctedByName" TEXT,
    "details" TEXT
  )`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrderPackCorrection_company_idx" ON "PurchaseOrderPackCorrection" ("companyId","correctedAt" DESC)`);
  schemaReady=true;
}

async function applyPackStockCorrection(input){
  await ensureSchema();
  return prisma.$transaction(tx=>applyPackStockCorrectionInTransaction(tx,input));
}

export async function applyPackStockCorrectionInTransaction(tx,{orderId,companyId,userId,userName,expectedReopenVersion=0,req,excludedStockLineIds=new Set()}){
    const scope=await tx.$queryRaw`SELECT "storeId" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} LIMIT 1`;
    if(!scope[0])throw Object.assign(new Error("Δεν βρέθηκε η αγορά."),{status:404});
    if(req?.user?.staffAccess===true)await requireStaffAction(tx,req,scope[0].storeId,'invoices.approve');
    await lockInvoiceStore(tx,companyId,scope[0].storeId);
    const [lockedOrder]=await tx.$queryRaw`SELECT "id","storeId","invoiceNumber","status","reopenVersion" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} FOR UPDATE`;
    const [scopedStore]=lockedOrder?await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${lockedOrder.storeId} AND "companyId"=${companyId}`:[];
    if(!lockedOrder||lockedOrder.storeId!==scope[0].storeId||!scopedStore)
      throw Object.assign(new Error("Το κατάστημα της αγοράς δεν αντιστοιχεί στην εταιρεία. Επανέλεγξε την αγορά."),{status:409});
    // Validate the locked generation and order status before any early-return
    // path. In particular a stale request must not succeed on marker replay.
    if(n(lockedOrder.reopenVersion)!==n(expectedReopenVersion))
      throw Object.assign(new Error("Η αγορά έχει επαναφερθεί ξανά. Η παλιά διόρθωση συσκευασίας δεν εφαρμόστηκε."),{status:409});
    if(!["FINAL","INVOICED"].includes(lockedOrder.status))
      throw Object.assign(new Error("Η διόρθωση ΚΒ→ΤΜΧ επιτρέπεται μόνο σε Οριστική αγορά."),{status:409});
    // Supplier credit notes already post signed return quantities. The
    // purchase pack correction is positive stock and must never run on them.
    const credit=await tx.$queryRaw`SELECT d."id" FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND d."documentType"='CREDIT_NOTE' LIMIT 1`;
    if(credit[0])return {ok:true,skipped:"CREDIT_NOTE",correctedProducts:0};
    // Validate the backing document before a correction, including marker replay.
    const [posting]=await tx.$queryRaw`SELECT p."orderId" FROM "PurchaseOrderPosting" p
      JOIN "PurchaseDocument" d ON d."id"=p."purchaseDocumentId" AND d."companyId"=p."companyId"
      WHERE p."orderId"=${orderId} AND p."companyId"=${companyId} AND d."storeId"=${lockedOrder.storeId}
        AND (d."purchaseOrderId"=${orderId} OR (d."purchaseOrderId" IS NULL AND d."id"=${orderId})) FOR UPDATE OF p,d`;
    if(!posting)throw Object.assign(new Error("Δεν επιβεβαιώθηκε το παραστατικό της καταχωρισμένης αγοράς."),{status:409});
    // A restore can resurrect a stale marker, omit a marker, or retain an old
    // correction. A historical movement is excluded only by a scoped, exact
    // reversal with a matching audit generation, not merely by its link.
    const ledgerConflict=()=>Object.assign(new Error("Η προηγούμενη διόρθωση δεν συμφωνεί με τις κινήσεις αποθέματος. Επανέλεγξε πριν συνεχίσεις."),{status:409});
    const [reopenTables]=await tx.$queryRaw`SELECT to_regclass('"PurchaseOrderReopenMovement"') IS NOT NULL AS "links",to_regclass('"PurchaseOrderReopenAudit"') IS NOT NULL AS "audit"`;
    if(reopenTables.links!==reopenTables.audit||(!reopenTables.links&&n(lockedOrder.reopenVersion)>0))throw ledgerConflict();
    let activeMovements;
    if(reopenTables.links){
      const movements=await tx.$queryRaw`SELECT m."id",m."storeId",m."productId",m."quantity",r."movementId" AS "mapped",
        (r."companyId"=${companyId} AND r."orderId"=${orderId} AND a."companyId"=${companyId} AND a."orderId"=${orderId}
          AND a."storeId"=${lockedOrder.storeId} AND a."orderVersion">0 AND a."orderVersion"<=${n(lockedOrder.reopenVersion)}
          AND m."storeId"=a."storeId" AND v."storeId"=a."storeId" AND v."productId"=m."productId"
          AND v."movementType"='PURCHASE_REOPEN' AND v."sourceType"='PURCHASE_ORDER_REOPEN' AND v."sourceId"=a."id"
          AND v."quantity"=-m."quantity" AND v."unitCost" IS NOT DISTINCT FROM m."unitCost") AS "validReversal"
        FROM "StockMovement" m
        LEFT JOIN "PurchaseOrderReopenMovement" r ON r."movementId"=m."id"
        LEFT JOIN "PurchaseOrderReopenAudit" a ON a."id"=r."reopenId"
        LEFT JOIN "StockMovement" v ON v."id"=r."reversalMovementId"
        WHERE m."sourceId"=${orderId} AND m."sourceType"='PURCHASE_ORDER' AND m."movementType"='PURCHASE_PACK_CORRECTION'`;
      if(movements.some(m=>m.mapped&&m.validReversal!==true))throw ledgerConflict();
      activeMovements=movements.filter(m=>!m.mapped);
    }else{
      activeMovements=await tx.$queryRaw`SELECT "id","storeId","productId","quantity" FROM "StockMovement"
        WHERE "sourceId"=${orderId} AND "sourceType"='PURCHASE_ORDER' AND "movementType"='PURCHASE_PACK_CORRECTION'`;
    }
    // Το INSERT λειτουργεί σαν idempotency lock. Αν υπάρχει ήδη, δεν αγγίζουμε stock.
    const marker=await tx.$queryRaw`
      INSERT INTO "PurchaseOrderPackCorrection" ("orderId","companyId","correctedByUserId","correctedByName","details")
      VALUES (${orderId},${companyId},${userId||null},${userName||null},'PENDING')
      ON CONFLICT ("orderId") DO NOTHING
      RETURNING "orderId"`;
    if(!marker[0]){
      const [prior]=await tx.$queryRaw`SELECT "companyId","details" FROM "PurchaseOrderPackCorrection" WHERE "orderId"=${orderId} FOR UPDATE`;
      if(!prior||prior.companyId!==companyId)
        throw Object.assign(new Error("Η προηγούμενη διόρθωση δεν αντιστοιχεί στην εταιρεία της αγοράς."),{status:409});
      // Completion is written as an audit array in the same transaction as
      // movement/balance changes. A restored PENDING, truncated, null or
      // malformed marker cannot be treated as evidence of completion.
      let priorAudit;
      try{priorAudit=JSON.parse(prior.details)}catch{}
      const products=new Set();
      const completed=Array.isArray(priorAudit)&&priorAudit.every(entry=>{
        if(!entry||typeof entry.productId!=="string"||!entry.productId||products.has(entry.productId))return false;
        products.add(entry.productId);
        return [entry.postedQty,entry.stockQty,entry.delta,entry.pieceCost].every(Number.isFinite)
          && Math.abs(entry.stockQty-entry.postedQty-entry.delta)<=0.000001;
      });
      if(!completed)throw Object.assign(new Error("Η προηγούμενη διόρθωση αποθέματος δεν έχει έγκυρο τεκμήριο ολοκλήρωσης. Επανέλεγξε πριν συνεχίσεις."),{status:409});
      const expected=new Map(priorAudit.filter(entry=>Math.abs(entry.delta)>0.000001).map(entry=>[entry.productId,entry.delta]));
      if(activeMovements.length!==expected.size)throw ledgerConflict();
      for(const movement of activeMovements){
        const quantity=Number(movement.quantity),delta=expected.get(movement.productId);
        if(movement.storeId!==lockedOrder.storeId||movement.quantity===null||!Number.isFinite(quantity)||delta===undefined||Math.abs(quantity-delta)>0.000001)throw ledgerConflict();
        expected.delete(movement.productId);
      }
      return {ok:true,idempotent:true,correctedProducts:0};
    }

    if(activeMovements.length)throw ledgerConflict();
    const order=lockedOrder;
    if(order.status!=="FINAL"){
      const error=new Error("Η διόρθωση ΚΒ→ΤΜΧ επιτρέπεται μόνο σε Οριστική αγορά.");
      error.status=409;
      throw error;
    }


    const lines=await tx.$queryRaw`
      SELECT l."id",l."productId",l."description",l."quantity",l."netAmount",l."exciseTotal",l."stockUnitsPerInvoiceUnit",p."id" AS "scopedProductId",
        to_jsonb(l)->>'printedMeasureUnit' AS "printedMeasureUnit",to_jsonb(l)->>'stockMeasureUnit' AS "stockMeasureUnit"
      FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId}
      WHERE l."orderId"=${orderId} AND l."productId" IS NOT NULL
      ORDER BY l."createdAt",l."id"`;
    if(lines.some(line=>!line.scopedProductId))
      throw Object.assign(new Error("Η αντιστοίχιση προϊόντος δεν ανήκει στην εταιρεία της αγοράς. Επανέλεγξε τις γραμμές."),{status:409});

    const byProduct=new Map();
    for(const row of lines){
      const productId=String(row.productId||"");
      if(!productId)continue;
      const financialQty=n(row.quantity);
      const pack=stockPackSize(row.description,row.stockUnitsPerInvoiceUnit);
      const stockQty=financialQty*pack.size;
      const current=byProduct.get(productId)||{postedQty:0,stockQty:0,net:0,excise:0,details:[]};
      if(!excludedStockLineIds.has(row.id)){
        current.postedQty+=row.stockMeasureUnit?stockQty:financialQty;
        current.stockQty+=stockQty;
      }
      current.costStockQty=(current.costStockQty||0)+stockQty;
      current.net+=n(row.netAmount);
      current.excise+=n(row.exciseTotal);
      current.details.push(row.printedMeasureUnit
        ? `${row.description}: ${financialQty} ${row.printedMeasureUnit} × ${pack.size} = ${stockQty} ${row.stockMeasureUnit}`
        : `${row.description}: ${financialQty} ΚΒ × ${pack.size} = ${stockQty} ΤΜΧ (${pack.rule})`);
      byProduct.set(productId,current);
    }

    // StockMovement references User. The correction marker above and below keeps the original actor.
    const movementUserId=req?.user?.tokenType==="STORE_OPERATOR"?null:(userId||null);
    const audit=[];
    for(const [productId,agg] of byProduct){
      const delta=agg.stockQty-agg.postedQty;
      const pieceCost=agg.costStockQty>0?(agg.net+agg.excise)/agg.costStockQty:0;
      if(Math.abs(delta)>0.000001){
        const applied=await tx.$executeRaw`
          UPDATE "StoreProduct"
          SET "currentStock"="currentStock"+${delta},"updatedAt"=NOW()
          WHERE "storeId"=${order.storeId} AND "productId"=${productId} AND "currentStock" IS NOT NULL`;
        // Never create a movement or completion marker when the balance row was not updated.
        if(applied!==1)
          throw Object.assign(new Error("Δεν επιβεβαιώθηκε το απόθεμα του προϊόντος. Δεν έγινε διόρθωση."),{status:409});
        await tx.$executeRaw`
          INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId")
          VALUES (${crypto.randomUUID()},${order.storeId},${productId},'PURCHASE_PACK_CORRECTION',${delta},${pieceCost},'PURCHASE_ORDER',${orderId},${`Διόρθωση ΚΒ→ΤΜΧ αγοράς ${order.invoiceNumber||orderId}: ${agg.details.join(" | ")}`},${movementUserId})`;
      }
      await tx.$executeRaw`
        UPDATE "Product" SET "costPrice"=${pieceCost},"updatedAt"=NOW()
        WHERE "id"=${productId} AND "companyId"=${companyId}`;
      audit.push({productId,postedQty:agg.postedQty,stockQty:agg.stockQty,delta,pieceCost,details:agg.details});
    }

    await tx.$executeRaw`
      UPDATE "PurchaseOrderPackCorrection"
      SET "details"=${JSON.stringify(audit)},"correctedAt"=NOW(),"correctedByUserId"=${userId||null},"correctedByName"=${userName||null}
      WHERE "orderId"=${orderId}`;

    return {ok:true,idempotent:false,correctedProducts:audit.filter(row=>Math.abs(row.delta)>0.000001).length,audit};
}

// Πρώτα ελέγχεται η οικονομική συμφωνία του OCR τιμολογίου. Αν υπάρχει
// διαφορά > 0,05 €, απαιτείται ρητή ευθύνη Ιδιοκτήτη/Διαχειριστή και λόγος.
router.use(purchaseOrderTotalReconciliationGuard);

router.patch("/:orderId",async(req,res,next)=>{
  try{
    if(req.body?.status!=="FINAL")return next();
    await ensureSchema();

    // Self-heal παλιά OCR flags: αν η γραμμή έχει ήδη συνδεθεί με πραγματικό
    // Product, δεν είναι πλέον άλυτη ανεξάρτητα από το παλιό resolutionStatus.
    await prisma.$transaction(async tx=>{if(req.user?.staffAccess===true)await requireStaffOrderAction(tx,req,req.params.orderId,'invoices.approve');return tx.$executeRaw`
      UPDATE "PurchaseOrderLine" l
      SET "resolutionStatus"='MATCHED',"updatedAt"=NOW()
      FROM "PurchaseOrder" o
      WHERE o."id"=l."orderId"
        AND o."id"=${req.params.orderId}
        AND o."companyId"=${req.user.companyId}
        AND o."status"='NEW'
        AND l."productId" IS NOT NULL
        AND (COALESCE(l."invoiceUnit",'PIECE')<>'PACKAGE' OR COALESCE(l."stockUnitsPerInvoiceUnit",0)>0)
        AND COALESCE(l."resolutionStatus",'MATCHED')='UNRESOLVED'`;});

    // Μπλοκάρουμε μόνο πραγματικές οικονομικές γραμμές προϊόντων που δεν έχουν
    // ακόμη productId. Πληροφοριακές/OCR βοηθητικές γραμμές δεν εμποδίζουν FINAL.
    const rows=await prisma.$queryRaw`
      SELECT COUNT(*)::int AS "count"
      FROM "PurchaseOrderLine" l
      JOIN "PurchaseOrder" o ON o."id"=l."orderId"
      WHERE o."id"=${req.params.orderId}
        AND o."companyId"=${req.user.companyId}
        AND COALESCE(l."resolutionStatus",'MATCHED')='UNRESOLVED'
        AND (l."productId" IS NULL OR (COALESCE(l."invoiceUnit",'PIECE')='PACKAGE' AND COALESCE(l."stockUnitsPerInvoiceUnit",0)<=0))
        AND NULLIF(BTRIM(COALESCE(l."description",'')),'') IS NOT NULL
        AND COALESCE(l."quantity",0)>0
        AND (COALESCE(l."unitCost",0)>0 OR COALESCE(l."grossAmount",0)>0)`;
    const count=Number(rows[0]?.count||0);
    if(count>0)return res.status(409).json({error:`Υπάρχουν ${count} άλυτες γραμμές προϊόντων από το τιμολόγιο. Κάνε πρώτα αντιστοίχιση, προσθήκη barcode, συγχώνευση ή νέα εγγραφή και μετά Οριστικοποίηση.`,unresolvedLines:count});

    // Το κανονικό posting παραμένει αρμόδιο για την Οριστικοποίηση.
    // Μόλις απαντήσει επιτυχώς FINAL (και σε idempotent επανάληψη), διορθώνουμε
    // μόνο το stock από οικονομική ποσότητα ΚΒ σε πραγματικά ΤΜΧ.
    const originalJson=res.json.bind(res);
    let finished=false;
    res.json=body=>{
      if(finished)return originalJson(body);
      const successfulFinal=res.statusCode<400&&body?.status==="FINAL"&&!body.awaitingInvoice;
      if(!successfulFinal||body.packStockCorrection){finished=true;return originalJson(body)}
      finished=true;
      applyPackStockCorrection({
        orderId:req.params.orderId,
        req,
        companyId:req.user.companyId,
        userId:req.user.id,
        userName:req.user.fullName||"Χρήστης",
        expectedReopenVersion:req.body?.expectedReopenVersion??0
      }).then(correction=>originalJson({...body,packStockCorrection:correction}))
        .catch(error=>{
          console.error("Purchase pack stock correction failed",error);
          res.status(error?.status||500);
          originalJson({error:error?.message||"Απέτυχε η διόρθωση ΚΒ→ΤΜΧ. Η Οριστικοποίηση δεν πρέπει να θεωρηθεί ολοκληρωμένη μέχρι επανέλεγχο."});
        });
      return res;
    };
    next();
  }catch(error){next(error)}
});
export default router;
