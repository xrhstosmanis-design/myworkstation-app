import {authorizeChatOperator} from "../chat-operator-auth.mjs";
import {assertCustomerDemoRuntimeClosed} from "../customer-demo-runtime.js";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { prisma } from "../prisma.js";
import {enforceBackofficeStaff} from '../services/backoffice-staff-access.js';

const POS_BACKGROUND_TOKEN_ISSUER="myworkstation-pos-background";
const POS_BACKGROUND_TOKEN_AUDIENCE="commerce-pos-background";
const POS_BACKGROUND_ACTIONS={
  "POST:ai-recheck":"AI_RECHECK",
  "PUT:product-lines":"PRODUCT_LINES",
  "POST:pos-intake":"POS_INTAKE"
};

function storeRuntimePermissions(profile){
  const p=profile&&typeof profile==="object"?profile:{};
  const permissions=[];
  const rights=p.permissions&&typeof p.permissions==="object"?p.permissions:{};
  if(p.posAccess!==false)permissions.push("ATTENDANCE");
  if(p.permissions?.cash)permissions.push("CASH_CONTROL","POS_CASH");
  if(rights.cards)permissions.push("POS_CARDS");
  if(rights.storeEmailRead===true)permissions.push("STORE_EMAIL_READ");
  if(rights.initialCash)permissions.push("INITIAL_CASH");
  if(p.permissions?.shiftTransactionsPos)permissions.push("STORE_LEDGER","SHIFT_TRANSACTIONS");
  if(p.permissions?.allShiftTransactionsPos)permissions.push("STORE_LEDGER","STORE_LEDGER_REVIEW");
  if(p.permissions?.supplierPayment)permissions.push("SUPPLIER_PAYMENT");
  if(rights.thirdPartyPayment)permissions.push("THIRD_PARTY_PAYMENT");
  if(rights.transferAmount)permissions.push("TRANSFER_AMOUNT");
  if(p.permissions?.sameShiftPayments)permissions.push("SAME_SHIFT_PAYMENTS");
  if(rights.returnItems)permissions.push("RETURN_ITEMS");
  if(rights.supplierReturnsPos===true)permissions.push("SUPPLIER_RETURNS_POS");
  if(rights.changeRetail)permissions.push("CHANGE_RETAIL");
  if(rights.addBarcode)permissions.push("ADD_BARCODE");
  if(rights.editDescription)permissions.push("EDIT_DESCRIPTION");
  if(rights.customersPos)permissions.push("CUSTOMERS_POS");
  if(rights.onlineBarcode)permissions.push("ONLINE_PRODUCT_SEARCH");
  if(rights.closeWithoutPrint===true)permissions.push("POS_CLOSE_WITHOUT_PRINT");
  return [...new Set(permissions)];
}

function enforceStorePaymentPermissions(req,res,permissions){
  if(req.method!=="POST"||!String(req.originalUrl||"").startsWith("/api/transactions/stores/"))return true;
  if(/\/cash-transfer(?:\?|$)/.test(String(req.originalUrl||""))&&(!permissions.includes("TRANSFER_AMOUNT")||req.body?.direction!=="OUT")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα μεταφοράς μετρητών προς τον Ιδιοκτήτη."});return false;
  }
  if(/\/shift-cash-transfer(?:\?|$)/.test(String(req.originalUrl||""))&&!permissions.includes("TRANSFER_AMOUNT")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα μεταφοράς μετρητών μεταξύ βαρδιών."});return false;
  }
  const type=String(req.body?.type||"");
  const payment=type==="SUPPLIER_PAYMENT"||type==="OTHER_EXPENSE";
  if(type==="SUPPLIER_PAYMENT"&&!permissions.includes("SUPPLIER_PAYMENT")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα Πληρωμής Προμηθευτή από το BackOffice."});
    return false;
  }
  if(type==="OTHER_EXPENSE"&&!permissions.includes("THIRD_PARTY_PAYMENT")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα Πληρωμής προς Τρίτους από το BackOffice."});
    return false;
  }
  if(type==="TRANSFER_AMOUNT"&&!permissions.includes("TRANSFER_AMOUNT")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα Μεταφοράς ποσού από το BackOffice."});
    return false;
  }
  const legacyShiftDeduction=req.body?.evidenceMode==null&&(req.body?.subtractFromShift===true||req.body?.subtractFromShift==="true");
  const sameShift=payment&&(req.body?.paymentSource==="CASH_SHIFT"||legacyShiftDeduction);
  if(sameShift&&!permissions.includes("SAME_SHIFT_PAYMENTS")){
    res.status(403).json({error:"Δεν έχεις δικαίωμα να αφαιρούνται πληρωμές από την ίδια βάρδια."});
    return false;
  }
  return true;
}

