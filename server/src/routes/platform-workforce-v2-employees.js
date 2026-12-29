import {requireStaffAction,requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import crypto from "crypto";
import bcrypt from "bcryptjs";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {
  audit,cleanText,contextFor,employeeInclude,employeeResponse,isSuperAdmin,loadEmployee,serializeEmployee,serializeEmployeeRead,employeeReadSelection,storesForContext
} from "./workforce-v2-access.js";
import {confirmed,employeeSchema,ensureEmployeeNameAvailable,validateEmployeeReferences} from "./workforce-v2-validation.js";
import {createLegacyWorkCardCode,createWorkCardCode,workCardHash,workCardLast4} from "../workforce-card-code.js";

import {createChatStaffInvitation} from "../chat-staff-invitation.mjs";
import {chatEnabled} from "../chat-mobile.mjs";
import {companyModuleState,effectiveModuleEnabled} from "../middleware/module-access.js";
import {assertRemunerationCanBeDeferred} from "../workforce-pending-pay.js";
import {existingAdditionalPosLink,revokeUnassignedPosSessions,syncTillLoginWithStatus} from "../services/workforce-pos-account.js";
import {syncLegacyEmployeeName} from "../services/workforce-legacy-name-sync.js";
import {recordPayChange,workDatesFollowStatus} from "../workforce-pay-timeline.js";
import {payrollWorkDate} from "../workforce-v2-payroll.js";

const router=Router({mergeParams:true});
router.get("/:employeeId/chat-invitation",createChatStaffInvitation({db:prisma,contextFor,loadEmployee,chatEnabled,companyModuleState,effectiveModuleEnabled}));

async function ensureLegacyEmployee(tx,employee,storeId){
  if(employee.legacyEmployeeId){
    const legacy=await tx.employee.findFirst({where:{id:employee.legacyEmployeeId,storeId},select:{id:true}});
    if(legacy)return legacy.id;
    throw Object.assign(new Error("Η κάρτα εκδίδεται μόνο από το κατάστημα βάσης του εργαζομένου."),{status:409});
  }
  const row=await tx.employee.create({data:{fullName:employee.fullName,phone:employee.phone||null,email:employee.email||null,position:"Εργαζόμενος",storeId,active:true},select:{id:true}});
  await tx.workforceEmployee.update({where:{id:employee.id},data:{legacyEmployeeId:row.id}});
  return row.id;
}

// Viewing the list may only create a missing login. It never rewrites a PIN or reopens a closed login.
async function syncPosCredential(tx,employee,storeId,pinHash,actorId,createOnly=false){
  if(createOnly&&!employee?.active)return;
  if(!pinHash||!employee?.id||!storeId)return;
  const table=await tx.$queryRaw`SELECT to_regclass('public."StoreOperatorCredential"')::text AS "tableName"`;
  if(!table[0]?.tableName)return;
  let legacyId=employee.legacyEmployeeId;
  if(!legacyId){
    const legacy=await tx.employee.findFirst({where:{storeId,fullName:employee.fullName},select:{id:true}});
    if(legacy){
      await tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id"=${legacy.id} AND "storeId"=${storeId} FOR UPDATE`;
      if(await existingAdditionalPosLink(tx,{id:storeId,companyId:employee.companyId},legacy.id)){
        throw Object.assign(new Error("Ο χειριστής POS ανήκει ήδη σε άλλη καρτέλα εργαζομένου."),{status:409});
      }
    }
    const row=legacy||await tx.employee.create({data:{fullName:employee.fullName,phone:employee.phone||null,email:employee.email||null,position:"Χειριστής",storeId,active:true}});
    legacyId=row.id;
    await tx.workforceEmployee.update({where:{id:employee.id},data:{legacyEmployeeId:legacyId}});
  }
  const existing=await tx.$queryRaw`SELECT "id" FROM "StoreOperatorCredential" WHERE "companyId"=${employee.companyId} AND "storeId"=${storeId} AND "employeeId"=${legacyId} LIMIT 1`;
  if(existing[0]&&createOnly)return;
  if(existing[0])await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "displayName"=${employee.fullName},"pinHash"=${pinHash},"active"=${employee.active!==false},"updatedAt"=NOW() WHERE "id"=${existing[0].id}`;
  else await tx.$executeRaw`INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","role","pinHash","active","createdBy","createdAt","updatedAt") VALUES (${crypto.randomUUID()},${employee.companyId},${storeId},${legacyId},${employee.fullName},'EMPLOYEE',${pinHash},${employee.active!==false},${actorId||null},NOW(),NOW())`;
}

router.get("/",async(req,res,next)=>{
  try{
    const context=await contextFor(req);
    const query=z.object({q:z.string().trim().max(120).optional(),includeInactive:z.enum(["true","false"]).optional().default("false"),scope:z.enum(["STORE","COMPANY"]).optional().default("STORE")}).parse(req.query||{});
    const delegated=req.user?.staffAccess===true;
    if(delegated&&query.scope!=='STORE')throw staffError();
    const stores=delegated?[context.store]:await storesForContext(req,context.company.id),storeMap=new Map(stores.map(store=>[store.id,store])),visibleStoreIds=stores.map(item=>item.id);
    const items=await prisma.workforceEmployee.findMany({
      where:{
        companyId:context.company.id,...(query.includeInactive==="true"?{}:{active:true}),
        ...(query.q?{fullName:{contains:query.q,mode:"insensitive"}}:{}),
        ...(query.scope==="STORE"
          ?{OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]}
          :isSuperAdmin(req.user)?{}:{OR:[{baseStoreId:{in:visibleStoreIds}},{storeAccess:{some:{storeId:{in:visibleStoreIds},active:true}}}]})
      },
      ...(delegated?{select:employeeReadSelection(context.store.id,context.company.id)}:{include:employeeInclude}),orderBy:[{active:"desc"},{fullName:"asc"}],take:500
    });
    if(delegated)await requireStaffGrant(prisma,req.user,context.store.id,'employees.read');
    else await prisma.$transaction(async tx=>{for(const item of items)if(item.pinHash)await syncPosCredential(tx,item,item.baseStoreId,item.pinHash,req.user?.id,true)});
    const printable=delegated&&req.staffGrant?.capabilities?.includes('employees.cards.print')
      ?await prisma.$queryRaw`SELECT w."id" FROM "WorkforceEmployee" w
        JOIN "StoreOperatorCredential" c ON c."employeeId"=w."legacyEmployeeId" AND c."storeId"=w."baseStoreId" AND c."companyId"=w."companyId"
        JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
        WHERE w."companyId"=${context.company.id} AND w."baseStoreId"=${context.store.id}
          AND w.active AND c.active AND e.active AND c."cardCodeHash" IS NOT NULL`: [];
    const printableIds=new Set(printable.map(row=>row.id));
    res.json({...(delegated?{companyId:context.company.id,storeId:context.store.id}:{}),items:items.map(item=>delegated
      ?{...serializeEmployeeRead(item,context.store),cardPrintable:printableIds.has(item.id)}:serializeEmployee(item,storeMap)),count:items.length});
  }catch(error){next(error)}
});

