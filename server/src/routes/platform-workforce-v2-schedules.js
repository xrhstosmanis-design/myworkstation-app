import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {audit,contextFor,employeeInclude,loadEmployee} from "./workforce-v2-access.js";
import {confirmed} from "./workforce-v2-validation.js";

const router=Router({mergeParams:true});
const dateText=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const mutableStates=["DRAFT","PREVIEWED"];
const exceptionCodes=["DOUBLE_SHIFT","HOURS_EXCEEDED","ROLE_MISMATCH","MAX_DAYS_EXCEEDED","MIN_DAYS_OFF"];
const assignmentInclude={employee:true,shiftTemplate:{include:{requiredRole:true}}};
const scheduleInclude={assignments:{include:assignmentInclude,orderBy:[{date:"asc"},{shiftTemplate:{startTime:"asc"}},{slot:"asc"}]}};
const dayStart=value=>new Date(`${value}T00:00:00.000Z`);
const iso=value=>new Date(value).toISOString().slice(0,10);
const weekStart=value=>{const date=dayStart(value),day=(date.getUTCDay()+6)%7;date.setUTCDate(date.getUTCDate()-day);return date};
const dateBefore=(date,days)=>{const next=new Date(date);next.setUTCDate(next.getUTCDate()-days);return next};
const datesInPeriod=(start,end)=>{const dates=[];for(const date=new Date(start);date<=end;date.setUTCDate(date.getUTCDate()+1))dates.push(new Date(date));return dates};
const isWeekend=date=>[0,6].includes(new Date(date).getUTCDay());
const shiftMinutes=template=>{const [sh,sm]=String(template.startTime).split(":").map(Number),[eh,em]=String(template.endTime).split(":").map(Number),value=eh*60+em-sh*60-sm;return value<=0?value+1440:value};
const warningList=assignment=>Array.isArray(assignment.warningJson)?assignment.warningJson:Array.isArray(assignment.warningJson?.warnings)?assignment.warningJson.warnings:[];
const roleSummary=role=>role?{id:role.id,name:role.name}:null;
async function publishScheduleToStoreChat(tx,req,context,schedule){
 const storeEmployees=await tx.workforceEmployee.findMany({where:{companyId:context.company.id,active:true,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]},select:{id:true,fullName:true},orderBy:{fullName:"asc"}});
 const employeeMap=new Map(storeEmployees.map(employee=>[employee.id,employee]));
 for(const assignment of schedule.assignments)if(assignment.employee&&!employeeMap.has(assignment.employee.id))employeeMap.set(assignment.employee.id,assignment.employee);
 const dates=[];for(let cursor=new Date(schedule.periodStart);cursor<=new Date(schedule.periodEnd);cursor=new Date(cursor.getTime()+86400000))dates.push(iso(cursor));
 const dateLabel=value=>new Intl.DateTimeFormat("el-GR",{weekday:"short",day:"2-digit",month:"2-digit",timeZone:"UTC"}).format(new Date(`${value}T12:00:00.000Z`));
 const sections=[...employeeMap.values()].sort((a,b)=>a.fullName.localeCompare(b.fullName,"el")).map(employee=>{
   const employeeRows=schedule.assignments.filter(row=>row.employeeId===employee.id);
   const dayLines=dates.map(date=>{const rows=employeeRows.filter(row=>iso(row.date)===date);return rows.length?`${dateLabel(date)} · ${rows.map(row=>`${row.shiftTemplate.name} ${row.shiftTemplate.startTime}–${row.shiftTemplate.endTime}`).join(" / ")}`:`${dateLabel(date)} · ΡΕΠΟ`});
   return [`👤 ${employee.fullName}`,...dayLines].join("\n");
 });
 const body=[`📅 Νέο πρόγραμμα προσωπικού · ${context.store.name}`,`${iso(schedule.periodStart)} – ${iso(schedule.periodEnd)}`,"ΑΝΑ ΕΡΓΑΖΟΜΕΝΟ","",...sections].join("\n\n").slice(0,5000),id=`chat-workforce-${schedule.id}-v${schedule.version}`;
 await tx.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "StoreChatMessage" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"senderId" TEXT NOT NULL,"category" TEXT NOT NULL DEFAULT \'GENERAL\',"body" TEXT NOT NULL,"important" BOOLEAN NOT NULL DEFAULT false,"pinned" BOOLEAN NOT NULL DEFAULT false,"completed" BOOLEAN NOT NULL DEFAULT false,"createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMP NOT NULL DEFAULT NOW())');
 await tx.$executeRaw`INSERT INTO "StoreChatMessage" ("id","companyId","storeId","senderId","category","body","important","createdAt","updatedAt") VALUES (${id},${context.company.id},${context.store.id},${req.user.id},'SHIFT',${body},true,NOW(),NOW()) ON CONFLICT ("id") DO NOTHING`;
 return id
}
const serialize=schedule=>({...schedule,periodStart:iso(schedule.periodStart),periodEnd:iso(schedule.periodEnd),assignments:schedule.assignments.map(item=>({...item,date:iso(item.date),employee:item.employee?{id:item.employee.id,fullName:item.employee.fullName}:null,shiftTemplate:{id:item.shiftTemplate.id,name:item.shiftTemplate.name,category:item.shiftTemplate.category,startTime:item.shiftTemplate.startTime,endTime:item.shiftTemplate.endTime,minimumPeople:item.shiftTemplate.minimumPeople,maximumPeople:item.shiftTemplate.maximumPeople,requiredRole:roleSummary(item.shiftTemplate.requiredRole)}}))});

const assertMutable=schedule=>{if(!mutableStates.includes(schedule.status))throw Object.assign(new Error("Το πρόγραμμα δεν είναι πρόχειρο ή σε προεπισκόπηση. Για αλλαγή δημοσιευμένου προγράμματος δημιουργείται νέα έκδοση."),{status:409})};
export async function readWorkforceScheduleForValidation(context,id,{db=prisma}={}){const prisma=db;const item=await prisma.workforceSchedule.findFirst({where:{id:String(id),companyId:context.company.id,storeId:context.store.id},include:scheduleInclude});if(!item)throw Object.assign(new Error("Δεν βρέθηκε πρόγραμμα Workforce v2."),{status:404});return item}
const loadSchedule=(context,id)=>readWorkforceScheduleForValidation(context,id);