function enforceStorePosPermissions(req,res,permissions){
  const path=String(req.originalUrl||"").split("?")[0];
  if(!path.startsWith("/api/store-pos/stores/"))return true;
  const deny=error=>{res.status(403).json({error});return false};
  if(req.method==="POST"&&((/\/audit$/.test(path)&&req.body?.actionType==="PRICE_CHANGE")||/\/permanent-price$/.test(path))&&!permissions.includes("CHANGE_RETAIL")){
    return deny("Δεν έχεις δικαίωμα «Αλλαγή τιμής λιανικής» από το BackOffice.");
  }
  const isCheckout=req.method==="POST"&&/\/checkout$/.test(path);
  if(isCheckout){
    const method=String(req.body?.paymentMethod||"").toUpperCase();
    const methods=method==="MIXED"?(Array.isArray(req.body?.payments)?req.body.payments.map(row=>String(row?.method||"").toUpperCase()):[]):[method];
    if(methods.includes("CASH")&&!permissions.includes("POS_CASH"))return deny("Δεν έχεις δικαίωμα «Μετρητά» από το BackOffice.");
    if(methods.some(x=>x==="CARD"||x==="IRIS")&&!permissions.includes("POS_CARDS"))return deny("Δεν έχεις δικαίωμα «Κάρτες» από το BackOffice.");
    const checkoutItems=Array.isArray(req.body?.items)?req.body.items:[];
    const offlineLockedPrice=checkoutItems.length>0&&checkoutItems.every(item=>item?.unitPriceOverride!==undefined&&item?.unitPriceOverride!==null&&item?.overrideReason==="OFFLINE_POS_LOCKED_PRICE");
    const manualPrice=checkoutItems.some(item=>item?.unitPriceOverride!==undefined&&item?.unitPriceOverride!==null);
    if(manualPrice&&!offlineLockedPrice&&!permissions.includes("CHANGE_RETAIL"))return deny("Δεν έχεις δικαίωμα «Αλλαγή τιμής λιανικής» από το BackOffice.");
  }
  if(req.method==="GET"&&/\/sales\/recent$/.test(path)){
    if(req.query?.view==="SHIFT"){
      if(!permissions.includes("SHIFT_TRANSACTIONS"))return deny("Δεν έχεις δικαίωμα «Συναλλαγές βάρδιας» από το BackOffice.");
    }else if(!permissions.includes("RETURN_ITEMS")&&!permissions.includes("TRANSACTION_REVERSAL")){
      return deny("Δεν έχεις δικαίωμα προβολής πωλήσεων για επιστροφή/διόρθωση από το BackOffice.");
    }
  }
  if(req.method==="POST"&&/\/sales\/[^/]+\/delayed$/.test(path)&&!permissions.includes("TRANSACTION_REVERSAL")){
    return deny("Η ετεροχρονισμένη διόρθωση απαιτεί «Όλες οι συναλλαγές βάρδιας (PoS)» από το BackOffice.");
  }
  if(req.method==="POST"&&(/\/sales\/[^/]+\/(reverse|return-items|internal-return)$/.test(path)||/\/exchange$/.test(path))&&!permissions.includes("RETURN_ITEMS")){
    return deny("Δεν έχεις δικαίωμα «Επιστροφή ειδών» από το BackOffice.");
  }
  if(req.method==="POST"&&/\/cash-returns(?:\/(?:quote|cancel))?$/.test(path)&&(!permissions.includes("RETURN_ITEMS")||!permissions.includes("POS_CASH")))return deny("Χρειάζονται δικαιώματα επιστροφής ειδών και μετρητών.");
  const customerWrite=req.method==="POST"&&(/\/(customer-balance-payment|customer-receipt-recovery|customer-card\/scan|audience-card\/scan)$/.test(path)||Boolean(req.body?.customerId));
  if(customerWrite&&!permissions.includes("CUSTOMERS_POS"))return deny("Δεν έχεις δικαίωμα «Πελάτες (PoS)» από το BackOffice.");
  if(req.method==="POST"&&/\/customer-balance-payment$/.test(path)){
    if(req.body?.method==="CASH"&&!permissions.includes("POS_CASH"))return deny("Δεν έχεις δικαίωμα «Μετρητά» από το BackOffice.");
    if(req.body?.method==="CARD"&&!permissions.includes("POS_CARDS"))return deny("Δεν έχεις δικαίωμα «Κάρτες» από το BackOffice.");
  }
  if(req.method==="GET"&&/\/customers(?:\/|$)/.test(path)&&!permissions.includes("CUSTOMERS_POS")){
    return deny("Δεν έχεις δικαίωμα «Πελάτες (PoS)» από το BackOffice.");
  }
  return true;
}

