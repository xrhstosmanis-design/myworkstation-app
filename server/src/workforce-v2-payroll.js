export const PAYROLLABLE_ATTENDANCE_STATUSES=Object.freeze(["CLOSED","APPROVED","COMPLETED"]);

// Every finished attendance counts. Pending review/approval never removes time from the
// calculation; it still blocks payment and the final lock of a period.
export const PENDING_ATTENDANCE_STATUSES=Object.freeze(["NEEDS_REVIEW","NEEDS_APPROVAL"]);
export const STANDARD_DAY_SECONDS=8*60*60;

export function payrollableAttendanceWhere(){
  return {in:[...PAYROLLABLE_ATTENDANCE_STATUSES,...PENDING_ATTENDANCE_STATUSES]};
}

// The 12h safety clock-out is not a real end time until a person approves or corrects it.
export function isUnverifiedAutoOut(session){
  return session?.status==="NEEDS_APPROVAL"&&Array.isArray(session.issueJson?.issues)&&session.issueJson.issues.some(issue=>issue?.code==="AUTO_OUT_12H");
}

export function posShiftIdFromClockNote(note){
  return /άνοιγμα POS (\S+)\s*$/.exec(String(note||""))?.[1]||null;
}

export function attendanceSeconds(session,endedAt=session?.endedAt){
  const start=new Date(session?.startedAt).getTime(),end=endedAt?new Date(endedAt).getTime():NaN;
  if(Number.isFinite(start)&&Number.isFinite(end)&&end>=start)return Math.floor((end-start)/1000);
  return Math.max(0,Math.round(Number(session?.workedMinutes||0)*60));
}

const DEDUCTION_KEYS=Object.freeze({ADVANCE:"advances",REST_DAY:"restDays",OVERTIME:"overtime"});
export const emptyPayrollDeductions=()=>({advances:0,restDays:0,overtime:0,other:0,total:0});
// A fixed monthly wage does not contain overtime hours, so overtime paid from the till is
// extra money and never reduces the wage. Hourly and daily pay already contain that time.
export const isExtraPay=(employeeType,paymentType)=>employeeType==="FIXED_MONTHLY"&&paymentType==="OVERTIME";
export function addPayrollDeduction(totals,{paymentType,amount},employeeType=null){
  const value=Number(amount||0),key=DEDUCTION_KEYS[paymentType]||"other";
  if(isExtraPay(employeeType,paymentType)){totals.extraOvertime=Number(((totals.extraOvertime||0)+value).toFixed(2));return totals}
  totals[key]=Number((totals[key]+value).toFixed(2));totals.total=Number((totals.total+value).toFixed(2));
  return totals;
}

// POS payments declare their payroll month («Περίοδος 2026-12»). A partial range takes only
// the payments made inside it, so two halves of a month never deduct the same money twice.
export function payrollPaymentInRange(payment,from,to){
  const first=payrollWorkDate(from),end=payrollWorkDate(to),paid=payrollWorkDate(payment.paymentDate);
  if(!first||!end||!paid)return false;
  const declared=/^Περίοδος (\d{4}-\d{2})(?!\d)/.exec(String(payment.note||""))?.[1];
  if(!declared)return paid>=first&&paid<end;
  const lastDay=payrollWorkDate(new Date(new Date(to).getTime()-86400000)),firstMonth=first.slice(0,7),lastMonth=lastDay.slice(0,7);
  if(declared<firstMonth||declared>lastMonth)return false;
  if(declared===firstMonth&&!first.endsWith("-01")&&paid<first)return false;
  if(declared===lastMonth&&!end.endsWith("-01")&&paid>=end)return false;
  return true;
}

export function paymentBalance({grossAmount,paidAmount=0,newAmount}){
  const gross=Number(grossAmount),paid=Number(paidAmount),amount=Number(newAmount);
  if(!Number.isFinite(gross)||gross<0||!Number.isFinite(paid)||paid<0||!Number.isFinite(amount)||amount<=0){
    return {valid:false,reason:"INVALID_AMOUNT"};
  }
  const balance=Number((gross-paid).toFixed(2));
  if(amount>balance+0.00001)return {valid:false,reason:"OVERPAYMENT",balance};
  return {valid:true,paidAfter:Number((paid+amount).toFixed(2)),balanceAfter:Number((balance-amount).toFixed(2))};
}

export function payrollWorkDate(value,timeZone="Europe/Athens"){
  const date=value instanceof Date?value:new Date(value);
  if(Number.isNaN(date.getTime()))return null;
  return new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
}

