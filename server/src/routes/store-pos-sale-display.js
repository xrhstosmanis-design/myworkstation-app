import {fillDefaultVatDepartment} from "../lib/default-vat-department.js";
import {readUnsuccessfulEftposAttempts} from "./eftpos-attempt-read.js";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {Router} from "express";
import crypto from "crypto";
import {prisma} from "../prisma.js";
import {salesProductSearch} from '../lib/sales-product-search.js';

const router=Router();
let audienceColumnReady=false;
const money=value=>Number(value||0);
const uid=()=>crypto.randomUUID();

function assertStore(req,storeId){
  if((req.user?.tokenType==="STORE_OPERATOR"||req.user?.staffAccess===true)&&req.user.storeId!==storeId){
    const error=new Error("Η πρόσβαση ισχύει μόνο για το δικό σου κατάστημα.");
    error.status=403;
    throw error;
  }
}

async function ownedStore(req,storeId){
  assertStore(req,storeId);
  const store=await prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId,active:true},select:{id:true,name:true}});
  if(!store){const error=new Error("Δεν βρέθηκε ενεργό κατάστημα.");error.status=404;throw error}
  return store;
}

async function canOnlineCreate(req,storeId){
  if(req.user?.tokenType!=="STORE_OPERATOR")return true;
  const rows=await prisma.$queryRaw`
    SELECT COALESCE(p."permissions",'{}'::jsonb) AS "permissions",COALESCE(p."posAccess",TRUE) AS "posAccess"
    FROM "StoreOperatorCredential" c
    LEFT JOIN "StoreOperatorProfile" p ON p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
    WHERE c."id"=${req.user.operatorId||req.user.id} AND c."storeId"=${storeId} AND c."companyId"=${req.user.companyId} AND c."active"=TRUE LIMIT 1`;
  const row=rows[0];if(!row||row.posAccess===false)return false;
  const permissions=row.permissions&&typeof row.permissions==="object"?row.permissions:{};
  return Boolean(permissions.onlineBarcode);
}

async function nextSku(companyId,tx=prisma){
  const rows=await tx.$queryRaw`SELECT COALESCE(MAX(CASE WHEN "sku" ~ '^[0-8]?[0-9]{1,6}$' THEN "sku"::bigint END),10000)+1 AS next FROM "Product" WHERE "companyId"=${companyId}`;
  return String(rows[0]?.next||10001);
}

