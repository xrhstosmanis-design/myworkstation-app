import {requireStaffAction,requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import crypto from "crypto";
import {Router} from "express";
import {prisma} from "../prisma.js";
import {PERSONNEL_PAYROLL,requirePersonnelPackage} from "../store-paid-modules.js";
import {addPayrollDeduction,attendanceSeconds,emptyPayrollDeductions,isExtraPay,isUnverifiedAutoOut,overlapDays,paymentBalance,payrollClosingSummary,payrollGross,payrollPaymentInRange,payrollableAttendanceWhere,payrollWorkDate,PENDING_ATTENDANCE_STATUSES,reconcilePayrollDraft,shiftDurationMinutes} from "../workforce-v2-payroll.js";
import {audit,contextFor} from "./workforce-v2-access.js";
import {assertNoPendingRemuneration} from "../workforce-pending-pay.js";
import {looksLikePay,payrollWarnings} from "../workforce-payroll-warnings.js";
import {cardTerms,employedThroughout,employeesLeavingSince,isDay,loadPayTimelines,partsGross,payParts,recordPayChange,saveWorkDates} from "../workforce-pay-timeline.js";
import {holidayPay,holidaySeconds} from "../workforce-holidays.js";
import {posShiftEndTimes} from "../services/workforce-shift-end.js";

const PAYROLL_CAPABILITIES=new Set(['payroll.read','payroll.manage','payroll.rates','payroll.pay','payroll.close']);
const router=Router({mergeParams:true});
const dateValue=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?null:date;};
router.use(async(req,res,next)=>{try{
  if(req.user?.staffAccess===true){
    const capability=req.staffGrant?.capability;
    if(!PAYROLL_CAPABILITIES.has(capability)||req.user.storeId!==req.params.storeId||req.user.companyId!==req.params.companyId)throw staffError();
    await requireStaffGrant(prisma,req.user,req.params.storeId,capability);
  }else await requirePersonnelPackage(req,String(req.params.storeId||""),PERSONNEL_PAYROLL);
  next();
}catch(error){next(error)}});

const payrollEmployeeSelection=(from,to)=>({
  id:true,fullName:true,paymentType:true,dailyRate:true,fixedMonthlyAmount:true,
  hourlyRates:{where:{validFrom:{lte:to},OR:[{validTo:null},{validTo:{gt:from}}]},select:{hourlyRate:true,validFrom:true},orderBy:{validFrom:"desc"}}
});
const payrollEmployees=(context,from,to,leavers=[],db=prisma)=>db.workforceEmployee.findMany({where:{companyId:context.company.id,...(leavers.length?{AND:[{OR:[{active:true},{id:{in:leavers}}]}]}:{active:true}),OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]},...(context.payrollRead?{select:payrollEmployeeSelection(from,to)}:{include:{hourlyRates:{where:{validFrom:{lte:to},OR:[{validTo:null},{validTo:{gt:from}}]},orderBy:{validFrom:"desc"}}}})});
const seedPayrollRows=employees=>new Map(employees.map(employee=>[employee.id,{employeeId:employee.id,employeeName:employee.fullName,paymentType:employee.paymentType,actualMinutes:0,actualSeconds:0,pendingApprovalCount:0,missingEndCount:0,overtimeMinutes:0,hourlyRate:employee.hourlyRates[0]?.hourlyRate==null?null:Number(employee.hourlyRates[0].hourlyRate),dailyRate:employee.paymentType==="DAILY"?Number(employee.dailyRate||0):null,fixedAmount:employee.paymentType==="FIXED_MONTHLY"?Number(employee.fixedMonthlyAmount||0):null,workDates:new Set(),secondsByDay:new Map(),holidays:new Map(),cardTerms:cardTerms(employee,employee.hourlyRates)}]));

router.get("/open-cash-sessions",async(req,res,next)=>{
  try{
    const context=await contextFor(req);
    const openSessions=await prisma.$queryRaw`SELECT "id","shiftLabel","terminalPos","openedAt" FROM "CashShiftSession" WHERE "companyId"=${context.company.id} AND "storeId"=${context.store.id} AND "status"='OPEN' ORDER BY "openedAt" DESC`;
    res.json({openSessions});
  }catch(error){next(error)}
});

async function addPayrollEvidence(context,from,to,rows,db=prisma){
  const employeeIds=[...rows.keys()];
  if(!employeeIds.length)return;
  const [assignments,absences,leaves]=await Promise.all([
    db.workforceScheduleAssignment.findMany({where:{employeeId:{in:employeeIds},date:{gte:from,lt:to},schedule:{companyId:context.company.id,storeId:context.store.id,status:{in:["APPROVED","PUBLISHED","LOCKED"]}}},...(context.payrollRead?{select:{employeeId:true,shiftTemplate:{select:{startTime:true,endTime:true}}}}:{include:{shiftTemplate:true}})}),
    db.workforceAbsence.findMany({where:{companyId:context.company.id,employeeId:{in:employeeIds},startsAt:{lt:to},OR:[{endsAt:null},{endsAt:{gte:from}}],AND:[{OR:[{storeId:null},{storeId:context.store.id}]},{approvedByUserId:{not:null}}]},...(context.payrollRead?{select:{employeeId:true,startsAt:true,endsAt:true,minutes:true}}:{})}),
    db.workforceLeaveRequest.findMany({where:{companyId:context.company.id,employeeId:{in:employeeIds},status:"APPROVED",startDate:{lt:to},endDate:{gte:from},OR:[{storeId:null},{storeId:context.store.id}]},...(context.payrollRead?{select:{employeeId:true,startDate:true,endDate:true,leaveType:true}}:{})})
  ]);
  for(const row of rows.values()){row.plannedMinutes=0;row.absenceMinutes=0;row.approvedLeaveDays=0;row.approvedLeaveTypes=[]}
  for(const item of assignments){const row=rows.get(item.employeeId);if(row)row.plannedMinutes+=shiftDurationMinutes(item.shiftTemplate.startTime,item.shiftTemplate.endTime)}
  for(const item of absences){const row=rows.get(item.employeeId);if(!row)continue;const start=Math.max(new Date(item.startsAt).getTime(),from.getTime()),end=Math.min(new Date(item.endsAt||to).getTime(),to.getTime());row.absenceMinutes+=item.minutes??Math.max(0,Math.round((end-start)/60000))}
  for(const item of leaves){const row=rows.get(item.employeeId);if(!row)continue;row.approvedLeaveDays+=overlapDays(item.startDate,item.endDate,from,to);if(!row.approvedLeaveTypes.includes(item.leaveType))row.approvedLeaveTypes.push(item.leaveType)}
}

