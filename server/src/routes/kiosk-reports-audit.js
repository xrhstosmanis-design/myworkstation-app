import {CAMERA_ZONE_EVENT,CAMERA_ZONE_LABEL,CAMERA_ZONE_SOURCE,cameraZoneAuditItems} from "../services/camera-zone-events.js";
import {readUnsuccessfulEftposAttempts} from "./eftpos-attempt-read.js";
import {ownerWithdrawalEventDescription} from "../services/owner-cash-withdrawal.js";
import {auditExtraLabels,auditReadableRecord,shiftCashTransferLabel} from "../../../shared/audit-readable.mjs";
import {validateAuditTimes,enrichAuditSaleItems} from "../lib/audit-readable-records.js";
import {greeceDateInput,greeceRangeDate} from "../../../shared/greece-time.mjs";
import {Router} from "express";
import {athensCalendarStart} from "../lib/athens-calendar-start.js";
import crypto from "node:crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {ensureKioskReportAuditSchema,insertKioskAuditEvent} from "../kiosk-report-audit.js";
import {jumboCameraKey,JUMBO_CONNECTOR_TYPE,JUMBO_LAB_POS1_PATTERN} from "../services/jumbo-lab-video-command.js";
import {createVideoTimeRequest,VIDEO_TIME_SOURCE} from "../services/video-time-clips.js";
import {buildVendorClientFallback} from "../services/video-adapters.js";
import {enqueueVideoCommand,latestEventArtifact,readyVideoArtifact,videoCommandStatus,videoConnectorStatus} from "../services/video-connector-commands.js";

const auditEventLabels={PURCHASE_COST_INCREASED:"Αύξηση τιμής αγοράς",SUPPLIER_DISCOUNT_REDUCED:"Μείωση έκπτωσης προμηθευτή",OWNER_CASH_WITHDRAWAL_RECORDED:"Καταχώριση ανάληψης ιδιοκτήτη",SUPPLIER_CREDIT_CASH_APPLIED:"Συμψηφισμός πιστωτικού / επιστροφή προμηθευτή",SUPPLIER_PAYMENT:"Πληρωμή προμηθευτή",OTHER_EXPENSE:"Λοιπό έξοδο",SALE_CASH:"Πώληση με μετρητά",SALE_CARD:"Πώληση με κάρτα",SALE_IRIS:"Πληρωμή με IRIS",PERCENTAGES:"Ποσοστά",TRANSFER_AMOUNT:"Μεταφορά ποσού",TRANSFER_OUT:"Μετρητά προς Ιδιοκτήτη",SAFE_ADJUSTMENT:"Διόρθωση χρηματοκιβωτίου",SALE_MIXED:"Μικτή πώληση",SALE_CREDIT:"Πώληση με πίστωση",BANK_DEPOSIT:"Κατάθεση τράπεζας",BANK_WITHDRAWAL:"Ανάληψη τράπεζας",POS_SALE_COMPLETED:"Ολοκλήρωση πώλησης",AUDIENCE_DISCOUNT_SELECTED:"Επιλογή δικαιούχου έκπτωσης",CART_ITEM_ADD:"Προσθήκη προϊόντος στο καλάθι",CART_QTY_CHANGE:"Αλλαγή ποσότητας στο καλάθι",ITEM_CHANGE_REQUEST:"Αίτημα αλλαγής είδους",ITEM_EXCHANGE_COMPLETED:"Ολοκλήρωση αλλαγής είδους",HOLD_RESTORE:"Επαναφορά αναμονής",HOLD_SAVE:"Αποθήκευση αναμονής",POS_RETURN:"Ολική επιστροφή",POS_RETURN_ITEMS:"Μερική επιστροφή",POS_SELF_CONSUMPTION:"Προσωπική κατανάλωση",POS_PRODUCT_DESTRUCTION:"Καταστροφή προϊόντων",POS_CANCEL:"Ακύρωση πώλησης",CART_ITEM_REMOVE:"Διαγραφή προϊόντος από καλάθι",CART_CANCEL:"Ακύρωση λίστας πώλησης",PRICE_CHANGE:"Χειροκίνητη αλλαγή τιμής",PERMANENT_PRICE_CHANGE:"Μόνιμη αλλαγή τιμής",SHIFT_CLOSE_SHORTAGE_ATTEMPT:"Προσπάθεια κλεισίματος με έλλειμμα",SHIFT_CLOSED_WITH_CONFIRMED_SHORTAGE:"Κλείσιμο με επιβεβαιωμένο έλλειμμα",BANK_DEPOSIT_PROOF_UPLOADED:"Ανέβασμα αποδεικτικού κατάθεσης",BANK_DEPOSIT_AUTO_MATCHED:"Αυτόματη αντιστοίχιση κατάθεσης",BANK_DEPOSIT_PROOF_DISCREPANCY:"Απόκλιση αποδεικτικού κατάθεσης",BANK_LEDGER_CONFIRMED:"Επιβεβαίωση τραπεζικής κίνησης",BANK_LEDGER_DISCREPANCY:"Απόκλιση τραπεζικής κίνησης",BANK_LEDGER_CANCELLED:"Ακύρωση τραπεζικής κίνησης",OTHER_EXPENSE_CONFIRMED:"Επιβεβαίωση λοιπού εξόδου",OTHER_EXPENSE_DISCREPANCY:"Απόκλιση λοιπού εξόδου",SUPPLIER_SETTLEMENT_CONFIRMED:"Επιβεβαίωση πληρωμής προμηθευτή",SUPPLIER_SETTLEMENT_DISCREPANCY:"Απόκλιση πληρωμής προμηθευτή",SUPPLIER_SETTLEMENT_CANCELLED:"Ακύρωση πληρωμής προμηθευτή"};
auditEventLabels[CAMERA_ZONE_EVENT]=CAMERA_ZONE_LABEL;
auditEventLabels.EFTPOS_DECLINED="Απορριφθείσα EFTPOS";
auditEventLabels.EFTPOS_UNCERTAIN="Μη επιβεβαιωμένη πληρωμή EFTPOS";
auditEventLabels.PAYMENT_AMOUNT_CORRECTED="Διόρθωση πληρωμής";
auditEventLabels.CUSTOMER_RECEIPT_CASH="Είσπραξη οφειλής μετρητών";
auditEventLabels.CUSTOMER_RECEIPT_CARD="Είσπραξη οφειλής κάρτας";
auditEventLabels.NON_FISCAL_COPY_PRINT_REQUEST="Αίτημα εκτύπωσης αντιγράφου NON_FISCAL";
auditEventLabels.LABEL_PREVIEW_OPENED="Άνοιγμα προεπισκόπησης ετικέτας";
auditEventLabels.PRODUCT_CARD_UPDATED="Διόρθωση είδους";
auditEventLabels.PRODUCT_BARCODE_TRANSFERRED="Μεταφορά barcode";
auditEventLabels.MASTER_PRODUCTS_DISPATCHED="Αποστολή προϊόντων από Master Catalog";
auditEventLabels.STOCK_MANUAL_ADJUSTMENT="Χειροκίνητη διόρθωση αποθέματος";
auditEventLabels.STOCK_STOCKTAKE_ADJUSTMENT="Διόρθωση αποθέματος από απογραφή";
auditEventLabels.STOCK_WASTE="Καταστροφή / Φύρα είδους";
auditEventLabels.STOCK_SUPPLIER_RETURN="Επιστροφή σε προμηθευτή";
auditEventLabels.PURCHASE_ORDER_DELETED="Διαγραφή πρόχειρου τιμολογίου";
auditEventLabels.INVOICE_LINE_CORRECTED="Διόρθωση γραμμής τιμολογίου";
auditEventLabels.PURCHASE_ORDER_DRAFT_CREATED="Δημιουργία πρόχειρου τιμολογίου";
auditEventLabels.PURCHASE_ORDER_DRAFT_UPDATED="Ενημέρωση πρόχειρου τιμολογίου";
auditEventLabels.PURCHASE_ORDER_LINE_ADDED="Προσθήκη γραμμής τιμολογίου";
auditEventLabels.PURCHASE_ORDER_LINE_DELETED="Διαγραφή γραμμής τιμολογίου";
auditEventLabels.OPERATOR_CREATED="Δημιουργία χειριστή";
auditEventLabels.OPERATOR_PROFILE_UPDATED="Αλλαγή ρόλου / δικαιωμάτων χειριστή";
auditEventLabels.OPERATOR_PIN_CHANGED="Αλλαγή PIN χειριστή";
auditEventLabels.OPERATOR_PIN_RANDOMIZED="Νέο τυχαίο PIN χειριστή";
auditEventLabels.OPERATOR_DEACTIVATED="Απενεργοποίηση χειριστή";
auditEventLabels.OPERATOR_LOGIN_PIN="Είσοδος χειριστή με PIN";
auditEventLabels.OPERATOR_LOGIN_CARD="Είσοδος χειριστή με κάρτα";
auditEventLabels.OPERATOR_LOGOUT="Έξοδος χειριστή";
auditEventLabels.DINING_AREA_CREATED="Δημιουργία σάλας";
auditEventLabels.DINING_TABLE_CREATED="Δημιουργία τραπεζιού";
auditEventLabels.DINING_TABLE_UPDATED="Ενημέρωση τραπεζιού";
auditEventLabels.TABLE_ORDER_SENT="Αποστολή παραγγελίας τραπεζιού";
auditEventLabels.TABLE_ORDER_ROUND_SENT="Αποστολή νέου γύρου τραπεζιού";
auditEventLabels.TABLE_ORDER_WAITER_CHANGED="Αλλαγή σερβιτόρου τραπεζιού";
auditEventLabels.TABLE_ORDER_RESTRUCTURED="Μεταβολή λογαριασμού τραπεζιού";
auditEventLabels.TABLE_PREPARATION_READY="Ολοκλήρωση παρασκευής τραπεζιού";
const operatorLifecycleEvents=new Set(["OPERATOR_CREATED","OPERATOR_PROFILE_UPDATED","OPERATOR_PIN_CHANGED","OPERATOR_PIN_RANDOMIZED","OPERATOR_DEACTIVATED","OPERATOR_LOGIN_PIN","OPERATOR_LOGIN_CARD","OPERATOR_LOGOUT"]);
auditEventLabels.PRODUCT_CREATE="Δημιουργία νέου είδους";
const greekAuditEventLabel=(eventType,id)=>shiftCashTransferLabel(id,eventType)||auditExtraLabels[eventType]||auditEventLabels[eventType]||"Άλλη καταγεγραμμένη κίνηση";
const audienceLabel=details=>details?.audienceLabel||({NORMAL:"Κανονική τιμή",DOCTOR:"Ιατρός",NURSE:"Νοσηλευτής / Νοσοκόμος",STAFF:"Προσωπικό",CUSTOMER:"Πελάτης"}[details?.audience]||"");
const invoiceAuditDescription=(eventType,details={})=>{
  const invoiceNumber=details.invoiceNumber||details.after?.invoiceNumber||details.before?.invoiceNumber||details.orderId||"—";
  if(eventType==="PURCHASE_ORDER_DRAFT_CREATED")return `ΔΗΜΙΟΥΡΓΙΑ ΠΡΟΧΕΙΡΟΥ ΤΙΜΟΛΟΓΙΟΥ · ${invoiceNumber} · χωρίς κίνηση stock`;
  if(eventType==="PURCHASE_ORDER_DRAFT_UPDATED")return `ΕΝΗΜΕΡΩΣΗ ΠΡΟΧΕΙΡΟΥ ΤΙΜΟΛΟΓΙΟΥ · ${invoiceNumber} · χωρίς κίνηση stock`;
  const line=details.after||details.line||details.before||{};
  if(eventType==="PURCHASE_ORDER_LINE_ADDED")return `ΠΡΟΣΘΗΚΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ · ${invoiceNumber} · ${line.description||line.supplierCode||details.lineId||"—"} · ποσότητα ${n(line.quantity)} · χωρίς κίνηση stock`;
  if(eventType==="PURCHASE_ORDER_LINE_DELETED")return `ΔΙΑΓΡΑΦΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ · ${invoiceNumber} · ${line.description||line.supplierCode||details.lineId||"—"} · ποσότητα ${n(line.quantity)} · χωρίς κίνηση stock`;
  if(eventType==="INVOICE_LINE_CORRECTED")return `ΔΙΟΡΘΩΣΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ · ${invoiceNumber} · ${line.description||line.supplierCode||details.lineId||"—"} · ποσότητα ${n(line.quantity)} · καθαρή αξία ${n(line.netAmount).toFixed(2)} € · χωρίς κίνηση stock${details.productRenamed?` · ΟΝΟΜΑ ΚΑΡΤΑΣ: ${details.productRenamed.from} → ${details.productRenamed.to}`:""}`;
  return null;
};
const safeOperatorLifecycleDetails=details=>({
  ...(details.employeeId?{employeeId:String(details.employeeId)}:{}),
  ...(details.role?{role:String(details.role)}:{}),
  ...(typeof details.active==="boolean"?{active:details.active}:{}),
  ...(typeof details.posAccess==="boolean"?{posAccess:details.posAccess}:{}),
  ...(typeof details.backofficeAccess==="boolean"?{backofficeAccess:details.backofficeAccess}:{}),
  ...(details.cardLast4?{cardLast4:String(details.cardLast4).slice(-4)}:{}),
  ...(details.terminalPos?{terminalPos:String(details.terminalPos)}:{})
});
const operatorLifecycleDescription=(eventType,details={})=>{
  const safe=safeOperatorLifecycleDetails(details),parts=[greekAuditEventLabel(eventType).toLocaleUpperCase("el-GR")];
  if(safe.role)parts.push(`Ρόλος ${safe.role}`);
  if(typeof safe.active==="boolean")parts.push(safe.active?"Ενεργός":"Ανενεργός");
  if(typeof safe.posAccess==="boolean")parts.push(`POS ${safe.posAccess?"Ναι":"Όχι"}`);
  if(typeof safe.backofficeAccess==="boolean")parts.push(`BackOffice ${safe.backofficeAccess?"Ναι":"Όχι"}`);
  if(safe.cardLast4)parts.push(`Κάρτα •••• ${safe.cardLast4}`);
  if(safe.terminalPos)parts.push(`Τερματικό ${safe.terminalPos}`);
  return parts.join(" · ");
};
const diningShapeLabel=shape=>({SQUARE:"Τετράγωνο",ROUND:"Στρογγυλό",RECTANGLE:"Ορθογώνιο"}[shape]||shape||"—");
const diningAuditDescription=(eventType,details={},areaNames=new Map())=>{
  if(eventType==="DINING_AREA_CREATED")return `ΔΗΜΙΟΥΡΓΙΑ ΣΑΛΑΣ · ${details.name||"Χωρίς όνομα"}`;
  if(eventType==="DINING_TABLE_CREATED"||eventType==="DINING_TABLE_UPDATED"){
    const action=eventType==="DINING_TABLE_CREATED"?"ΔΗΜΙΟΥΡΓΙΑ ΤΡΑΠΕΖΙΟΥ":"ΕΝΗΜΕΡΩΣΗ ΤΡΑΠΕΖΙΟΥ";
    const areaName=areaNames.get(details.areaId)||details.areaName||details.areaId||"Χωρίς σάλα";
    return `${action} · ${details.name||"Χωρίς όνομα"} · Σάλα ${areaName} · ${n(details.capacity)} άτομα · ${diningShapeLabel(details.shape)}`;
  }
  if(eventType==="TABLE_ORDER_SENT"||eventType==="TABLE_ORDER_ROUND_SENT")return `${eventType==="TABLE_ORDER_SENT"?"ΑΠΟΣΤΟΛΗ ΠΑΡΑΓΓΕΛΙΑΣ":"ΑΠΟΣΤΟΛΗ ΝΕΟΥ ΓΥΡΟΥ"} · ${details.tableName||details.tableId||"Τραπέζι"} · Γύρος ${n(details.roundNumber)} · ${n(details.itemCount)} είδη · προσθήκη ${n(details.addedTotal).toFixed(2)} € · λογαριασμός ${n(details.total).toFixed(2)} € · χωρίς πώληση`;
  if(eventType==="TABLE_ORDER_RESTRUCTURED"){
    const action={MOVE:"ΜΕΤΑΦΟΡΑ",MERGE:"ΕΝΩΣΗ",SPLIT:"ΔΙΑΙΡΕΣΗ"}[details.operation]||"ΜΕΤΑΒΟΛΗ";
    return `${action} ΛΟΓΑΡΙΑΣΜΟΥ · ${details.sourceTableName||details.sourceTableId||"Τραπέζι"} → ${details.targetTableName||details.targetTableId||"Τραπέζι"}`;
  }
  if(eventType==="TABLE_ORDER_WAITER_CHANGED")return `ΑΛΛΑΓΗ ΣΕΡΒΙΤΟΡΟΥ · ${details.tableName||"Τραπέζι"} · ${details.previousOperatorName||"—"} → ${details.operatorName||"—"}`;
  if(eventType==="TABLE_PREPARATION_READY")return `ΟΛΟΚΛΗΡΩΣΗ ΠΑΡΑΣΚΕΥΗΣ · ${details.productionStation||"Σταθμός"} · δελτίο ${details.batchId||"—"} · χωρίς πώληση`;
  return null;
};