router.get("/:employeeId",async(req,res,next)=>{
  try{
    const context=await contextFor(req),employee=await loadEmployee(req,context,req.params.employeeId);
    if(req.user?.staffAccess===true){
      await requireStaffGrant(prisma,req.user,context.store.id,'employees.read');
      return res.json({companyId:context.company.id,storeId:context.store.id,item:serializeEmployeeRead(employee,context.store)});
    }
    const stores=await prisma.store.findMany({where:{companyId:context.company.id},select:{id:true,name:true}});
    res.json({item:serializeEmployee(employee,new Map(stores.map(store=>[store.id,store])))});
  }catch(error){next(error)}
});

router.get("/:employeeId/work-card",async(req,res,next)=>{
  try{
    if(req.user?.staffAccess!==true)throw staffError();
    const context=await contextFor(req);
    const payload=await prisma.$transaction(async tx=>{
      await requireStaffAction(tx,req,context.store.id,'employees.cards.print');
      const [row]=await tx.$queryRaw`SELECT w."id",w."fullName",c."employeeId",c."cardCodeHash"
        FROM "WorkforceEmployee" w
        JOIN "StoreOperatorCredential" c ON c."employeeId"=w."legacyEmployeeId" AND c."storeId"=w."baseStoreId" AND c."companyId"=w."companyId"
        JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
        WHERE w."id"=${req.params.employeeId} AND w."companyId"=${context.company.id}
          AND w."baseStoreId"=${context.store.id} AND w.active AND c.active AND e.active AND c."cardCodeHash" IS NOT NULL`;
      if(!row)throw staffError(404,'STAFF_PRINTABLE_CARD_NOT_FOUND','Δεν βρέθηκε ενεργή εκδομένη κάρτα για το κατάστημα.');
      const input={companyId:context.company.id,storeId:context.store.id,employeeId:row.employeeId,secret:process.env.WORKFORCE_CARD_SECRET||process.env.JWT_SECRET};
      const current=createWorkCardCode(input),legacy=createLegacyWorkCardCode(input);
      const cardCode=[current,legacy].find(code=>workCardHash(code)===row.cardCodeHash);
      if(!cardCode)throw staffError(409,'STAFF_PRINTABLE_CARD_UNAVAILABLE','Η εκδομένη κάρτα δεν μπορεί να ανακτηθεί για εκτύπωση.');
      await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_WORK_CARD_REPRINTED",entityType:"WORKFORCE_EMPLOYEE",entityId:row.id});
      return {employee:{id:row.id,fullName:row.fullName},store:{id:context.store.id,name:context.store.name},cardCode};
    });
    res.set('Cache-Control','no-store').json(payload);
  }catch(error){next(error)}
});

