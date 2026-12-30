import {payrollWorkDate,STANDARD_DAY_SECONDS} from "./workforce-v2-payroll.js";

// When a wage starts, and when a person starts or stops working. An employee without a row
// here is calculated from the employee card alone. Dates are Greek calendar days; «from» of
// the first wage may be null (it was always so) and both ends of a work span are included.
export const payTimelineTable=`CREATE TABLE IF NOT EXISTS "WorkforcePayTimeline" ("employeeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"terms" JSONB NOT NULL,"spans" JSONB NOT NULL,"updatedBy" TEXT NOT NULL,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`;

const DAY=86400000;
const dayMs=day=>Date.parse(`${day}T00:00:00Z`);
const days=(from,to)=>Math.max(0,Math.round((dayMs(to)-dayMs(from))/DAY));
const addDays=(day,count)=>new Date(dayMs(day)+count*DAY).toISOString().slice(0,10);
const money=value=>Math.round((value+Number.EPSILON)*100)/100;
const later=(a,b)=>a>b?a:b,earlier=(a,b)=>a<b?a:b;
const monthDays=day=>new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7)),0)).getUTCDate();
// Five days of eight hours a week, for the length of that month.
export const fullMonthSeconds=day=>Math.round(monthDays(day)*5/7*STANDARD_DAY_SECONDS);
export const isDay=value=>/^20\d{2}-\d{2}-\d{2}$/.test(String(value||""))&&!Number.isNaN(dayMs(value))&&new Date(dayMs(value)).toISOString().slice(0,10)===value;

const cardAmount=employee=>({DAILY:employee.dailyRate,FIXED_MONTHLY:employee.fixedMonthlyAmount})[employee.paymentType];
// What the card says today, as a history. Hourly pay already keeps its own dates.
export function cardTerms(employee,hourlyRates=[]){
  if(employee.paymentType==="HOURLY")return [...hourlyRates].filter(rate=>rate.hourlyRate!=null).sort((a,b)=>new Date(a.validFrom||0)-new Date(b.validFrom||0)).map((rate,index)=>({from:index&&rate.validFrom?payrollWorkDate(rate.validFrom):null,paymentType:"HOURLY",amount:Number(rate.hourlyRate)}));
  const amount=cardAmount(employee);
  return amount==null?[]:[{from:null,paymentType:employee.paymentType,amount:Number(amount)}];
}
// «dayValue» is what 8 hours of a fixed wage are worth on a public holiday. It is optional and
// belongs to the wage, so setting it alone never splits a month. Undefined keeps what was there.
export const withPayChange=(terms,{from,paymentType,amount,dayValue})=>{
  const kept=terms.filter(term=>term.from===null||term.from<from),last=kept.at(-1),same=last&&last.paymentType===paymentType&&last.amount===amount;
  const value=paymentType!=="FIXED_MONTHLY"?null:dayValue===undefined?last?.dayValue:dayValue;
  const {dayValue:_old,...plain}=same?last:{from,paymentType,amount},term=value?{...plain,dayValue:value}:plain;
  return same?[...kept.slice(0,-1),term]:[...kept,term];
};

const joined=spans=>[...spans].sort((a,b)=>(a.from||"")<(b.from||"")?-1:1).reduce((list,span)=>{
  const last=list.at(-1);
  if(last&&(last.to===null||span.from===null||span.from<=addDays(last.to,1)))last.to=last.to===null||span.to===null?null:later(last.to,span.to);
  else list.push({...span});
  return list;
},[]);
// Employed on every day of [first,end)?
export const employedThroughout=(spans,first,end)=>!spans?.length||joined(spans).some(span=>(span.from===null||span.from<=first)&&(span.to===null||span.to>=addDays(end,-1)));
const employedDays=(spans,first,end)=>spans?.length?joined(spans).reduce((sum,span)=>sum+days(later(span.from||first,first),span.to===null?end:earlier(addDays(span.to,1),end)),0):days(first,end);

// One period split where the wage changes. A fixed wage is whole when the person was employed
// through all of it. Otherwise it follows the hours worked against a full month of 5x8.
export function payParts({terms,spans=[],from,to,secondsByDay=new Map(),neverClocked=false}){
  const first=payrollWorkDate(from),end=payrollWorkDate(to),parts=[];
  terms.forEach((term,index)=>{
    const start=index?later(term.from,first):first,next=terms[index+1],stop=next?earlier(next.from,end):end;
    if(start<stop)parts.push({paymentType:term.paymentType,amount:term.amount,from:start,to:addDays(stop,-1),stop,seconds:0});
  });
  if(!parts.length)return [];
  for(const [day,seconds] of secondsByDay)(parts.find(part=>day<part.stop)||parts.at(-1)).seconds+=seconds;
  const total=parts.reduce((sum,part)=>sum+part.seconds,0),length=days(first,end),whole=employedThroughout(spans,first,end),fixedOnly=parts.every(part=>part.paymentType==="FIXED_MONTHLY");
  return parts.map(({stop,...part})=>{
    if(part.paymentType==="HOURLY")return {...part,basis:"TIME",gross:money(part.seconds*part.amount/3600)};
    if(part.paymentType==="DAILY")return {...part,basis:"TIME",gross:money(part.seconds*part.amount/STANDARD_DAY_SECONDS)};
    if(whole&&parts.length===1)return {...part,basis:"MONTH",gross:money(part.amount)};
    // A raise inside a full month: each wage takes its share, and together they make one month.
    if(whole&&fixedOnly)return {...part,basis:"SHARE",gross:money(part.amount*(total?part.seconds/total:days(part.from,stop)/length))};
    // Someone who never clocks in has no hours to count, so the days employed are used.
    if(neverClocked)return {...part,basis:"DAYS",employedDays:employedDays(spans,part.from,stop),monthDays:monthDays(part.from),gross:money(part.amount*Math.min(1,employedDays(spans,part.from,stop)/monthDays(part.from)))};
    return {...part,basis:"HOURS",fullSeconds:fullMonthSeconds(part.from),gross:money(part.amount*Math.min(1,part.seconds/fullMonthSeconds(part.from)))};
  });
}
export const partsGross=parts=>money(parts.reduce((sum,part)=>sum+part.gross,0));