const attendanceFields={id:true,employeeId:true,startedAt:true,endedAt:true,workedMinutes:true,overtimeMinutes:true,status:true,issueJson:true,clockInEntryId:true};
// One calculation for preview, new periods and recalculation: exact seconds from clock-in to clock-out.
async function payrollRows(context,from,to,db=prisma){
  const delegated=Boolean(context.payrollRead),rateFilter={where:{validFrom:{lte:to},OR:[{validTo:null},{validTo:{gt:from}}]},orderBy:{validFrom:"desc"}};
  const leavers=await employeesLeavingSince(db,context.company.id,payrollWorkDate(from));
  const [sessions,employees]=await Promise.all([
    db.workforceAttendanceSession.findMany({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:from,lt:to},status:payrollableAttendanceWhere(),...(delegated?{employee:{companyId:context.company.id}}:{})},...(delegated?{select:{...attendanceFields,employee:{select:payrollEmployeeSelection(from,to)}}}:{include:{employee:{include:{hourlyRates:rateFilter}}}}),orderBy:{startedAt:"asc"}}),
    payrollEmployees(context,from,to,leavers,db)
  ]);
  const rows=seedPayrollRows(employees),realEnds=await posShiftEndTimes(db,{companyId:context.company.id,storeId:context.store.id},sessions.filter(isUnverifiedAutoOut));
  for(const session of sessions){
    if(!rows.has(session.employeeId))for(const [id,row] of seedPayrollRows([session.employee]))rows.set(id,row);
    const row=rows.get(session.employeeId);
    if(PENDING_ATTENDANCE_STATUSES.includes(session.status))row.pendingApprovalCount++;
    if(isUnverifiedAutoOut(session)&&!realEnds.has(session.id)){row.missingEndCount++;continue}
    const seconds=attendanceSeconds(session,realEnds.get(session.id)||session.endedAt),day=payrollWorkDate(session.startedAt);
    row.actualSeconds+=seconds;row.secondsByDay.set(day,(row.secondsByDay.get(day)||0)+seconds);
    row.overtimeMinutes+=session.overtimeMinutes;row.workDates.add(day);
    for(const item of holidaySeconds(session.startedAt,seconds))row.holidays.set(item.day,{...item,seconds:item.seconds+(row.holidays.get(item.day)?.seconds||0)});
  }
  for(const row of rows.values())row.actualMinutes=Math.floor(row.actualSeconds/60);
  await applyPayTimelines(context,from,to,rows,db);
  await addPayrollEvidence(context,from,to,rows,db);
  return rows;
}
// The wage of each day, and a fixed wage by hours for whoever was here part of the month.
async function applyPayTimelines(context,from,to,rows,db){
  const timelines=await loadPayTimelines(db,context.company.id,[...rows.keys()]),first=payrollWorkDate(from),end=payrollWorkDate(to);
  const termsOf=row=>{const saved=timelines.get(row.employeeId);return saved?.terms?.length?saved.terms:row.cardTerms};
  const silent=[...rows.values()].filter(row=>!row.actualSeconds&&!employedThroughout(timelines.get(row.employeeId)?.spans,first,end)).map(row=>row.employeeId);
  const clocked=new Set(silent.length?(await db.workforceAttendanceSession.findMany({where:{companyId:context.company.id,storeId:context.store.id,employeeId:{in:silent}},select:{employeeId:true},distinct:["employeeId"]})).map(row=>row.employeeId):[]);
  for(const row of rows.values()){
    const spans=timelines.get(row.employeeId)?.spans||[],parts=payParts({terms:termsOf(row),spans,from,to,secondsByDay:row.secondsByDay,neverClocked:silent.includes(row.employeeId)&&!clocked.has(row.employeeId)}),last=parts.at(-1),terms=termsOf(row),extra=holidayPay(row.holidays,terms);
    delete row.secondsByDay;delete row.cardTerms;delete row.holidays;
    if(spans.length)row.workSpan=spans.at(-1);
    if(!last)continue;
    // The row shows the wage in force at the end of the period; the parts say how it was reached.
    Object.assign(row,{paymentType:last.paymentType,hourlyRate:last.paymentType==="HOURLY"?last.amount:null,dailyRate:last.paymentType==="DAILY"?last.amount:null,fixedAmount:last.paymentType==="FIXED_MONTHLY"?last.amount:null,payGross:Number((partsGross(parts)+(extra?.amount||0)).toFixed(2))});
    if(extra)row.holidayPay=extra;
    if(terms.at(-1)?.dayValue)row.holidayDayValue=terms.at(-1).dayValue;
    if(parts.length>1||last.basis==="HOURS"||last.basis==="DAYS")row.payParts=parts;
  }
}
const rowGross=row=>row.payGross??payrollGross(row);

// Money already taken through POS or bank. The live StoreTransaction amount wins, because a
// later correction or reversal there does not rewrite the payroll copy.
async function payrollPayments(db,context,from,to,periodId=null){
  const items=await db.$queryRaw`SELECT p."id",p."employeeId",p."paymentType",p."paymentDate",p."note",p."payrollPeriodId",p."amount" AS "recordedAmount",COALESCE(t."amount",p."amount") AS "amount",(t."reversedAt" IS NOT NULL) AS "reversed",pp."periodStart",pp."periodEnd"
    FROM "WorkforceEmployeePayment" p
    LEFT JOIN "StoreTransaction" t ON p."sourceType"='STORE_TRANSACTION' AND t."id"=p."sourceId" AND t."storeId"=p."storeId"
    LEFT JOIN "WorkforcePayrollPeriod" pp ON pp."id"=p."payrollPeriodId"
    WHERE p."companyId"=${context.company.id} AND p."storeId"=${context.store.id} AND p."approvalStatus"='APPROVED'
      AND (p."payrollPeriodId" IS NOT NULL OR p."paymentDate">=${new Date(from.getTime()-62*86400000)})`;
  return items.filter(item=>item.payrollPeriodId?(periodId?item.payrollPeriodId===periodId:item.periodStart>=from&&item.periodEnd<=to):payrollPaymentInRange(item,from,to));
}

// Attach the month's earlier payments to its draft, so balance, payment limit and lock agree.
async function attachPayrollPayments(tx,context,period,lines){
  const types=new Map(lines.map(line=>[line.employeeId,line.calculationJson?.paymentType||null]));
  const items=await payrollPayments(tx,context,period.periodStart,period.periodEnd,period.id);
  let changed=0;
  for(const item of items){
    if(!types.has(item.employeeId))continue;
    if(item.reversed||isExtraPay(types.get(item.employeeId),item.paymentType)){if(item.payrollPeriodId){await tx.workforceEmployeePayment.update({where:{id:item.id},data:{payrollPeriodId:null}});changed++}continue}
    if(item.payrollPeriodId===period.id&&Number(item.amount)===Number(item.recordedAmount))continue;
    await tx.workforceEmployeePayment.update({where:{id:item.id},data:{payrollPeriodId:period.id,amount:item.amount}});changed++;
  }
  return changed;
}

