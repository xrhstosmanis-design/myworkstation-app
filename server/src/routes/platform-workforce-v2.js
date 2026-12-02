import {storePerformanceReadDb} from '../services/backoffice-staff-performance-scope.js';
import {Router} from "express";
import {prisma} from "../prisma.js";
import {cashierShiftAwaitingCount,monthlyCashierPerformance} from "../workforce-cashier-monthly.js";
import {PERSONNEL_PRO,isSuperAdmin} from "../store-paid-modules.js";
import {
  WORKFORCE_RULE_DEFINITIONS,
  WORKFORCE_RULE_SEVERITIES,
  WORKFORCE_SHIFT_CATEGORIES,
  serializeWorkforceShiftTemplate
} from "../workforce-v2-rules.js";
import employeeRoutes from "./platform-workforce-v2-employees.js";
import migrationRoutes from "./platform-workforce-v2-migration.js";
import roleRoutes from "./platform-workforce-v2-roles.js";
import ruleRoutes from "./platform-workforce-v2-rules.js";
import shiftTemplateRoutes from "./platform-workforce-v2-shift-templates.js";
import scheduleRoutes from "./platform-workforce-v2-schedules.js";
import leaveRoutes from "./platform-workforce-v2-leaves.js";
import attendanceRoutes from "./platform-workforce-v2-attendance.js";
import payrollRoutes from "./platform-workforce-v2-payroll.js";
import {
  contextFor,employeeInclude,managementGuard,rolesForCompany,serializeEmployee,serializeRole,storePaidModuleStates,storesForContext
} from "./workforce-v2-access.js";

import {mayInviteToChat} from "../chat-staff-invitation.mjs";

const router=Router({mergeParams:true});
router.use(managementGuard);

const auditObject=value=>value&&typeof value==="object"&&!Array.isArray(value)?value:{};
const auditDate=value=>value?String(value).slice(0,10):null;

router.get("/audit",async(req,res,next)=>{
  try{
    const context=await contextFor(req);
    const rows=await prisma.workforceAuditLog.findMany({where:{companyId:context.company.id,storeId:context.store.id},orderBy:{createdAt:"desc"},take:100});
    const contexts=rows.map(row=>({row,before:auditObject(row.beforeJson),after:auditObject(row.afterJson)}));
    const actorIds=[...new Set(rows.map(row=>row.actorUserId).filter(Boolean))];
    const employeeIds=[...new Set(contexts.map(item=>item.after.employeeId||item.before.employeeId).filter(Boolean))];
    const templateIds=[...new Set(contexts.map(item=>item.after.shiftTemplateId||item.before.shiftTemplateId).filter(Boolean))];
    const [actors,employees,templates]=await Promise.all([
      actorIds.length?prisma.user.findMany({where:{id:{in:actorIds}},select:{id:true,fullName:true}}):[],
      employeeIds.length?prisma.workforceEmployee.findMany({where:{id:{in:employeeIds}},select:{id:true,fullName:true}}):[],
      templateIds.length?prisma.workforceShiftTemplate.findMany({where:{id:{in:templateIds}},select:{id:true,name:true,startTime:true,endTime:true}}):[]
    ]);
    const actorMap=new Map(actors.map(item=>[item.id,item.fullName]));
    const employeeMap=new Map(employees.map(item=>[item.id,item.fullName]));
    const templateMap=new Map(templates.map(item=>[item.id,item]));
    res.json({items:contexts.map(({row,before,after})=>{
      const source={...before,...after},employeeId=source.employeeId||null,shiftTemplateId=source.shiftTemplateId||null,template=templateMap.get(shiftTemplateId);
      return {id:row.id,action:row.action,entityType:row.entityType,createdAt:row.createdAt,actorName:actorMap.get(row.actorUserId)||"Χρήστης συστήματος",storeName:context.store.name,employeeName:employeeMap.get(employeeId)||null,date:auditDate(source.date||source.startDate),shift:template?`${template.name} · ${template.startTime}–${template.endTime}`:null,ruleCode:source.ruleCode||null,reason:row.reason||null};
    })});
  }catch(error){next(error)}
});