const router=Router();
const managementRoles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const n=value=>Number(value||0);
const dayStart=value=>greeceRangeDate(value?String(value).slice(0,10):greeceDateInput(new Date(Date.now()-30*86400000)));
const dayEndExclusive=value=>new Date(greeceRangeDate(value?String(value).slice(0,10):greeceDateInput(),true).getTime()+1);
const filters=req=>({companyId:req.user.companyId,from:dayStart(req.query.from),to:dayEndExclusive(req.query.to),storeId:String(req.query.storeId||"")||null,q:String(req.query.q||"").trim()||null,timeFrom:String(req.query.timeFrom||"").match(/^\d{2}:\d{2}$/)?.[0]||null,timeTo:String(req.query.timeTo||"").match(/^\d{2}:\d{2}$/)?.[0]||null,operatorId:String(req.query.operatorId||"").trim()||null,terminalPos:String(req.query.terminalPos||"").trim()||null,eventType:String(req.query.eventType||"").trim()||null,amountMin:req.query.amountMin===""||req.query.amountMin==null?null:n(req.query.amountMin),amountMax:req.query.amountMax===""||req.query.amountMax==null?null:n(req.query.amountMax)});
const isSuperAdmin=req=>req.user?.isSuperAdmin===true||req.user?.platformRole==="SUPER_ADMIN"||req.user?.role==="SUPER_ADMIN";
const auditFilters=req=>{const superAdmin=isSuperAdmin(req),requestedCompanyId=String(req.query.companyId||"").trim()||null,from=athensCalendarStart(req.query.from||greeceDateInput()),to=athensCalendarStart(req.query.to||greeceDateInput(),1);return {...filters(req),...validateAuditTimes(req.query),...(from?{from}:{}),...(to?{to}:{}),companyId:superAdmin?requestedCompanyId:req.user.companyId,superAdmin}};