async function ensureCategorySchema(){
  await executeHotTableBootstrap(prisma,`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "subcategoryId" TEXT`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ProductSubcategory" ("id" TEXT NOT NULL PRIMARY KEY,"companyId" TEXT NOT NULL,"categoryId" TEXT NOT NULL,"legacyCode" TEXT,"name" TEXT NOT NULL,"property" TEXT NOT NULL DEFAULT 'STOCK_ITEM',"points" DECIMAL(14,4) NOT NULL DEFAULT 0,"pluGroup" INTEGER NOT NULL DEFAULT 0,"classification" TEXT NOT NULL DEFAULT 'MERCHANDISE',"eshopCode" TEXT,"active" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
}

const methodLabel=method=>method==="CASH"?"ΜΕΤΡΗΤΑ":method==="CARD"?"ΚΑΡΤΑ":method==="IRIS"?"IRIS":String(method||"ΠΛΗΡΩΜΗ");
const audienceLabel=audience=>({NORMAL:"Κανονική τιμή",DOCTOR:"Ιατρός",NURSE:"Νοσηλευτής / Νοσοκόμος",STAFF:"Προσωπικό",CUSTOMER:"Πελάτης"}[String(audience||"NORMAL")]||String(audience||"Κανονική τιμή"));
async function ensureAudienceColumn(){if(audienceColumnReady)return;await prisma.$executeRawUnsafe(`ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "audience" TEXT NOT NULL DEFAULT 'NORMAL'`);audienceColumnReady=true}
const euroPlain=value=>`${Number(value||0).toFixed(2).replace(".",",")} €`;

function normalizeSale(row){
  const payments=(row.payments||[]).map(payment=>({...payment,amount:money(payment.amount)}));
  const lines=(row.lines||[]).map(line=>({...line,quantity:money(line.quantity),unitPrice:money(line.unitPrice),lineTotal:money(line.lineTotal)}));
  const paymentSummary=payments.length>1
    ?`ΜΙΚΤΗ · ${payments.map(payment=>`${methodLabel(payment.method)} ${euroPlain(payment.amount)}`).join(" + ")}`
    :(payments[0]?`${methodLabel(payments[0].method)} ${euroPlain(payments[0].amount)}`:"ΧΩΡΙΣ ΠΛΗΡΩΜΗ");
  const productSummary=lines.length?lines.map(line=>`${Math.abs(Number(line.quantity||0))}× ${line.description}`).join(" · "):"Χωρίς προϊόντα";
  const movementType=row.source==="POS_REVERSAL"?(row.reversalKind==="CANCEL"?"CANCEL":"RETURN"):row.source==="EXCHANGE"?"EXCHANGE":row.source==="WASTE"?"WASTE":"SALE";
  const audience=row.audience||"NORMAL", audienceText=audienceLabel(audience), paymentSummaryWithAudience=`${audienceText} · ${paymentSummary}`;
  return {...row,total:money(row.total),subtotal:money(row.subtotal),discount:money(row.discount),payments,lines,paymentSummary:row.transactionMode==="INTERNAL_RETURN_PENDING_RBS"?`${paymentSummaryWithAudience} · Εκκρεμεί φορολογική επιστροφή RBS`:row.transactionMode==="INTERNAL_RETURN_FTEXT"?`${paymentSummaryWithAudience} · Εσωτερική επιστροφή Ftext`:paymentSummaryWithAudience,paymentMethod:`${productSummary} · ${paymentSummaryWithAudience}`,productSummary,audience,audienceLabel:audienceText,movementType};
}

router.get("/stores/:storeId/online-product-options",async(req,res,next)=>{
  try{
    const store=await ownedStore(req,req.params.storeId);
    await ensureAudienceColumn();
    if(!await canOnlineCreate(req,store.id))return res.status(403).json({error:"Δεν έχεις δικαίωμα «Online αναζήτηση barcode (PoS)» από το BackOffice."});
    await ensureCategorySchema();
    const categories=await prisma.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "name"`;
    const subcategories=await prisma.$queryRaw`SELECT "id","categoryId","name" FROM "ProductSubcategory" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "name"`;
    res.json({categories,subcategories});
  }catch(error){next(error)}
});

router.post("/stores/:storeId/online-product-create",async(req,res,next)=>{
  try{
    await ensureAudienceColumn();
    const store=await ownedStore(req,req.params.storeId);
    if(!await canOnlineCreate(req,store.id))return res.status(403).json({error:"Δεν έχεις δικαίωμα «Online αναζήτηση barcode (PoS)» από το BackOffice."});
    await ensureCategorySchema();
    const body=req.body&&typeof req.body==="object"?req.body:{};
    const barcode=String(body.barcode||"").trim(),name=String(body.name||"").trim().replace(/\s+/g," "),categoryId=String(body.categoryId||"").trim()||null,subcategoryId=String(body.subcategoryId||"").trim()||null;
    const salePrice=Number(body.salePrice||0),costPrice=Number(body.costPrice||0),vatRate=Number(body.vatRate),openingStock=Number(body.openingStock||0),unit=["PIECE","KG","LITER","PACKAGE"].includes(body.unit)?body.unit:"PIECE";
    if(!/^\d{6,18}$/.test(barcode))return res.status(400).json({error:"Βάλε έγκυρο barcode."});
    if(name.length<2||name.length>250)return res.status(400).json({error:"Βάλε έγκυρη περιγραφή είδους."});
    if(!categoryId)return res.status(400).json({error:"Επίλεξε κατηγορία."});
    if(!Number.isFinite(vatRate)||vatRate<0||vatRate>100)return res.status(400).json({error:"Επίλεξε σωστό ΦΠΑ."});
    if(!Number.isFinite(salePrice)||salePrice<=0)return res.status(400).json({error:"Η λιανική τιμή πρέπει να είναι μεγαλύτερη από 0 €."});
    if(!Number.isFinite(costPrice)||costPrice<0||!Number.isFinite(openingStock)||openingStock<0)return res.status(400).json({error:"Έλεγξε τιμή αγοράς και αρχικό stock."});
    const category=(await prisma.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "id"=${categoryId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`)[0];
    if(!category)return res.status(400).json({error:"Η κατηγορία δεν είναι έγκυρη."});
    let subcategory=null;
    if(subcategoryId){subcategory=(await prisma.$queryRaw`SELECT "id","name" FROM "ProductSubcategory" WHERE "id"=${subcategoryId} AND "categoryId"=${categoryId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`)[0];if(!subcategory)return res.status(400).json({error:"Η υποκατηγορία δεν ανήκει στην επιλεγμένη κατηγορία."})}
    const duplicate=await prisma.$queryRaw`SELECT p."id",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${req.user.companyId} AND pb."barcode"=${barcode} LIMIT 1`;
    if(duplicate[0])return res.status(409).json({error:`Το barcode υπάρχει ήδη στο «${duplicate[0].name}».`});
    const productId=uid();let sku="";
    await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user.companyId+":product-sku"}))`;
      sku=await nextSku(req.user.companyId,tx);
      await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","subcategoryId","sku","name","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active") VALUES (${productId},${req.user.companyId},${categoryId},${subcategoryId},${sku},${name},${unit},${vatRate},true,${salePrice},${costPrice},true,true)`;
      await fillDefaultVatDepartment(tx,{companyId:req.user.companyId,productId,vatRate:vatRate});
      await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${uid()},${productId},${barcode},1)`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active") VALUES (${uid()},${store.id},${productId},${salePrice},${openingStock},true)`;
      if(openingStock>0)await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${uid()},${store.id},${productId},'MANUAL_ADJUSTMENT',${openingStock},${costPrice},'POS_ONLINE_NEW_PRODUCT',${productId},'Αρχικό stock από νέο είδος μέσω Online αναζήτησης POS',${req.user.tokenType==='STORE_OPERATOR'?null:req.user.id})`;
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${uid()},${req.user.companyId},${store.id},${req.user.operatorId||req.user.id},${req.user.id},'POS_ONLINE_PRODUCT_CREATE',${JSON.stringify({productId,sku,barcode,name,categoryId,subcategoryId,salePrice,costPrice,vatRate,openingStock,inventoryLinked:true})}::jsonb)`;
    });
    res.status(201).json({ok:true,id:productId,sku,barcode,name,salePrice,costPrice,currentStock:openingStock,vatRate,categoryId,categoryName:category.name,subcategoryId,subcategoryName:subcategory?.name||null,unit,inventoryLinked:true});
  }catch(error){next(error)}
});