async function calculatedLines(context,from,to,db=prisma){
  const rows=[...(await payrollRows(context,from,to,db)).values()];
  assertNoPendingRemuneration(rows);
  return rows.map(row=>{const workDays=row.workDates.size,grossAmount=Number(rowGross(row)||0);return {employeeId:row.employeeId,plannedMinutes:row.plannedMinutes,actualMinutes:row.actualMinutes,overtimeMinutes:row.overtimeMinutes,absenceMinutes:row.absenceMinutes,hourlyRate:row.hourlyRate,dailyRate:row.dailyRate,fixedAmount:row.fixedAmount,grossAmount,calculationJson:{source:"WORKFORCE_ATTENDANCE",paymentType:row.paymentType,actualSeconds:row.actualSeconds,workDays,missingEndCount:row.missingEndCount,approvedLeaveDays:row.approvedLeaveDays,approvedLeaveTypes:row.approvedLeaveTypes,...(row.payParts?{payParts:row.payParts}:{}),...(row.holidayPay?{holidayPay:row.holidayPay}:{})}}});
}

async function payrollEntries(context,from,to,delegated){
  const rows=await payrollRows({...context,payrollRead:delegated},from,to),deductions=new Map(),payments=await payrollPayments(prisma,context,from,to);
  for(const item of payments){if(item.reversed)continue;if(!deductions.has(item.employeeId))deductions.set(item.employeeId,emptyPayrollDeductions());addPayrollDeduction(deductions.get(item.employeeId),item,rows.get(item.employeeId)?.paymentType)}
  const entries=[...rows.values()].map(({workDates,payGross,...item})=>{const grossAmount=rowGross({...item,payGross}),taken=deductions.get(item.employeeId)||emptyPayrollDeductions();return {...item,workDays:workDates.size,grossAmount,deductions:taken,balanceAmount:grossAmount===null?null:Number((grossAmount-taken.total).toFixed(2))}});
  return {entries,payments};
}

router.get("/preview",async(req,res,next)=>{
  try{
    const context=await contextFor(req),delegated=req.user?.staffAccess===true,from=dateValue(req.query.from),to=dateValue(req.query.to);
    if(!from||!to||to<=from)return res.status(400).json({error:"Συμπλήρωσε έγκυρο διάστημα μισθοδοσίας."});
    const {entries}=await payrollEntries(context,from,to,delegated);
    const sumOf=key=>entries.reduce((sum,item)=>sum+Number(item[key]||0),0),pendingApprovalCount=sumOf("pendingApprovalCount"),missingEndCount=sumOf("missingEndCount");
    const pendingRemunerationCount=entries.filter(item=>item.paymentType==="UNSET").length;
    if(delegated)await requireStaffGrant(prisma,req.user,context.store.id,'payroll.read');
    res.json({...(delegated?{companyId:context.company.id,storeId:context.store.id}:{}),from,to,entries,pendingRemunerationCount,pendingApprovalCount,missingEndCount,totalDeductions:Number(entries.reduce((sum,item)=>sum+item.deductions.total,0).toFixed(2)),totalBalance:pendingRemunerationCount?null:Number(entries.reduce((sum,item)=>sum+(item.balanceAmount||0),0).toFixed(2)),totalAmount:pendingRemunerationCount?null:Number(entries.reduce((sum,item)=>sum+(item.grossAmount||0),0).toFixed(2)),note:pendingRemunerationCount?"Εκκρεμούν αμοιβές εργαζομένων. Δεν μπορεί να δημιουργηθεί περίοδος μισθοδοσίας.":"Ακριβής χρόνος βαρδιών (ώρες:λεπτά:δευτερόλεπτα) μείον όσα έχει ήδη πάρει κάθε εργαζόμενος. Η τελική μισθοδοσία απαιτεί έλεγχο και κλείδωμα."});
  }catch(error){next(error)}
});

// Advisory list for the person who closes the month. Expense text needs the right to link expenses.
router.get("/warnings",async(req,res,next)=>{try{
  const context=await contextFor(req),delegated=req.user?.staffAccess===true,from=dateValue(req.query.from),to=dateValue(req.query.to);
  if(!from||!to||to<=from||to-from>93*86400000)return res.status(400).json({error:"Συμπλήρωσε έγκυρο διάστημα μισθοδοσίας."});
  const scope={companyId:context.company.id,storeId:context.store.id};
  const {entries,payments}=await payrollEntries(context,from,to,delegated),fixed=entries.filter(row=>row.paymentType==="FIXED_MONTHLY").map(row=>row.employeeId);
  const [sessions,worked,expenses]=await Promise.all([
    prisma.workforceAttendanceSession.findMany({where:{...scope,startedAt:{gte:from,lt:to},status:payrollableAttendanceWhere()},select:{employeeId:true,startedAt:true,endedAt:true},orderBy:{startedAt:"asc"}}),
    fixed.length?prisma.workforceAttendanceSession.findMany({where:{...scope,employeeId:{in:fixed}},select:{employeeId:true},distinct:["employeeId"]}):[],
    delegated?[]:prisma.$queryRaw`SELECT t."amount",t."occurredAt",t."description" FROM "StoreTransaction" t
      WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."type"='OTHER_EXPENSE' AND t."amount">0 AND t."supplierId" IS NULL AND t."reversedAt" IS NULL AND t."occurredAt">=${from} AND t."occurredAt"<${to}
        AND NOT EXISTS (SELECT 1 FROM "WorkforceEmployeePayment" p WHERE p."sourceType"='STORE_TRANSACTION' AND p."sourceId"=t."id" AND p."storeId"=t."storeId")
      ORDER BY t."occurredAt" LIMIT 500`
  ]);
  const names=entries.map(row=>row.employeeName);
  if(delegated)await requireStaffGrant(prisma,req.user,scope.storeId,'payroll.read');
  res.json({companyId:scope.companyId,storeId:scope.storeId,from,to,warnings:payrollWarnings({entries,sessions,payments,unlinked:expenses.filter(item=>looksLikePay(item.description,names)),everWorked:new Set(worked.map(row=>row.employeeId)),from,to})});
}catch(error){next(error)}});

// Attach earlier payments and refresh the stored paid/balance amounts of the draft.
async function syncPeriodPayments(tx,context,period,force=false){
  const lines=await tx.workforcePayrollLine.findMany({where:{payrollPeriodId:period.id}});
  if(!await attachPayrollPayments(tx,context,period,lines)&&!force)return;
  const payments=await tx.workforceEmployeePayment.findMany({where:{payrollPeriodId:period.id}});
  for(const row of payrollClosingSummary(lines,payments).rows)await tx.workforcePayrollLine.update({where:{payrollPeriodId_employeeId:{payrollPeriodId:period.id,employeeId:row.employeeId}},data:{paidAmount:row.paidAmount,balanceAmount:row.balanceAmount}});
}