router.post("/:employeeId/work-card",async(req,res,next)=>{
  try{
    const context=await contextFor(req),employee=await loadEmployee(req,context,req.params.employeeId);
    if(!employee.active)throw Object.assign(new Error("Η κάρτα εκδίδεται μόνο για ενεργό εργαζόμενο."),{status:409});
    if(employee.baseStoreId!==context.store.id)throw Object.assign(new Error("Άνοιξε το κατάστημα βάσης του εργαζομένου για να εκτυπώσεις την κάρτα."),{status:409});
    const secret=process.env.WORKFORCE_CARD_SECRET||process.env.JWT_SECRET;
    const result=await prisma.$transaction(async tx=>{
      const table=await tx.$queryRaw`SELECT to_regclass('public."StoreOperatorCredential"')::text AS "tableName"`;
      if(!table[0]?.tableName)throw Object.assign(new Error("Η υπηρεσία καρτών δεν είναι ακόμη διαθέσιμη."),{status:503});
      const legacyEmployeeId=await ensureLegacyEmployee(tx,employee,context.store.id);
      const cardCode=createWorkCardCode({companyId:context.company.id,storeId:context.store.id,employeeId:legacyEmployeeId,secret});
      const cardCodeHash=workCardHash(cardCode),cardCodeLast4=workCardLast4(cardCode);
      const existing=(await tx.$queryRaw`SELECT "id","cardCodeHash","active" FROM "StoreOperatorCredential" WHERE "companyId"=${context.company.id} AND "storeId"=${context.store.id} AND "employeeId"=${legacyEmployeeId} LIMIT 1`)[0];
      if(existing&&!existing.active)throw Object.assign(new Error("Η είσοδος του εργαζομένου στο ταμείο είναι κλειστή. Άνοιξέ τη πρώτα από τους Χειριστές POS."),{status:409});
      if(existing?.cardCodeHash&&existing.cardCodeHash!==cardCodeHash){
        const legacyCode=createLegacyWorkCardCode({companyId:context.company.id,storeId:context.store.id,employeeId:legacyEmployeeId,secret});
        if(existing.cardCodeHash!==workCardHash(legacyCode))throw Object.assign(new Error("Ο εργαζόμενος έχει ήδη διαφορετική κάρτα. Δεν έγινε αντικατάσταση."),{status:409});
      }
      if(existing)await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "displayName"=${employee.fullName},"cardCodeHash"=${cardCodeHash},"cardCodeLast4"=${cardCodeLast4},"updatedAt"=NOW() WHERE "id"=${existing.id}`;
      else await tx.$executeRaw`INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","role","cardCodeHash","cardCodeLast4","active","createdBy","createdAt","updatedAt") VALUES (${crypto.randomUUID()},${context.company.id},${context.store.id},${legacyEmployeeId},${employee.fullName},'EMPLOYEE',${cardCodeHash},${cardCodeLast4},TRUE,${req.user?.id||null},NOW(),NOW())`;
      await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_WORK_CARD_PREPARED",entityType:"WORKFORCE_EMPLOYEE",entityId:employee.id,after:{employeeId:employee.id,legacyEmployeeId,cardLast4:cardCodeLast4,reprint:Boolean(existing)},reason:"Προετοιμασία εκτυπώσιμης κάρτας εργασίας"});
      return {cardCode,cardCodeLast4,legacyEmployeeId,reprint:Boolean(existing)};
    });
    res.json({employee:{id:employee.id,fullName:employee.fullName},store:{id:context.store.id,name:context.store.name},mobileUrl:`/store/${context.store.id}?employee-card=1&employee=${result.legacyEmployeeId}`,...result});
  }catch(error){next(error)}
});