function assertVersion(schedule,version){if(Number(version)!==Number(schedule.version))throw Object.assign(new Error("Το πρόγραμμα άλλαξε από άλλο χρήστη. Κάνε ανανέωση πριν συνεχίσεις."),{status:409})}
function addFinding(list,{ruleCode,message,severity="APPROVAL_REQUIRED",assignmentId=null,employeeId=null,date=null}){list.push({ruleCode,message,severity,assignmentId,employeeId,date:date?iso(date):null})}
function activeRules(employee,date){return (employee.rules||[]).filter(rule=>rule.active&&(!rule.validFrom||rule.validFrom<=date)&&(!rule.validTo||rule.validTo>=date))}
function availabilityError(employee,template,date){
  const category=template.category;
  if(!employee.active)return "Ο εργαζόμενος είναι ανενεργός.";
  if(isWeekend(date)&&!employee.worksWeekend)return "Ο εργαζόμενος δεν είναι διαθέσιμος Σαββατοκύριακο.";
  if(category==="MORNING"&&!employee.worksMorning)return "Ο εργαζόμενος δεν είναι διαθέσιμος για πρωινή βάρδια.";
  if(category==="AFTERNOON"&&!employee.worksAfternoon)return "Ο εργαζόμενος δεν είναι διαθέσιμος για απογευματινή βάρδια.";
  if(category==="NIGHT"&&!employee.worksNight)return "Ο εργαζόμενος δεν είναι διαθέσιμος για νυχτερινή βάρδια.";
  return null;
}
function ruleBlockingError(employee,template,date){
  for(const rule of activeRules(employee,date)){
    if(rule.ruleType==="NO_WEEKEND"&&isWeekend(date))return "Ο κανόνας εργαζομένου αποκλείει εργασία Σαββατοκύριακο.";
    if(rule.ruleType==="ONLY_MORNING"&&template.category!=="MORNING")return "Ο κανόνας εργαζομένου επιτρέπει μόνο πρωινή βάρδια.";
    if(rule.ruleType==="ONLY_AFTERNOON"&&template.category!=="AFTERNOON")return "Ο κανόνας εργαζομένου επιτρέπει μόνο απογευματινή βάρδια.";
    if(rule.ruleType==="ONLY_NIGHT"&&template.category!=="NIGHT")return "Ο κανόνας εργαζομένου επιτρέπει μόνο νυχτερινή βάρδια.";
  }
  return null;
}
const scopedEmployee=context=>({companyId:context.company.id,active:true,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true,canSchedule:true}}}]});
async function loadEmployeeForAssignment(context,employeeId,db=prisma){
  if(context.requestUser?.staffAccess===true){
    const employee=await db.workforceEmployee.findFirst({where:{id:employeeId,...scopedEmployee(context)},include:employeeInclude});
    if(!employee)throw Object.assign(new Error("Ο εργαζόμενος δεν είναι διαθέσιμος στο κατάστημα."),{status:404});
    return employee;
  }
  return loadEmployee({user:context.requestUser,params:{companyId:context.company.id,storeId:context.store.id}},context,employeeId)}
async function assignmentChecks(context,{schedule,employeeId,template,date,excludeId=null,employee:known=null},prismaDb=prisma){
  const prisma=prismaDb;
  if(!employeeId)return {warnings:[]};
  const employee=known||await loadEmployeeForAssignment(context,employeeId,prisma);
  const access=employee.baseStoreId===context.store.id||employee.storeAccess.some(row=>row.storeId===context.store.id&&row.active&&row.canSchedule);
  if(!access)throw Object.assign(new Error("Ο εργαζόμενος δεν έχει δικαίωμα προγραμματισμού στο επιλεγμένο κατάστημα."),{status:409});
  const availability=availabilityError(employee,template,date)||ruleBlockingError(employee,template,date);
  if(availability)throw Object.assign(new Error(availability),{status:409});
  const leave=await prisma.workforceLeaveRequest.findFirst({where:{companyId:context.company.id,employeeId,status:"APPROVED",startDate:{lte:date},endDate:{gte:date}}});
  if(leave)throw Object.assign(new Error("Ο εργαζόμενος έχει εγκεκριμένη άδεια, ρεπό ή απουσία την επιλεγμένη ημέρα."),{status:409});
  const rows=await prisma.workforceScheduleAssignment.findMany({where:{employeeId,date,...(excludeId?{NOT:{id:excludeId}}:{})},include:{shiftTemplate:true,schedule:true}});
  const active=rows.filter(row=>row.schedule.status!=="SUPERSEDED"),warnings=[];
  if(active.length)addFinding(warnings,{ruleCode:"DOUBLE_SHIFT",message:"Ο εργαζόμενος έχει ήδη βάρδια την ίδια ημέρα.",employeeId,date});
  if(template.requiredRoleId&&!employee.roleAssignments.some(row=>row.roleId===template.requiredRoleId))addFinding(warnings,{ruleCode:"ROLE_MISMATCH",message:"Ο εργαζόμενος δεν έχει τον απαιτούμενο ρόλο για τη βάρδια.",employeeId,date});
  const dailyMinutes=active.reduce((sum,row)=>sum+shiftMinutes(row.shiftTemplate),shiftMinutes(template));
  if(dailyMinutes>480)addFinding(warnings,{ruleCode:"HOURS_EXCEEDED",message:`Η ανάθεση δημιουργεί ${Math.round(dailyMinutes/6)/10} ώρες εργασίας την ίδια ημέρα.`,employeeId,date});
  const previousNight=await prisma.workforceScheduleAssignment.findFirst({where:{employeeId,date:dateBefore(date,1),shiftTemplate:{category:"NIGHT"},schedule:{status:{not:"SUPERSEDED"}}},select:{id:true}});
  if(template.category==="MORNING"&&previousNight&&activeRules(employee,date).some(rule=>rule.ruleType==="NO_MORNING_AFTER_NIGHT"))throw Object.assign(new Error("Ο κανόνας εργαζομένου δεν επιτρέπει πρωινή βάρδια μετά από νυχτερινή."),{status:409});
  const sameShift=await prisma.workforceScheduleAssignment.findMany({where:{scheduleId:schedule.id,date,shiftTemplateId:template.id,...(excludeId?{NOT:{id:excludeId}}:{})},include:{employee:{include:{rules:true}}}});
  const incompatible=activeRules(employee,date).some(rule=>rule.ruleType==="INCOMPATIBLE_EMPLOYEE"&&sameShift.some(row=>row.employeeId===rule.relatedEmployeeId))||sameShift.some(row=>row.employee&&activeRules(row.employee,date).some(rule=>rule.ruleType==="INCOMPATIBLE_EMPLOYEE"&&rule.relatedEmployeeId===employee.id));
  if(incompatible)throw Object.assign(new Error("Ο κανόνας εργαζομένου δεν επιτρέπει τα δύο άτομα στην ίδια βάρδια."),{status:409});
  const start=weekStart(iso(date)),end=new Date(start.getTime()+7*86400000);
  const weeklyRows=await prisma.workforceScheduleAssignment.findMany({where:{employeeId,date:{gte:start,lt:end},schedule:{status:{not:"SUPERSEDED"}},...(excludeId?{NOT:{id:excludeId}}:{})},include:{shiftTemplate:true}});
  const weeklyHours=weeklyRows.reduce((sum,row)=>sum+shiftMinutes(row.shiftTemplate),shiftMinutes(template))/60;
  const weeklyDays=new Set([...weeklyRows.map(row=>iso(row.date)),iso(date)]).size;
  const maxRule=activeRules(employee,date).find(rule=>rule.ruleType==="MAX_HOURS_PER_WEEK"),maxHours=Number(maxRule?.valueJson?.hours||employee.maxHoursPerWeek||0);
  if(maxHours>0&&weeklyHours>maxHours)addFinding(warnings,{ruleCode:"HOURS_EXCEEDED",message:`Η εβδομάδα φτάνει ${weeklyHours.toFixed(1)} ώρες, πάνω από το όριο ${maxHours}.`,employeeId,date});
  if(employee.maxDaysPerWeek&&weeklyDays>employee.maxDaysPerWeek)addFinding(warnings,{ruleCode:"MAX_DAYS_EXCEEDED",message:`Ο εργαζόμενος προγραμματίζεται ${weeklyDays} ημέρες, πάνω από το όριο ${employee.maxDaysPerWeek}.`,employeeId,date});
  return {warnings};
}
export async function readWorkforceScheduleValidation(context,schedule,{db=prisma,employeeLoader=loadEmployeeForAssignment}={}){
 const prisma=db;
  const findings=[],assignments=schedule.assignments||[],byShift=new Map();
  for(const assignment of assignments){
    const key=`${iso(assignment.date)}:${assignment.shiftTemplateId}`,rows=byShift.get(key)||[];rows.push(assignment);byShift.set(key,rows);
    if(!assignment.employeeId)addFinding(findings,{ruleCode:"UNCOVERED_SHIFT",message:`Η βάρδια «${assignment.shiftTemplate.name}» έχει κενή θέση.`,severity:"ERROR",assignmentId:assignment.id,date:assignment.date});
    if(assignment.warningState==="NEEDS_APPROVAL")for(const warning of warningList(assignment))addFinding(findings,{...warning,severity:"APPROVAL_REQUIRED",assignmentId:assignment.id,employeeId:assignment.employeeId,date:assignment.date});
  }
  const templates=await prisma.workforceShiftTemplate.findMany({where:{companyId:context.company.id,storeId:context.store.id,active:true},include:{requiredRole:true},orderBy:{startTime:"asc"}});
  for(const date of datesInPeriod(schedule.periodStart,schedule.periodEnd))for(const template of templates){
    const rows=byShift.get(`${iso(date)}:${template.id}`)||[],covered=rows.filter(row=>row.employeeId).length;
    if(covered<template.minimumPeople)addFinding(findings,{ruleCode:"SHIFT_COVERAGE",message:`Η βάρδια «${template.name}» χρειάζεται ${template.minimumPeople} άτομα και έχει ${covered}.`,severity:"ERROR",date});
    if(template.maximumPeople&&covered>template.maximumPeople)addFinding(findings,{ruleCode:"SHIFT_CAPACITY",message:`Η βάρδια «${template.name}» υπερβαίνει το όριο ${template.maximumPeople} ατόμων.`,severity:"APPROVAL_REQUIRED",date:rows[0].date});
    for(const row of rows.filter(item=>item.employeeId)){
      const employee=await employeeLoader(context,row.employeeId);
      if(activeRules(employee,row.date).some(rule=>rule.ruleType==="NEVER_ALONE")&&covered<2)addFinding(findings,{ruleCode:"NEVER_ALONE",message:`Ο κανόνας του/της ${employee.fullName} δεν επιτρέπει να μείνει μόνος/μόνη στη βάρδια.`,severity:"ERROR",assignmentId:row.id,employeeId:row.employeeId,date:row.date});
      const minDaysOff=activeRules(employee,row.date).find(rule=>rule.ruleType==="MIN_DAYS_OFF");
      if(minDaysOff){const start=weekStart(iso(row.date)),end=new Date(start.getTime()+7*86400000),weekRows=assignments.filter(item=>item.employeeId===employee.id&&item.date>=start&&item.date<end),days=new Set(weekRows.map(item=>iso(item.date))).size,required=Number(minDaysOff.valueJson?.days||0);if(required&&7-days<required)addFinding(findings,{ruleCode:"MIN_DAYS_OFF",message:`Ο/Η ${employee.fullName} έχει ${7-days} ρεπό αντί για ${required}.`,severity:"APPROVAL_REQUIRED",assignmentId:row.id,employeeId:employee.id,date:row.date})}
    }
  }
  return {findings,errors:findings.filter(item=>item.severity==="ERROR"),approvals:findings.filter(item=>item.severity==="APPROVAL_REQUIRED")};
}