function exposeStorePosRuntimeAccess(req,res,rights){
  const path=String(req.originalUrl||"").split("?")[0];
  if(req.method!=="GET"||!/^\/api\/store-pos\/stores\/[^/]+(?:\/access)?$/.test(path))return;
  const send=res.json.bind(res);
  res.json=body=>send({...body,access:{...(body?.access||{}),...rights,closeWithoutPrint:rights.closeWithoutPrint===true,supplierReturnsPos:rights.supplierReturnsPos===true}});
}

export async function auth(req,res,next){
  const token=req.headers.authorization?.replace("Bearer ","");
  if(!token)return res.status(401).json({error:"Απαιτείται σύνδεση."});
  try{
    const payload=jwt.verify(token,process.env.JWT_SECRET);
    assertCustomerDemoRuntimeClosed(payload);

    if(payload.tokenType==="STORE_CHAT_OPERATOR"){
      const user=await authorizeChatOperator(req,payload);
      if(!user)return res.status(401).json({error:"Η σύνδεση Chat έληξε ή δεν επιτρέπει αυτή τη λειτουργία.",code:"CHAT_OPERATOR_SESSION_REJECTED"});
      req.user=user;return next();
    }

    if(payload.tokenType==="POS_BACKGROUND"){
      const path=String(req.originalUrl||"").split("?")[0];
      const match=path.match(/^\/api\/commerce\/ai-reader\/jobs\/([^/]+)\/(ai-recheck|product-lines|pos-intake)$/);
      const action=match?POS_BACKGROUND_ACTIONS[`${req.method}:${match[2]}`]:null;
      const requestJobId=match?decodeURIComponent(match[1]):"";
      const bodyHash=crypto.createHash("sha256").update(JSON.stringify(req.body??null)).digest("hex");
      const audience=Array.isArray(payload.aud)?payload.aud:[payload.aud];
      if(payload.iss!==POS_BACKGROUND_TOKEN_ISSUER||!audience.includes(POS_BACKGROUND_TOKEN_AUDIENCE)||!action||payload.path!==path.replace("/api/commerce","")||payload.method!==req.method||payload.jobId!==requestJobId||payload.bodyHash!==bodyHash){
        return res.status(401).json({error:"Μη έγκυρη εσωτερική εξουσιοδότηση POS.",code:"POS_BACKGROUND_SCOPE_REJECTED"});
      }
      const rows=await prisma.$queryRaw`
        SELECT j."id",j."companyId",j."storeId",j."status",j."resultJson",
               c."active" AS "companyActive",s."active" AS "storeActive"
        FROM "AiReaderJob" j
        JOIN "Company" c ON c."id"=j."companyId"
        JOIN "Store" s ON s."id"=j."storeId" AND s."companyId"=j."companyId"
        WHERE j."id"=${requestJobId} AND j."companyId"=${String(payload.companyId||"")} AND j."storeId"=${String(payload.storeId||"")}
        LIMIT 1
      `;
      const job=rows[0],handoff=job?.resultJson?.posHandoff;
      const boundHandoff=handoff&&String(handoff.primaryJobId||job?.id)===String(job?.id)&&Array.isArray(handoff.pageJobIds)&&handoff.pageJobIds.map(String).includes(String(job?.id));
      // The worker claim and the first loopback request are separate database /
      // HTTP operations. A concurrent POS status poll can legitimately observe
      // and reschedule the same bound handoff while it is still POS_QUEUED or
      // POS_DRAFT_READY. The capability is already restricted to the exact
      // tenant, store, job, route, method and body, so those two durable active
      // phases are safe; terminal states remain rejected.
      if(!job||!job.companyActive||!job.storeActive||!boundHandoff||!["POS_QUEUED","POS_DRAFT_READY","POS_PROCESSING","POS_REPROCESSING","AI_COMPLETE"].includes(job.status)){
        return res.status(401).json({error:"Η εσωτερική εργασία POS δεν είναι πλέον ενεργή.",code:"POS_BACKGROUND_JOB_REJECTED"});
      }
      assertCustomerDemoRuntimeClosed(job);
      req.user={id:null,tokenType:"POS_BACKGROUND",companyId:job.companyId,storeId:job.storeId,role:"SYSTEM",fullName:"POS Background",permissions:["AI_READER","INVENTORY"]};
      req.posBackgroundAction=action;
      return next();
    }

    if(payload.tokenType==="STORE_OPERATOR"){
      if(!payload.operatorSessionId){
        return res.status(401).json({error:"Απαιτείται νέα είσοδος στο Store Mode.",code:"STORE_OPERATOR_SESSION_REQUIRED"});
      }
      const rows=await prisma.$queryRaw`
        SELECT c."id",c."displayName",c."employeeId",c."companyId",c."storeId",c."role",c."active",
               e."active" AS "employeeActive",
               s."active" AS "storeActive",
               co."active" AS "companyActive",
               os."expiresAt" AS "operatorSessionExpiresAt",
               os."revokedAt" AS "operatorSessionRevokedAt",
               COALESCE(p."posAccess",TRUE) AS "posAccess",
               p."terminalPos" AS "terminalPos",
               COALESCE(p."permissions",'{}'::jsonb) AS "profilePermissions",
               (NOT COALESCE(p."permissions"?'workforcePosLink',false) OR EXISTS (
                 SELECT 1 FROM "WorkforceEmployee" w
                 WHERE w."id"=p."permissions"->'workforcePosLink'->>'employeeId' AND w."companyId"=c."companyId" AND w."active"
                   AND (w."baseStoreId"=c."storeId" OR EXISTS (
                     SELECT 1 FROM "WorkforceEmployeeStoreAccess" access
                     WHERE access."employeeId"=w."id" AND access."storeId"=c."storeId" AND access."active"
                   ))
                 )
               ) AS "workforceStoreAllowed",
               EXISTS (SELECT 1 FROM "CashShiftSession" shift
                 WHERE shift."companyId"=c."companyId" AND shift."storeId"=c."storeId" AND shift."status"='OPEN'
                   AND UPPER(COALESCE(NULLIF(TRIM(shift."terminalPos"),''),'MAIN'))=UPPER(COALESCE(NULLIF(TRIM(${payload.terminalPos||payload.terminalpos||null}),''),NULLIF(TRIM(p."terminalPos"),''),'MAIN'))
                   AND shift."openedBy" IS DISTINCT FROM c."id") AS "shiftOwnedByOther"
        FROM "StoreOperatorCredential" c
        JOIN "Employee" e ON e."id"=c."employeeId"
        JOIN "Store" s ON s."id"=c."storeId"
        JOIN "Company" co ON co."id"=c."companyId"
        JOIN "StoreOperatorSession" os ON os."id"=${payload.operatorSessionId} AND os."operatorId"=c."id"
        LEFT JOIN "StoreOperatorProfile" p
          ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
        WHERE c."id"=${payload.operatorId||payload.id}
          AND c."employeeId"=${payload.employeeId}
          AND c."storeId"=${payload.storeId}
          AND c."companyId"=${payload.companyId}
        LIMIT 1
      `;
      const operator=rows[0];
      assertCustomerDemoRuntimeClosed(operator);
      const operatorSessionExpired=!operator?.operatorSessionExpiresAt||new Date(operator.operatorSessionExpiresAt).getTime()<=Date.now();
      if(!operator||operatorSessionExpired||operator.operatorSessionRevokedAt||!operator.active||!operator.employeeActive||!operator.storeActive||!operator.companyActive){
        return res.status(401).json({error:"Η πρόσβαση Store Mode δεν είναι πλέον ενεργή. Συνδεθείτε ξανά.",code:"STORE_OPERATOR_SESSION_REVOKED"});
      }
      if(operator.posAccess===false||operator.workforceStoreAllowed===false){
        return res.status(403).json({error:"Η πρόσβαση POS του χειριστή έχει απενεργοποιηθεί από το BackOffice.",code:"STORE_OPERATOR_POS_ACCESS_DISABLED"});
      }
      if(operator.role!==payload.role){
        return res.status(401).json({error:"Ο ρόλος Store Mode άλλαξε. Συνδεθείτε ξανά.",code:"STORE_OPERATOR_ROLE_CHANGED"});
      }
      if(payload.terminalId){
        const terminals=await prisma.$queryRaw`
          SELECT "id" FROM "StoreInstallationTerminal"
          WHERE "id"=${payload.terminalId} AND "storeId"=${operator.storeId}
            AND "terminalPos"=${payload.terminalPos} AND "active"=TRUE LIMIT 1
        `;
        if(!terminals[0])return res.status(401).json({error:"Το τερματικό έχει απενεργοποιηθεί. Απαιτείται νέα εγκατάσταση.",code:"STORE_TERMINAL_DISABLED"});
      }
      prisma.$executeRaw`UPDATE "StoreOperatorSession" SET "lastSeenAt"=NOW() WHERE "id"=${payload.operatorSessionId} AND "lastSeenAt"<NOW()-INTERVAL '5 minutes'`.catch(()=>{});
      const rights=operator.profilePermissions&&typeof operator.profilePermissions==="object"?operator.profilePermissions:{};
      const permissions=storeRuntimePermissions({posAccess:operator.posAccess,permissions:rights});
      if(!enforceStorePaymentPermissions(req,res,permissions))return;
      if(!enforceStorePosPermissions(req,res,permissions))return;
      exposeStorePosRuntimeAccess(req,res,rights);
      const path=String(req.originalUrl||"").split("?")[0];
      const writesNullableUserFk=req.method==="POST"&&(
        path==="/api/commerce/documents/inbox"||
        path==="/api/commerce/ai-reader/jobs"
      );
      req.user={...payload,id:operator.id,operatorId:operator.id,employeeId:operator.employeeId,companyId:operator.companyId,storeId:operator.storeId,fullName:operator.displayName,role:operator.role,permissions};
      if(writesNullableUserFk)req.user.id=null;
      // A verified device binding in the login token identifies the physical POS.
      // Legacy sessions without one continue to use the operator profile terminal.
      req.user.terminalPos=payload.terminalPos||payload.terminalpos||operator.terminalPos||operator.terminalpos||null;
      if(operator.shiftOwnedByOther&&String(req.originalUrl||"").split("?")[0]!=="/api/operators/logout")return res.status(401).json({error:"Το ταμείο έχει ανοιχτή βάρδια άλλου χειριστή. Συνδέσου με τον χειριστή της βάρδιας.",code:"POS_SHIFT_OTHER_OPERATOR"});
      return next();
    }

    if(payload.isSuperAdmin&&!payload.sessionId){
      return res.status(401).json({error:"Απαιτείται νέα ασφαλής σύνδεση με 2FA."});
    }

    let currentUser=null;
    if(payload.sessionId){
      const session=await prisma.userSession.findUnique({where:{id:payload.sessionId},include:{user:{select:{sessionVersion:true,role:true,companyId:true,mustChangePassword:true,company:{select:{active:true}}}}}});
      const expired=!session||session.expiresAt.getTime()<=Date.now();
      const revoked=!!session?.revokedAt;
      const versionChanged=session?.user?.sessionVersion!==payload.sessionVersion;
      const inactiveCompany=session?.user?.role!=="SUPER_ADMIN"&&!session?.user?.company?.active;
      if(expired||revoked||versionChanged||inactiveCompany)return res.status(401).json({error:"Η συνεδρία δεν είναι πλέον ενεργή."});
      currentUser=session.user;
      assertCustomerDemoRuntimeClosed(currentUser);
      if(Date.now()-session.lastSeenAt.getTime()>5*60*1000)prisma.userSession.update({where:{id:session.id},data:{lastSeenAt:new Date()}}).catch(()=>{});
    }

    if(payload.ownerCompanyId){
      if(!currentUser||currentUser.role!=="OWNER"||payload.role!=="OWNER"||payload.companyId!==payload.ownerCompanyId||payload.isSuperAdmin||payload.supportContext)return res.status(401).json({error:"Μη έγκυρη επιλογή εταιρείας."});
      if(payload.companyId!==currentUser.companyId){
        const access=await prisma.$queryRaw`SELECT 1 FROM "OwnerCompanyAccess" a JOIN "Company" c ON c."id"=a."companyId" WHERE a."ownerId"=${payload.id} AND a."companyId"=${payload.companyId} AND c."active"=TRUE LIMIT 1`;
        if(!access.length)return res.status(403).json({error:"Η πρόσβαση σε αυτή την εταιρεία έχει αφαιρεθεί."});
      }
    }

    const passwordChangeAllowed=req.originalUrl.startsWith("/api/auth/change-password")||req.originalUrl.startsWith("/api/auth/logout");
    const passwordChangeRequired=currentUser?.mustChangePassword===true||payload.mustChangePassword===true;
    if(passwordChangeRequired&&!passwordChangeAllowed){
      return res.status(403).json({error:"Απαιτείται αλλαγή του προσωρινού κωδικού πριν από την πρόσβαση.",code:"PASSWORD_CHANGE_REQUIRED"});
    }

    req.user={...payload,mustChangePassword:passwordChangeRequired};
    if(payload.staffAccess===true)await enforceBackofficeStaff(prisma,req,res);
    next();
  }catch(error){
    if(error?.code?.startsWith('STAFF_')||error?.code==='MODULE_DISABLED'||error?.code==='LICENSE_INACTIVE')return res.status(error.status||403).json({error:error.message,code:error.code});
    if(error?.code==="CUSTOMER_DEMO_RUNTIME_LOCKED")return res.status(error.status).json({error:error.message,code:error.code});
    console.error("Authentication validation failed",error?.message||error);
    if(error?.name==="TokenExpiredError")return res.status(401).json({error:"Η συνεδρία έληξε.",code:"AUTH_TOKEN_EXPIRED"});
    if(error?.name==="JsonWebTokenError"||error?.name==="NotBeforeError")return res.status(401).json({error:"Η συνεδρία δεν είναι έγκυρη.",code:"AUTH_TOKEN_INVALID"});
    res.status(503).json({error:"Ο έλεγχος συνεδρίας δεν είναι προσωρινά διαθέσιμος. Δοκίμασε ξανά — δεν έγινε αποσύνδεση.",code:"AUTH_VALIDATION_UNAVAILABLE"});
  }
}
