import {executeHotTableBootstrap} from "../hot-table-schema.js";
import {requireStaffOrderAction,requireStaffAction} from '../services/backoffice-staff-access.js';
import {lockInvoiceStore,productIdsWithNewerPurchase} from "../lib/invoice-common-draft.js";
import crypto from "crypto";
import {Router} from "express";
import {prisma} from "../prisma.js";
import {cartonLinesAsPieces} from "../lib/pack-factor-guard.js";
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

export async function applyPackStockCorrectionInTransaction(tx,{orderId,companyId,userId,userName,expectedReopenVersion=0,req,excludedStockLineIds=new Set(),keepKnownCosts=false}){
    const scope=await tx.$queryRaw`SELECT "storeId" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} LIMIT 1`;
    if(!scope[0])throw Object.assign(new Error("Δεν βρέθηκε η αγορά."),{status:404});
    if(req?.user?.staffAccess===true)await requireStaffAction(tx,req,scope[0].storeId,'invoices.approve');
    await lockInvoiceStore(tx,companyId,scope[0].storeId);
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} FOR UPDATE`;
    // Supplier credit notes already post signed return quantities. The
    // purchase pack correction is positive stock and must never run on them.
    const credit=await tx.$queryRaw`SELECT d."id" FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND d."documentType"='CREDIT_NOTE' LIMIT 1`;
    if(credit[0])return {ok:true,skipped:"CREDIT_NOTE",correctedProducts:0};
    // Το INSERT λειτουργεί σαν idempotency lock. Αν υπάρχει ήδη, δεν αγγίζουμε stock.
    const marker=await tx.$queryRaw`
      INSERT INTO "PurchaseOrderPackCorrection" ("orderId","companyId","correctedByUserId","correctedByName","details")
      VALUES (${orderId},${companyId},${userId||null},${userName||null},'PENDING')
      ON CONFLICT ("orderId") DO NOTHING
      RETURNING "orderId"`;
    if(!marker[0])return {ok:true,idempotent:true,correctedProducts:0};

    const orders=await tx.$queryRaw`
      SELECT o."id",o."storeId",o."invoiceNumber",o."status",o."reopenVersion"
      FROM "PurchaseOrder" o
      WHERE o."id"=${orderId} AND o."companyId"=${companyId}
      LIMIT 1`;
    const order=orders[0];
    if(order&&n(order.reopenVersion)!==n(expectedReopenVersion))throw Object.assign(new Error("Η αγορά έχει επαναφερθεί ξανά. Η παλιά διόρθωση συσκευασίας δεν εφαρμόστηκε."),{status:409});
    if(!order||order.status!=="FINAL"){
      const error=new Error("Η διόρθωση ΚΒ→ΤΜΧ επιτρέπεται μόνο σε Οριστική αγορά.");
      error.status=409;
      throw error;
    }

    const posting=await tx.$queryRaw`SELECT "orderId" FROM "PurchaseOrderPosting" WHERE "orderId"=${orderId} LIMIT 1`;
    if(!posting[0]){
      const error=new Error("Δεν βρέθηκε κίνηση αποθήκης για την Οριστική αγορά.");
      error.status=409;
      throw error;
    }

    const lines=await tx.$queryRaw`
      SELECT "id","productId","description","quantity","netAmount","exciseTotal","stockUnitsPerInvoiceUnit",
        to_jsonb(l)->>'printedMeasureUnit' AS "printedMeasureUnit",to_jsonb(l)->>'stockMeasureUnit' AS "stockMeasureUnit"
      FROM "PurchaseOrderLine" l
      WHERE "orderId"=${orderId} AND "productId" IS NOT NULL
      ORDER BY "createdAt","id"`;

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

    // StockMovement references "User"; a POS operator is not one. The operator stays on the pack correction row.
    const movementUserId=req?.user?.tokenType==="STORE_OPERATOR"?null:(userId||null);
    const audit=[],newerPurchases=await productIdsWithNewerPurchase(tx,{companyId,orderId});
    for(const [productId,agg] of byProduct){
      const delta=agg.stockQty-agg.postedQty;
      const pieceCost=agg.costStockQty>0?(agg.net+agg.excise)/agg.costStockQty:0;
      if(Math.abs(delta)>0.000001){
        await tx.$executeRaw`
          UPDATE "StoreProduct"
          SET "currentStock"="currentStock"+${delta},"updatedAt"=NOW()
          WHERE "storeId"=${order.storeId} AND "productId"=${productId}`;
        await tx.$executeRaw`
          INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId")
          VALUES (${crypto.randomUUID()},${order.storeId},${productId},'PURCHASE_PACK_CORRECTION',${delta},${pieceCost},'PURCHASE_ORDER',${orderId},${`Διόρθωση ΚΒ→ΤΜΧ αγοράς ${order.invoiceNumber||orderId}: ${agg.details.join(" | ")}`},${movementUserId})`;
      }
      // Received only as free goods: the stock enters, the known cost stays.
      // Some suppliers bill free goods a token amount (0,01 €): below 3 cents and
      // below 4% of the retail price is never a purchase price.
      // A newer purchase, or an old invoice entered only for the supplier card, also leaves it.
      if(agg.net>0&&!newerPurchases.has(productId))await tx.$executeRaw`
        UPDATE "Product" SET "costPrice"=${pieceCost},"updatedAt"=NOW()
        WHERE "id"=${productId} AND "companyId"=${companyId}
          AND NOT (${pieceCost}::numeric<0.03 AND ${pieceCost}::numeric<0.04*COALESCE("salePrice",0))
          AND NOT (${keepKnownCosts}::boolean AND COALESCE("costPrice",0)>0)`;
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

    // Κιβώτιο που έμεινε «1 τεμάχιο» θα έδινε λάθος απόθεμα και κόστος κιβωτίου στο τεμάχιο.
    const cartons=await cartonLinesAsPieces(prisma,{orderId:req.params.orderId,companyId:req.user.companyId});
    if(cartons.length)return res.status(409).json({
      error:`${cartons.length===1?"Μία γραμμή είναι κιβώτιο αλλά έχει":`${cartons.length} γραμμές είναι κιβώτια αλλά έχουν`} μονάδα «Τεμάχιο»: ${cartons.slice(0,5).map(line=>`${line.description} (κιβώτιο × ${line.units})`).join(", ")}${cartons.length>5?" κ.ά.":""}. Άλλαξε τη μονάδα σε «Κιβώτιο» με τα τεμάχιά του και μετά κάνε Οριστικοποίηση. Αν είναι πράγματι τεμάχια, διόρθωσε τη λιανική του είδους.`,
      code:"PIECE_LINE_IS_CARTON",cartonLines:cartons});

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