const tableReady=async db=>{const rows=await db.$queryRaw`SELECT to_regclass('"WorkforcePayTimeline"') IS NOT NULL AS "ready"`;return rows?.[0]?.ready===true};
export async function loadPayTimelines(db,companyId,employeeIds){
  if(!employeeIds.length||!await tableReady(db))return new Map();
  const rows=await db.$queryRaw`SELECT "employeeId","terms","spans" FROM "WorkforcePayTimeline" WHERE "companyId"=${companyId} AND "employeeId"=ANY(${employeeIds}::text[])`;
  return new Map(rows.map(row=>[row.employeeId,{terms:row.terms,spans:row.spans}]));
}
// People who stopped on or after this day. They still belong to that month's payroll.
export async function employeesLeavingSince(db,companyId,day){
  if(!await tableReady(db))return [];
  const rows=await db.$queryRaw`SELECT "employeeId" FROM "WorkforcePayTimeline" WHERE "companyId"=${companyId} AND EXISTS (SELECT 1 FROM jsonb_array_elements("spans") span WHERE span->>'to'>=${day})`;
  return rows.map(row=>row.employeeId);
}

// The card row must already be locked by the caller, or is locked here.
async function saveTimeline(tx,{companyId,employeeId,actorId},change){
  await tx.$queryRaw`SELECT "id" FROM "WorkforceEmployee" WHERE "id"=${employeeId} AND "companyId"=${companyId} FOR UPDATE`;
  const before=(await loadPayTimelines(tx,companyId,[employeeId])).get(employeeId)||{terms:[],spans:[]},after=change(before);
  if(JSON.stringify(after)===JSON.stringify(before))return {before,after,changed:false};
  if(!await tableReady(tx))await tx.$executeRawUnsafe(payTimelineTable);
  await tx.$executeRaw`INSERT INTO "WorkforcePayTimeline" ("employeeId","companyId","terms","spans","updatedBy") VALUES (${employeeId},${companyId},${JSON.stringify(after.terms)}::jsonb,${JSON.stringify(after.spans)}::jsonb,${actorId||"SYSTEM"})
    ON CONFLICT ("employeeId") DO UPDATE SET "terms"=EXCLUDED."terms","spans"=EXCLUDED."spans","updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW() WHERE "WorkforcePayTimeline"."companyId"=EXCLUDED."companyId"`;
  return {before,after,changed:true};
}

// Call it before the card itself changes: the old wage is read from the card the first time.
export async function recordPayChange(tx,{companyId,employee,paymentType,amount,dayValue,effectiveDay,actorId}){
  const hourlyRates=employee.paymentType==="HOURLY"?await tx.workforceHourlyRate.findMany({where:{employeeId:employee.id},select:{hourlyRate:true,validFrom:true},orderBy:{validFrom:"asc"}}):[];
  return saveTimeline(tx,{companyId,employeeId:employee.id,actorId},before=>{
    const known=before.terms.length?before.terms:cardTerms(employee,hourlyRates);
    // The first wage ever set has no earlier wage to protect. The card alone is enough.
    if(known.length)return {...before,terms:withPayChange(known,{from:effectiveDay,paymentType,amount,dayValue})};
    return dayValue?{...before,terms:[{from:null,paymentType,amount,dayValue}]}:before;
  });
}

const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
// Dates of the latest work span. Both empty means «always here».
export const saveWorkDates=(tx,{companyId,employeeId,from,to,actorId})=>saveTimeline(tx,{companyId,employeeId,actorId},before=>{
  if(from&&to&&to<from)fail(400,"Η αποχώρηση δεν μπορεί να είναι πριν από την πρόσληψη.");
  const earlierSpans=before.spans.slice(0,-1),previous=earlierSpans.at(-1);
  if(previous&&(!from||from<=previous.to))fail(400,`Η πρόσληψη πρέπει να είναι μετά την προηγούμενη αποχώρηση (${previous.to.split("-").reverse().join("/")}).`);
  return {...before,spans:from||to?[...earlierSpans,{from:from||null,to:to||null}]:earlierSpans};
});
// Deactivation closes the span today, unless a date is already set. Coming back opens a new one.
export const workDatesFollowStatus=(tx,{companyId,employeeId,active,actorId,today=payrollWorkDate(new Date())})=>saveTimeline(tx,{companyId,employeeId,actorId},before=>{
  const last=before.spans.at(-1),rest=before.spans.slice(0,-1);
  if(!active)return last?.to?before:{...before,spans:[...rest,{from:last?.from&&last.from<=today?last.from:null,to:today}]};
  if(!last?.to)return before;
  if(last.to<today)return {...before,spans:[...before.spans,{from:today,to:null}]};
  return {...before,spans:last.from?[...rest,{...last,to:null}]:rest};
});