router.post("/",async(req,res,next)=>{
  try{
    const context=await contextFor(req);
    if(req.user?.staffAccess===true){
      const body=z.object({fullName:z.string().trim().min(2).max(160),confirmed,reason:z.string().trim().min(3).max(500)}).strict().parse(req.body||{});
      const item=await prisma.$transaction(async tx=>{
        const {id:storeId}=context.store,companyId=context.company.id;
        await requireStaffAction(tx,req,storeId,'employees.create');
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([companyId,storeId,body.fullName.toLowerCase()])},0))`;
        const duplicate=await tx.workforceEmployee.findFirst({where:{companyId,baseStoreId:storeId,fullName:{equals:body.fullName,mode:"insensitive"}},select:{id:true}});
        if(duplicate)throw staffError(409,'WORKFORCE_EMPLOYEE_DUPLICATE','Υπάρχει ήδη εργαζόμενος με αυτό το όνομα στο κατάστημα.');
        const role=await tx.workforceRole.findFirst({where:{companyId,active:true,name:{equals:"Εργαζόμενος",mode:"insensitive"}},select:{id:true}});
        if(!role)throw staffError(409,'WORKFORCE_EMPLOYEE_ROLE_MISSING','Δεν βρέθηκε ενεργός ρόλος Εργαζόμενος.');
        const legacyMatch=await tx.employee.findFirst({where:{storeId,fullName:{equals:body.fullName,mode:"insensitive"}},select:{id:true}});
        if(legacyMatch)throw staffError(409,'WORKFORCE_EMPLOYEE_DUPLICATE','Υπάρχει ήδη χειριστής με αυτό το όνομα. Απαιτείται σύνδεση του υπάρχοντος προφίλ.');
        const legacy=await tx.employee.create({data:{storeId,fullName:body.fullName,position:"Εργαζόμενος",active:true},select:{id:true}});
        await tx.$executeRaw`
          INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","role","active","createdBy")
          VALUES (${crypto.randomUUID()},${companyId},${storeId},${legacy.id},${body.fullName},'EMPLOYEE',TRUE,${req.user.id})`;
        await tx.$executeRaw`
          INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","posAccess","createdBy")
          VALUES (${crypto.randomUUID()},${companyId},${storeId},${legacy.id},FALSE,${req.user.id})`;
        const created=await tx.workforceEmployee.create({data:{companyId,baseStoreId:storeId,legacyEmployeeId:legacy.id,fullName:body.fullName,paymentType:"UNSET",
          createdByUserId:req.user.id,roleAssignments:{create:{id:crypto.randomUUID(),roleId:role.id,primary:true}},
          storeAccess:{create:{id:crypto.randomUUID(),storeId,isBaseStore:true,canSchedule:true,active:true}}
        },select:employeeReadSelection(storeId,companyId)});
        await audit(tx,req,{companyId,storeId,action:"WORKFORCE_EMPLOYEE_CREATED",entityType:"WORKFORCE_EMPLOYEE",entityId:created.id,after:{fullName:created.fullName},reason:body.reason});
        return serializeEmployeeRead(created,context.store);
      });
      return res.status(201).json({companyId:context.company.id,storeId:context.store.id,item});
    }
    const body=employeeSchema.parse(req.body||{}),refs=await validateEmployeeReferences(req,context,body);
    await ensureEmployeeNameAvailable(context.company.id,body.baseStoreId,body.fullName);
    const created=await prisma.$transaction(async tx=>{
      const employee=await tx.workforceEmployee.create({data:{
        companyId:context.company.id,baseStoreId:body.baseStoreId,fullName:body.fullName,phone:cleanText(body.phone),
        email:cleanText(body.email)?.toLowerCase()||null,pinHash:body.pin?await bcrypt.hash(body.pin,12):null,paymentType:body.paymentType,
        dailyRate:body.paymentType==="DAILY"?body.dailyRate:null,fixedMonthlyAmount:body.paymentType==="FIXED_MONTHLY"?body.fixedMonthlyAmount:null,maxDaysPerWeek:body.maxDaysPerWeek,
        maxHoursPerWeek:body.maxHoursPerWeek,minimumDaysOff:body.minimumDaysOff,canChangeStore:body.canChangeStore,
        worksMorning:body.worksMorning,worksAfternoon:body.worksAfternoon,worksNight:body.worksNight,
        worksWeekend:body.worksWeekend,notes:cleanText(body.notes),active:true,createdByUserId:req.user?.id||null
      }});
      await tx.workforceEmployeeRole.createMany({data:body.roleIds.map(roleId=>({id:crypto.randomUUID(),employeeId:employee.id,roleId,primary:roleId===body.primaryRoleId}))});
      await tx.workforceEmployeeStoreAccess.createMany({data:refs.storeAccess.map(access=>({id:crypto.randomUUID(),employeeId:employee.id,storeId:access.storeId,isBaseStore:access.storeId===body.baseStoreId,canSchedule:access.canSchedule,active:true}))});
      if(body.paymentType==="HOURLY")await tx.workforceHourlyRate.create({data:{id:crypto.randomUUID(),employeeId:employee.id,hourlyRate:body.hourlyRate,validFrom:body.effectiveFrom,createdByUserId:req.user?.id||null,note:"Αρχικό ωρομίσθιο"}});
      const result=await tx.workforceEmployee.findUnique({where:{id:employee.id},include:employeeInclude});
      if(body.pin)await syncPosCredential(tx,result,body.baseStoreId,result.pinHash,req.user?.id);
      await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_EMPLOYEE_CREATED",entityType:"WORKFORCE_EMPLOYEE",entityId:employee.id,after:result,reason:body.reason});
      return result;
    });
    res.status(201).json({item:serializeEmployee(created,new Map(refs.stores.map(store=>[store.id,store])))});
  }catch(error){next(error)}
});

router.put("/:employeeId",async(req,res,next)=>{
  try{
    const context=await contextFor(req),body=employeeSchema.parse(req.body||{}),existing=await loadEmployee(req,context,req.params.employeeId);
    const refs=await validateEmployeeReferences(req,context,body);
    await ensureEmployeeNameAvailable(context.company.id,body.baseStoreId,body.fullName,existing.id);
    const updated=await prisma.$transaction(async tx=>{
      const currentRate=await tx.workforceHourlyRate.findFirst({where:{employeeId:existing.id,validTo:null},orderBy:{validFrom:"desc"}});
      if(body.paymentType==="UNSET")assertRemunerationCanBeDeferred(existing);
      if(currentRate&&body.effectiveFrom<=currentRate.validFrom&&(body.paymentType!=="HOURLY"||Number(currentRate.hourlyRate)!==Number(body.hourlyRate))){
        throw Object.assign(new Error("Η νέα ημερομηνία ισχύος πρέπει να είναι μετά από το ενεργό ωρομίσθιο."),{status:400});
      }
      const newAmount=({HOURLY:body.hourlyRate,DAILY:body.dailyRate,FIXED_MONTHLY:body.fixedMonthlyAmount})[body.paymentType],oldAmount=({HOURLY:currentRate?.hourlyRate,DAILY:existing.dailyRate,FIXED_MONTHLY:existing.fixedMonthlyAmount})[existing.paymentType];
      if(newAmount!=null&&(existing.paymentType!==body.paymentType||Number(oldAmount)!==Number(newAmount)))await recordPayChange(tx,{companyId:context.company.id,employee:existing,paymentType:body.paymentType,amount:Number(newAmount),effectiveDay:payrollWorkDate(body.effectiveFrom),actorId:req.user?.id});
      await tx.workforceEmployee.update({where:{id:existing.id,...(body.paymentType==="UNSET"?{paymentType:"UNSET"}:{})},data:{
        baseStoreId:body.baseStoreId,fullName:body.fullName,phone:cleanText(body.phone),email:cleanText(body.email)?.toLowerCase()||null,
        ...(body.pin?{pinHash:await bcrypt.hash(body.pin,12)}:{}),
        paymentType:body.paymentType,dailyRate:body.paymentType==="DAILY"?body.dailyRate:null,fixedMonthlyAmount:body.paymentType==="FIXED_MONTHLY"?body.fixedMonthlyAmount:null,
        maxDaysPerWeek:body.maxDaysPerWeek,maxHoursPerWeek:body.maxHoursPerWeek,minimumDaysOff:body.minimumDaysOff,
        canChangeStore:body.canChangeStore,worksMorning:body.worksMorning,worksAfternoon:body.worksAfternoon,
        worksNight:body.worksNight,worksWeekend:body.worksWeekend,notes:cleanText(body.notes)
      }});
      await tx.workforceEmployeeRole.deleteMany({where:{employeeId:existing.id}});
      await tx.workforceEmployeeStoreAccess.deleteMany({where:{employeeId:existing.id}});
      await tx.workforceEmployeeRole.createMany({data:body.roleIds.map(roleId=>({id:crypto.randomUUID(),employeeId:existing.id,roleId,primary:roleId===body.primaryRoleId}))});
      await tx.workforceEmployeeStoreAccess.createMany({data:refs.storeAccess.map(access=>({id:crypto.randomUUID(),employeeId:existing.id,storeId:access.storeId,isBaseStore:access.storeId===body.baseStoreId,canSchedule:access.canSchedule,active:true}))});
      await revokeUnassignedPosSessions(tx,context.company.id,existing.id);
      if(body.paymentType==="HOURLY"){
        if(!currentRate||Number(currentRate.hourlyRate)!==Number(body.hourlyRate)){
          if(currentRate)await tx.workforceHourlyRate.update({where:{id:currentRate.id},data:{validTo:new Date(body.effectiveFrom.getTime()-1)}});
          await tx.workforceHourlyRate.create({data:{id:crypto.randomUUID(),employeeId:existing.id,hourlyRate:body.hourlyRate,validFrom:body.effectiveFrom,createdByUserId:req.user?.id||null,note:"Αλλαγή ωρομισθίου"}});
        }
      }else if(currentRate)await tx.workforceHourlyRate.update({where:{id:currentRate.id},data:{validTo:new Date(body.effectiveFrom.getTime()-1)}});
      const result=await tx.workforceEmployee.findUnique({where:{id:existing.id},include:employeeInclude});
      await syncLegacyEmployeeName(tx,result);
      if(body.pin)await syncPosCredential(tx,result,body.baseStoreId,result.pinHash,req.user?.id);
      await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_EMPLOYEE_UPDATED",entityType:"WORKFORCE_EMPLOYEE",entityId:existing.id,before:existing,after:result,reason:body.reason});
      return result;
    });
    res.json({item:serializeEmployee(updated,new Map(refs.stores.map(store=>[store.id,store])))});
  }catch(error){next(error)}
});

// Reuse the ordinary employee projection while keeping credential, roles and
// payroll changes on their existing Owner paths.
router.patch("/:employeeId/details",async(req,res,next)=>{
  try{
    if(req.user?.staffAccess!==true)throw staffError();
    const context=await contextFor(req),{company,store}=context;
    const body=z.object({
      expectedUpdatedAt:z.string().datetime(),
      phone:z.string().trim().max(60).nullable(),
      email:z.union([z.string().trim().email().max(180),z.literal(""),z.null()]),
      worksMorning:z.boolean(),worksAfternoon:z.boolean(),worksNight:z.boolean(),worksWeekend:z.boolean(),
      confirmed,reason:z.string().trim().min(3).max(500)
    }).strict().parse(req.body||{});
    const where={id:req.params.employeeId,companyId:company.id,baseStoreId:store.id,active:true,
      storeAccess:{none:{active:true,storeId:{not:store.id}}}};
    const select=employeeReadSelection(store.id,company.id);
    const details=employee=>({phone:employee.phone,email:employee.email,worksMorning:employee.worksMorning,
      worksAfternoon:employee.worksAfternoon,worksNight:employee.worksNight,worksWeekend:employee.worksWeekend});
    const item=await prisma.$transaction(async tx=>{
      await requireStaffAction(tx,req,store.id,"employees.edit");
      const existing=await tx.workforceEmployee.findFirst({where,select});
      if(!existing)throw staffError(404,"STAFF_OBJECT_NOT_FOUND","Δεν βρέθηκε ενεργός εργαζόμενος αποκλειστικά στο κατάστημα.");
      const updated=await tx.workforceEmployee.updateMany({
        where:{...where,updatedAt:new Date(body.expectedUpdatedAt)},
        data:{...details(body),phone:cleanText(body.phone),email:cleanText(body.email)?.toLowerCase()||null}
      });
      if(updated.count!==1)throw staffError(409,"STAFF_EMPLOYEE_CHANGED","Η καρτέλα άλλαξε. Ανανέωσε πριν συνεχίσεις.");
      const employee=await tx.workforceEmployee.findFirst({where,select});
      if(!employee)throw staffError(409,"STAFF_EMPLOYEE_CHANGED","Η καρτέλα άλλαξε. Ανανέωσε πριν συνεχίσεις.");
      await audit(tx,req,{companyId:company.id,storeId:store.id,action:"WORKFORCE_EMPLOYEE_UPDATED",
        entityType:"WORKFORCE_EMPLOYEE",entityId:employee.id,before:details(existing),after:details(employee),reason:body.reason});
      return serializeEmployeeRead(employee,store);
    });
    res.json({companyId:company.id,storeId:store.id,item});
  }catch(error){next(error)}
});

router.patch("/:employeeId/status",async(req,res,next)=>{
  try{
    const context=await contextFor(req),body=z.object({active:z.boolean(),confirmed,reason:z.string().trim().min(3).max(500)}).parse(req.body||{}),existing=await loadEmployee(req,context,req.params.employeeId);
    if(existing.active===body.active)return res.json({item:await employeeResponse(context.company.id,existing.id),changed:false});
    const tillLogins=await prisma.$transaction(async tx=>{
      const updated=await tx.workforceEmployee.update({where:{id:existing.id},data:{active:body.active}});
      const changedLogins=await syncTillLoginWithStatus(tx,{employee:updated,active:body.active,actorId:req.user?.id,reason:body.reason});
      if(!body.active)await revokeUnassignedPosSessions(tx,context.company.id,existing.id);
      await workDatesFollowStatus(tx,{companyId:context.company.id,employeeId:existing.id,active:body.active,actorId:req.user?.id});
      await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:body.active?"WORKFORCE_EMPLOYEE_ACTIVATED":"WORKFORCE_EMPLOYEE_DEACTIVATED",entityType:"WORKFORCE_EMPLOYEE",entityId:existing.id,before:existing,after:updated,reason:body.reason});
      return changedLogins;
    });
    res.json({item:await employeeResponse(context.company.id,existing.id),changed:true,tillLogins});
  }catch(error){next(error)}
});

export default router;