router.get("/stores/:storeId/sales/recent",async(req,res,next)=>{
  try{
    const store=await ownedStore(req,req.params.storeId);
    const shiftView=req.query?.view==="SHIFT",operator=req.user?.tokenType==="STORE_OPERATOR";
    if(shiftView&&operator&&!req.user.permissions?.includes("SHIFT_TRANSACTIONS"))return res.status(403).json({error:"Δεν έχεις δικαίωμα «Συναλλαγές βάρδιας» από το BackOffice."});
    const ownShift=shiftView&&operator&&!req.user.permissions?.includes("STORE_LEDGER_REVIEW");
    const history=req.query?.history==="1"&&(shiftView||req.query?.view==="RETURN"),returnView=history&&req.query?.view==="RETURN",activeView=shiftView||returnView;
    if(returnView&&operator&&!req.user.permissions?.some(p=>p==="RETURN_ITEMS"||p==="TRANSACTION_REVERSAL"))return res.status(403).json({error:"Δεν έχεις δικαίωμα προβολής πωλήσεων για επιστροφή/διόρθωση από το BackOffice."});
    const sessionId=history?String(req.query?.sessionId||"").trim():"";
    const page=history?Number(req.query?.page||1):1, oldest=history&&req.query?.sort==="oldest", search=history?String(req.query?.q||"").trim():"";
    if(history&&(!Number.isSafeInteger(page)||page<1||page>10000||sessionId.length>200||search.length>120||(returnView&&!sessionId)))return res.status(400).json({error:"Μη έγκυρη αναζήτηση συναλλαγών βάρδιας."});
    const amountText=search.replace(/\s*€\s*$/,'').replace(',','.');
    const amount=history&&/^-?\d{1,12}(?:\.\d{1,2})?$/.test(amountText)?Number(amountText):null;
    const timeSearch=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(search)?search:null;
    const limit=history?51:50,offset=history?(page-1)*50:0;
    let terminalPos=null;
    if(activeView&&operator){
      terminalPos=String(req.user.terminalPos||"").trim().toUpperCase().slice(0,120);
      if(!terminalPos){
        const profiles=await prisma.$queryRaw`SELECT COALESCE(NULLIF(TRIM("terminalPos"),''),'MAIN') AS "terminalPos" FROM "StoreOperatorProfile" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "employeeId"=${req.user.employeeId} LIMIT 1`;
        terminalPos=String(profiles[0]?.terminalPos||"MAIN").trim().toUpperCase().slice(0,120);
      }
    }
    const fetchedRows=await prisma.$queryRaw`
      WITH active_shift_ledger AS MATERIALIZED (
        SELECT tx."companyId",tx."storeId",tx."sessionId",tx."description"
        FROM "CashShiftSession" sh JOIN "StoreTransaction" tx
          ON tx."sessionId"=sh."id" AND tx."companyId"=sh."companyId" AND tx."storeId"=sh."storeId"
        WHERE ${activeView} AND sh."companyId"=${req.user.companyId} AND sh."storeId"=${store.id}
          AND sh."status"='OPEN' AND (${!operator} OR sh."terminalPos"=${terminalPos})
          AND (${!sessionId} OR sh."id"=${sessionId})
      ),page AS MATERIALIZED (
      -- Pick the page first; everything below is read only for these sales.
      SELECT picked."id",ROW_NUMBER() OVER () AS "position" FROM (
      SELECT s."id" FROM "Sale" s
      WHERE s."companyId"=${req.user.companyId} AND s."storeId"=${store.id}
        AND (${!ownShift} OR s."operatorEmployeeId"=${req.user.employeeId||null})
        -- Ledger descriptions carry the full sale id. Reading those ids once keeps
        -- the exact check below off every other sale in the store's history.
        AND (${!activeView} OR s."source"='ONLINE_POS' OR length(s."id")<>36 OR s."id"=ANY(ARRAY(
          SELECT (regexp_matches(tx."description",'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}','g'))[1] FROM active_shift_ledger tx
        )))
        AND (${!activeView} OR EXISTS (
          SELECT 1 FROM active_shift_ledger tx
          WHERE tx."companyId"=s."companyId" AND tx."storeId"=s."storeId"
            AND (COALESCE(tx."description",'') LIKE ('%'||s."id"||'%') OR (s."source"='ONLINE_POS' AND EXISTS (
              SELECT 1 FROM "StoreOperatorAudit" a WHERE a."companyId"=s."companyId" AND a."storeId"=s."storeId"
                AND a."eventType"='POS_SALE_COMPLETED' AND a."details"->>'saleId'=s."id" AND a."details"->>'sessionId'=tx."sessionId"
                AND tx."description" IN ('ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · ΜΕΤΡΗΤΑ','ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · ΚΑΡΤΑ','ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · IRIS (ΠΙΛΟΤΙΚΟ)')
            )) )
        ))
        AND (s."source" IN ('POS','EXCHANGE','POS_REVERSAL','WASTE') OR s."source"='ONLINE_POS') AND s."status"='COMPLETED'
        AND (${!returnView} OR (s."source"='POS' AND COALESCE(s."reversalState",'')='' AND NOT EXISTS (
          SELECT 1 FROM "Sale" rs WHERE rs."originalSaleId"=s."id" AND rs."companyId"=s."companyId" AND rs."storeId"=s."storeId" AND rs."transactionMode" IN ('INTERNAL_RETURN_PENDING_RBS','INTERNAL_RETURN_FTEXT')
        )))
        AND (${!search} OR strpos(lower(COALESCE(s."receiptNumber"::text,'')),lower(${search}))>0
          OR (${amount}::numeric IS NOT NULL AND ROUND(s."total"::numeric,2)=${amount}::numeric)
          OR (${timeSearch}::text IS NOT NULL AND to_char((CASE WHEN pg_typeof(COALESCE(s."occurredAt",s."createdAt"))::text='timestamp without time zone' THEN COALESCE(s."occurredAt",s."createdAt")::timestamp AT TIME ZONE 'UTC' ELSE COALESCE(s."occurredAt",s."createdAt")::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')=${timeSearch}))
      ORDER BY CASE WHEN ${oldest} THEN COALESCE(s."occurredAt",s."createdAt") END ASC,
               CASE WHEN ${history} AND ${!oldest} THEN COALESCE(s."occurredAt",s."createdAt") END DESC,
               CASE WHEN ${oldest} THEN s."id" END ASC,s."createdAt" DESC,s."id" DESC
      LIMIT ${limit} OFFSET ${offset}) picked
      ),sale_ledger AS MATERIALIZED (
        -- One pass over the store ledger instead of one scan per displayed sale.
        SELECT DISTINCT ON (page."id") page."id" AS "saleId",st."sessionId",st."actorName"
        FROM "StoreTransaction" st
        CROSS JOIN LATERAL regexp_matches(st."description",'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}','g') AS found(ids)
        JOIN page ON page."id"=found.ids[1]
        WHERE st."companyId"=${req.user.companyId} AND st."storeId"=${store.id}
          -- A movement cannot name a sale before the sale exists; one day covers clock differences.
          AND st."occurredAt">=(SELECT MIN(LEAST(COALESCE(ps."occurredAt",ps."createdAt"),ps."createdAt")) FROM page JOIN "Sale" ps ON ps."id"=page."id")-INTERVAL '1 day'
        ORDER BY page."id",st."occurredAt",st."id"
      )
      SELECT s."id",s."operatorEmployeeId",s."receiptNumber",s."total",s."subtotal",s."discount",s."audience",s."occurredAt",s."createdAt",
             s."transactionMode",s."delayedReason",s."reversalState",s."reversalKind",s."originalSaleId",s."fiscalStatus",s."source",to_jsonb(s)->>'operationChannel' AS "operationChannel",c."name" AS "customerName",

             EXISTS(SELECT 1 FROM "Sale" rs WHERE rs."originalSaleId"=s."id" AND rs."companyId"=s."companyId" AND rs."storeId"=s."storeId" AND rs."transactionMode" IN ('INTERNAL_RETURN_PENDING_RBS','INTERNAL_RETURN_FTEXT')) AS "internalReturnPending",
             COALESCE(CASE WHEN s."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN sale_ledger."sessionId" ELSE (SELECT st."sessionId" FROM "StoreTransaction" st WHERE st."companyId"=s."companyId" AND st."storeId"=s."storeId" AND COALESCE(st."description",'') LIKE ('%'||s."id"||'%') ORDER BY st."occurredAt" ASC LIMIT 1) END,(SELECT a."details"->>'sessionId' FROM "StoreOperatorAudit" a JOIN "CashShiftSession" sh ON sh."id"=a."details"->>'sessionId' AND sh."companyId"=s."companyId" AND sh."storeId"=s."storeId" WHERE s."source"='ONLINE_POS' AND a."companyId"=s."companyId" AND a."storeId"=s."storeId" AND a."eventType"='POS_SALE_COMPLETED' AND a."details"->>'saleId'=s."id" ORDER BY a."createdAt",a."id" LIMIT 1)) AS "sessionId",
             COALESCE(CASE WHEN s."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN sale_ledger."actorName" ELSE (SELECT st."actorName" FROM "StoreTransaction" st WHERE st."companyId"=s."companyId" AND st."storeId"=s."storeId" AND COALESCE(st."description",'') LIKE ('%'||s."id"||'%') ORDER BY st."occurredAt" ASC LIMIT 1) END,'Πωλητής') AS "actorName",
             COALESCE((SELECT json_agg(st."id" ORDER BY st."id") FROM "StoreTransaction" st WHERE st."companyId"=s."companyId" AND st."storeId"=s."storeId" AND st."type" IN ('SALE_CASH','SALE_CARD','SALE_IRIS') AND EXISTS (
               SELECT 1 FROM "StoreOperatorAudit" a WHERE s."source"='ONLINE_POS' AND a."companyId"=s."companyId" AND a."storeId"=s."storeId" AND a."eventType"='POS_SALE_COMPLETED' AND a."details"->>'saleId'=s."id" AND a."details"->>'sessionId'=st."sessionId"
                 AND st."description" IN ('ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · ΜΕΤΡΗΤΑ','ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · ΚΑΡΤΑ','ONLINE ΠΑΡΑΓΓΕΛΙΑ '||(a."details"->>'onlineOrderNumber')||' · IRIS (ΠΙΛΟΤΙΚΟ)')
             )),'[]'::json) AS "shiftTransactionIds",
             COALESCE((SELECT json_agg(json_build_object('method',p."method",'amount',p."amount") ORDER BY p."createdAt",p."id") FROM "Payment" p WHERE p."saleId"=s."id"),'[]'::json) AS "payments",
             COALESCE((SELECT json_agg(json_build_object('id',l."id",'productId',l."productId",'description',l."description",'quantity',l."quantity",'unitPrice',l."unitPrice",'lineTotal',l."lineTotal",'categoryName',COALESCE(ca."name",'Χωρίς κατηγορία')) ORDER BY l."createdAt",l."id") FROM "SaleLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=s."companyId" LEFT JOIN "ProductCategory" ca ON ca."id"=p."categoryId" WHERE l."saleId"=s."id"),'[]'::json) AS "lines"
      FROM page JOIN "Sale" s ON s."id"=page."id"
      LEFT JOIN sale_ledger ON sale_ledger."saleId"=s."id"
      LEFT JOIN "Customer" c ON c."id"=s."customerId" AND c."companyId"=s."companyId"
      ORDER BY page."position"`;
    const rows=history?fetchedRows.slice(0,50):fetchedRows;
    const issuedIds=rows.filter(row=>row.fiscalStatus==="ISSUED"&&row.operationChannel==="COUNTER").map(row=>row.id);
    let internalIds=new Set();
    if(issuedIds.length){
      const exists=await prisma.$queryRaw`SELECT to_regclass('"RbsCapDriverV1Request"') IS NOT NULL AS "exists"`;
      if(exists[0]?.exists){const requests=await prisma.$queryRaw`SELECT "saleId" FROM "RbsCapDriverV1Request" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "status"='SALE_COMMITTED' AND "saleId"=ANY(${issuedIds}::text[])`;internalIds=new Set(requests.map(row=>row.saleId));}
    }
    const ftextInternalIds=new Set();
    if(issuedIds.length&&req.user.staffAccess!==true){
      const [table]=await prisma.$queryRaw`SELECT to_regclass('"FtextCashRequest"') IS NOT NULL AS "exists"`;
      if(table?.exists){
        const requests=await prisma.$queryRaw`SELECT "saleId" FROM "FtextCashRequest" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "status"='SALE_COMMITTED' AND "saleId"=ANY(${issuedIds}::text[])`;
        for(const request of requests)if(!internalIds.has(request.saleId))ftextInternalIds.add(request.saleId);
      }
    }
    if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,store.id,'sales.read');
    const includeEftpos=shiftView&&req.query?.includeEftpos==="1";
    const eftposAttempts=includeEftpos ? await readUnsuccessfulEftposAttempts(prisma,{
      companyId:req.user.companyId,storeId:store.id,terminalPos,
      operatorId:ownShift ? (req.user.operatorId||req.user.id) : null,
      activeShift:true,limit:50,
    }) : [];
    res.json({store,rows:rows.map(row=>normalizeSale({...row,canInternalReturn:req.user.staffAccess!==true&&(internalIds.has(row.id)||ftextInternalIds.has(row.id)),internalReturnProvider:ftextInternalIds.has(row.id)?'FTEXT':undefined})),...(includeEftpos?{eftposAttempts}:{}),...(history?{pageInfo:{page,hasMore:fetchedRows.length>50}}:{})});
  }catch(error){next(error)}
});