const scheduleValidation=(context,schedule)=>readWorkforceScheduleValidation(context,schedule);

function aiNorm(value){return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("el-GR")}
function aiMention(text,name){const parts=aiNorm(name).split(/\s+/).filter(x=>x.length>2);return parts.some(x=>aiNorm(text).includes(x))}
function aiDays(text){const names=[["ΔΕΥΤΕΡ","MON"],["ΤΡΙΤ","TUE"],["ΤΕΤΑΡΤ","WED"],["ΠΕΜΠΤ","THU"],["ΠΑΡΑΣΚΕΥ","FRI"],["ΣΑΒΒΑΤ","SAT"],["ΚΥΡΙΑΚ","SUN"]];return names.filter(([x])=>aiNorm(text).includes(x)).map(([,x])=>x)}
function addDaysIso(start,index){const d=dayStart(start);d.setUTCDate(d.getUTCDate()+index);return iso(d)}
function buildAiProposal({instruction,periodStart,employees,templates}){
 const text=aiNorm(instruction),days=[0,1,2,3,4,5,6].map(i=>addDaysIso(periodStart,i)),dayCodes=["MON","TUE","WED","THU","FRI","SAT","SUN"],blocked=new Map(),preferences=[];
 for(const e of employees){const mentioned=aiMention(instruction,e.fullName);if(!mentioned)continue;const sentence=instruction.split(/[.\n]/).find(x=>aiMention(x,e.fullName))||instruction,ds=aiDays(sentence);if(aiNorm(sentence).includes("ΡΕΠΟ")||aiNorm(sentence).includes("ΑΔΕΙΑ"))for(const d of ds){const idx=dayCodes.indexOf(d);if(idx>=0)blocked.set(`${e.id}:${days[idx]}`,true)};if(aiNorm(sentence).includes("ΜΟΝΟ ΠΡΩ"))preferences.push({employeeId:e.id,category:"MORNING"});if(aiNorm(sentence).includes("ΜΟΝΟ ΑΠΟΓ"))preferences.push({employeeId:e.id,category:"AFTERNOON"});if(aiNorm(sentence).includes("ΜΟΝΟ ΝΥΧ")||aiNorm(sentence).includes("ΜΟΝΟ ΒΡΑ"))preferences.push({employeeId:e.id,category:"NIGHT"});}
 const counts=new Map(employees.map(e=>[e.id,0])),assignments=[],warnings=[];
 for(const date of days){for(const t of templates){const slots=Math.max(1,Number(t.minimumPeople||1));for(let slot=1;slot<=slots;slot++){const candidates=employees.filter(e=>!blocked.get(`${e.id}:${date}`)&&!e.leaveRequests?.some(l=>l.status==="APPROVED"&&iso(l.startDate)<=date&&iso(l.endDate)>=date)).filter(e=>t.category==="MORNING"?e.worksMorning:t.category==="AFTERNOON"?e.worksAfternoon:t.category==="NIGHT"?e.worksNight:true).filter(e=>!preferences.some(p=>p.employeeId===e.id&&p.category!==t.category)).sort((a,b)=>(counts.get(a.id)||0)-(counts.get(b.id)||0));const chosen=candidates[0];if(chosen){assignments.push({date,shiftTemplateId:t.id,shiftName:t.name,category:t.category,startTime:t.startTime,endTime:t.endTime,slot,employeeId:chosen.id,employeeName:chosen.fullName});counts.set(chosen.id,(counts.get(chosen.id)||0)+1)}else{assignments.push({date,shiftTemplateId:t.id,shiftName:t.name,category:t.category,startTime:t.startTime,endTime:t.endTime,slot,employeeId:null,employeeName:null});warnings.push({date,shiftTemplateId:t.id,message:`Ακάλυπτη θέση ${t.name} · θέση ${slot}`})}}}}
 return {assignments,warnings,summary:[...counts.entries()].map(([employeeId,days])=>({employeeId,employeeName:employees.find(e=>e.id===employeeId)?.fullName||employeeId,workDays:days}))};
}

