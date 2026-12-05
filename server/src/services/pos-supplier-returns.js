import {requireStaffAction} from "./backoffice-staff-access.js";
import crypto from 'node:crypto';
import {z} from 'zod';
import {companyModuleState,effectiveModuleEnabled} from '../middleware/module-access.js';
const denied=(message='Δεν έχεις δικαίωμα «Επιστροφές προμηθευτή / Δ.Α. και αντικατάσταση στο POS».',status=403,code='POS_SUPPLIER_RETURNS_DENIED')=>Object.assign(new Error(message),{status,code});
export async function authorizePosSupplierReturns(db,user,storeId,{req}={}){
 if(!user?.companyId||!storeId||user.storeId&&user.storeId!==storeId)throw denied();
 if(user.tokenType==='STORE_OPERATOR'){
  if(!user.operatorSessionId||!user.employeeId)throw denied();
  const rows=await db.$queryRaw`SELECT c."id",c."displayName",p."permissions",p."terminalPos" FROM "StoreOperatorCredential" c JOIN "StoreOperatorProfile" p ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId" JOIN "StoreOperatorSession" os ON os."operatorId"=c."id" JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId" JOIN "Store" s ON s."id"=c."storeId" AND s."companyId"=c."companyId" JOIN "Company" co ON co."id"=c."companyId" WHERE c."id"=${user.operatorId||user.id} AND c."companyId"=${user.companyId} AND c."storeId"=${storeId} AND c."employeeId"=${user.employeeId} AND c."role"::text=${user.role} AND os."id"=${user.operatorSessionId} AND c."active"=true AND e."active"=true AND s."active"=true AND co."active"=true AND os."revokedAt" IS NULL AND os."expiresAt">clock_timestamp() AND p."posAccess" IS DISTINCT FROM false FOR SHARE OF c,p,os,e,s,co`;
  const profile=rows[0];if(!profile||profile.permissions?.supplierReturnsPos!==true)throw denied();
  if(!user.terminalId&&user.terminalPos&&profile.terminalPos&&String(user.terminalPos).trim().toUpperCase()!==String(profile.terminalPos).trim().toUpperCase())throw denied('Το ταμείο του χειριστή άλλαξε. Συνδέσου ξανά.');
  if(user.terminalId){const terminal=await db.$queryRaw`SELECT "id" FROM "StoreInstallationTerminal" WHERE "id"=${user.terminalId} AND "storeId"=${storeId} AND "terminalPos"=${user.terminalPos} AND "active"=true FOR SHARE`;if(!terminal.length)throw denied('Το τερματικό έχει απενεργοποιηθεί.');}
  return {companyId:user.companyId,storeId,actorId:profile.id,actorName:profile.displayName,operatorId:profile.id,terminalPos:user.terminalPos||profile.terminalPos||'POS'};
 }
 if(user.staffAccess===true){if(!req)throw denied();await requireStaffAction(db,req,storeId,'supplier-returns.manage');}
 else if(!['OWNER','ADMIN','MANAGER','SUPER_ADMIN'].includes(user.role))throw denied();
 const stores=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${user.companyId} AND "active"=true FOR SHARE`;
 if(!stores.length)throw denied('Δεν βρέθηκε το κατάστημα.',404);
 return {companyId:user.companyId,storeId,actorId:user.id,actorName:user.fullName,operatorId:null,terminalPos:'POS'};
}
export async function requireSupplierReturnModules(db,scope){
 const state=await companyModuleState(scope.companyId,{db});
 if(!state?.licenseAllowed)throw denied('Η άδεια δεν είναι ενεργή.',403,'LICENSE_INACTIVE');
 for(const moduleKey of ['STORE_MODE','INVENTORY']){
  const rows=await db.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${scope.storeId} AND "companyId"=${scope.companyId} AND "moduleKey"=${moduleKey} FOR SHARE`;
  if(!effectiveModuleEnabled(state.activeModules.includes(moduleKey),rows[0]?{...rows[0],configured:true}:{configured:false}))throw denied('Το module δεν είναι ενεργό για το κατάστημα.',403,'MODULE_DISABLED');
 }
}
export const supplierReturnDraftSchema=z.object({requestId:z.string().uuid(),storeId:z.string().min(1),supplierId:z.string().min(1),destinationAddress:z.string().trim().min(3).max(300),reason:z.string().trim().min(3).max(300),dispatchedAt:z.coerce.date().nullable().optional(),lines:z.array(z.object({productId:z.string().min(1),description:z.string().trim().min(1).max(250),quantity:z.coerce.number().positive().max(1000000),unit:z.enum(['PIECE','PACKAGE','KG','LITER']).default('PIECE')})).min(1).max(200)}).strict();
const noteColumns='"id","documentNumber","supplierId","recipientName","recipientTaxId","destinationAddress","purpose","status","fiscalStatus","dispatchedAt","createdAt"';
export async function readPosSupplierReturn(tx,scope,noteId,{lock=false}={}){
 const sql=`SELECT ${noteColumns} FROM "DispatchNote" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3 AND "direction"='OUTBOUND' AND "supplierId" IS NOT NULL${lock?' FOR UPDATE':''}`;
 const note=(await tx.$queryRawUnsafe(sql,noteId,scope.companyId,scope.storeId))[0];
 if(!note)throw denied('Δεν βρέθηκε το δελτίο στο κατάστημά σου.',404,'POS_SUPPLIER_RETURN_NOT_FOUND');
 const lines=await tx.$queryRaw`SELECT "id","productId","description","quantity","unit" FROM "DispatchNoteLine" WHERE "dispatchNoteId"=${note.id} ORDER BY "id"`;
 return {storeId:scope.storeId,note,lines};
}
const canonicalPayload=(note,lines)=>JSON.stringify({supplierId:note.supplierId,destinationAddress:note.destinationAddress,purpose:note.purpose,dispatchedAt:note.dispatchedAt?new Date(note.dispatchedAt).toISOString():null,lines:lines.map(l=>({productId:l.productId,description:l.description,quantity:Number(l.quantity),unit:l.unit}))});
export async function createPosSupplierReturn(tx,scope,input){
 const body=supplierReturnDraftSchema.parse(input);if(body.storeId!==scope.storeId)throw denied();
 const hash=crypto.createHash('sha256').update(`${scope.companyId}|${scope.storeId}|${body.requestId}`).digest('hex'),noteId='pos-supplier-return-'+hash,documentNumber='ΔΑ-ΕΠ-'+hash.slice(0,20).toUpperCase(),purpose='Επιστροφή σε προμηθευτή · '+body.reason;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${noteId}))`;
 const existing=await tx.$queryRaw`SELECT "id" FROM "DispatchNote" WHERE "id"=${noteId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 if(existing.length){const found=await readPosSupplierReturn(tx,scope,noteId,{lock:true});if(canonicalPayload(found.note,found.lines)!==canonicalPayload({...body,purpose},body.lines))throw denied('Η ίδια αίτηση έχει διαφορετικά στοιχεία. Έλεγξε το ήδη αποθηκευμένο δελτίο.',409,'POS_SUPPLIER_RETURN_RETRY_MISMATCH');return {storeId:scope.storeId,id:noteId,documentNumber:found.note.documentNumber,status:found.note.status,idempotent:true,stockChanged:false,message:'Το ίδιο δελτίο έχει ήδη αποθηκευτεί. Δεν έγινε δεύτερη καταχώριση.'};}
 const supplier=(await tx.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${scope.companyId} AND "active"=true FOR SHARE`)[0];if(!supplier)throw denied('Δεν βρέθηκε ενεργός προμηθευτής.',404);
 const ids=[...new Set(body.lines.map(l=>l.productId))].sort(),products=await tx.$queryRaw`SELECT p."id",sp."currentStock" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${scope.storeId} AND sp."active"=true WHERE p."companyId"=${scope.companyId} AND p."active"=true AND p."id"=ANY(${ids}::text[]) ORDER BY p."id" FOR SHARE OF p,sp`;
 if(products.length!==ids.length)throw denied('Ένα είδος δεν ανήκει στο επιλεγμένο κατάστημα.',404);
 const quantities=new Map();for(const line of body.lines)quantities.set(line.productId,(quantities.get(line.productId)||0)+line.quantity);
 if(products.some(p=>!Number.isFinite(Number(p.currentStock))||Number(p.currentStock)<quantities.get(p.id)))throw denied('Οι ποσότητες ξεπερνούν το διαθέσιμο απόθεμα.',400);
 await tx.$executeRaw`INSERT INTO "DispatchNote" ("id","companyId","storeId","supplierId","documentNumber","direction","recipientName","recipientTaxId","destinationAddress","purpose","dispatchedAt","createdByUserId") VALUES (${noteId},${scope.companyId},${scope.storeId},${supplier.id},${documentNumber},'OUTBOUND',${supplier.name},${supplier.taxId||null},${body.destinationAddress},${purpose},${body.dispatchedAt?.toISOString()||null}::timestamp,${scope.actorId})`;
 for(const [i,line] of body.lines.entries())await tx.$executeRaw`INSERT INTO "DispatchNoteLine" ("id","dispatchNoteId","productId","description","quantity","unit") VALUES (${noteId+':'+String(i).padStart(6,'0')},${noteId},${line.productId},${line.description},${line.quantity},${line.unit})`;
 return {storeId:scope.storeId,id:noteId,documentNumber,status:'DRAFT',idempotent:false,stockChanged:false,message:'Το δελτίο αποθηκεύτηκε ως πρόχειρο. Δεν αφαιρέθηκε απόθεμα πριν από πραγματική επιβεβαίωση παρόχου.'};
}
export async function finalizePosSupplierReturn(tx,scope,noteId){
 const {note,lines}=await readPosSupplierReturn(tx,scope,noteId,{lock:true});
 if(note.status==='FINALIZED_LOCAL')return {storeId:scope.storeId,id:note.id,documentNumber:note.documentNumber,status:note.status,idempotent:true,stockChanged:false,externalTransmission:false,message:'Το δελτίο βρίσκεται ήδη στην αναμονή παρόχου. Δεν αφαιρέθηκε απόθεμα.'};
 if(note.status!=='DRAFT'||!lines.length)throw denied('Το δελτίο δεν είναι διαθέσιμο για τοπική οριστικοποίηση.',409);
 const store=(await tx.$queryRaw`SELECT "name" FROM "Store" WHERE "id"=${scope.storeId} AND "companyId"=${scope.companyId}`)[0];
 const payload={documentType:'DISPATCH_NOTE',documentNumber:note.documentNumber,store:{id:scope.storeId,name:store.name},recipient:{name:note.recipientName,taxId:note.recipientTaxId,address:note.destinationAddress},direction:'OUTBOUND',purpose:note.purpose,dispatchedAt:note.dispatchedAt,lines:lines.map(({productId,description,quantity,unit})=>({productId,description,quantity,unit}))},serialized=JSON.stringify(payload),hash=crypto.createHash('sha256').update(serialized).digest('hex');
 await tx.$executeRaw`UPDATE "DispatchNote" SET "status"='FINALIZED_LOCAL',"fiscalStatus"='NOT_SUBMITTED',"finalizedAt"=CURRENT_TIMESTAMP,"finalizedByUserId"=${scope.actorId},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${note.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='DRAFT'`;
 await tx.$executeRaw`INSERT INTO "ProviderOutbox" ("id","companyId","aggregateType","aggregateId","action","idempotencyKey","status","payloadHash","payloadJson") VALUES (${crypto.randomUUID()},${scope.companyId},'DISPATCH_NOTE',${note.id},'ISSUE',${`dispatch-note:${note.id}:issue-v1`},'BLOCKED_PROVIDER_NOT_CONNECTED',${hash},${serialized}::jsonb) ON CONFLICT ("idempotencyKey") DO NOTHING`;
 return {storeId:scope.storeId,id:note.id,documentNumber:note.documentNumber,status:'FINALIZED_LOCAL',idempotent:false,stockChanged:false,externalTransmission:false,message:'Το δελτίο οριστικοποιήθηκε τοπικά. Η πραγματική έκδοση και αφαίρεση αποθέματος αναμένουν σύνδεση παρόχου.'};
}