router.get("/sales/journal",async(req,res,next)=>{
  try{
    const search=salesProductSearch(req.query.q);
    await ensureAudienceColumn();
    const storeId=req.query.storeId?String(req.query.storeId):null;
    if(req.user?.tokenType==="STORE_OPERATOR"){
      if(storeId&&req.user.storeId!==storeId)return res.status(403).json({error:"Η πρόσβαση ισχύει μόνο για το δικό σου κατάστημα."});
    }
    if(storeId){const store=await prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId,active:true},select:{id:true}});if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."})}
    const to=req.query.to?new Date(String(req.query.to)):new Date();
    const from=req.query.from?new Date(String(req.query.from)):new Date(to.getTime()-30*86400000);
    if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>to)return res.status(400).json({error:"Μη έγκυρο διάστημα ημερομηνιών."});
    const operatorStoreId=req.user?.tokenType==="STORE_OPERATOR"?req.user.storeId:null;
    const rows=await prisma.$queryRaw`
      WITH page AS MATERIALIZED (
      SELECT picked."id",ROW_NUMBER() OVER () AS "position" FROM (
      SELECT s."id" FROM "Sale" s
      JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
      WHERE s."companyId"=${req.user.companyId}
        AND (${storeId}::text IS NULL OR s."storeId"=${storeId})
        AND (${operatorStoreId}::text IS NULL OR s."storeId"=${operatorStoreId})
        AND s."occurredAt">=${from} AND s."occurredAt"<=${to}
        AND s."source" IN ('POS','EXCHANGE','POS_REVERSAL')
        AND (${search.text===''} OR EXISTS(
          SELECT 1 FROM "SaleLine" searched
          LEFT JOIN "Product" product ON product."id"=searched."productId" AND product."companyId"=s."companyId"
          WHERE searched."saleId"=s."id" AND (
            TRANSLATE(LOWER(searched."description"),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like}
            OR TRANSLATE(LOWER(product."name"),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like}
            OR TRANSLATE(LOWER(product."sku"),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like}
            OR EXISTS(SELECT 1 FROM "ProductBarcode" barcode WHERE barcode."productId"=product."id" AND TRANSLATE(LOWER(barcode."barcode"),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like})
          )
        ))
      ORDER BY s."occurredAt" DESC LIMIT 500) picked
      ),sale_ledger AS MATERIALIZED (
        SELECT DISTINCT ON (page."id",tx."storeId") page."id" AS "saleId",tx."storeId",tx."actorName"
        FROM "StoreTransaction" tx
        CROSS JOIN LATERAL regexp_matches(tx."description",'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}','g') AS found(ids)
        JOIN page ON page."id"=found.ids[1]
        WHERE tx."companyId"=${req.user.companyId}
          AND (${storeId}::text IS NULL OR tx."storeId"=${storeId})
          AND tx."occurredAt">=(SELECT MIN(LEAST(COALESCE(ps."occurredAt",ps."createdAt"),ps."createdAt")) FROM page JOIN "Sale" ps ON ps."id"=page."id")-INTERVAL '1 day'
        ORDER BY page."id",tx."storeId",tx."occurredAt"
      )
      SELECT s."id",s."receiptNumber",s."total",s."subtotal",s."discount",s."audience",s."occurredAt",s."createdAt",s."status",
             s."transactionMode",s."delayedReason",s."reversalState",s."reversalKind",s."originalSaleId",s."fiscalStatus",s."source",st."name" AS "storeName",c."name" AS "customerName",
             COALESCE(CASE WHEN s."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN sale_ledger."actorName" ELSE (SELECT tx."actorName" FROM "StoreTransaction" tx WHERE tx."companyId"=s."companyId" AND tx."storeId"=s."storeId" AND COALESCE(tx."description",'') LIKE ('%'||s."id"||'%') ORDER BY tx."occurredAt" ASC LIMIT 1) END,'Πωλητής') AS "actorName",
             COALESCE((SELECT json_agg(json_build_object('method',p."method",'amount',p."amount") ORDER BY p."createdAt",p."id") FROM "Payment" p WHERE p."saleId"=s."id"),'[]'::json) AS "payments",
             COALESCE((SELECT json_agg(json_build_object('id',l."id",'productId',l."productId",'description',l."description",'quantity',l."quantity",'unitPrice',l."unitPrice",'lineTotal',l."lineTotal") ORDER BY l."createdAt",l."id") FROM "SaleLine" l WHERE l."saleId"=s."id"),'[]'::json) AS "lines"
      FROM page JOIN "Sale" s ON s."id"=page."id"
      LEFT JOIN sale_ledger ON sale_ledger."saleId"=s."id" AND sale_ledger."storeId"=s."storeId"
      JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
      LEFT JOIN "Customer" c ON c."id"=s."customerId" AND c."companyId"=s."companyId"
      ORDER BY page."position"`;
    res.json({from,to,search:search.text,rows:rows.map(normalizeSale)});
  }catch(error){next(error)}
});

export default router;