router.post("/ai/apply",async(req,res,next)=>{try{
 const context=await contextFor(req),body=z.object({periodStart:dateText,instruction:z.string().trim().min(5).max(8000),assignments:z.array(z.object({date:dateText,shiftTemplateId:z.string().min(1),slot:z.number().int().min(1),employeeId:z.string().nullable()})).min(1),confirmed:z.literal(true),reason:z.string().trim().min(3).max(500)}).parse(req.body||{});context.requestUser=req.user;
 const start=weekStart(body.periodStart),end=new Date(start.getTime()+6*86400000);
 for(const assignment of body.assignments){const date=dayStart(assignment.date);if(date<start||date>end)throw Object.assign(new Error("Η πρόταση AI περιέχει ημέρα εκτός της επιλεγμένης εβδομάδας. Δημιούργησε ξανά την προεπισκόπηση."),{status:409});}
 const [allowedEmployees,allowedTemplates]=await Promise.all([
  prisma.workforceEmployee.findMany({where:{companyId:context.company.id,active:true,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true,canSchedule:true}}}]},select:{id:true}}),
  prisma.workforceShiftTemplate.findMany({where:{companyId:context.company.id,storeId:context.store.id,active:true},select:{id:true}})
 ]),employeeIds=new Set(allowedEmployees.map(item=>item.id)),templateIds=new Set(allowedTemplates.map(item=>item.id));
 if(body.assignments.some(item=>item.employeeId&&!employeeIds.has(item.employeeId)))throw Object.assign(new Error("Η πρόταση AI περιέχει εργαζόμενο που δεν είναι πλέον διαθέσιμος στο κατάστημα. Δημιούργησε ξανά την προεπισκόπηση."),{status:409});
 if(body.assignments.some(item=>!templateIds.has(item.shiftTemplateId)))throw Object.assign(new Error("Η πρόταση AI περιέχει ανενεργή βάρδια. Δημιούργησε ξανά την προεπισκόπηση."),{status:409});
 const created=await prisma.$transaction(async tx=>{const latest=await tx.workforceSchedule.findFirst({where:{storeId:context.store.id,periodStart:start,periodEnd:end},select:{version:true},orderBy:{version:"desc"}}),version=(latest?.version||0)+1;const schedule=await tx.workforceSchedule.create({data:{companyId:context.company.id,storeId:context.store.id,periodType:"WEEK",periodStart:start,periodEnd:end,status:"DRAFT",version,createdByUserId:req.user.id}});for(const a of body.assignments){if(!a.employeeId)continue;await tx.workforceScheduleAssignment.create({data:{scheduleId:schedule.id,date:dayStart(a.date),employeeId:a.employeeId,shiftTemplateId:a.shiftTemplateId,slot:a.slot,note:"AI Scheduler draft"}})}await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_AI_SCHEDULE_DRAFT_CREATED",entityType:"WORKFORCE_SCHEDULE",entityId:schedule.id,after:{periodStart:iso(start),instruction:body.instruction,assignments:body.assignments.filter(a=>a.employeeId).length,version},reason:body.reason});return schedule});
 const schedule=await loadSchedule(context,created.id),validation=await scheduleValidation(context,schedule);res.status(201).json({item:serialize(schedule),validation,message:"Το AI preview αποθηκεύτηκε ως DRAFT. Δεν δημοσιεύτηκε."});
}catch(error){next(error)}});

router.post("/ai/interpret",async(req,res,next)=>{try{
 const context=await contextFor(req),body=z.object({instruction:z.string().trim().min(5).max(8000),periodStart:dateText,conversation:z.array(z.object({role:z.enum(["USER","ASSISTANT"]),text:z.string().max(8000)})).max(30).default([])}).parse(req.body||{});
 const normalizedPeriodStart=iso(weekStart(body.periodStart));
 const employees=await prisma.workforceEmployee.findMany({where:{companyId:context.company.id,active:true,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true,canSchedule:true}}}]},include:{rules:true,leaveRequests:{where:{status:"APPROVED",endDate:{gte:dayStart(normalizedPeriodStart)}}}}});
 const templates=await prisma.workforceShiftTemplate.findMany({where:{companyId:context.company.id,storeId:context.store.id,active:true},orderBy:{startTime:"asc"}});
 const permanentRules=employees.map(e=>({employeeId:e.id,name:e.fullName,maxDaysPerWeek:e.maxDaysPerWeek,maxHoursPerWeek:e.maxHoursPerWeek,minimumDaysOff:e.minimumDaysOff,availability:{morning:e.worksMorning,afternoon:e.worksAfternoon,night:e.worksNight,weekend:e.worksWeekend},rules:(e.rules||[]).filter(r=>r.active).map(r=>({type:r.ruleType,value:r.valueJson,relatedEmployeeId:r.relatedEmployeeId})),approvedLeave:(e.leaveRequests||[]).map(l=>({type:l.leaveType,start:iso(l.startDate),end:iso(l.endDate)}))}));
 const proposal=buildAiProposal({instruction:body.instruction,periodStart:normalizedPeriodStart,employees,templates});res.json({mode:"PREVIEW_ONLY",periodStart:normalizedPeriodStart,instruction:body.instruction,conversation:body.conversation,context:{store:{id:context.store.id,name:context.store.name},employees:permanentRules,shiftTemplates:templates.map(t=>({id:t.id,name:t.name,category:t.category,startTime:t.startTime,endTime:t.endTime,minimumPeople:t.minimumPeople,maximumPeople:t.maximumPeople}))},proposal,nextStep:"USER_REVIEW",message:"Δημιουργήθηκε structured preview από τα πραγματικά δεδομένα Workforce. Δεν γράφτηκε καμία βάρδια. Έλεγξε το πρόγραμμα και γράψε διορθώσεις πριν από έγκριση."});
}catch(error){next(error)}});