router.post("/periods",async(req,res,next)=>{
  try{
    const context=await contextFor(req),from=dateValue(req.body?.from),to=dateValue(req.body?.to),name=String(req.body?.name||"").trim();
    if(!from||!to||to<=from||!name)return res.status(400).json({error:"Συμπλήρωσε όνομα και έγκυρο διάστημα μισθοδοσίας."});
    const existing=await prisma.workforcePayrollPeriod.findFirst({where:{companyId:context.company.id,storeId:context.store.id,periodStart:from,periodEnd:to}});
    if(existing)return res.status(409).json({error:"Υπάρχει ήδη περίοδος για το ίδιο διάστημα."});
    const lines=await calculatedLines(context,from,to);
    const period=await prisma.$transaction(async tx=>{
      await requireStaffAction(tx,req,context.store.id,'payroll.manage');
      const created=await tx.workforcePayrollPeriod.create({data:{companyId:context.company.id,storeId:context.store.id,name,periodStart:from,periodEnd:to,createdByUserId:req.user?.id||null,lines:{create:lines.map(row=>({...row,balanceAmount:row.grossAmount}))}}});
      await syncPeriodPayments(tx,context,created);
      return created;
    });
    res.status(201).json({id:period.id,status:period.status,message:"Η περίοδος μισθοδοσίας δημιουργήθηκε ως προσχέδιο."});
  }catch(error){next(error)}
});

const payrollPeriodSelection={id:true,companyId:true,storeId:true,name:true,periodStart:true,periodEnd:true,status:true,closedAt:true,createdAt:true,updatedAt:true};
router.get("/periods",async(req,res,next)=>{try{
  const context=await contextFor(req),delegated=req.user?.staffAccess===true;
  const items=await prisma.workforcePayrollPeriod.findMany({where:{companyId:context.company.id,storeId:context.store.id},...(delegated?{select:{...payrollPeriodSelection,_count:{select:{lines:true}}}}:{include:{_count:{select:{lines:true}}}}),orderBy:{periodStart:"desc"},take:100});
  if(delegated){
    await requireStaffGrant(prisma,req.user,context.store.id,'payroll.read');
    return res.json({companyId:context.company.id,storeId:context.store.id,items});
  }
  res.json(items);
}catch(error){next(error)}});
router.get("/periods/:id",async(req,res,next)=>{try{
  const context=await contextFor(req),delegated=req.user?.staffAccess===true;
  const selection={...payrollPeriodSelection,
    lines:{where:{employee:{companyId:context.company.id}},select:{id:true,employeeId:true,plannedMinutes:true,actualMinutes:true,overtimeMinutes:true,absenceMinutes:true,hourlyRate:true,dailyRate:true,fixedAmount:true,grossAmount:true,paidAmount:true,balanceAmount:true,employee:{select:{fullName:true}}}},
    payments:{where:{companyId:context.company.id,storeId:context.store.id,employee:{companyId:context.company.id}},select:{id:true,employeeId:true,paymentDate:true,paymentType:true,amount:true,paymentMethod:true,approvalStatus:true}},
    closing:{select:{id:true,closedAt:true,reopenedAt:true}}
  };
  const period=await prisma.workforcePayrollPeriod.findFirst({where:{id:req.params.id,companyId:context.company.id,storeId:context.store.id},...(delegated?{select:selection}:{include:{lines:{include:{employee:{select:{fullName:true}}}},payments:true,closing:true}})});
  if(!period)return res.status(404).json({error:"Δεν βρέθηκε η περίοδος."});
  const paid=new Map();
  for(const p of period.payments)paid.set(p.employeeId,(paid.get(p.employeeId)||0)+Number(p.amount));
  // Overtime paid beside a fixed wage is never attached to the period, so it is shown on its own.
  const fixedLines=new Set(period.lines.filter(line=>line.fixedAmount!=null).map(line=>line.employeeId)),extra=new Map();
  if(fixedLines.size)for(const item of await payrollPayments(prisma,context,period.periodStart,period.periodEnd,period.id))if(!item.reversed&&fixedLines.has(item.employeeId)&&isExtraPay("FIXED_MONTHLY",item.paymentType))extra.set(item.employeeId,Number(((extra.get(item.employeeId)||0)+Number(item.amount)).toFixed(2)));
  if(delegated)await requireStaffGrant(prisma,req.user,context.store.id,'payroll.read');
  res.json({...period,lines:period.lines.map(line=>({...line,...(extra.has(line.employeeId)?{extraOvertime:extra.get(line.employeeId)}:{}),employeeName:line.employee.fullName,paidAmount:Number(paid.get(line.employeeId)||0),balanceAmount:Number(line.grossAmount)-Number(paid.get(line.employeeId)||0)}))});
}catch(error){next(error)}});