router.get("/bootstrap",async(req,res,next)=>{
  try{
    const context=await contextFor(req);
    const [stores,roles,moduleStates,shiftTemplates]=await Promise.all([
      storesForContext(req,context.company.id),rolesForCompany(context.company.id),storePaidModuleStates(context.store.id),
      prisma.workforceShiftTemplate.findMany({
        where:{companyId:context.company.id,storeId:context.store.id},include:{requiredRole:true,_count:{select:{assignments:true}}},
        orderBy:[{active:"desc"},{startTime:"asc"},{name:"asc"}],take:200
      })
    ]);
    const storeMap=new Map(stores.map(store=>[store.id,store]));
    const employees=await prisma.workforceEmployee.findMany({
      where:{companyId:context.company.id,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]},
      include:employeeInclude,orderBy:[{active:"desc"},{fullName:"asc"}],take:500
    });
    const rulesManagement=isSuperAdmin(req.user)||Boolean(moduleStates.states?.[PERSONNEL_PRO]?.effectiveActive);
    res.json({
      company:context.company,contextStore:context.store,stores,roles:roles.map(serializeRole),
      employees:employees.map(employee=>serializeEmployee(employee,storeMap)),shiftTemplates:shiftTemplates.map(serializeWorkforceShiftTemplate),
      ruleDefinitions:WORKFORCE_RULE_DEFINITIONS,ruleSeverities:WORKFORCE_RULE_SEVERITIES,shiftCategories:WORKFORCE_SHIFT_CATEGORIES,
      moduleStates:moduleStates.states,
      capabilities:{
        posSupplierComparisonManagement:!req.user?.staffAccess&&["SUPER_ADMIN","OWNER","ADMIN"].includes(req.user?.role),
        backofficeStaffManagement:!req.user?.staffAccess&&(isSuperAdmin(req.user)||req.user?.role==="OWNER"),
        chatInvitations:mayInviteToChat(req.user),employeeCreate:true,employeeUpdate:true,roleManagement:true,multiStoreAccess:true,
        rulesManagement,shiftTemplateManagement:true,migrationPreview:true,migrationApply:isSuperAdmin(req.user)
      },
      migration:{mode:"REVIEW_REQUIRED",applyAvailable:isSuperAdmin(req.user),applyEndpoint:isSuperAdmin(req.user)?"./migration/apply":null}
    });
  }catch(error){next(error)}
});

export async function readWorkforceEvaluations(context,employee,{db=prisma,strictStore=false,prepareSource=null}={}){const prisma=db;
 if(prepareSource)await prepareSource();
 const rows=strictStore?await prisma.$queryRaw`SELECT e."id",e."category",e."rating",e."comment",e."evaluationDate",e."createdAt",u."fullName" AS "createdByName" FROM "WorkforceEmployeeEvaluation" e LEFT JOIN "User" u ON u."id"=e."createdByUserId" AND u."companyId"=e."companyId" WHERE e."companyId"=${context.company.id} AND e."storeId"=${context.store.id} AND e."employeeId"=${employee.id} ORDER BY e."evaluationDate" DESC,e."createdAt" DESC LIMIT 200`:await prisma.$queryRaw`SELECT e.*,u."fullName" AS "createdByName" FROM "WorkforceEmployeeEvaluation" e LEFT JOIN "User" u ON u."id"=e."createdByUserId" WHERE e."companyId"=${context.company.id} AND e."employeeId"=${employee.id} ORDER BY e."evaluationDate" DESC,e."createdAt" DESC LIMIT 200`;return {items:rows};
}
router.get("/employees/:employeeId/evaluations",async(req,res,next)=>{try{
 const context=await contextFor(req),employee=await prisma.workforceEmployee.findFirst({where:{id:req.params.employeeId,companyId:context.company.id}});if(!employee)return res.status(404).json({error:"Δεν βρέθηκε εργαζόμενος."});
 res.json(await readWorkforceEvaluations(context,employee,{prepareSource:()=>prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "WorkforceEmployeeEvaluation" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"employeeId" TEXT NOT NULL,"category" TEXT NOT NULL,"rating" INTEGER,"comment" TEXT NOT NULL,"evaluationDate" DATE NOT NULL,"createdByUserId" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())')}));
}catch(error){next(error)}});

router.post("/employees/:employeeId/evaluations",async(req,res,next)=>{try{
 const context=await contextFor(req),employee=await prisma.workforceEmployee.findFirst({where:{id:req.params.employeeId,companyId:context.company.id}});if(!employee)return res.status(404).json({error:"Δεν βρέθηκε εργαζόμενος."});
 const body=req.body||{},category=String(body.category||"").trim(),comment=String(body.comment||"").trim(),rating=body.rating==null||body.rating===""?null:Number(body.rating),evaluationDate=new Date(String(body.evaluationDate||"")+"T00:00:00Z");if(!category||!comment||Number.isNaN(evaluationDate.getTime())||(rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5)))return res.status(400).json({error:"Συμπλήρωσε κατηγορία, ημερομηνία, σχόλιο και προαιρετική αξιολόγηση 1–5."});
 await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "WorkforceEmployeeEvaluation" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"employeeId" TEXT NOT NULL,"category" TEXT NOT NULL,"rating" INTEGER,"comment" TEXT NOT NULL,"evaluationDate" DATE NOT NULL,"createdByUserId" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())');
 const id=(await import("node:crypto")).randomUUID();await prisma.$executeRaw`INSERT INTO "WorkforceEmployeeEvaluation" ("id","companyId","storeId","employeeId","category","rating","comment","evaluationDate","createdByUserId") VALUES (${id},${context.company.id},${context.store.id},${employee.id},${category},${rating},${comment},${evaluationDate},${req.user?.id||null})`;
 await prisma.workforceAuditLog.create({data:{companyId:context.company.id,storeId:context.store.id,actorUserId:req.user?.id||null,action:"WORKFORCE_EMPLOYEE_EVALUATED",entityType:"WORKFORCE_EMPLOYEE",entityId:employee.id,afterJson:{employeeId:employee.id,evaluationId:id,category,rating,evaluationDate:String(body.evaluationDate)},reason:comment}});res.status(201).json({id});
}catch(error){next(error)}});