function requireManagement(req,res,next){
  if(req.user?.tokenType==="STORE_OPERATOR"||!managementRoles.has(req.user?.role))return res.status(403).json({error:"Η αναφορά είναι διαθέσιμη μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
  next();
}
async function hasVideoAccess(req){
  if(req.user?.isSuperAdmin===true||req.user?.platformRole==="SUPER_ADMIN"||req.user?.role==="SUPER_ADMIN"||req.user?.role==="OWNER")return true;
  if(req.user?.role!=="MANAGER")return false;
  if(req.user?.permissions?.includes?.("VIDEO_EVENTS")||req.user?.permissions?.includes?.("VIDEO_VIEW"))return true;
  if(!req.user?.employeeId)return false;
  const rows=await prisma.$queryRaw`SELECT COALESCE("permissions",'{}'::jsonb) AS "permissions" FROM "StoreOperatorProfile" WHERE "companyId"=${req.user.companyId} AND "employeeId"=${req.user.employeeId} LIMIT 1`,permissions=rows[0]?.permissions&&typeof rows[0].permissions==="object"?rows[0].permissions:{};
  return permissions.videoEvents===true||permissions.videoView===true;
}
async function requireVideoAccess(req,res,next){try{if(await hasVideoAccess(req))return next();return res.status(403).json({error:"Η προβολή video επιτρέπεται μόνο σε Owner, Super Admin ή εξουσιοδοτημένο Manager."})}catch(error){next(error)}}

router.use(async(req,res,next)=>{try{await ensureKioskReportAuditSchema();next()}catch(error){next(error)}});

router.post("/sale-list-deletions",async(req,res,next)=>{
  try{
    const body=z.object({
      storeId:z.string().min(1),
      action:z.enum(["ITEM_REMOVE","CLEAR_CART"]),
      reason:z.string().trim().max(300).optional().nullable(),
      shiftId:z.string().max(120).optional().nullable(),
      items:z.array(z.object({
        productId:z.string().optional().nullable(),name:z.string().trim().min(1).max(250),sku:z.string().max(100).optional().nullable(),
        quantity:z.coerce.number().positive().max(100000),unitPrice:z.coerce.number().min(0).max(999999999)
      })).min(1).max(250)
    }).parse(req.body||{});
    const store=await prisma.store.findFirst({where:{id:body.storeId,companyId:req.user.companyId,active:true},select:{id:true,name:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});
    if(req.user?.tokenType==="STORE_OPERATOR"&&String(req.user.storeId||"")!==store.id)return res.status(403).json({error:"Η καταγραφή επιτρέπεται μόνο για το ενεργό κατάστημα του χειριστή."});
    const actorId=req.user.operatorId||req.user.id||null,actorName=req.user.fullName||req.user.name||req.user.email||"Χρήστης";
    const eventType=body.action==="CLEAR_CART"?"SALE_LIST_CLEAR":"SALE_LIST_DELETE";
    await prisma.$transaction(async tx=>{
      for(const item of body.items)await insertKioskAuditEvent({
        companyId:req.user.companyId,storeId:store.id,eventType,productId:item.productId||null,productName:item.name,sku:item.sku||null,
        quantity:item.quantity,unitPrice:item.unitPrice,reason:body.reason||null,shiftId:body.shiftId||null,actorId,actorName,
        sourceType:"MYWORKSTATION_POS",details:{action:body.action,lineTotal:item.quantity*item.unitPrice,storeName:store.name}
      },tx);
    });
    res.status(201).json({ok:true,recorded:body.items.length});
  }catch(error){next(error)}
});

router.get("/sale-deletions",requireManagement,async(req,res,next)=>{
  try{
    const {companyId,from,to,storeId,q}=filters(req),text=q?`%${q}%`:null;
    const kioskRows=await prisma.$queryRaw`
      SELECT a."id",a."createdAt",a."eventType",a."productId",a."productName",a."sku",a."quantity",a."unitPrice",a."reason",a."shiftId",a."actorName",a."details",
        s."name" AS "storeName",p."salePrice",c."name" AS "categoryName",mp."subcategoryName"
      FROM "KioskAuditEvent" a
      LEFT JOIN "Store" s ON s."id"=a."storeId" AND s."companyId"=a."companyId"
      LEFT JOIN "Product" p ON p."id"=a."productId" AND p."companyId"=a."companyId"
      LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId"
      LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
      WHERE a."companyId"=${companyId} AND a."eventType" IN ('SALE_LIST_DELETE','SALE_LIST_CLEAR')
        AND a."createdAt">=${from} AND a."createdAt"<${to}
        AND (${storeId}::text IS NULL OR a."storeId"=${storeId})
        AND (${text}::text IS NULL OR COALESCE(a."productName",'') ILIKE ${text} OR COALESCE(a."sku",'') ILIKE ${text})
      ORDER BY a."createdAt" DESC LIMIT 10000`;
    const posRows=await prisma.$queryRaw`
      SELECT a."id",a."createdAt",a."actionType",a."reason",a."actorName",a."details",a."storeId",s."name" AS "storeName"
      FROM "PosSaleActionAudit" a
      LEFT JOIN "Store" s ON s."id"=a."storeId" AND s."companyId"=a."companyId"
      WHERE a."companyId"=${companyId} AND a."actionType" IN ('CART_ITEM_REMOVE','CART_CANCEL')
        AND a."createdAt">=${from} AND a."createdAt"<${to}
        AND (${storeId}::text IS NULL OR a."storeId"=${storeId})
      ORDER BY a."createdAt" DESC LIMIT 10000`;
    const fromKiosk=kioskRows.map(r=>({...r,sourceType:"KioskAuditEvent",quantity:n(r.quantity),unitPrice:n(r.unitPrice),salePrice:n(r.salePrice),lineTotal:n(r.quantity)*n(r.unitPrice)}));
    const fromPos=posRows.flatMap(r=>{
      const details=r.details&&typeof r.details==="object"?r.details:{};
      const rawItems=Array.isArray(details.items)&&details.items.length?details.items:[details];
      return rawItems.map((item,index)=>{
        const productName=item.productName||item.name||details.productName||details.name||"Μη αναγνωρισμένο είδος";
        const sku=item.sku||item.productSku||details.sku||details.productSku||null;
        const quantity=n(item.quantity??details.quantity??1),unitPrice=n(item.unitPrice??item.price??item.effectiveUnitPrice??details.unitPrice??details.price??details.effectiveUnitPrice);
        return {id:`pos-${r.id}-${index}`,createdAt:r.createdAt,eventType:r.actionType,productId:item.productId||details.productId||null,productName,sku,quantity,unitPrice,salePrice:unitPrice,lineTotal:quantity*unitPrice,reason:r.reason||null,shiftId:details.sessionId||null,actorName:r.actorName||details.actorName||"—",details,storeName:r.storeName||"—",sourceType:"PosSaleActionAudit"};
      });
    }).filter(r=>!text||`${r.productName} ${r.sku||""}`.toLocaleLowerCase("el-GR").includes(String(q).toLocaleLowerCase("el-GR")));
    const items=[...fromKiosk,...fromPos].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,10000);
    res.json({items,count:items.length,totalValue:items.reduce((a,r)=>a+r.lineTotal,0),sources:["KioskAuditEvent","PosSaleActionAudit"]});
  }catch(error){next(error)}
});

router.get("/deactivations",requireManagement,async(req,res,next)=>{
  try{
    const {companyId,from,to,storeId,q}=filters(req),text=q?`%${q}%`:null;
    const rows=await prisma.$queryRaw`
      SELECT a."id",a."createdAt",a."productId",a."productName",a."sku",a."oldActive",a."newActive",a."reason",a."sourceType",a."actorName",
        s."name" AS "storeName",p."salePrice",COALESCE(sp."currentStock",0) AS "currentStock"
      FROM "KioskAuditEvent" a
      LEFT JOIN "Store" s ON s."id"=a."storeId" AND s."companyId"=a."companyId"
      LEFT JOIN "Product" p ON p."id"=a."productId" AND p."companyId"=a."companyId"
      LEFT JOIN "StoreProduct" sp ON sp."productId"=a."productId" AND sp."storeId"=a."storeId"
      WHERE a."companyId"=${companyId} AND a."eventType"='PRODUCT_ACTIVE_CHANGE' AND a."newActive"=FALSE
        AND a."createdAt">=${from} AND a."createdAt"<${to}
        AND (${storeId}::text IS NULL OR a."storeId"=${storeId} OR a."storeId" IS NULL)
        AND (${text}::text IS NULL OR COALESCE(a."productName",'') ILIKE ${text} OR COALESCE(a."sku",'') ILIKE ${text})
      ORDER BY a."createdAt" DESC LIMIT 10000`;
    res.json({items:rows.map(r=>({...r,salePrice:n(r.salePrice),currentStock:n(r.currentStock)})),count:rows.length,auditFromNow:true});
  }catch(error){next(error)}
});

export async function readOwnerAuditReport(filters,{db=prisma,videoAccessAllowed=false,boundInventoryStore=null,enrichSaleItems=true,includeEftpos=false}={}){
 const prisma=db;
    const {companyId,superAdmin,from,to,storeId,q,timeFrom,timeTo,operatorId,terminalPos,eventType,amountMin,amountMax}=filters,text=q?`%${q}%`:null;
    const transactionRows=await prisma.$queryRaw`
      SELECT t."companyId",t."id",t."occurredAt" AS "createdAt",t."type" AS "eventType",t."amount",t."description",t."supplierId",t."supplierName",
        t."sessionId" AS "shiftId",t."actorId",COALESCE(t."actorName",tu."fullName",transactionOperator."displayName") AS "actorName",t."subtractFromShift",t."reversedAt",t."reversedByName",t."reversalReason",
        s."name" AS "storeName",t."storeId",COALESCE(shift."terminalPos",'BACKOFFICE') AS "terminalPos"
      FROM "StoreTransaction" t
      LEFT JOIN "Store" s ON s."id"=t."storeId" AND s."companyId"=t."companyId"
      LEFT JOIN "User" tu ON tu."id"=t."actorId" AND tu."companyId"=t."companyId"
      LEFT JOIN "StoreOperatorCredential" transactionOperator ON transactionOperator."id"=t."actorId" AND transactionOperator."companyId"=t."companyId" AND transactionOperator."storeId"=t."storeId"
      LEFT JOIN "CashShiftSession" shift ON shift."id"=t."sessionId" AND shift."companyId"=t."companyId"
      WHERE (${companyId}::text IS NULL OR t."companyId"=${companyId})
        AND t."occurredAt">=${from} AND t."occurredAt"<${to}
        AND (${timeFrom}::text IS NULL OR to_char((CASE WHEN pg_typeof(t."occurredAt")::text='timestamp without time zone' THEN t."occurredAt"::timestamp AT TIME ZONE 'UTC' ELSE t."occurredAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')>=${timeFrom}) AND (${timeTo}::text IS NULL OR to_char((CASE WHEN pg_typeof(t."occurredAt")::text='timestamp without time zone' THEN t."occurredAt"::timestamp AT TIME ZONE 'UTC' ELSE t."occurredAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')<=${timeTo})
        AND (${storeId}::text IS NULL OR t."storeId"=${storeId})
        AND (${text}::text IS NULL
          OR COALESCE(t."description",'') ILIKE ${text}
          OR COALESCE(t."supplierName",'') ILIKE ${text}
          OR COALESCE(t."actorName",'') ILIKE ${text}
          OR COALESCE(t."type",'') ILIKE ${text}
          OR COALESCE(t."id",'') ILIKE ${text}
          OR COALESCE(tu."fullName",transactionOperator."displayName",'') ILIKE ${text}
          OR EXISTS (SELECT 1 FROM "Sale" sale JOIN "SaleLine" line ON line."saleId"=sale."id" LEFT JOIN "Product" product ON product."id"=line."productId" AND product."companyId"=sale."companyId" WHERE sale."id"=substring(t."description" from '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}') AND sale."companyId"=t."companyId" AND sale."storeId"=t."storeId" AND (line."description" ILIKE ${text} OR product."sku" ILIKE ${text})))
      ORDER BY t."occurredAt" DESC LIMIT 10000`;
    const actionRows=await prisma.$queryRaw`
      SELECT a."companyId",a."id",a."createdAt",a."actionType",a."reason",a."actorId",COALESCE(a."actorName",au."fullName",actionOperator."displayName") AS "actorName",a."saleId",a."relatedSaleId",a."details",
        s."name" AS "storeName",a."storeId",COALESCE(a."details"->>'terminalPos','MAIN') AS "terminalPos"
      FROM "PosSaleActionAudit" a
      LEFT JOIN "Store" s ON s."id"=a."storeId" AND s."companyId"=a."companyId"
      LEFT JOIN "User" au ON au."id"=a."actorId" AND au."companyId"=a."companyId"
      LEFT JOIN "StoreOperatorCredential" actionOperator ON actionOperator."id"=a."actorId" AND actionOperator."companyId"=a."companyId" AND actionOperator."storeId"=a."storeId"
      WHERE (${companyId}::text IS NULL OR a."companyId"=${companyId})
        AND a."actionType" IN ('RETURN','CANCEL','RETURN_ITEMS','SELF_CONSUMPTION','PRODUCT_DESTRUCTION','CART_ITEM_ADD','CART_QTY_CHANGE','CART_ITEM_REMOVE','CART_CANCEL','PRICE_CHANGE','PERMANENT_PRICE_CHANGE','AUDIENCE_DISCOUNT_SELECTED','ITEM_CHANGE_REQUEST','ITEM_EXCHANGE_COMPLETED','HOLD_RESTORE','HOLD_SAVE')
        AND a."createdAt">=${from} AND a."createdAt"<${to}
        AND (${timeFrom}::text IS NULL OR to_char((CASE WHEN pg_typeof(a."createdAt")::text='timestamp without time zone' THEN a."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE a."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')>=${timeFrom}) AND (${timeTo}::text IS NULL OR to_char((CASE WHEN pg_typeof(a."createdAt")::text='timestamp without time zone' THEN a."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE a."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')<=${timeTo})
        AND (${storeId}::text IS NULL OR a."storeId"=${storeId})
        AND (${text}::text IS NULL
          OR COALESCE(a."reason",'') ILIKE ${text}
          OR COALESCE(a."actorName",'') ILIKE ${text}
          OR COALESCE(a."actionType",'') ILIKE ${text}
          OR COALESCE(a."saleId",'') ILIKE ${text}
          OR COALESCE(a."relatedSaleId",'') ILIKE ${text}
          OR COALESCE(a."details"::text,'') ILIKE ${text}
          OR COALESCE(au."fullName",actionOperator."displayName",'') ILIKE ${text}
          OR EXISTS (SELECT 1 FROM "Sale" sale JOIN "SaleLine" line ON line."saleId"=sale."id" LEFT JOIN "Product" product ON product."id"=line."productId" AND product."companyId"=sale."companyId" WHERE sale."id"=a."saleId" AND sale."companyId"=a."companyId" AND sale."storeId"=a."storeId" AND (line."description" ILIKE ${text} OR product."sku" ILIKE ${text})))
      ORDER BY a."createdAt" DESC LIMIT 10000`;
    const operatorRows=await prisma.$queryRaw`
      SELECT a."companyId",a."id",a."createdAt",a."eventType",a."details",a."actorId",a."operatorId",COALESCE(u."fullName",operator."displayName") AS "actorName",
        s."name" AS "storeName",a."storeId"
      FROM "StoreOperatorAudit" a
      LEFT JOIN "Store" s ON s."id"=a."storeId" AND s."companyId"=a."companyId"
      LEFT JOIN "User" u ON u."id"=a."actorId" AND u."companyId"=a."companyId"
      LEFT JOIN "StoreOperatorCredential" operator ON operator."id"=COALESCE(a."operatorId",a."actorId") AND operator."companyId"=a."companyId" AND operator."storeId"=a."storeId"
      WHERE (${companyId}::text IS NULL OR a."companyId"=${companyId})
        AND a."eventType" IN (
          'POS_TRANSFER_CREDIT_CREATED','POS_TRANSFER_STOCK_RECEIVED','POS_TRANSFER_SETTLED','POS_TRANSFER_CASH_RECEIVED','POS_TRANSFER_PDF_ACCEPTED',
          'OWNER_CASH_WITHDRAWAL_RECORDED','SUPPLIER_CREDIT_CASH_APPLIED','PAYMENT_AMOUNT_CORRECTED','SHIFT_CLOSE_SHORTAGE_ATTEMPT','SHIFT_CLOSED_WITH_CONFIRMED_SHORTAGE',
          'BANK_DEPOSIT_PROOF_UPLOADED','BANK_DEPOSIT_AUTO_MATCHED','BANK_DEPOSIT_PROOF_DISCREPANCY',
          'BANK_LEDGER_CONFIRMED','BANK_LEDGER_DISCREPANCY','BANK_LEDGER_CANCELLED',
          'OTHER_EXPENSE_CONFIRMED','OTHER_EXPENSE_DISCREPANCY',
          'SUPPLIER_SETTLEMENT_CONFIRMED','SUPPLIER_SETTLEMENT_DISCREPANCY','SUPPLIER_SETTLEMENT_CANCELLED','POS_SALE_COMPLETED','MASTER_PRODUCTS_DISPATCHED','PURCHASE_COST_INCREASED','SUPPLIER_DISCOUNT_REDUCED','PRODUCT_CARD_UPDATED','PRODUCT_BARCODE_TRANSFERRED','PURCHASE_ORDER_DELETED','INVOICE_LINE_CORRECTED','PURCHASE_ORDER_DRAFT_CREATED','PURCHASE_ORDER_DRAFT_UPDATED','PURCHASE_ORDER_LINE_ADDED','PURCHASE_ORDER_LINE_DELETED'
          ,'OPERATOR_CREATED','OPERATOR_PROFILE_UPDATED','OPERATOR_PIN_CHANGED','OPERATOR_PIN_RANDOMIZED','OPERATOR_DEACTIVATED','OPERATOR_LOGIN_PIN','OPERATOR_LOGIN_CARD','OPERATOR_LOGOUT'
          ,'DINING_AREA_CREATED','DINING_TABLE_CREATED','DINING_TABLE_UPDATED','TABLE_ORDER_SENT','TABLE_ORDER_ROUND_SENT','TABLE_PREPARATION_READY','TABLE_ORDER_WAITER_CHANGED','TABLE_ORDER_RESTRUCTURED'
        )
        AND a."createdAt">=${from} AND a."createdAt"<${to}
        AND (${timeFrom}::text IS NULL OR to_char((CASE WHEN pg_typeof(a."createdAt")::text='timestamp without time zone' THEN a."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE a."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')>=${timeFrom}) AND (${timeTo}::text IS NULL OR to_char((CASE WHEN pg_typeof(a."createdAt")::text='timestamp without time zone' THEN a."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE a."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')<=${timeTo})
        AND (${storeId}::text IS NULL OR a."storeId"=${storeId})
        AND (${text}::text IS NULL OR COALESCE(a."eventType",'') ILIKE ${text} OR COALESCE(a."details"::text,'') ILIKE ${text} OR COALESCE(u."fullName",operator."displayName",'') ILIKE ${text}
          OR EXISTS (SELECT 1 FROM "Sale" sale JOIN "SaleLine" line ON line."saleId"=sale."id" LEFT JOIN "Product" product ON product."id"=line."productId" AND product."companyId"=sale."companyId" WHERE sale."id"=a."details"->>'saleId' AND sale."companyId"=a."companyId" AND sale."storeId"=a."storeId" AND (line."description" ILIKE ${text} OR product."sku" ILIKE ${text})))
      ORDER BY a."createdAt" DESC LIMIT 10000`;
    const stockRows=await prisma.$queryRaw`
      SELECT s."companyId",m."productId",m."id",m."createdAt",m."movementType",m."quantity",m."unitCost",m."sourceType",m."sourceId",m."note",m."createdByUserId" AS "actorId",
        p."name" AS "productName",p."sku",COALESCE(u."fullName",operator."displayName") AS "actorName",s."name" AS "storeName",s."id" AS "storeId"
      FROM "StockMovement" m
      JOIN "Store" s ON s."id"=m."storeId"
      JOIN "Product" p ON p."id"=m."productId" AND p."companyId"=s."companyId"
      LEFT JOIN "User" u ON u."id"=m."createdByUserId" AND u."companyId"=s."companyId"
      LEFT JOIN "StoreOperatorCredential" operator ON operator."id"=m."createdByUserId" AND operator."companyId"=s."companyId" AND operator."storeId"=m."storeId"
      WHERE (${companyId}::text IS NULL OR s."companyId"=${companyId})
        AND m."createdAt">=${from} AND m."createdAt"<${to}
        AND (${timeFrom}::text IS NULL OR to_char((CASE WHEN pg_typeof(m."createdAt")::text='timestamp without time zone' THEN m."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE m."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')>=${timeFrom}) AND (${timeTo}::text IS NULL OR to_char((CASE WHEN pg_typeof(m."createdAt")::text='timestamp without time zone' THEN m."createdAt"::timestamp AT TIME ZONE 'UTC' ELSE m."createdAt"::timestamptz END) AT TIME ZONE 'Europe/Athens','HH24:MI')<=${timeTo})
        AND (${storeId}::text IS NULL OR m."storeId"=${storeId})
        AND (${text}::text IS NULL OR COALESCE(p."name",'') ILIKE ${text} OR COALESCE(p."sku",'') ILIKE ${text} OR COALESCE(m."note",'') ILIKE ${text} OR COALESCE(m."movementType",'') ILIKE ${text})
      ORDER BY m."createdAt" DESC LIMIT 10000`;
    const invoiceIds=[...new Set(operatorRows.flatMap(row=>Array.isArray(row.details?.allocations)?row.details.allocations.map(item=>item.purchaseDocumentId).filter(Boolean):[]))];
    const invoiceRows=invoiceIds.length?await prisma.$queryRaw`SELECT "id","documentNumber" FROM "PurchaseDocument" WHERE "id"=ANY(${invoiceIds}::text[]) AND (${companyId}::text IS NULL OR "companyId"=${companyId})`:[];
    const invoiceNumbers=new Map(invoiceRows.map(row=>[row.id,row.documentNumber]));
    const diningAreaIds=[...new Set(operatorRows.map(row=>row.details?.areaId).filter(Boolean))];
    const diningAreaRows=diningAreaIds.length?await prisma.$queryRaw`SELECT "id","name" FROM "DiningArea" WHERE "id"=ANY(${diningAreaIds}::text[]) AND (${companyId}::text IS NULL OR "companyId"=${companyId})`:[];
    const diningAreaNames=new Map(diningAreaRows.map(row=>[row.id,row.name]));
    const creationRows=await prisma.$queryRaw`
      SELECT e."id",e."companyId",e."storeId",e."createdAt",e."actorId",e."actorName",e."source",
        s."name" AS "storeName",p."name" AS "productName",p."sku"
      FROM "InventoryCountEvent" e
      JOIN "Store" s ON s."id"=e."storeId" AND s."companyId"=e."companyId"
      LEFT JOIN "StocktakeLine" l ON l."id"=e."lineId" AND l."stocktakeId"=e."stocktakeId"
      LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=e."companyId"
      WHERE e."eventType"='PRODUCT_CREATE'
        AND (${companyId}::text IS NULL OR e."companyId"=${companyId})
        AND (${storeId}::text IS NULL OR e."storeId"=${storeId})
        AND (${boundInventoryStore}::text IS NULL OR e."storeId"=${boundInventoryStore})
        AND e."createdAt">=${from} AND e."createdAt"<${to}
        AND (${text}::text IS NULL OR e."actorName" ILIKE ${text} OR p."name" ILIKE ${text} OR p."sku" ILIKE ${text})
      ORDER BY e."createdAt" DESC,e."id" DESC LIMIT 10000`;
    const creationItems=creationRows.map(({productName,sku,source,...row})=>({
      ...row,eventType:"PRODUCT_CREATE",amount:null,terminalPos:"BACKOFFICE",
      sourceType:"InventoryCountEvent",
      description:[greekAuditEventLabel("PRODUCT_CREATE"),productName,sku].filter(Boolean).join(" · "),
      details:{productName,sku,source},
    }));
    const transactionItems=transactionRows.map(r=>({...r,amount:n(r.amount),financialDetails:{amount:n(r.amount)},sourceType:"StoreTransaction",paymentSource:r.subtractFromShift?"CASH_SHIFT":"EXTERNAL"}));
    const actionItems=actionRows.map(r=>{
      const details=r.details&&typeof r.details==="object"?r.details:{};
      const isReturn=r.actionType==="RETURN",isPartialReturn=r.actionType==="RETURN_ITEMS",isSelfConsumption=r.actionType==="SELF_CONSUMPTION",isDestruction=r.actionType==="PRODUCT_DESTRUCTION",isCartRemoval=r.actionType==="CART_ITEM_REMOVE",isCartCancel=r.actionType==="CART_CANCEL",isPermanentPriceChange=r.actionType==="PERMANENT_PRICE_CHANGE",isPriceChange=r.actionType==="PRICE_CHANGE",isAudienceSelection=r.actionType==="AUDIENCE_DISCOUNT_SELECTED";
      const baseAction={eventType:isReturn?"POS_RETURN":isCartCancel?"CART_CANCEL":"POS_CANCEL"};
      const amount=["PERMANENT_PRICE_CHANGE","NON_FISCAL_COPY_PRINT_REQUEST","LABEL_PREVIEW_OPENED"].includes(r.actionType)?0:isPriceChange?n(details.newPrice)-n(details.oldPrice):r.actionType==="CART_ITEM_ADD"?n(details.lineTotal||n(details.quantity||1)*n(details.effectiveUnitPrice??details.unitPrice)):r.actionType==="CART_QTY_CHANGE"?n(details.newTotal??details.total):(isCartRemoval||isCartCancel)?n(details.total):isPartialReturn?-Math.abs(n(details.refund||0)):(isSelfConsumption||isDestruction)?n(details.referenceValue||0):-Math.abs(n(details.originalTotal||details.reversalTotal||0));
      const eventType=isPermanentPriceChange?"PERMANENT_PRICE_CHANGE":isPriceChange?"PRICE_CHANGE":isCartRemoval?"CART_ITEM_REMOVE":isCartCancel?"CART_CANCEL":isPartialReturn?"POS_RETURN_ITEMS":isSelfConsumption?"POS_SELF_CONSUMPTION":isDestruction?"POS_PRODUCT_DESTRUCTION":isReturn||r.actionType==="CANCEL"?baseAction.eventType:r.actionType;
      const description=r.actionType==="LABEL_PREVIEW_OPENED"
        ?`ΑΝΟΙΓΜΑ ΠΡΟΕΠΙΣΚΟΠΗΣΗΣ ΕΤΙΚΕΤΑΣ · ${details.productName||"Άγνωστο προϊόν"} · EAN-13 ${details.barcode||"—"} · ${details.source==="CART"?"Καλάθι":"Καρτέλα Barcode"} · χωρίς επιβεβαίωση φυσικής εκτύπωσης ή οικονομική κίνηση`
        :r.actionType==="NON_FISCAL_COPY_PRINT_REQUEST"
        ?`ΑΙΤΗΜΑ ΕΚΤΥΠΩΣΗΣ ΑΝΤΙΓΡΑΦΟΥ NON_FISCAL · πώληση ${r.saleId||"—"} · χωρίς νέα πώληση ή οικονομική κίνηση`
        :isPermanentPriceChange
        ?`ΜΟΝΙΜΗ ΑΛΛΑΓΗ ΤΙΜΗΣ · ${details.productName||"Άγνωστο προϊόν"} · SKU ${details.sku||"—"} · από ${n(details.oldPrice).toFixed(2)} € σε ${n(details.newPrice).toFixed(2)} €${r.reason?` · Αιτιολογία: ${r.reason}`:""} · κατάστημα ${r.storeName||details.storeName||"—"}`
        :isPriceChange
        ?`ΧΕΙΡΟΚΙΝΗΤΗ ΑΛΛΑΓΗ ΤΙΜΗΣ · ${details.productName||"Άγνωστο προϊόν"} · από ${n(details.oldPrice).toFixed(2)} € σε ${n(details.newPrice).toFixed(2)} € · διαφορά ${(n(details.newPrice)-n(details.oldPrice)).toFixed(2)} €${r.reason?` · Αιτιολογία: ${r.reason}`:""} · μόνο για την τρέχουσα συναλλαγή`
        :isCartCancel
        ?`ΑΚΥΡΩΣΗ ΛΙΣΤΑΣ ΠΩΛΗΣΗΣ · ${(Array.isArray(details.items)?details.items:[]).map(item=>`${item.name||"Άγνωστο προϊόν"} · ${n(item.quantity||1)} × ${n(item.price||item.unitPrice||0).toFixed(2)} €`).join(" · ")||"Χωρίς γραμμές"} · Συνολική αξία ${n(details.total).toFixed(2)} €${r.reason?` · Αιτιολογία: ${r.reason}`:""} · δεν ολοκληρώθηκε πώληση / δεν κινήθηκε stock`
        :isCartRemoval
        ?`ΔΙΑΓΡΑΦΗ ΠΡΟΪΟΝΤΟΣ ΑΠΟ ΚΑΛΑΘΙ · ${details.productName||"Άγνωστο προϊόν"} · ${n(details.quantity)} × ${n(details.unitPrice).toFixed(2)} € · SKU ${details.sku||"—"} · δεν ολοκληρώθηκε πώληση / δεν κινήθηκε stock`
        :isPartialReturn
        ?`${details.fiscalPending?"ΕΣΩΤΕΡΙΚΗ ΕΠΙΣΤΡΟΦΗ · Εκκρεμεί φορολογική επιστροφή RBS":"ΜΕΡΙΚΗ ΕΠΙΣΤΡΟΦΗ"} · αρχική πώληση ${r.relatedSaleId||"—"} · επιστροφή ${r.saleId||"—"}${r.reason?` · ${r.reason}`:""}`
        :isReturn
          ?`ΟΛΙΚΗ ΕΠΙΣΤΡΟΦΗ · αρχική πώληση ${r.relatedSaleId||"—"} · επιστροφή ${r.saleId||"—"}${r.reason?` · ${r.reason}`:""}`
          :isSelfConsumption
            ?`ΙΔΙΑ / ΠΡΟΣΩΠΙΚΗ ΚΑΤΑΝΑΛΩΣΗ · χωρίς απόδειξη · δεν μετρά στον τζίρο · ${r.saleId||"—"}`
            :isDestruction
              ?`ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ · χωρίς απόδειξη · δεν μετρά στον τζίρο · ${r.saleId||"—"}${r.reason?` · ${r.reason}`:""}`
              :isAudienceSelection
                ?`ΕΠΙΛΟΓΗ ΔΙΚΑΙΟΥΧΟΥ ΕΚΠΤΩΣΗΣ · ${audienceLabel(details)||"Κανονική τιμή"}`
              :`${greekAuditEventLabel(r.actionType)}${details.productName?` · ${details.productName}`:""}${details.sku?` · SKU ${details.sku}`:""}${r.reason?` · ${r.reason}`:""}`;
      return {
        companyId:r.companyId,saleId:r.saleId,id:r.id,createdAt:r.createdAt,eventType,amount,description,
        supplierId:null,supplierName:null,shiftId:details.sessionId||null,actorId:r.actorId,actorName:r.actorName,subtractFromShift:false,
        reversedAt:null,reversedByName:null,reversalReason:r.reason||null,financialDetails:details,storeName:r.storeName,storeId:r.storeId,terminalPos:r.terminalPos,sourceType:"PosSaleActionAudit",paymentSource:"AUDIT_EVENT"
      };
    });
    const operatorItems=operatorRows.map(r=>{
      const details=r.details&&typeof r.details==="object"?r.details:{},declared=details.declared||{};
      const closed=r.eventType==="SHIFT_CLOSED_WITH_CONFIRMED_SHORTAGE";
      const bankEvent=r.eventType.startsWith("BANK_");
      const expenseEvent=r.eventType.startsWith("OTHER_EXPENSE_");
      const supplierEvent=r.eventType.startsWith("SUPPLIER_SETTLEMENT_");
      const bankDifference=Math.abs(n(details.difference));
      const eventAmount=r.eventType==="OWNER_CASH_WITHDRAWAL_RECORDED"?n(details.amount):r.eventType==="SUPPLIER_CREDIT_CASH_APPLIED"?n(details.negativePaymentAmount):r.eventType==="PAYMENT_AMOUNT_CORRECTED"?n(details.newAmount):bankEvent?(r.eventType==="BANK_DEPOSIT_PROOF_DISCREPANCY"||r.eventType==="BANK_LEDGER_DISCREPANCY"?bankDifference:n(details.proofAmount??details.expectedAmount??details.amount)):expenseEvent||supplierEvent?n(details.amount):r.eventType==="POS_SALE_COMPLETED"?n(details.total??details.amount):n(details.shortage);
      const allocatedInvoices=supplierEvent&&Array.isArray(details.allocations)
        ?details.allocations.map(item=>`${item.documentNumber||invoiceNumbers.get(item.purchaseDocumentId)||item.purchaseDocumentId||"Τιμολόγιο"}: ${n(item.amount).toFixed(2)} €`).join(", ")
        :"";
      const catalogDispatch=r.eventType==="MASTER_PRODUCTS_DISPATCHED",productCorrection=r.eventType==="PRODUCT_CARD_UPDATED",barcodeTransfer=r.eventType==="PRODUCT_BARCODE_TRANSFERRED",purchaseOrderDeleted=r.eventType==="PURCHASE_ORDER_DELETED",invoiceDescription=invoiceAuditDescription(r.eventType,details);
      const operatorLifecycle=operatorLifecycleEvents.has(r.eventType),safeLifecycleDetails=operatorLifecycle?safeOperatorLifecycleDetails(details):null;
      const diningDescription=diningAuditDescription(r.eventType,details,diningAreaNames);
      const transferDescription=r.eventType.startsWith("POS_TRANSFER_")?[
        greekAuditEventLabel(r.eventType), details.transferId ? `Διακίνηση ${details.transferId.slice(0,8)}` : null,
        details.externalDestinationName || details.destinationName,
        details.method === "CASH" ? "Μετρητά" : details.method === "BANK_TRANSFER" ? "Τραπεζική μεταφορά" : null,
        details.amount == null ? null : `${n(details.amount).toFixed(2)} €`,
      ].filter(Boolean).join(" · "):null;
      const withdrawalDescription=r.eventType==="OWNER_CASH_WITHDRAWAL_RECORDED"?ownerWithdrawalEventDescription(details,r.createdAt):null;
      const purchaseAlertDescription=["PURCHASE_COST_INCREASED","SUPPLIER_DISCOUNT_REDUCED"].includes(r.eventType)?details.description:null;
      const description=purchaseAlertDescription||withdrawalDescription||transferDescription||(r.eventType==="SUPPLIER_CREDIT_CASH_APPLIED"?`${details.mode==="OFFSET"?"ΣΥΜΨΗΦΙΣΜΟΣ ΠΙΣΤΩΤΙΚΟΥ":"ΕΠΙΣΤΡΟΦΗ ΜΕΤΡΗΤΩΝ ΠΡΟΜΗΘΕΥΤΗ"} · ${details.supplierName||"Προμηθευτής"} · Πιστωτικό ${details.creditDocumentNumber||"—"} · ${n(details.negativePaymentAmount).toFixed(2)} €${details.invoiceDocumentNumber?` · Τιμολόγιο ${details.invoiceDocumentNumber} · Καθαρά μετρητά ${n(details.netCashAmount).toFixed(2)} €`:""} · ${details.reason||"—"}`:r.eventType==="PAYMENT_AMOUNT_CORRECTED"?`ΔΙΟΡΘΩΣΗ ΠΛΗΡΩΜΗΣ · ${details.transactionId||"—"} · ${n(details.previousAmount).toFixed(2)} € → ${n(details.newAmount).toFixed(2)} € · μεταβολή μετρητών ${n(details.cashDelta).toFixed(2)} € · ${details.reason||"—"}`:operatorLifecycle?operatorLifecycleDescription(r.eventType,details):invoiceDescription||diningDescription
        ||(purchaseOrderDeleted
        ?`ΔΙΑΓΡΑΦΗ ΠΡΟΧΕΙΡΟΥ ΤΙΜΟΛΟΓΙΟΥ · ${details.invoiceNumber||details.orderId||"—"} · ${details.supplierName||"Χωρίς προμηθευτή"} · ${n(details.lineCount)} γραμμές · ${n(details.totalGross).toFixed(2)} €`
        :barcodeTransfer
        ?`ΜΕΤΑΦΟΡΑ BARCODE · ${details.barcode||"—"} · ${details.sourceProductName||"—"} → ${details.targetProductName||"—"}`
        :productCorrection
        ?`ΔΙΟΡΘΩΣΗ ΕΙΔΟΥΣ · ${details.productName||"Άγνωστο προϊόν"} · ${(Array.isArray(details.changes)?details.changes:[]).map(change=>`${change.label}: ${change.before??"—"} → ${change.after??"—"}`).join(" · ")||"Αποθήκευση καρτέλας"}`
        :catalogDispatch
        ?`ΑΠΟΣΤΟΛΗ ΑΠΟ MASTER CATALOG · ${n(details.productCount)} προϊόντα · ${(Array.isArray(details.productNames)?details.productNames:[]).join(", ")||"—"} · νέες αντιστοιχίσεις ${n(details.activatedMappings)}`
        :bankEvent
        ?`${greekAuditEventLabel(r.eventType)} · κατάθεση ${n(details.expectedAmount).toFixed(2)} € · αποδεικτικό ${n(details.proofAmount??details.expectedAmount).toFixed(2)} € · διαφορά ${n(details.difference).toFixed(2)} €${details.attachmentFilename?` · ${details.attachmentFilename}`:""}`
        :expenseEvent||supplierEvent
          ?`${greekAuditEventLabel(r.eventType)} · ${n(details.amount).toFixed(2)} €${supplierEvent&&details.supplierName?` · ${details.supplierName}`:""}${allocatedInvoices?` · ${allocatedInvoices}`:""}${details.note?` · ${details.note}`:""}`
          :r.eventType==="POS_SALE_COMPLETED"
            ?`ΟΛΟΚΛΗΡΩΣΗ ΠΩΛΗΣΗΣ · ${audienceLabel(details)||"Κανονική τιμή"} · ${details.paymentMethod||"—"} · ${n(details.total).toFixed(2)} €`
            :`${closed?"ΚΛΕΙΣΙΜΟ ΜΕ ΕΠΙΒΕΒΑΙΩΜΕΝΟ ΕΛΛΕΙΜΜΑ":"ΠΡΟΣΠΑΘΕΙΑ ΚΛΕΙΣΙΜΑΤΟΣ — ΠΡΟΤΑΘΗΚΕ ΕΠΑΝΑΚΑΤΑΜΕΤΡΗΣΗ"} · Αναμενόμενο ${n(details.expectedOperational).toFixed(2)} € · Καταμετρήθηκε ${n(details.declaredOperational).toFixed(2)} € · Συρτάρι ${n(declared.drawer).toFixed(2)} € · Φύλαξη ${n(declared.custody).toFixed(2)} € · Κέρματα ${n(declared.coins).toFixed(2)} €`));
      return {companyId:r.companyId,id:r.id,createdAt:r.createdAt,eventType:r.eventType,amount:operatorLifecycle||diningDescription?0:eventAmount,description,supplierId:details.supplierId||null,supplierName:details.supplierName||null,shiftId:details.sessionId||null,actorId:r.actorId,actorName:details.actorName||r.actorName||r.actorId,subtractFromShift:false,reversedAt:null,reversedByName:null,reversalReason:null,storeName:r.storeName,storeId:r.storeId,terminalPos:details.terminalPos||"BACKOFFICE",financialDetails:safeLifecycleDetails||details,sourceType:"StoreOperatorAudit",paymentSource:"AUDIT_EVENT"};
    });
    const stockItems=stockRows.map(r=>{const quantity=n(r.quantity),eventType=r.movementType==="MANUAL_ADJUSTMENT"?"STOCK_MANUAL_ADJUSTMENT":`STOCK_${r.movementType}`;return {companyId:r.companyId,productId:r.productId,id:r.id,createdAt:r.createdAt,eventType,amount:null,description:`${r.note||greekAuditEventLabel(eventType)} · ${r.productName} · SKU ${r.sku||"—"} · ${quantity>=0?"IN":"OUT"} ${Math.abs(quantity)}`,supplierId:null,supplierName:null,shiftId:null,actorId:r.actorId,actorName:r.actorName||r.actorId||"—",subtractFromShift:false,reversedAt:null,reversedByName:null,reversalReason:null,storeName:r.storeName,storeId:r.storeId,terminalPos:"BACKOFFICE",financialDetails:{productName:r.productName,sku:r.sku,quantity,unitCost:n(r.unitCost),movementType:r.movementType,sourceType:r.sourceType,sourceId:r.sourceId},sourceType:"StockMovement",paymentSource:"AUDIT_EVENT"}});
    const eftposRows=includeEftpos ? await readUnsuccessfulEftposAttempts(prisma,{companyId,storeId,from,to,text}) : [];
    const eftposItems=eftposRows.map(({operatorOutcome,...row})=>{
      const declined=operatorOutcome==="NO";
      const eventType=declined?"EFTPOS_DECLINED":"EFTPOS_UNCERTAIN";
      const amount=n(row.amount);
      const answer=declined?"ΟΧΙ":"ΑΒΕΒΑΙΟ";
      return {...row,eventType,amount,description:`${auditEventLabels[eventType]} · Απάντηση χειριστή: ${answer} · ${amount.toFixed(2)} €`,
        sourceType:"RbsCapDriverV1Request",paymentSource:"AUDIT_EVENT",subtractFromShift:false};
    });
    const eventTypeQuery=String(eventType||"").toLocaleLowerCase("el-GR"),eventTypeMatches=row=>!eventTypeQuery||(row.eventType===eventType)||row.eventType.toLocaleLowerCase("el-GR").includes(eventTypeQuery)||greekAuditEventLabel(row.eventType,row.id).toLocaleLowerCase("el-GR").includes(eventTypeQuery),operatorQuery=String(operatorId||"").toLocaleLowerCase("el-GR"),operatorMatches=row=>!operatorQuery||(row.actorId===operatorId)||String(row.actorId||"").toLocaleLowerCase("el-GR").includes(operatorQuery)||String(row.actorName||"").toLocaleLowerCase("el-GR").includes(operatorQuery),terminalQuery=String(terminalPos||"").toUpperCase(),terminalMatches=row=>!terminalQuery||(row.terminalPos===terminalPos)||String(row.terminalPos||"").toUpperCase().includes(terminalQuery),inTime=row=>{const hhmm=new Date(row.createdAt).toLocaleTimeString("en-GB",{timeZone:"Europe/Athens",hour:"2-digit",minute:"2-digit",hour12:false});return(!timeFrom||hhmm>=timeFrom)&&(!timeTo||hhmm<=timeTo)},items=[...transactionItems,...actionItems,...operatorItems,...eftposItems,...stockItems,...creationItems].filter(row=>inTime(row)&&operatorMatches(row)&&terminalMatches(row)&&eventTypeMatches(row)&&(amountMin===null||row.amount>=amountMin)&&(amountMax===null||row.amount<=amountMax)).map(row=>({...row,eventLabel:greekAuditEventLabel(row.eventType,row.id)})).sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).slice(0,10000);
    const companies=superAdmin?await prisma.$queryRaw`SELECT c."id",c."name",owner."fullName" AS "ownerName" FROM "Company" c LEFT JOIN LATERAL (SELECT u."fullName" FROM "User" u WHERE u."companyId"=c."id" AND u."role"='OWNER' ORDER BY u."createdAt" ASC LIMIT 1) owner ON TRUE ORDER BY c."name"`:[];
    const stores=superAdmin?await prisma.$queryRaw`SELECT "id","companyId","name" FROM "Store" WHERE "active"=true AND (${companyId}::text IS NULL OR "companyId"=${companyId}) ORDER BY "name"`:[];
    const readableItems=(enrichSaleItems?await enrichAuditSaleItems(prisma,items,{companyId,storeId}):items).map(auditReadableRecord);
    return ({items:readableItems,count:items.length,sourceOfTruth:"StoreTransaction + PosSaleActionAudit + StoreOperatorAudit + StockMovement + InventoryCountEvent",...(includeEftpos?{eftposSource:"RbsCapDriverV1Request"}:{}),videoAccessAllowed:typeof videoAccessAllowed==='function'?await videoAccessAllowed():videoAccessAllowed,superAdmin,selectedCompanyId:companyId||"",selectedStoreId:storeId||"",companies,stores});

}
router.get("/audit-events",requireManagement,async(req,res,next)=>{
  try{
    const scope=auditFilters(req);
    const report=await readOwnerAuditReport(scope,{videoAccessAllowed:()=>hasVideoAccess(req),boundInventoryStore:req.user.storeId||null,includeEftpos:true});
    const videoCameras=report.videoAccessAllowed&&scope.storeId
      ?await prisma.$queryRaw`SELECT c."cameraKey",c."displayName" FROM "StoreVideoCamera" c
        JOIN "StoreVideoConnection" v ON v."companyId"=c."companyId" AND v."storeId"=c."storeId" AND v."active"=true
        WHERE c."storeId"=${scope.storeId} AND (${scope.superAdmin}=true OR c."companyId"=${scope.companyId})
        AND (${req.user.storeId||null}::text IS NULL OR c."storeId"=${req.user.storeId||null})
        AND c."active"=true ORDER BY c."sortOrder",c."cameraKey"`
      :[];
    const jumboKey=jumboCameraKey(scope.storeId);
    if(report.videoAccessAllowed&&jumboKey&&process.env.MWS_JUMBO_LAB_EVENT_CLIP==="1"&&(!req.user.storeId||req.user.storeId===scope.storeId)){
      const stores=await prisma.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${scope.storeId} AND
        (${scope.superAdmin}=true OR "companyId"=${scope.companyId}) LIMIT 1`;
      if(stores.length)videoCameras.push({cameraKey:jumboKey,displayName:"Jumbo",jumboLab:true});
    }
    const zoneItems=report.videoAccessAllowed?await cameraZoneAuditItems(scope,{boundStoreId:req.user.storeId||null}):[];
    const items=zoneItems.length?[...report.items,...zoneItems].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)):report.items;
    res.json({...report,items,count:items.length,videoCameras});
  }catch(error){next(error)}
});

// Απόσπασμα κάμερας για συγκεκριμένη ώρα. Η λήψη γίνεται μετά από το ίδιο video-context με τα συμβάντα.
router.post("/video-time-requests",requireManagement,requireVideoAccess,async(req,res,next)=>{
  try{
    const body=z.object({storeId:z.string().trim().min(1).max(180),cameraKey:z.string().trim().min(1).max(80),from:z.string().datetime(),to:z.string().datetime()}).strict().safeParse(req.body||{});
    if(!body.success)return res.status(400).json({error:"Χρειάζονται κατάστημα, κάμερα και ώρα από/έως."});
    res.status(201).json(await createVideoTimeRequest({...body.data,companyId:req.user.companyId,superAdmin:isSuperAdmin(req),boundStoreId:req.user.storeId||null,actorId:req.user.id||null}));
  }catch(error){next(error)}
});

router.get("/audit-events/:sourceType/:sourceId/video-context",requireManagement,requireVideoAccess,async(req,res,next)=>{
  try{
    const sourceType=z.enum(["StoreTransaction","PosSaleActionAudit","StoreOperatorAudit","ONLINE_ORDERS",CAMERA_ZONE_SOURCE,VIDEO_TIME_SOURCE]).parse(req.params.sourceType),sourceId=z.string().trim().min(1).max(200).parse(req.params.sourceId);
    let selectedCamera=z.string().trim().min(1).max(80).optional().parse(req.query.cameraKey);
    if([CAMERA_ZONE_SOURCE,VIDEO_TIME_SOURCE].includes(sourceType)&&!selectedCamera){
      const zone=await prisma.$queryRaw`SELECT "details"->>'cameraKey' AS "cameraKey" FROM "VideoOperationalEvent" WHERE "sourceType"=${sourceType} AND "sourceId"=${sourceId} AND (${isSuperAdmin(req)}=TRUE OR "companyId"=${req.user.companyId}) LIMIT 1`;
      selectedCamera=zone[0]?.cameraKey||undefined;
    }
    const events=await prisma.$queryRaw`
      SELECT v."id",v."companyId",v."storeId",v."terminalPos",v."operatorId",v."operatorName",v."eventType",v."eventAt",v."nvrEventAt",v."timeOffsetSeconds",v."clipStartAt",v."clipEndAt",v."clipStatus",v."expiresAt",v."sourceType",v."sourceId",
        s."name" AS "storeName",c."cameraKey",c."displayName" AS "cameraName",c."zone",c."streamReference",connection."protocol",connection."endpoint"
      FROM "VideoOperationalEvent" v
      JOIN "Store" s ON s."id"=v."storeId" AND s."companyId"=v."companyId"
      JOIN "StoreVideoConnection" connection ON connection."companyId"=v."companyId" AND connection."storeId"=v."storeId" AND connection."active"=true
      LEFT JOIN "StoreVideoCamera" c ON c."companyId"=v."companyId" AND c."storeId"=v."storeId" AND c."active"=true
        AND (CASE WHEN ${selectedCamera||null}::text IS NOT NULL THEN c."cameraKey"=${selectedCamera||null} ELSE c."zone"=CASE WHEN UPPER(v."terminalPos") LIKE '%2%' THEN 'POS_2' ELSE 'POS_1' END END)
      WHERE (${isSuperAdmin(req)}=TRUE OR v."companyId"=${req.user.companyId}) AND v."sourceType"=${sourceType} AND v."sourceId"=${sourceId} AND v."expiresAt">NOW()
      ORDER BY c."sortOrder" LIMIT 1`;
    let event=events[0];
    if(!event){
      const legacyRows=sourceType==="StoreTransaction"
        ?await prisma.$queryRaw`SELECT t."id",t."companyId",t."storeId",COALESCE(s."terminalPos",'BACKOFFICE') AS "terminalPos",t."actorId" AS "operatorId",t."actorName" AS "operatorName",t."type" AS "eventType",COALESCE(t."reversedAt",t."occurredAt",t."createdAt") AS "eventAt" FROM "StoreTransaction" t LEFT JOIN "CashShiftSession" s ON s."id"=t."sessionId" WHERE t."id"=${sourceId} AND (${isSuperAdmin(req)}=TRUE OR t."companyId"=${req.user.companyId}) LIMIT 1`
        :sourceType==="PosSaleActionAudit"
        ?await prisma.$queryRaw`SELECT a."id",a."companyId",a."storeId",COALESCE(a."details"->>'terminalPos','MAIN') AS "terminalPos",a."actorId" AS "operatorId",a."actorName" AS "operatorName",a."actionType" AS "eventType",a."createdAt" AS "eventAt" FROM "PosSaleActionAudit" a WHERE a."id"=${sourceId} AND (${isSuperAdmin(req)}=TRUE OR a."companyId"=${req.user.companyId}) LIMIT 1`
        :sourceType==="StoreOperatorAudit"
        ?await prisma.$queryRaw`SELECT a."id",a."companyId",a."storeId",COALESCE(a."details"->>'terminalPos','BACKOFFICE') AS "terminalPos",a."actorId" AS "operatorId",COALESCE(a."details"->>'actorName',a."actorId") AS "operatorName",a."eventType",a."createdAt" AS "eventAt" FROM "StoreOperatorAudit" a WHERE a."id"=${sourceId} AND (${isSuperAdmin(req)}=TRUE OR a."companyId"=${req.user.companyId}) LIMIT 1`
        :[];
      const legacy=legacyRows[0];
      if(!legacy)return res.json({available:false,reason:"Δεν βρέθηκε το συμβάν για αναζήτηση video.",realVideoOpened:false});
      const configRows=await prisma.$queryRaw`SELECT connection."id" AS "connectionId",connection."protocol",connection."endpoint",connection."timeOffsetSeconds",connection."retentionDays",s."name" AS "storeName",c."cameraKey",c."displayName" AS "cameraName",c."zone",c."streamReference" FROM "StoreVideoConnection" connection JOIN "Store" s ON s."id"=connection."storeId" AND s."companyId"=connection."companyId" LEFT JOIN "StoreVideoCamera" c ON c."companyId"=connection."companyId" AND c."storeId"=connection."storeId" AND c."active"=true AND (CASE WHEN ${selectedCamera||null}::text IS NOT NULL THEN c."cameraKey"=${selectedCamera||null} ELSE c."zone"=CASE WHEN UPPER(${legacy.terminalPos}) LIKE '%2%' THEN 'POS_2' ELSE 'POS_1' END END) WHERE connection."companyId"=${legacy.companyId} AND connection."storeId"=${legacy.storeId} AND connection."active"=true ORDER BY c."sortOrder" LIMIT 1`;
      const config=configRows[0];
      if(!config)return res.json({available:false,reason:"Δεν υπάρχει ενεργή σύνδεση καταγραφικού για το κατάστημα.",realVideoOpened:false});
      const eventAt=new Date(legacy.eventAt),offsetSeconds=Number(config.timeOffsetSeconds||0),nvrEventAt=new Date(eventAt.getTime()+offsetSeconds*1000),retentionDays=Number(config.retentionDays||30),expiresAt=new Date(eventAt.getTime()+retentionDays*86400000);
      if(expiresAt<=new Date())return res.json({available:false,reason:"Η εγγραφή είναι εκτός του δηλωμένου χρόνου διατήρησης του καταγραφικού.",realVideoOpened:false});
      const eventId=crypto.randomUUID(),clipStartAt=new Date(nvrEventAt.getTime()-30000),clipEndAt=new Date(nvrEventAt.getTime()+60000);
      await prisma.$executeRaw`INSERT INTO "VideoOperationalEvent" ("id","companyId","storeId","terminalPos","operatorId","operatorName","eventType","eventAt","nvrEventAt","timeOffsetSeconds","clipStartAt","clipEndAt","clipStatus","sourceType","sourceId","details","expiresAt") VALUES (${eventId},${legacy.companyId},${legacy.storeId},${legacy.terminalPos},${legacy.operatorId||null},${legacy.operatorName||null},${legacy.eventType||"AUDIT_EVENT"},${eventAt},${nvrEventAt},${offsetSeconds},${clipStartAt},${clipEndAt},'NOT_REQUESTED',${sourceType},${sourceId},${JSON.stringify({capturedOnDemand:true})}::jsonb,${expiresAt}) ON CONFLICT DO NOTHING`;
      const generated=await prisma.$queryRaw`SELECT v."id",v."companyId",v."storeId",v."terminalPos",v."operatorId",v."operatorName",v."eventType",v."eventAt",v."nvrEventAt",v."timeOffsetSeconds",v."clipStartAt",v."clipEndAt",v."clipStatus",v."expiresAt",v."sourceType",v."sourceId",s."name" AS "storeName",c."cameraKey",c."displayName" AS "cameraName",c."zone",c."streamReference",connection."protocol",connection."endpoint" FROM "VideoOperationalEvent" v JOIN "Store" s ON s."id"=v."storeId" JOIN "StoreVideoConnection" connection ON connection."companyId"=v."companyId" AND connection."storeId"=v."storeId" AND connection."active"=true LEFT JOIN "StoreVideoCamera" c ON c."companyId"=v."companyId" AND c."storeId"=v."storeId" AND c."active"=true AND (CASE WHEN ${selectedCamera||null}::text IS NOT NULL THEN c."cameraKey"=${selectedCamera||null} ELSE c."zone"=CASE WHEN UPPER(v."terminalPos") LIKE '%2%' THEN 'POS_2' ELSE 'POS_1' END END) WHERE v."companyId"=${legacy.companyId} AND v."sourceType"=${sourceType} AND v."sourceId"=${sourceId} AND v."expiresAt">NOW() ORDER BY c."sortOrder" LIMIT 1`;
      event=generated[0];
    }
    if(!event)return res.json({available:false,reason:"Δεν ήταν δυνατή η δημιουργία on-demand Video Event.",realVideoOpened:false});
    if(event.operatorId&&event.operatorName===event.operatorId){
      const names=await prisma.$queryRaw`SELECT COALESCE((SELECT u."fullName" FROM "User" u WHERE u."id"=${event.operatorId} AND u."companyId"=${event.companyId} LIMIT 1),(SELECT o."displayName" FROM "StoreOperatorCredential" o WHERE o."id"=${event.operatorId} AND o."companyId"=${event.companyId} AND o."storeId"=${event.storeId} LIMIT 1)) AS "name"`;
      event={...event,operatorName:names[0]?.name||null};
    }
    if(selectedCamera&&process.env.MWS_JUMBO_LAB_EVENT_CLIP==="1"&&selectedCamera===jumboCameraKey(event.storeId)){
      if(!new RegExp(JUMBO_LAB_POS1_PATTERN,"i").test(String(event.terminalPos).trim())||!["StoreTransaction","PosSaleActionAudit"].includes(sourceType))
        return res.json({available:false,reason:"Η Jumbo είναι διαθέσιμη για νέα συμβάντα του LAB POS 1.",realVideoOpened:false});
      const {endpoint,companyId,...publicEvent}=event;
      const artifact=await latestEventArtifact({companyId,storeId:event.storeId,videoEventId:event.id,cameraKey:selectedCamera});
      const connector=await videoConnectorStatus(companyId,event.storeId,prisma,JUMBO_CONNECTOR_TYPE);
      const commands=artifact?[]:await prisma.$queryRaw`SELECT "id","status",("payload"->>'bufferedClip')='true' AS "bufferedClip" FROM "VideoConnectorCommand"
        WHERE "companyId"=${companyId} AND "storeId"=${event.storeId} AND "videoEventId"=${event.id}
          AND "cameraKey"=${selectedCamera} AND "status" IN ('PENDING','CLAIMED')
          AND "payload" ? 'jumboLabStoreId' ORDER BY "createdAt" DESC LIMIT 1`;
      const eventAt=new Date(event.eventAt),buffered=Boolean(artifact?.bufferedClip??commands[0]?.bufferedClip);
      const secondsBefore=buffered?10:0,secondsAfter=buffered?20:10;
      return res.json({available:true,event:{...publicEvent,nvrEventAt:eventAt,cameraName:"Jumbo",cameraKey:selectedCamera},
        clipWindow:{secondsBefore,secondsAfter,startAt:new Date(eventAt.getTime()-secondsBefore*1000),endAt:new Date(eventAt.getTime()+secondsAfter*1000)},
        clipSupported:Boolean(artifact||commands.length),clipReason:"Δεν υπάρχει διαθέσιμη εγγραφή Jumbo για αυτό το συμβάν.",
        connector:{online:Boolean(connector?.online)},commandId:commands[0]?.id||null,commandStatus:artifact?"COMPLETED":commands[0]?.status||null,
        mediaUrl:artifact?`/api/reports/video-media/${encodeURIComponent(artifact.id)}`:null,
        mimeType:artifact?.mimeType||null,realVideoOpened:Boolean(artifact),clipCreated:Boolean(artifact),configurationOnly:false});
    }
    if(selectedCamera&&!event.cameraKey)return res.json({available:false,reason:"Η επιλεγμένη κάμερα δεν είναι διαθέσιμη για αυτό το κατάστημα.",realVideoOpened:false});
    const {endpoint,companyId,...publicEvent}=event,vendorClientFallback=event.protocol==="VENDOR_CLIENT"&&event.cameraKey?buildVendorClientFallback({endpoint,cameraKey:event.cameraKey,streamReference:event.streamReference,nvrEventAt:event.nvrEventAt}):null,connector=await videoConnectorStatus(companyId,event.storeId),artifact=await latestEventArtifact({companyId,storeId:event.storeId,videoEventId:event.id,cameraKey:event.cameraKey});
    let command=null;
    if(event.cameraKey&&connector?.online&&!artifact){command=await enqueueVideoCommand({companyId,storeId:event.storeId,commandType:"CLIP",cameraKey:event.cameraKey,videoEventId:event.id,payload:{startAt:new Date(event.clipStartAt).toISOString(),endAt:new Date(event.clipEndAt).toISOString(),streamReference:event.streamReference||null},ttlSeconds:300});await prisma.$executeRaw`UPDATE "VideoOperationalEvent" SET "clipStatus"='REQUESTED' WHERE "id"=${event.id} AND "companyId"=${companyId}`}
    const clipSupported=Boolean(connector?.online||artifact),mediaUrl=artifact?`/api/reports/video-media/${encodeURIComponent(artifact.id)}`:null;
    res.json({available:Boolean(event.cameraKey),reason:event.cameraKey?null:"Δεν έχει αντιστοιχιστεί ενεργή κάμερα στη ζώνη αυτού του POS.",clipSupported,clipWindow:{secondsBefore:30,secondsAfter:60,startAt:event.clipStartAt,endAt:event.clipEndAt},clipReason:clipSupported?null:"Ο ασφαλής τοπικός Video Connector είναι offline.",vendorClientFallback,event:publicEvent,connector:{online:Boolean(connector?.online),lastSeenAt:connector?.lastSeenAt||null},commandId:command?.id||null,commandStatus:artifact?"COMPLETED":command?.status||null,mediaUrl,mimeType:artifact?.mimeType||null,realVideoOpened:Boolean(artifact),clipCreated:Boolean(artifact),configurationOnly:false});
  }catch(error){next(error)}
});

router.get("/video-commands/:commandId",requireManagement,requireVideoAccess,async(req,res,next)=>{
  try{const commandId=z.string().uuid().parse(req.params.commandId),rows=await prisma.$queryRaw`SELECT c."companyId",c."storeId",c."cameraKey",e."sourceType",e."sourceId" FROM "VideoConnectorCommand" c LEFT JOIN "VideoOperationalEvent" e ON e."id"=c."videoEventId" WHERE c."id"=${commandId} LIMIT 1`,scope=rows[0];if(!scope||!isSuperAdmin(req)&&scope.companyId!==req.user.companyId)return res.status(404).json({error:"Δεν βρέθηκε η εντολή video."});const command=await videoCommandStatus({companyId:scope.companyId,storeId:scope.storeId,commandId});res.json({...command,storeId:scope.storeId,cameraKey:scope.cameraKey,sourceType:scope.sourceType,sourceId:scope.sourceId,mediaUrl:command?.artifactStatus==="READY"?`/api/reports/video-media/${encodeURIComponent(command.artifactId)}`:null})}catch(error){next(error)}
});

router.get("/video-media/:artifactId",requireManagement,requireVideoAccess,async(req,res,next)=>{
  try{const artifactId=z.string().uuid().parse(req.params.artifactId),rows=await prisma.$queryRaw`SELECT "companyId","storeId" FROM "VideoMediaArtifact" WHERE "id"=${artifactId} LIMIT 1`,scope=rows[0];if(!scope||!isSuperAdmin(req)&&scope.companyId!==req.user.companyId)return res.status(404).json({error:"Το προσωρινό video δεν βρέθηκε ή έληξε."});const artifact=await readyVideoArtifact({companyId:scope.companyId,storeId:scope.storeId,artifactId});if(!artifact)return res.status(404).json({error:"Το προσωρινό video δεν βρέθηκε ή έληξε."});res.setHeader("Content-Type",artifact.mimeType);res.setHeader("Content-Length",String(artifact.bytes.length));res.setHeader("Content-Disposition",`inline; filename="${String(artifact.filename).replace(/[\r\n\"]/g,"_")}"`);res.setHeader("Cache-Control","private, no-store");res.send(artifact.bytes)}catch(error){next(error)}
});

router.post("/audit-events/:sourceType/:sourceId/video-access",requireManagement,requireVideoAccess,async(req,res,next)=>{
  try{
    const sourceType=z.enum(["StoreTransaction","PosSaleActionAudit","StoreOperatorAudit","ONLINE_ORDERS",CAMERA_ZONE_SOURCE,VIDEO_TIME_SOURCE]).parse(req.params.sourceType),sourceId=z.string().trim().min(1).max(200).parse(req.params.sourceId),body=z.object({action:z.enum(["VIEW","EXPORT"]),outcome:z.enum(["CONTEXT_ONLY","OPENED","EXPORTED","UNAVAILABLE"])}).parse(req.body||{});
    const events=await prisma.$queryRaw`SELECT "id","companyId","storeId","eventType" FROM "VideoOperationalEvent" WHERE (${isSuperAdmin(req)}=TRUE OR "companyId"=${req.user.companyId}) AND "sourceType"=${sourceType} AND "sourceId"=${sourceId} LIMIT 1`,event=events[0];
    if(!event)return res.status(404).json({error:"Δεν βρέθηκε συνδεδεμένο Video Event."});
    await prisma.$executeRaw`INSERT INTO "VideoAccessAudit" ("id","companyId","storeId","actorId","action","details") VALUES (${crypto.randomUUID()},${event.companyId},${event.storeId},${req.user.id||null},${body.action==="VIEW"?'VIDEO_VIEW':'VIDEO_EXPORT'},${JSON.stringify({videoEventId:event.id,eventType:event.eventType,sourceType,sourceId,outcome:body.outcome,actualVideoAccess:body.outcome==="OPENED"||body.outcome==="EXPORTED"})}::jsonb)`;
    res.status(201).json({ok:true,audited:true,action:body.action,outcome:body.outcome});
  }catch(error){next(error)}
});

export default router;