router.post("/periods/:id/recalculate",async(req,res,next)=>{try{
  const context=await contextFor(req),reason=String(req.body?.reason||"").trim();
  if(req.body?.confirmed!==true||reason.length<3)return res.status(400).json({error:"Ο επανυπολογισμός απαιτεί επιβεβαίωση και αιτιολογία."});
  const result=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,context.store.id,'payroll.manage');
    await tx.$queryRaw`SELECT "id" FROM "WorkforcePayrollPeriod" WHERE "id"=${req.params.id} AND "companyId"=${context.company.id} AND "storeId"=${context.store.id} FOR UPDATE`;
    const period=await tx.workforcePayrollPeriod.findFirst({where:{id:req.params.id,companyId:context.company.id,storeId:context.store.id},include:{lines:true,payments:true}});
    if(!period)throw Object.assign(new Error("Δεν βρέθηκε η περίοδος."),{status:404});
    if(period.status!=="DRAFT")throw Object.assign(new Error("Μόνο προσχέδιο μπορεί να επανυπολογιστεί."),{status:409});
    const unresolved=await tx.workforceAttendanceSession.count({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:period.periodStart,lt:period.periodEnd},status:{in:["OPEN","NEEDS_REVIEW","NEEDS_APPROVAL"]}}});
    if(unresolved)throw Object.assign(new Error(`Υπάρχουν ${unresolved} παρουσίες που χρειάζονται κλείσιμο ή έγκριση.`),{status:409});
    // Set the freshness watermark before reading attendance. Concurrent later edits must block close.
    const refreshed=await tx.workforcePayrollPeriod.update({where:{id:period.id},data:{updatedAt:new Date()}});
    const lines=await calculatedLines(context,period.periodStart,period.periodEnd,tx);
    await attachPayrollPayments(tx,context,period,lines);
    const payments=await tx.workforceEmployeePayment.findMany({where:{payrollPeriodId:period.id}});
    const reconciliation=reconcilePayrollDraft(lines,period.lines,payments);
    if(!reconciliation.valid)throw Object.assign(new Error(reconciliation.reason==="OVERPAYMENT"?"Οι καταχωρισμένες πληρωμές υπερβαίνουν τη νέα μισθοδοσία. Χρειάζεται χειροκίνητη συμφωνία.":"Πληρωμένος εργαζόμενος δεν υπάρχει πλέον στον υπολογισμό. Χρειάζεται χειροκίνητη συμφωνία."),{status:409});
    for(const row of reconciliation.rows){const old=period.lines.find(line=>line.employeeId===row.employeeId);if(old)await tx.workforcePayrollLine.update({where:{id:old.id},data:row});else await tx.workforcePayrollLine.create({data:{...row,payrollPeriodId:period.id}})}
    for(const old of period.lines.filter(line=>!lines.some(row=>row.employeeId===line.employeeId)))await tx.workforcePayrollLine.delete({where:{id:old.id}});
    const totals=reconciliation.totals;
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_PAYROLL_PERIOD_RECALCULATED",entityType:"WORKFORCE_PAYROLL_PERIOD",entityId:period.id,before:{grossAmount:Number(period.lines.reduce((sum,line)=>sum+Number(line.grossAmount),0).toFixed(2)),paidAmount:totals.paidAmount},after:{...totals,freshnessAt:refreshed.updatedAt},reason});
    return totals;
  });
  res.json({...result,message:"Το προσχέδιο επανυπολογίστηκε. Οι ήδη καταχωρισμένες πληρωμές διατηρήθηκαν."});
}catch(error){next(error)}});
router.post("/periods/:id/payments",async(req,res,next)=>{try{
  const context=await contextFor(req),amount=Number(req.body?.amount),employeeId=String(req.body?.employeeId||""),paymentMethod=String(req.body?.paymentMethod||""),requestKey=String(req.body?.requestKey||"").trim();
  if(!(amount>0)||!employeeId)return res.status(400).json({error:"Συμπλήρωσε εργαζόμενο και έγκυρο ποσό."});
  if(requestKey.length<8||requestKey.length>160)return res.status(400).json({error:"Η πληρωμή χρειάζεται έγκυρο μοναδικό αναγνωριστικό υποβολής."});
  if(!["CASH_SHIFT","BANK_TRANSFER","CORPORATE_CARD"].includes(paymentMethod))return res.status(400).json({error:"Επίλεξε μετρητά από ενεργή βάρδια, τραπεζική μεταφορά ή εταιρική κάρτα."});
  const result=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,context.store.id,'payroll.pay');
    if(req.user?.staffAccess===true&&paymentMethod==="CASH_SHIFT")await requireStaffGrant(tx,req.user,context.store.id,'payments.cash');
    await tx.$queryRaw`SELECT "id" FROM "WorkforcePayrollPeriod" WHERE "id"=${req.params.id} AND "companyId"=${context.company.id} AND "storeId"=${context.store.id} FOR UPDATE`;
    const replay=await tx.workforceEmployeePayment.findUnique({where:{requestKey}});
    if(replay){if(replay.companyId!==context.company.id||replay.storeId!==context.store.id||replay.payrollPeriodId!==req.params.id)throw Object.assign(new Error("Το αναγνωριστικό υποβολής χρησιμοποιείται ήδη σε άλλη πληρωμή."),{status:409});const replayLine=await tx.workforcePayrollLine.findUnique({where:{payrollPeriodId_employeeId:{payrollPeriodId:req.params.id,employeeId:replay.employeeId}}});return {payment:replay,balanceAfter:Number(replayLine?.balanceAmount||0),duplicate:true}}
    const period=await tx.workforcePayrollPeriod.findFirst({where:{id:req.params.id,companyId:context.company.id,storeId:context.store.id}});
    if(!period||period.status!=="DRAFT")throw Object.assign(new Error("Η περίοδος δεν είναι ανοικτή για πληρωμή."),{status:409});
    const unresolvedAttendance=await tx.workforceAttendanceSession.count({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:period.periodStart,lt:period.periodEnd},status:{in:["OPEN","NEEDS_REVIEW","NEEDS_APPROVAL"]}}});
    if(unresolvedAttendance)throw Object.assign(new Error(`Υπάρχουν ${unresolvedAttendance} παρουσίες που χρειάζονται κλείσιμο ή έγκριση.`),{status:409});
    const changedAttendance=await tx.workforceAttendanceSession.count({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:period.periodStart,lt:period.periodEnd},updatedAt:{gt:period.updatedAt}}});
    if(changedAttendance)throw Object.assign(new Error("Οι παρουσίες άλλαξαν. Επανυπολόγισε την περίοδο πριν από νέα πληρωμή."),{status:409});
    await syncPeriodPayments(tx,context,period);
    const line=await tx.workforcePayrollLine.findUnique({where:{payrollPeriodId_employeeId:{payrollPeriodId:period.id,employeeId}}});
    if(!line)throw Object.assign(new Error("Ο εργαζόμενος δεν ανήκει σε αυτή την περίοδο μισθοδοσίας."),{status:404});
    const employee=await tx.workforceEmployee.findFirst({where:{id:employeeId,companyId:context.company.id},select:{fullName:true,paymentType:true}});
    if(!employee)throw Object.assign(new Error("Δεν βρέθηκε ο εργαζόμενος."),{status:404});
    assertNoPendingRemuneration([employee]);
    const totals=await tx.workforceEmployeePayment.aggregate({where:{payrollPeriodId:period.id,employeeId},_sum:{amount:true}});
    const check=paymentBalance({grossAmount:line.grossAmount,paidAmount:totals._sum.amount||0,newAmount:amount});
    if(!check.valid)throw Object.assign(new Error(check.reason==="OVERPAYMENT"?`Το ποσό υπερβαίνει το διαθέσιμο υπόλοιπο ${check.balance.toFixed(2)} €.`:"Μη έγκυρο ποσό πληρωμής."),{status:409});
    const actorId=req.user?.id||"SYSTEM",actorName=req.user?.fullName||"MyWorkStation",transactionId=crypto.randomUUID(),description=`Μισθοδοσία · ${employee.fullName} · ${period.name}`;
    let sessionId=null;
    if(paymentMethod==="CASH_SHIFT"){
      sessionId=String(req.body?.sessionId||"");
      if(!sessionId)throw Object.assign(new Error("Για πληρωμή με μετρητά επίλεξε την ενεργή βάρδια."),{status:400});
      const sessions=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "id"=${sessionId} AND "companyId"=${context.company.id} AND "storeId"=${context.store.id} AND "status"='OPEN' FOR KEY SHARE`;
      if(!sessions[0])throw Object.assign(new Error("Η επιλεγμένη βάρδια δεν είναι ενεργή."),{status:409});
    }
    await tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","subtractFromShift","paymentMethod","actorId","actorName","occurredAt") VALUES (${transactionId},${context.company.id},${context.store.id},${sessionId},'OTHER_EXPENSE',${amount},${description},${paymentMethod==="CASH_SHIFT"},${paymentMethod},${actorId},${actorName},NOW())`;
    if(paymentMethod!=="CASH_SHIFT"){
      let accounts=await tx.$queryRaw`SELECT "id" FROM "BankAccount" WHERE "companyId"=${context.company.id} AND "storeId"=${context.store.id} AND "name"='Ταμείο Τράπεζας' AND "active"=true LIMIT 1`;
      if(!accounts[0])accounts=await tx.$queryRaw`INSERT INTO "BankAccount" ("id","companyId","storeId","name","bankName","createdBy") VALUES (${crypto.randomUUID()},${context.company.id},${context.store.id},'Ταμείο Τράπεζας','Εικονικό',${actorId}) ON CONFLICT ("storeId","name") DO UPDATE SET "active"=true RETURNING "id"`;
      await tx.$executeRaw`INSERT INTO "BankLedgerEntry" ("id","companyId","storeId","bankAccountId","type","amount","status","sourceTransactionId","occurredAt","createdBy","createdByName") VALUES (${crypto.randomUUID()},${context.company.id},${context.store.id},${accounts[0].id},${paymentMethod},${-amount},'PENDING_PROOF',${transactionId},NOW(),${actorId},${actorName})`;
    }
    const payment=await tx.workforceEmployeePayment.create({data:{companyId:context.company.id,storeId:context.store.id,employeeId,payrollPeriodId:period.id,paymentDate:new Date(),paymentType:"PAYROLL",amount,paymentMethod,note:req.body?.note||null,sourceType:"STORE_TRANSACTION",sourceId:transactionId,requestKey,createdByUserId:req.user?.id||null}});
    await tx.workforcePayrollLine.update({where:{id:line.id},data:{paidAmount:check.paidAfter,balanceAmount:check.balanceAfter}});
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_PAYROLL_PAYMENT_CREATED",entityType:"WORKFORCE_EMPLOYEE_PAYMENT",entityId:payment.id,after:{payrollPeriodId:period.id,employeeId,amount,paymentMethod:payment.paymentMethod,sourceTransactionId:transactionId,sessionId,balanceAfter:check.balanceAfter}});
    return {payment,balanceAfter:check.balanceAfter,duplicate:false};
  });
  res.status(result.duplicate?200:201).json({id:result.payment.id,balanceAmount:result.balanceAfter,duplicate:result.duplicate,message:result.duplicate?"Η πληρωμή είχε ήδη καταχωριστεί. Δεν δημιουργήθηκε δεύτερη κίνηση.":"Η πληρωμή υπαλλήλου καταχωρίστηκε και αφαιρέθηκε από το υπόλοιπο."});
}catch(error){next(error)}});
router.post("/periods/:id/close",async(req,res,next)=>{try{
  const context=await contextFor(req),reason=String(req.body?.reason||"").trim();
  if(req.body?.confirmed!==true||reason.length<3)return res.status(400).json({error:"Η οριστικοποίηση απαιτεί επιβεβαίωση και αιτιολογία."});
  const result=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,context.store.id,'payroll.close');
    await tx.$queryRaw`SELECT "id" FROM "WorkforcePayrollPeriod" WHERE "id"=${req.params.id} AND "companyId"=${context.company.id} AND "storeId"=${context.store.id} FOR UPDATE`;
    const period=await tx.workforcePayrollPeriod.findFirst({where:{id:req.params.id,companyId:context.company.id,storeId:context.store.id},include:{lines:true,payments:true,closing:true}});
    if(!period)throw Object.assign(new Error("Δεν βρέθηκε η περίοδος."),{status:404});
    if(period.status!=="DRAFT"||period.closing)throw Object.assign(new Error("Η περίοδος έχει ήδη οριστικοποιηθεί."),{status:409});
    const periodEmployees=await tx.workforceEmployee.findMany({where:{companyId:context.company.id,id:{in:period.lines.map(line=>line.employeeId)}},select:{paymentType:true}});
    assertNoPendingRemuneration(periodEmployees);
    const unresolvedAttendance=await tx.workforceAttendanceSession.count({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:period.periodStart,lt:period.periodEnd},status:{in:["OPEN","NEEDS_REVIEW","NEEDS_APPROVAL"]}}});
    if(unresolvedAttendance)throw Object.assign(new Error(`Υπάρχουν ${unresolvedAttendance} παρουσίες που χρειάζονται κλείσιμο ή έγκριση.`),{status:409});
    const changedAttendance=await tx.workforceAttendanceSession.count({where:{companyId:context.company.id,storeId:context.store.id,startedAt:{gte:period.periodStart,lt:period.periodEnd},updatedAt:{gt:period.updatedAt}}});
    if(changedAttendance)throw Object.assign(new Error("Οι παρουσίες άλλαξαν μετά τη δημιουργία της περιόδου. Απαιτείται επανυπολογισμός και συμφωνία πριν από το κλείδωμα."),{status:409});
    await syncPeriodPayments(tx,context,period);
    period.payments=await tx.workforceEmployeePayment.findMany({where:{payrollPeriodId:period.id}});
    const totals=payrollClosingSummary(period.lines,period.payments);
    if(totals.openEmployeeCount)throw Object.assign(new Error(`Η περίοδος έχει υπόλοιπο ${totals.balanceAmount.toFixed(2)} € σε ${totals.openEmployeeCount} εργαζόμενους.`),{status:409});
    for(const row of totals.rows)await tx.workforcePayrollLine.update({where:{payrollPeriodId_employeeId:{payrollPeriodId:period.id,employeeId:row.employeeId}},data:{paidAmount:row.paidAmount,balanceAmount:row.balanceAmount}});
    const snapshot=JSON.parse(JSON.stringify({period:{id:period.id,name:period.name,periodStart:period.periodStart,periodEnd:period.periodEnd},lines:period.lines,payments:period.payments,totals:{...totals,rows:undefined}}));
    const closing=await tx.workforcePayrollClosing.create({data:{payrollPeriodId:period.id,previewJson:snapshot,totalsJson:{...totals,rows:undefined},reason,closedByUserId:req.user?.id||"SYSTEM"}});
    await tx.workforcePayrollPeriod.update({where:{id:period.id},data:{status:"CLOSED",closedByUserId:req.user?.id||null,closedAt:closing.closedAt}});
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_PAYROLL_PERIOD_CLOSED",entityType:"WORKFORCE_PAYROLL_PERIOD",entityId:period.id,before:{status:period.status},after:{status:"CLOSED",closingId:closing.id,totals:{...totals,rows:undefined}},reason});
    return {closingId:closing.id,closedAt:closing.closedAt,totals:{...totals,rows:undefined}};
  });
  res.json({...result,status:"CLOSED",message:"Η περίοδος μισθοδοσίας οριστικοποιήθηκε και κλειδώθηκε."});
}catch(error){next(error)}});
const PAY_TYPES={HOURLY:10000,DAILY:100000,FIXED_MONTHLY:1000000};
// Pay only: the rest of the employee card keeps its own path and permissions.
router.patch("/employees/:employeeId/rate",async(req,res,next)=>{try{
  const context=await contextFor(req),employeeId=String(req.params.employeeId),paymentType=String(req.body?.paymentType||""),amount=Number(req.body?.amount),reason=String(req.body?.reason||"").trim(),dayValue=req.body?.holidayDayValue==null||paymentType!=="FIXED_MONTHLY"?null:Number(req.body.holidayDayValue);
  const effectiveFrom=isDay(req.body?.effectiveFrom)?dateValue(`${req.body.effectiveFrom}T00:00:00.000Z`):null;
  if(!Object.hasOwn(PAY_TYPES,paymentType)||!(amount>0)||amount>PAY_TYPES[paymentType]||!effectiveFrom)return res.status(400).json({error:"Συμπλήρωσε τύπο, ποσό και ημερομηνία ισχύος."});
  if(dayValue!==null&&!(dayValue>0&&dayValue<=PAY_TYPES.DAILY))return res.status(400).json({error:"Η αξία του 8ώρου σε αργία δεν είναι σωστή."});
  if(req.body?.confirmed!==true||reason.length<3)return res.status(400).json({error:"Η αλλαγή αμοιβής απαιτεί επιβεβαίωση και αιτιολογία."});
  const item=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,context.store.id,'payroll.rates');
    await tx.$queryRaw`SELECT "id" FROM "WorkforceEmployee" WHERE "id"=${employeeId} AND "companyId"=${context.company.id} FOR UPDATE`;
    const employee=await tx.workforceEmployee.findFirst({where:{id:employeeId,companyId:context.company.id,baseStoreId:context.store.id},select:{id:true,fullName:true,paymentType:true,dailyRate:true,fixedMonthlyAmount:true}});
    if(!employee)throw Object.assign(new Error("Ο εργαζόμενος δεν ανήκει στο επιλεγμένο κατάστημα βάσης."),{status:404});
    const timeline=await recordPayChange(tx,{companyId:context.company.id,employee,paymentType,amount,dayValue,effectiveDay:req.body.effectiveFrom,actorId:req.user?.id});
    const current=await tx.workforceHourlyRate.findFirst({where:{employeeId,validTo:null},orderBy:{validFrom:"desc"}}),sameHourly=paymentType==="HOURLY"&&current&&Number(current.hourlyRate)===amount;
    if(current&&!sameHourly){
      if(effectiveFrom<=current.validFrom)throw Object.assign(new Error("Η νέα ημερομηνία ισχύος πρέπει να είναι μετά από το ενεργό ωρομίσθιο."),{status:400});
      await tx.workforceHourlyRate.update({where:{id:current.id},data:{validTo:new Date(effectiveFrom.getTime()-1)}});
    }
    if(paymentType==="HOURLY"&&!sameHourly)await tx.workforceHourlyRate.create({data:{id:crypto.randomUUID(),employeeId,hourlyRate:amount,validFrom:effectiveFrom,createdByUserId:req.user?.id||null,note:"Αλλαγή αμοιβής από τη Μισθοδοσία"}});
    await tx.workforceEmployee.update({where:{id:employeeId},data:{paymentType,dailyRate:paymentType==="DAILY"?amount:null,fixedMonthlyAmount:paymentType==="FIXED_MONTHLY"?amount:null}});
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_EMPLOYEE_PAY_UPDATED",entityType:"WORKFORCE_EMPLOYEE",entityId:employeeId,before:{paymentType:employee.paymentType,hourlyRate:current?Number(current.hourlyRate):null,dailyRate:employee.dailyRate===null?null:Number(employee.dailyRate),fixedMonthlyAmount:employee.fixedMonthlyAmount===null?null:Number(employee.fixedMonthlyAmount)},after:{paymentType,amount,...(dayValue===null?{}:{holidayDayValue:dayValue}),effectiveFrom,...(timeline.changed?{terms:timeline.after.terms}:{})},reason});
    return {employeeId,paymentType,amount};
  });
  res.json({...item,message:"Η αμοιβή αποθηκεύτηκε. Πάτησε «Υπολογισμός» για τα νέα ποσά."});
}catch(error){next(error)}});
// The day a person started or stopped. It decides only how a fixed wage of that month is paid.
router.patch("/employees/:employeeId/work-dates",async(req,res,next)=>{try{
  const context=await contextFor(req),employeeId=String(req.params.employeeId),from=req.body?.from||null,to=req.body?.to||null,reason=String(req.body?.reason||"").trim();
  if(from&&!isDay(from)||to&&!isDay(to))return res.status(400).json({error:"Συμπλήρωσε έγκυρες ημερομηνίες."});
  if(req.body?.confirmed!==true||reason.length<3||reason.length>300)return res.status(400).json({error:"Η αλλαγή ημερομηνιών απαιτεί επιβεβαίωση και αιτιολογία."});
  const span=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,context.store.id,'payroll.rates');
    const employee=await tx.workforceEmployee.findFirst({where:{id:employeeId,companyId:context.company.id,baseStoreId:context.store.id},select:{id:true}});
    if(!employee)throw Object.assign(new Error("Ο εργαζόμενος δεν ανήκει στο επιλεγμένο κατάστημα βάσης."),{status:404});
    const {before,after}=await saveWorkDates(tx,{companyId:context.company.id,employeeId,from,to,actorId:req.user?.id});
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_EMPLOYEE_WORK_DATES_UPDATED",entityType:"WORKFORCE_EMPLOYEE",entityId:employeeId,before:{spans:before.spans},after:{spans:after.spans},reason});
    return after.spans.at(-1)||null;
  });
  res.json({employeeId,span,message:"Οι ημερομηνίες αποθηκεύτηκαν."});
}catch(error){next(error)}});
const LINK_KINDS=["ADVANCE","REST_DAY","OVERTIME","PAYROLL"],LINK_KEY="link:";
const monthBounds=month=>{const [year,value]=month.split("-").map(Number);return [new Date(Date.UTC(year,value-1,1)),new Date(Date.UTC(year,value,1))]};
const linkMonth=value=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(value||""))?String(value):null;
const linkError=(status,message)=>Object.assign(new Error(message),{status});