export async function readWorkforcePerformance(context,employee,rawQuery={}, {db=prisma,strictStore=false,onMonthlyReady=null}={}){
 const prisma=strictStore?storePerformanceReadDb(db,context):db;
    if(rawQuery.month!==undefined){
      const scopedEmployee=await prisma.workforceEmployee.findFirst({where:{id:employee.id,companyId:context.company.id,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]}});
      if(!scopedEmployee)throw Object.assign(new Error("Δεν βρέθηκε εργαζόμενος στο κατάστημα."),{status:404});
      if(onMonthlyReady)onMonthlyReady();
      return await monthlyCashierPerformance(prisma,{companyId:context.company.id,storeId:context.store.id,employee:scopedEmployee,month:rawQuery.month});
    }
    const days=Math.min(366,Math.max(1,Number(rawQuery.days)||30)),from=new Date(Date.now()-days*86400000);
    const sessions=await prisma.workforceAttendanceSession.findMany({where:{companyId:context.company.id,employeeId:employee.id,startedAt:{gte:from}},orderBy:{startedAt:"desc"},take:500});
    const completed=sessions.filter(x=>x.status!=="OPEN"),workedMinutes=completed.reduce((s,x)=>s+Number(x.workedMinutes||0),0),overtimeMinutes=completed.reduce((s,x)=>s+Number(x.overtimeMinutes||0),0),lateMinutes=completed.reduce((s,x)=>s+Number(x.lateMinutes||0),0),earlyLeaveMinutes=completed.reduce((s,x)=>s+Number(x.earlyLeaveMinutes||0),0);
    const operators=await prisma.$queryRaw`SELECT "id","storeId","displayName","active" FROM "StoreOperatorCredential" WHERE "companyId"=${context.company.id} AND "employeeId"=${employee.id}`;
    const operatorIds=operators.map(x=>x.id),shiftRows=operatorIds.length?await prisma.$queryRaw`SELECT s."id",s."storeId",st."name" AS "storeName",s."terminalPos",s."status",s."openedAt",s."closedAt",s."cashSales",s."cardSales",s."eftposTotal",s."variance",s."openingVariance",s."cardVariance",to_jsonb(s)->>'closeReconciliationStatus' AS "closeReconciliationStatus",COUNT(t."id") FILTER (WHERE t."reversedAt" IS NULL)::int AS "transactionCount",COUNT(t."id") FILTER (WHERE t."reversedAt" IS NOT NULL)::int AS "reversedCount" FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" LEFT JOIN "StoreTransaction" t ON t."sessionId"=s."id" WHERE s."companyId"=${context.company.id} AND s."openedBy"=ANY(${operatorIds}::text[]) AND s."openedAt">=${from} GROUP BY s."id",st."name" ORDER BY s."openedAt" DESC LIMIT 250`:[];
    const n=v=>Number(v||0),cashier=shiftRows.reduce((a,x)=>{a.shifts++;a.transactions+=n(x.transactionCount);a.reversed+=n(x.reversedCount);a.cashSales+=n(x.cashSales);a.cardSales+=n(x.cardSales);a.eftpos+=n(x.eftposTotal);a.variance+=n(x.variance);a.openingVariance+=n(x.openingVariance);a.cardVariance+=n(x.cardVariance);return a},{linked:operators.length>0,operatorIds,shifts:0,transactions:0,reversed:0,cashSales:0,cardSales:0,eftpos:0,variance:0,openingVariance:0,cardVariance:0});
    cashier.awaitingCount=shiftRows.filter(cashierShiftAwaitingCount).length;
    if(cashier.awaitingCount){cashier.eftpos=null;cashier.variance=null;cashier.cardVariance=null;}
    if(shiftRows.some(row=>row.openingVariance===null))cashier.openingVariance=null;
    const posActions=operatorIds.length?await prisma.$queryRaw`SELECT a."id",a."createdAt",a."actionType",a."reason",a."saleId",a."relatedSaleId",a."actorName",a."details",COALESCE(s."total",o."total",0) AS "amount" FROM "PosSaleActionAudit" a LEFT JOIN "Sale" s ON s."id"=a."saleId" AND s."companyId"=a."companyId" LEFT JOIN "Sale" o ON o."id"=COALESCE(a."relatedSaleId",s."originalSaleId") AND o."companyId"=a."companyId" WHERE a."companyId"=${context.company.id} AND a."actorId"=ANY(${operatorIds}::text[]) AND a."createdAt">=${from} ORDER BY a."createdAt" DESC LIMIT 250` : [];
    const actionSummary=posActions.reduce((a,x)=>{a.total++;if(x.actionType==="CANCEL")a.cancellations++;if(x.actionType==="RETURN")a.returns++;if(x.actionType==="DELAYED")a.delayed++;if(String(x.actionType).includes("DISCOUNT"))a.discounts++;return a},{total:0,cancellations:0,returns:0,delayed:0,discounts:0});
    const audits=await prisma.workforceAuditLog.findMany({where:{companyId:context.company.id,createdAt:{gte:from},OR:[{beforeJson:{path:["employeeId"],equals:employee.id}},{afterJson:{path:["employeeId"],equals:employee.id}}]},orderBy:{createdAt:"desc"},take:100});
    return ({employee:{id:employee.id,fullName:employee.fullName},period:{days,from,to:new Date()},attendance:{sessions:sessions.length,completed:completed.length,workedMinutes,overtimeMinutes,lateMinutes,earlyLeaveMinutes,needsReview:sessions.filter(x=>["NEEDS_REVIEW","NEEDS_APPROVAL"].includes(x.status)).length},cashier:{...cashier,totalSales:Number((cashier.cashSales+cashier.cardSales).toFixed(2)),recentShifts:shiftRows.map(x=>({...x,cashSales:n(x.cashSales),cardSales:n(x.cardSales),eftposTotal:cashierShiftAwaitingCount(x)?null:n(x.eftposTotal),variance:cashierShiftAwaitingCount(x)?null:n(x.variance),openingVariance:x.openingVariance===null?null:n(x.openingVariance),cardVariance:cashierShiftAwaitingCount(x)?null:n(x.cardVariance),transactionCount:n(x.transactionCount),reversedCount:n(x.reversedCount)}))},posActions:{...actionSummary,items:posActions.map(x=>({...x,amount:Number(x.amount||0)}))},evaluations:{status:"EVIDENCE_FIRST",message:"Μετρήσιμα στοιχεία και ανθρώπινη αξιολόγηση εμφανίζονται χωριστά. Δεν παράγεται αυθαίρετο αυτόματο score."},recentAudit:audits.map(x=>({id:x.id,action:x.action,createdAt:x.createdAt,reason:x.reason}))});
}
router.get("/employees/:employeeId/performance",async(req,res,next)=>{try{
 const context=await contextFor(req),employee=await prisma.workforceEmployee.findFirst({where:{id:req.params.employeeId,companyId:context.company.id}});
 if(!employee)return res.status(404).json({error:"Δεν βρέθηκε εργαζόμενος."});
 res.json(await readWorkforcePerformance(context,employee,req.query,{onMonthlyReady:()=>res.setHeader("Cache-Control","no-store, private")}));
}catch(error){if(error.status===404)return res.status(404).json({error:error.message});next(error)}});

router.use("/roles",roleRoutes);
router.use("/employees",employeeRoutes);
router.use("/rules",ruleRoutes);
router.use("/shift-templates",shiftTemplateRoutes);
router.use("/schedules",scheduleRoutes);
router.use("/leaves",leaveRoutes);
router.use("/attendance",attendanceRoutes);
router.use("/payroll",payrollRoutes);
router.use("/migration",migrationRoutes);

// Deliberately terminate unknown Workforce routes here so they can never fall
// through into another Platform router or a broader privilege gate.
router.use((req,res)=>res.status(404).json({error:"Δεν βρέθηκε η λειτουργία Workforce v2.",code:"WORKFORCE_ROUTE_NOT_FOUND"}));

export default router;