const roundMoney=value=>Math.round((value+Number.EPSILON)*100)/100;
// A daily wage covers 8 hours, so it is paid per second like an hourly wage.
export function payrollGross({paymentType,actualMinutes=0,actualSeconds=Number(actualMinutes)*60,hourlyRate=null,dailyRate=null,fixedAmount=null}){
  if(paymentType==="HOURLY")return hourlyRate===null?null:roundMoney(Number(actualSeconds)*Number(hourlyRate)/3600);
  if(paymentType==="DAILY")return dailyRate===null?null:roundMoney(Number(actualSeconds)*Number(dailyRate)/STANDARD_DAY_SECONDS);
  if(paymentType==="FIXED_MONTHLY")return fixedAmount===null?null:Number(Number(fixedAmount).toFixed(2));
  return null;
}

export function shiftDurationMinutes(startTime,endTime){
  const parse=value=>{const match=String(value||"").match(/^(\d{2}):(\d{2})$/);return match?Number(match[1])*60+Number(match[2]):null};
  const start=parse(startTime),end=parse(endTime);
  if(start===null||end===null)return 0;
  return end>start?end-start:1440-start+end;
}

export function overlapDays(startDate,endDate,periodStart,periodEnd){
  const day=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?null:Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate())};
  const start=Math.max(day(startDate)??Infinity,day(periodStart)??Infinity),end=Math.min(day(endDate)??-Infinity,(day(periodEnd)??-Infinity)-86400000);
  return end<start?0:Math.floor((end-start)/86400000)+1;
}

// Money taken from the till before the payroll (advance, rest day, overtime) may exceed the
// earned amount. A payroll payment itself may not.
const isPayrollPayment=payment=>!payment.paymentType||payment.paymentType==="PAYROLL";
const payrollPaidByEmployee=payments=>{const paid=new Map();for(const payment of payments||[])if(isPayrollPayment(payment))paid.set(payment.employeeId,Number(((paid.get(payment.employeeId)||0)+Number(payment.amount||0)).toFixed(2)));return paid};
export function payrollClosingSummary(lines,payments){
  const paidByEmployee=new Map(),payrollPaid=payrollPaidByEmployee(payments);
  for(const payment of payments||[])paidByEmployee.set(payment.employeeId,Number(((paidByEmployee.get(payment.employeeId)||0)+Number(payment.amount||0)).toFixed(2)));
  const rows=(lines||[]).map(line=>{const grossAmount=Number(line.grossAmount||0),paidAmount=Number(paidByEmployee.get(line.employeeId)||0),balanceAmount=Number((grossAmount-paidAmount).toFixed(2));return {employeeId:line.employeeId,grossAmount,paidAmount,balanceAmount}});
  return {employeeCount:rows.length,grossAmount:Number(rows.reduce((sum,row)=>sum+row.grossAmount,0).toFixed(2)),paidAmount:Number(rows.reduce((sum,row)=>sum+row.paidAmount,0).toFixed(2)),balanceAmount:Number(rows.reduce((sum,row)=>sum+row.balanceAmount,0).toFixed(2)),openEmployeeCount:rows.filter(row=>row.balanceAmount>0.009||row.balanceAmount<-0.009&&(payrollPaid.get(row.employeeId)||0)>row.grossAmount+0.009).length,rows};
}

export function reconcilePayrollDraft(lines,previousLines,payments){
  const paid=new Map();for(const payment of payments||[])paid.set(payment.employeeId,Number(((paid.get(payment.employeeId)||0)+Number(payment.amount)).toFixed(2)));
  if((previousLines||[]).some(line=>!lines.some(row=>row.employeeId===line.employeeId)&&(paid.get(line.employeeId)||0)>0))return {valid:false,reason:"MISSING_PAID_EMPLOYEE"};
  const rows=lines.map(row=>{const paidAmount=paid.get(row.employeeId)||0;return {...row,paidAmount,balanceAmount:Number((row.grossAmount-paidAmount).toFixed(2))}});
  const payrollPaid=payrollPaidByEmployee(payments);
  if(rows.some(row=>(payrollPaid.get(row.employeeId)||0)>row.grossAmount))return {valid:false,reason:"OVERPAYMENT"};
  const totals={grossAmount:Number(rows.reduce((sum,row)=>sum+row.grossAmount,0).toFixed(2)),paidAmount:Number([...paid.values()].reduce((sum,value)=>sum+value,0).toFixed(2)),balanceAmount:Number(rows.reduce((sum,row)=>sum+row.balanceAmount,0).toFixed(2))};
  return {valid:true,rows,totals};
}