// Plain till expenses of a month with the payroll payment each one belongs to, if any.
router.get("/till-expenses",async(req,res,next)=>{try{
  const context=await contextFor(req),month=linkMonth(req.query.month);
  if(!month)return res.status(400).json({error:"Επίλεξε μήνα."});
  const [items,employees]=await Promise.all([
    prisma.$queryRaw`SELECT t."id",t."amount",t."occurredAt",t."description",t."actorName",p."employeeId",e."fullName" AS "employeeName",p."paymentType",SUBSTRING(p."note" FROM '^Περίοδος ([0-9]{4}-[0-9]{2})') AS "month",COALESCE(p."requestKey" LIKE ${LINK_KEY+'%'},FALSE) AS "canUnlink",COALESCE(pp."status"='CLOSED',FALSE) AS "locked"
      FROM "StoreTransaction" t
      LEFT JOIN "WorkforceEmployeePayment" p ON p."sourceType"='STORE_TRANSACTION' AND p."sourceId"=t."id" AND p."storeId"=t."storeId"
      LEFT JOIN "WorkforceEmployee" e ON e."id"=p."employeeId" AND e."companyId"=t."companyId"
      LEFT JOIN "WorkforcePayrollPeriod" pp ON pp."id"=p."payrollPeriodId"
      WHERE t."companyId"=${context.company.id} AND t."storeId"=${context.store.id} AND t."type"='OTHER_EXPENSE' AND t."amount">0 AND t."supplierId" IS NULL AND t."reversedAt" IS NULL
        AND t."occurredAt">=(${month+'-01'}::date::timestamp AT TIME ZONE 'Europe/Athens') AND t."occurredAt"<((${month+'-01'}::date+INTERVAL '1 month') AT TIME ZONE 'Europe/Athens')
      ORDER BY t."occurredAt" DESC LIMIT 500`,
    prisma.workforceEmployee.findMany({where:{companyId:context.company.id,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]},select:{id:true,fullName:true,active:true},orderBy:[{active:"desc"},{fullName:"asc"}]})
  ]);
  res.json({companyId:context.company.id,storeId:context.store.id,month,employees,items:items.map(item=>({...item,amount:Number(item.amount),description:String(item.description||"").replace(/^[\s\S]*αναλαμβάνω την ευθύνη της καταχώρισης\.\s*/,"").slice(0,300)}))});
}catch(error){next(error)}});