router.get("/",async(req,res,next)=>{try{
  const context=await contextFor(req),delegated=req.user?.staffAccess===true;
  const q=z.object({from:dateText.optional(),to:dateText.optional(),status:z.string().optional()}).parse(req.query||{});
  const employeeScope={companyId:context.company.id,OR:[{baseStoreId:context.store.id},{storeAccess:{some:{storeId:context.store.id,active:true}}}]};
  const canApproveException=delegated&&req.staffGrant?.capabilities?.includes("schedule.approve-exception");
  const selection={
    id:true,companyId:true,storeId:true,periodStart:true,periodEnd:true,periodType:true,status:true,version:true,approvedAt:true,publishedAt:true,createdAt:true,updatedAt:true,
    assignments:{where:{shiftTemplate:{companyId:context.company.id,storeId:context.store.id},OR:[{employeeId:null},{employee:employeeScope}]},select:{
      id:true,date:true,employeeId:true,shiftTemplateId:true,slot:true,status:true,warningState:true,...(canApproveException?{warningJson:true}:{}),
      employee:{select:{id:true,fullName:true}},
      shiftTemplate:{select:{id:true,name:true,category:true,startTime:true,endTime:true,minimumPeople:true,maximumPeople:true,requiredRole:{select:{id:true,name:true}}}}
    },orderBy:[{date:'asc'},{shiftTemplate:{startTime:'asc'}},{slot:'asc'}]}
  };
  const items=await prisma.workforceSchedule.findMany({where:{companyId:context.company.id,storeId:context.store.id,...(q.from?{periodEnd:{gte:dayStart(q.from)}}:{}),...(q.to?{periodStart:{lte:new Date(`${q.to}T23:59:59.999Z`)}}:{}),...(q.status?{status:q.status}:{})},...(delegated?{select:selection}:{include:scheduleInclude}),orderBy:[{periodStart:"desc"},{version:"desc"}],take:100});
  if(delegated)await requireStaffGrant(prisma,req.user,context.store.id,'schedule.read');
  const result=items.map(serialize);
  if(canApproveException){
    await requireStaffGrant(prisma,req.user,context.store.id,"schedule.approve-exception");
    for(const schedule of result)for(const assignment of schedule.assignments){
      const codes=[...new Set(warningList(assignment).map(warning=>warning.ruleCode))].filter(code=>exceptionCodes.includes(code));
      assignment.warningJson={warnings:codes.map(ruleCode=>({ruleCode})),
        approvedRuleCodes:codes.filter(code=>assignment.warningJson?.approvedRuleCodes?.includes(code))};
    }
  }
  res.json({...(delegated?{companyId:context.company.id,storeId:context.store.id}:{}),items:result});
}catch(error){next(error)}});

// 01/01/2027: ολόκληρη εβδομάδα μαζί (Claude). Κάθε βάρδια περνά από τους ίδιους ελέγχους με την οθόνη
// (διαθεσιμότητα, κανόνες, άδειες, ώρες, κάλυψη). Γράφονται όλες ή καμία. Με dryRun δεν μένει τίποτα στη βάση.
const weekBody=z.object({periodStart:dateText,assignments:z.array(z.object({date:dateText,shiftTemplateId:z.string().min(1).max(180),employeeId:z.string().min(1).max(180)}).strict()).min(1).max(400),
  publish:z.boolean().default(false),replace:z.boolean().default(false),approveWarnings:z.boolean().default(false),dryRun:z.boolean().default(false),confirmed,reason:z.string().trim().min(3).max(500)}).strict();
class WeekPreview extends Error{constructor(result){super("preview");this.result=result}}
router.post("/week",async(req,res,next)=>{try{
  const context=await contextFor(req);context.requestUser=req.user;
  if(req.user?.staffAccess===true||(!["SUPER_ADMIN","OWNER"].includes(req.user?.role)&&req.user?.platformRole!=="SUPER_ADMIN"))
    throw Object.assign(new Error("Ολόκληρο πρόγραμμα εβδομάδας καταχωρεί μόνο ο Ιδιοκτήτης ή ο Super Admin."),{status:403});
  const body=weekBody.parse(req.body||{}),start=weekStart(body.periodStart),end=new Date(start.getTime()+6*86400000),scope={companyId:context.company.id,storeId:context.store.id};
  if(!Number.isFinite(+start))throw Object.assign(new Error("Μη έγκυρη εβδομάδα."),{status:400});
  const [employees,templates]=await Promise.all([
    prisma.workforceEmployee.findMany({where:scopedEmployee(context),include:employeeInclude}),
    prisma.workforceShiftTemplate.findMany({where:{...scope,active:true},include:{requiredRole:true}})
  ]),people=new Map(employees.map(row=>[row.id,row])),shifts=new Map(templates.map(row=>[row.id,row])),seen=new Set();
  for(const item of body.assignments){
    const date=dayStart(item.date),key=`${item.date}:${item.shiftTemplateId}:${item.employeeId}`;
    if(!Number.isFinite(+date)||iso(date)!==item.date||date<start||date>end)throw Object.assign(new Error("Υπάρχει βάρδια εκτός της επιλεγμένης εβδομάδας."),{status:400});
    if(!people.has(item.employeeId))throw Object.assign(new Error("Υπάρχει εργαζόμενος που δεν είναι ενεργός ή δεν προγραμματίζεται σε αυτό το κατάστημα."),{status:409});
    if(!shifts.has(item.shiftTemplateId))throw Object.assign(new Error("Υπάρχει βάρδια που δεν είναι ενεργή στο κατάστημα."),{status:409});
    if(seen.has(key))throw Object.assign(new Error("Ο ίδιος εργαζόμενος υπάρχει δύο φορές στην ίδια βάρδια."),{status:400});
    seen.add(key);
  }
  const ordered=[...body.assignments].sort((a,b)=>a.date.localeCompare(b.date)||shifts.get(a.shiftTemplateId).startTime.localeCompare(shifts.get(b.shiftTemplateId).startTime));
  const run=()=>prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"workforce-schedule:"+context.store.id},0))`;
    const existing=await tx.workforceSchedule.findMany({where:{...scope,periodStart:{lte:end},periodEnd:{gte:start},status:{in:["DRAFT","PREVIEWED","APPROVED","PUBLISHED"]}},orderBy:{version:"desc"}});
    if(existing.some(row=>+row.periodStart!==+start||+row.periodEnd!==+end))throw Object.assign(new Error("Υπάρχει πρόγραμμα άλλης περιόδου που καλύπτει αυτή την εβδομάδα. Άλλαξέ το από το Workforce."),{status:409});
    if(existing.length&&!body.replace)throw Object.assign(new Error("Υπάρχει ήδη πρόγραμμα για αυτή την εβδομάδα."),{status:409,code:"SCHEDULE_EXISTS"});
    // Πρόχειρο δεν κατεβάζει ποτέ δημοσιευμένο: το προσωπικό θα έμενε χωρίς πρόγραμμα.
    if(!body.publish&&existing.some(row=>row.status==="PUBLISHED"))throw Object.assign(new Error("Το πρόγραμμα της εβδομάδας είναι δημοσιευμένο. Αλλάζει μόνο με νέα δημοσίευση."),{status:409,code:"SCHEDULE_PUBLISHED"});
    for(const row of existing){
      await tx.workforceSchedule.update({where:{id:row.id},data:{status:"SUPERSEDED"}});
      await audit(tx,req,{...scope,action:"WORKFORCE_SCHEDULE_SUPERSEDED",entityType:"WORKFORCE_SCHEDULE",entityId:row.id,before:row,after:{status:"SUPERSEDED"},reason:body.reason});
    }
    const latest=await tx.workforceSchedule.findFirst({where:{storeId:context.store.id,periodStart:start,periodEnd:end},select:{version:true},orderBy:{version:"desc"}});
    const schedule=await tx.workforceSchedule.create({data:{...scope,periodStart:start,periodEnd:end,periodType:"WEEK",version:(latest?.version||0)+1,createdByUserId:req.user.id}});
    const slots=new Map(),blocked=[],warnings=[];
    for(const item of ordered){
      const template=shifts.get(item.shiftTemplateId),employee=people.get(item.employeeId),date=dayStart(item.date);
      let checks;
      try{checks=await assignmentChecks(context,{schedule,employeeId:employee.id,template,date,employee},tx)}
      catch(error){if(![404,409].includes(error?.status))throw error;blocked.push({...item,message:error.message});continue}
      const key=`${item.date}:${template.id}`,slot=(slots.get(key)||0)+1;slots.set(key,slot);
      for(const warning of checks.warnings)warnings.push({...item,ruleCode:warning.ruleCode,message:warning.message});
      const approved=body.publish&&body.approveWarnings&&checks.warnings.length>0;
      await tx.workforceScheduleAssignment.create({data:{scheduleId:schedule.id,date,shiftTemplateId:template.id,employeeId:employee.id,slot,
        warningState:!checks.warnings.length?"OK":approved?"APPROVED_EXCEPTION":"NEEDS_APPROVAL",
        ...(checks.warnings.length?{warningJson:approved?{warnings:checks.warnings,approvedRuleCodes:[...new Set(checks.warnings.map(row=>row.ruleCode))],approvedBy:req.user.id,approvedAt:new Date().toISOString(),reason:body.reason}:checks.warnings}:{})}});
    }
    const draft=await readWorkforceScheduleForValidation(context,schedule.id,{db:tx});
    const validation=await readWorkforceScheduleValidation(context,draft,{db:tx,employeeLoader:async(_,id)=>people.get(id)});
    const plain=row=>({ruleCode:row.ruleCode,message:row.message,date:row.date,employeeId:row.employeeId}),unique=rows=>[...new Map(rows.map(row=>[JSON.stringify(row),row])).values()];
    const result={blocked,warnings,errors:unique(validation.errors.map(plain)),approvals:unique(validation.approvals.map(plain)),replaces:existing.map(row=>({status:row.status,version:row.version}))};
    if(body.dryRun)throw new WeekPreview({...result,canSave:!blocked.length,canPublish:!blocked.length&&!result.errors.length&&!result.approvals.length});
    if(blocked.length)throw Object.assign(new Error(`${blocked.length} βάρδιες δεν επιτρέπονται: ${blocked[0].message} Δεν αποθηκεύτηκε τίποτα.`),{status:409});
    await audit(tx,req,{...scope,action:"WORKFORCE_SCHEDULE_CREATED",entityType:"WORKFORCE_SCHEDULE",entityId:draft.id,after:draft,reason:body.reason});
    if(!body.publish)return {item:draft,...result};
    if(result.errors.length||result.approvals.length)throw Object.assign(new Error(`Δεν δημοσιεύεται: ${(result.errors[0]||result.approvals[0]).message} Δεν αποθηκεύτηκε τίποτα.`),{status:409});
    const now=new Date(),item=await tx.workforceSchedule.update({where:{id:draft.id},data:{status:"PUBLISHED",approvedByUserId:req.user.id,approvedAt:now,publishedAt:now,lockedAt:now},include:scheduleInclude});
    await audit(tx,req,{...scope,action:"WORKFORCE_SCHEDULE_PUBLISHED",entityType:"WORKFORCE_SCHEDULE",entityId:item.id,before:{status:"DRAFT"},after:item,reason:body.reason});
    await publishScheduleToStoreChat(tx,req,context,item);
    return {item,...result};
  },{timeout:30000,maxWait:10000});
  try{const {item,...result}=await run();res.status(201).json({schedule:{id:item.id,status:item.status,version:item.version,periodStart:iso(item.periodStart),periodEnd:iso(item.periodEnd),assignments:item.assignments.length},...result})}
  catch(error){if(error instanceof WeekPreview)return res.json({dryRun:true,periodStart:iso(start),periodEnd:iso(end),...error.result});throw error}
}catch(error){if(String(error?.code||"").startsWith("SCHEDULE_"))return res.status(error.status).json({error:error.message,code:error.code});next(error)}});

router.get("/editor-options",async(req,res,next)=>{try{
  const context=await contextFor(req);
  if(req.user?.staffAccess!==true)return res.sendStatus(404);
  const [employees,shiftTemplates]=await Promise.all([
    prisma.workforceEmployee.findMany({where:scopedEmployee(context),select:{id:true,fullName:true,active:true},orderBy:{fullName:"asc"}}),
    prisma.workforceShiftTemplate.findMany({where:{companyId:context.company.id,storeId:context.store.id,active:true},select:{id:true,name:true,startTime:true,endTime:true,active:true},orderBy:{startTime:"asc"}})
  ]);
  await requireStaffGrant(prisma,req.user,context.store.id,"schedule.edit");
  res.json({companyId:context.company.id,storeId:context.store.id,employees,shiftTemplates});
}catch(error){next(error)}});
router.get("/:scheduleId/validation",async(req,res,next)=>{try{const context=await contextFor(req);context.requestUser=req.user;res.json(await scheduleValidation(context,await loadSchedule(context,req.params.scheduleId)));}catch(error){next(error)}});
router.post("/",async(req,res,next)=>{try{
  const context=await contextFor(req);context.requestUser=req.user;const body=z.object({periodStart:dateText,periodType:z.enum(["WEEK","MONTH"]).default("WEEK"),notes:z.string().trim().max(1000).optional().nullable(),confirmed,reason:z.string().trim().min(3).max(500)}).parse(req.body||{});
  const start=body.periodType==="WEEK"?weekStart(body.periodStart):dayStart(`${body.periodStart.slice(0,7)}-01`),end=new Date(start);if(body.periodType==="WEEK")end.setUTCDate(end.getUTCDate()+6);else end.setUTCMonth(end.getUTCMonth()+1,0);
  if(!Number.isFinite(+start)||!Number.isFinite(+end))return res.status(400).json({error:"Μη έγκυρη περίοδος προγράμματος."});
  if(req.user?.staffAccess===true){
    const storeScope={companyId:context.company.id,storeId:context.store.id};
    const created=await prisma.$transaction(async tx=>{
      await requireStaffGrant(tx,req.user,context.store.id,"schedule.create");
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"workforce-schedule:"+context.store.id},0))`;
      const active=await tx.workforceSchedule.findFirst({where:{
        ...storeScope,periodStart:{lte:end},periodEnd:{gte:start},status:{in:["DRAFT","PREVIEWED","APPROVED","PUBLISHED"]}
      },select:{id:true}});
      if(active)throw Object.assign(new Error("Υπάρχει ήδη πρόγραμμα που καλύπτει αυτό το διάστημα."),{status:409});
      const periodScope={...storeScope,periodStart:start,periodEnd:end};
      const latest=await tx.workforceSchedule.findFirst({where:periodScope,select:{version:true},orderBy:{version:"desc"}});
      const item=await tx.workforceSchedule.create({data:{
        ...periodScope,periodType:body.periodType,version:(latest?.version||0)+1,createdByUserId:req.user.id,notes:body.notes||null
      }});
      await audit(tx,req,{...storeScope,action:"WORKFORCE_SCHEDULE_CREATED",entityType:"WORKFORCE_SCHEDULE",entityId:item.id,after:item,reason:body.reason});
      return item;
    });
    return res.status(201).json({item:{...storeScope,id:created.id,status:created.status},copiedFromPublished:false});
  }
  const {created,copiedFromPublished}=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"workforce-schedule:"+context.store.id},0))`;
    const where={companyId:context.company.id,storeId:context.store.id,periodStart:start,periodEnd:end};
    const active=await tx.workforceSchedule.findFirst({where:{...where,status:{in:["DRAFT","PREVIEWED","APPROVED"]}}});
    if(active)throw Object.assign(new Error("Υπάρχει ήδη ενεργή πρόχειρη ή εγκεκριμένη έκδοση για το ίδιο διάστημα."),{status:409});
    const published=await tx.workforceSchedule.findFirst({where:{...where,status:"PUBLISHED"},include:scheduleInclude,orderBy:{version:"desc"}});
    const latest=await tx.workforceSchedule.findFirst({where,select:{version:true},orderBy:{version:"desc"}});
    if(published){await tx.workforceSchedule.update({where:{id:published.id},data:{status:"SUPERSEDED"}});await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_SCHEDULE_SUPERSEDED",entityType:"WORKFORCE_SCHEDULE",entityId:published.id,before:published,after:{status:"SUPERSEDED"},reason:body.reason})}const item=await tx.workforceSchedule.create({data:{companyId:context.company.id,storeId:context.store.id,periodStart:start,periodEnd:end,periodType:body.periodType,version:(latest?.version||0)+1,createdByUserId:req.user.id,notes:body.notes||null}});if(published?.assignments.length)await tx.workforceScheduleAssignment.createMany({data:published.assignments.map(row=>({scheduleId:item.id,date:row.date,shiftTemplateId:row.shiftTemplateId,employeeId:row.employeeId,slot:row.slot,status:"PLANNED",warningState:"OK",warningJson:null,note:row.note||null}))});const result=await tx.workforceSchedule.findUnique({where:{id:item.id},include:scheduleInclude});await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_SCHEDULE_CREATED",entityType:"WORKFORCE_SCHEDULE",entityId:item.id,after:result,reason:body.reason});return {created:result,copiedFromPublished:Boolean(published)};
  });
  res.status(201).json({item:serialize(created),copiedFromPublished});
}catch(error){next(error)}});

const assignmentBody=z.object({version:z.coerce.number().int().positive(),date:dateText,shiftTemplateId:z.string().min(1),employeeId:z.string().min(1).nullable().optional(),slot:z.coerce.number().int().min(1).max(100).default(1),note:z.string().trim().max(1000).optional().nullable(),confirmed,reason:z.string().trim().min(3).max(500)});
async function loadTemplate(context,templateId){const template=await prisma.workforceShiftTemplate.findFirst({where:{id:templateId,companyId:context.company.id,storeId:context.store.id,active:true},include:{requiredRole:true}});if(!template)throw Object.assign(new Error("Δεν βρέθηκε ενεργό πρότυπο βάρδιας."),{status:404});return template}
async function advanceScheduleVersion(tx,req,context,schedule,capability){
  if(req.user?.staffAccess===true)await requireStaffGrant(tx,req.user,context.store.id,capability);
  const result=await tx.workforceSchedule.updateMany({
    where:{id:schedule.id,companyId:context.company.id,storeId:context.store.id,status:schedule.status,version:schedule.version},
    data:{version:{increment:1}}
  });
  if(result.count!==1)throw Object.assign(new Error("Το πρόγραμμα άλλαξε. Ανανέωσε πριν συνεχίσεις."),{status:409});
}
async function saveAssignment(req,res,{existing=null}){
  const context=await contextFor(req);context.requestUser=req.user;const body=assignmentBody.parse(req.body||{}),schedule=await loadSchedule(context,req.params.scheduleId);assertMutable(schedule);assertVersion(schedule,body.version);const date=dayStart(body.date);if(date<schedule.periodStart||date>schedule.periodEnd)throw Object.assign(new Error("Η ημέρα είναι εκτός του διαστήματος προγράμματος."),{status:400});const template=await loadTemplate(context,body.shiftTemplateId),checks=await assignmentChecks(context,{schedule,employeeId:body.employeeId,template,date,excludeId:existing?.id||null}),data={date,shiftTemplateId:template.id,employeeId:body.employeeId||null,slot:body.slot,note:body.note||null,warningState:checks.warnings.length?"NEEDS_APPROVAL":"OK",warningJson:checks.warnings.length?checks.warnings:null};
  const item=await prisma.$transaction(async tx=>{
    await advanceScheduleVersion(tx,req,context,schedule,"schedule.edit");
    if(req.user?.staffAccess===true&&existing&&(existing.shiftTemplate.storeId!==context.store.id||existing.shiftTemplate.companyId!==context.company.id))throw Object.assign(new Error("Η ανάθεση δεν ανήκει στο κατάστημα."),{status:404});
    const result=existing?await tx.workforceScheduleAssignment.update({where:{id:existing.id},data}):await tx.workforceScheduleAssignment.create({data:{scheduleId:schedule.id,...data}});await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:existing?"WORKFORCE_ASSIGNMENT_UPDATED":"WORKFORCE_ASSIGNMENT_CREATED",entityType:"WORKFORCE_SCHEDULE_ASSIGNMENT",entityId:result.id,before:existing,after:result,reason:body.reason});return result});
  res.status(existing?200:201).json({item:req.user?.staffAccess===true?{id:item.id}:item,version:schedule.version+1,warnings:checks.warnings});
}
router.post("/:scheduleId/assignments",async(req,res,next)=>{try{await saveAssignment(req,res,{})}catch(error){next(error)}});
router.put("/:scheduleId/assignments/:assignmentId",async(req,res,next)=>{try{const context=await contextFor(req),schedule=await loadSchedule(context,req.params.scheduleId),assignment=schedule.assignments.find(item=>item.id===req.params.assignmentId);if(!assignment)throw Object.assign(new Error("Δεν βρέθηκε η ανάθεση."),{status:404});await saveAssignment(req,res,{existing:assignment});}catch(error){next(error)}});
router.delete("/:scheduleId/assignments/:assignmentId",async(req,res,next)=>{try{const context=await contextFor(req),body=z.object({version:z.coerce.number().int().positive(),confirmed,reason:z.string().trim().min(3).max(500)}).parse(req.body||{}),schedule=await loadSchedule(context,req.params.scheduleId);assertMutable(schedule);assertVersion(schedule,body.version);const assignment=schedule.assignments.find(item=>item.id===req.params.assignmentId);if(!assignment)throw Object.assign(new Error("Δεν βρέθηκε η ανάθεση."),{status:404});await prisma.$transaction(async tx=>{
    await advanceScheduleVersion(tx,req,context,schedule,"schedule.edit");
    if(req.user?.staffAccess===true&&(assignment.shiftTemplate.storeId!==context.store.id||assignment.shiftTemplate.companyId!==context.company.id))throw Object.assign(new Error("Η ανάθεση δεν ανήκει στο κατάστημα."),{status:404});
    await tx.workforceScheduleAssignment.delete({where:{id:assignment.id}});await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_ASSIGNMENT_REMOVED",entityType:"WORKFORCE_SCHEDULE_ASSIGNMENT",entityId:assignment.id,before:assignment,reason:body.reason})});res.status(204).end();}catch(error){next(error)}});

router.post("/:scheduleId/transition",async(req,res,next)=>{try{const context=await contextFor(req);context.requestUser=req.user;const body=z.object({version:z.coerce.number().int().positive(),status:z.enum(["PREVIEWED","APPROVED","PUBLISHED"]),confirmed,reason:z.string().trim().min(3).max(500)}).parse(req.body||{}),schedule=await loadSchedule(context,req.params.scheduleId);assertVersion(schedule,body.version);const allowed={DRAFT:["PREVIEWED"],PREVIEWED:["APPROVED"],APPROVED:["PUBLISHED"]};if(!allowed[schedule.status]?.includes(body.status))throw Object.assign(new Error("Η μετάβαση κατάστασης δεν επιτρέπεται."),{status:409});if(req.user?.staffAccess===true&&schedule.assignments.some(row=>row.shiftTemplate.companyId!==context.company.id||row.shiftTemplate.storeId!==context.store.id)){
  throw Object.assign(new Error("Υπάρχουν αναθέσεις εκτός καταστήματος."),{status:409});
}
const validation=await scheduleValidation(context,schedule);if(body.status==="PUBLISHED"&&validation.errors.length)throw Object.assign(new Error("Δεν μπορεί να δημοσιευτεί πρόγραμμα με πραγματικά σφάλματα κάλυψης ή διαθεσιμότητας."),{status:409,validation});if(body.status==="PUBLISHED"&&validation.approvals.length)throw Object.assign(new Error("Υπάρχουν αναθέσεις που χρειάζονται έγκριση εξαίρεσης."),{status:409,validation});const updated=await prisma.$transaction(async tx=>{
  if(req.user?.staffAccess===true&&body.status==="PUBLISHED"){
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"workforce-schedule:"+context.store.id},0))`;
    const existing=await tx.workforceSchedule.findFirst({where:{id:{not:schedule.id},companyId:context.company.id,storeId:context.store.id,status:"PUBLISHED",periodStart:{lte:schedule.periodEnd},periodEnd:{gte:schedule.periodStart}},select:{id:true}});
    if(existing)throw Object.assign(new Error("Υπάρχει ήδη δημοσιευμένο πρόγραμμα για την περίοδο."),{status:409});
  }
  await advanceScheduleVersion(tx,req,context,schedule,{PREVIEWED:"schedule.preview",APPROVED:"schedule.approve",PUBLISHED:"schedule.publish"}[body.status]);
  const item=await tx.workforceSchedule.update({where:{id:schedule.id},data:{status:body.status,...(body.status==="APPROVED"?{approvedByUserId:req.user.id,approvedAt:new Date()}:{}),...(body.status==="PUBLISHED"?{publishedAt:new Date(),lockedAt:new Date()}:{} )},include:scheduleInclude});await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:`WORKFORCE_SCHEDULE_${body.status}`,entityType:"WORKFORCE_SCHEDULE",entityId:item.id,before:schedule,after:item,reason:body.reason});if(body.status==="PUBLISHED")await publishScheduleToStoreChat(tx,req,context,item);return item});res.json({item:req.user?.staffAccess===true?{id:updated.id,status:updated.status,version:updated.version}:serialize(updated),validation});}catch(error){next(error)}});