// Say which employee and month a till expense belongs to. The till itself never changes.
router.put("/till-expenses/:transactionId/link",async(req,res,next)=>{try{
  const context=await contextFor(req),transactionId=String(req.params.transactionId),body=req.body||{};
  const employeeId=body.employeeId?String(body.employeeId):null,expected=body.expectedEmployeeId?String(body.expectedEmployeeId):null,month=linkMonth(body.month),reason=String(body.reason||"").trim();
  if(body.confirmed!==true||reason.length<3||reason.length>300)return res.status(400).json({error:"Η σύνδεση απαιτεί επιβεβαίωση και αιτιολογία."});
  if(employeeId&&(!month||!LINK_KINDS.includes(body.paymentType)))return res.status(400).json({error:"Επίλεξε εργαζόμενο, μήνα και είδος."});
  const scope={companyId:context.company.id,storeId:context.store.id};
  const result=await prisma.$transaction(async tx=>{
    await requireStaffAction(tx,req,scope.storeId,'payroll.manage');
    const [source]=await tx.$queryRaw`SELECT "id","amount","occurredAt","paymentMethod" FROM "StoreTransaction" WHERE "id"=${transactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "type"='OTHER_EXPENSE' AND "amount">0 AND "supplierId" IS NULL AND "reversedAt" IS NULL FOR SHARE`;
    if(!source)throw linkError(404,"Δεν βρέθηκε ενεργό έξοδο ταμείου στο κατάστημα.");
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"payroll-link:"+transactionId},0))`;
    const linked=await tx.workforceEmployeePayment.findMany({where:{...scope,sourceType:"STORE_TRANSACTION",sourceId:transactionId}});
    if(linked.length>1)throw linkError(409,"Το έξοδο έχει περισσότερες από μία συνδέσεις. Χρειάζεται έλεγχο.");
    const current=linked[0]||null;
    if((current?.employeeId||null)!==expected)throw linkError(409,"Η σύνδεση άλλαξε. Ανανέωσε τη λίστα.");
    const oldMonth=/^Περίοδος (\d{4}-\d{2})/.exec(current?.note||"")?.[1]||null,months=[...new Set([month,oldMonth].filter(Boolean))].map(monthBounds);
    const periods=await tx.workforcePayrollPeriod.findMany({where:{...scope,OR:[...(current?.payrollPeriodId?[{id:current.payrollPeriodId}]:[]),...months.map(([from,to])=>({periodStart:{lt:to},periodEnd:{gt:from}}))]}});
    if(periods.some(period=>period.status==="CLOSED"))throw linkError(409,"Η περίοδος μισθοδοσίας έχει κλειδώσει.");
    let employee=null,item=null;
    if(employeeId){
      employee=await tx.workforceEmployee.findFirst({where:{id:employeeId,companyId:scope.companyId,OR:[{baseStoreId:scope.storeId},{storeAccess:{some:{storeId:scope.storeId,active:true}}}]},select:{id:true,fullName:true}});
      if(!employee)throw linkError(404,"Ο εργαζόμενος δεν ανήκει στο κατάστημα.");
      const data={employeeId,paymentType:body.paymentType,amount:source.amount,payrollPeriodId:null,note:`Περίοδος ${month} · Σύνδεση εξόδου ταμείου: ${reason}`};
      item=current?await tx.workforceEmployeePayment.update({where:{id:current.id},data}):await tx.workforceEmployeePayment.create({data:{id:crypto.randomUUID(),...scope,...data,paymentDate:source.occurredAt,paymentMethod:source.paymentMethod||"CASH_SHIFT",sourceType:"STORE_TRANSACTION",sourceId:transactionId,requestKey:LINK_KEY+transactionId,createdByUserId:req.user?.id||null}});
    }else{
      if(!String(current?.requestKey||"").startsWith(LINK_KEY))throw linkError(409,"Η πληρωμή καταχωρίστηκε από το ταμείο ως μισθοδοσία. Μπορείς να αλλάξεις εργαζόμενο, όχι να την αφαιρέσεις.");
      await tx.workforceEmployeePayment.delete({where:{id:current.id}});
    }
    for(const period of periods)await syncPeriodPayments(tx,context,period,true);
    const shape=row=>row&&{employeeId:row.employeeId,paymentType:row.paymentType,amount:Number(row.amount),note:row.note};
    await audit(tx,req,{...scope,action:employeeId?(current?"WORKFORCE_EXPENSE_RELINKED":"WORKFORCE_EXPENSE_LINKED_TO_PAYROLL"):"WORKFORCE_EXPENSE_UNLINKED",entityType:"WORKFORCE_EMPLOYEE_PAYMENT",entityId:(item||current).id,before:shape(current),after:shape(item),reason});
    return {transactionId,employeeId,employeeName:employee?.fullName||null};
  });
  res.json({...result,message:employeeId?`Το έξοδο συνδέθηκε με: ${result.employeeName}. Το ταμείο δεν άλλαξε.`:"Η σύνδεση αφαιρέθηκε. Το ταμείο δεν άλλαξε."});
}catch(error){next(error)}});

export default router;