router.post("/:scheduleId/exceptions",async(req,res,next)=>{try{
  const context=await contextFor(req),delegated=req.user?.staffAccess===true;
  if(!delegated&&!["SUPER_ADMIN","OWNER"].includes(req.user?.role)&&req.user?.platformRole!=="SUPER_ADMIN"){
    throw Object.assign(new Error("Μόνο Super Admin ή Ιδιοκτήτης εγκρίνει εξαίρεση προγράμματος."),{status:403});
  }
  const body=z.object({version:z.number().int().positive().optional(),assignmentId:z.string().min(1),
    ruleCode:z.enum(exceptionCodes),reason:z.string().trim().min(3).max(500),confirmed}).parse(req.body||{});
  const schedule=await loadSchedule(context,req.params.scheduleId);
  if(delegated)assertMutable(schedule);
  if(delegated||body.version!==undefined)assertVersion(schedule,body.version);
  const assignment=schedule.assignments.find(item=>item.id===body.assignmentId);
  if(!assignment||delegated&&(assignment.shiftTemplate.companyId!==context.company.id||assignment.shiftTemplate.storeId!==context.store.id||
    assignment.employeeId&&assignment.employee?.companyId!==context.company.id)){
    throw Object.assign(new Error("Δεν βρέθηκε η ανάθεση."),{status:404});
  }
  const warnings=warningList(assignment);
  if(!warnings.some(item=>item.ruleCode===body.ruleCode))throw Object.assign(new Error("Ο κωδικός εξαίρεσης δεν αντιστοιχεί στην ανάθεση."),{status:409});
  const approvedRuleCodes=[...new Set([...(assignment.warningJson?.approvedRuleCodes||[]),body.ruleCode])];
  const allApproved=warnings.every(item=>approvedRuleCodes.includes(item.ruleCode));
  await prisma.$transaction(async tx=>{
    await advanceScheduleVersion(tx,req,context,schedule,"schedule.approve-exception");
    if(delegated&&assignment.employeeId)await loadEmployeeForAssignment({...context,requestUser:req.user},assignment.employeeId,tx);
    await tx.workforceScheduleAssignment.update({where:{id:assignment.id},data:{
      warningState:allApproved?"APPROVED_EXCEPTION":"NEEDS_APPROVAL",
      warningJson:{warnings,approvedRuleCodes,approvedBy:req.user.id,approvedAt:new Date().toISOString(),reason:body.reason}
    }});
    await audit(tx,req,{companyId:context.company.id,storeId:context.store.id,action:"WORKFORCE_EXCEPTION_APPROVED",
      entityType:"WORKFORCE_SCHEDULE_ASSIGNMENT",entityId:assignment.id,
      after:{ruleCode:body.ruleCode,employeeId:assignment.employeeId,date:iso(assignment.date),shiftTemplateId:assignment.shiftTemplateId},reason:body.reason});
  });
  res.status(201).json({approved:true,ruleCode:body.ruleCode,allApproved,version:schedule.version+1});
}catch(error){next(error)}});


export default router;
