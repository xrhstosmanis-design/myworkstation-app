import {businessPictureCalendarRange} from "../business-picture-dates.js";

const zone="Europe/Athens";
const parts=date=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date).map(p=>[p.type,p.value]));
const fail=message=>{throw Object.assign(new Error(message),{status:400})};
const knownAmount=value=>value!==null&&value!==undefined&&typeof value!=="boolean"&&String(value).trim()!==""&&Number.isFinite(Number(value));
export function reportScheduleAllows(now,reportType,frequency,configuration){
  const scheduleKey=reportType==="CASH"?{DAILY:"cashDaily",WEEKLY:"cashWeekly",MONTHLY:"cashMonthly"}[frequency]
    :{SUPPLIER_COMPARISON:"supplierMonthly",PROMOTION_RESULT:"promotionResult",INVENTORY_RESULT:"inventoryResult",MONTHLY_INVENTORY_SUMMARY:"monthlyInventorySummary",INVOICE_STOCK_EXCLUSION:"invoiceStockExclusion"}[reportType];
  const schedule=configuration?.deliverySchedules?.[scheduleKey];
  if(schedule?.enabled===false)return false;
  const sendTime=schedule?.sendTime??(scheduleKey==="cashDaily"?configuration?.dailySendTime:undefined);
  if(scheduleKey==="cashDaily"){
    const [scheduledHour,scheduledMinute]=(sendTime??"08:00").split(":").map(Number);
    const {hour,minute}=parts(now);
    const minutesSinceScheduled=(+hour-scheduledHour)*60+(+minute-scheduledMinute);
    // The scheduler polls every minute and processes bounded batches.
    return minutesSinceScheduled>=0&&minutesSinceScheduled<5;
  }
  if(sendTime===undefined)return true;
  const {hour,minute}=parts(now);
  return `${hour}:${minute}`>=sendTime;
}
export function reportDayOffset(day,offset){
  businessPictureCalendarRange(day,day);
  if(!Number.isInteger(offset)||Math.abs(offset)>366)fail("Μη έγκυρη μετατόπιση ημέρας αναφοράς.");
  return new Date(Date.parse(day+"T12:00:00Z")+offset*86400000).toISOString().slice(0,10);
}
export function reportWallTime(day,hour){
  businessPictureCalendarRange(day,day);
  // Day boundaries are explicitly chosen outside Greece's ambiguous DST hours.
  if(!Number.isInteger(hour)||hour<5||hour>12)fail("Η αλλαγή επιχειρησιακής ημέρας πρέπει να είναι μεταξύ 05:00 και 12:00.");
  const target=Date.parse(day+"T00:00:00Z")+hour*3600000;
  let instant=target;
  for(let i=0;i<4;i++){
    const p=parts(new Date(instant));
    instant+=target-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
  }
  const p=parts(new Date(instant));
  if(`${p.year}-${p.month}-${p.day}`!==day||+p.hour!==hour||+p.minute!==0)fail("Δεν προσδιορίστηκε η ώρα Ελλάδας της αναφοράς.");
  return new Date(instant);
}
export function reportBusinessPeriod(fromDay,toDay,{dayStartHour=7}={}){
  businessPictureCalendarRange(fromDay,toDay);
  const days=Math.round((Date.parse(toDay+"T12:00:00Z")-Date.parse(fromDay+"T12:00:00Z"))/86400000)+1;
  if(days>366)fail("Επίλεξε διάστημα έως366 ημέρες.");
  return {from:reportWallTime(fromDay,dayStartHour),to:reportWallTime(reportDayOffset(toDay,1),dayStartHour),fromDay,toDay,dayStartHour,timeZone:zone,endExclusive:true};
}
// A selected date identifies its whole business week or calendar month.
export function cashPreviewPeriod(day,frequency="DAILY",configuration={}){
  businessPictureCalendarRange(day,day);
  if(!["DAILY","WEEKLY","MONTHLY"].includes(frequency))fail("Επίλεξε ημερήσια, εβδομαδιαία ή μηνιαία αναφορά.");
  const dow=(new Date(day+"T12:00:00Z").getUTCDay()+6)%7;
  const fromDay=frequency==="MONTHLY"?day.slice(0,7)+"-01":frequency==="WEEKLY"?reportDayOffset(day,-dow):day;
  let toDay=frequency==="WEEKLY"?reportDayOffset(fromDay,6):day;
  if(frequency==="MONTHLY"){
    const nextMonth=new Date(day+"T12:00:00Z");nextMonth.setUTCDate(1);nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);
    toDay=reportDayOffset(nextMonth.toISOString().slice(0,10),-1);
  }
  return {frequency,...reportBusinessPeriod(fromDay,toDay,configuration)};
}
export function completedReportPeriod(now,frequency,{dayStartHour=7}={}){
  if(!["DAILY","WEEKLY","MONTHLY"].includes(frequency)||!Number.isFinite(new Date(now).getTime()))fail("Μη έγκυρη περίοδος αναφοράς.");
  const p=parts(new Date(now)),calendarDay=`${p.year}-${p.month}-${p.day}`;
  const activeDay=+p.hour<dayStartHour?reportDayOffset(calendarDay,-1):calendarDay;
  let fromDay,toDay;
  if(frequency==="DAILY")fromDay=toDay=reportDayOffset(activeDay,-1);
  if(frequency==="WEEKLY"){
    const dow=(new Date(activeDay+"T12:00:00Z").getUTCDay()+6)%7;
    toDay=reportDayOffset(activeDay,-dow-1);fromDay=reportDayOffset(toDay,-6);
  }
  if(frequency==="MONTHLY"){
    toDay=reportDayOffset(activeDay.slice(0,7)+"-01",-1);fromDay=toDay.slice(0,7)+"-01";
  }
  return {frequency,...reportBusinessPeriod(fromDay,toDay,{dayStartHour})};
}

const handoverTolerance=10*60*1000;

function continuousShiftCoverage(rows){
  const intervals=rows.filter(row=>row.status==="CLOSED"&&row.closedAt)
    .map(row=>[new Date(row.openedAt).getTime(),new Date(row.closedAt).getTime()])
    .filter(([start,end])=>Number.isFinite(start)&&Number.isFinite(end)&&end>start)
    .sort(([a],[b])=>a-b);
  if(!intervals.length)return null;
  let end=intervals[0][1];
  for(const [start,close] of intervals.slice(1)){
    if(start>end+handoverTolerance)return null;
    end=Math.max(end,close);
  }
  return {start:intervals[0][0],end};
}

function coversReportingDay(rows,context,history,{day,dayStartHour,period}){
  const owned=continuousShiftCoverage(rows);
  if(!owned)return false;
  const full=continuousShiftCoverage([...context,...rows]);
  if(full&&full.start<=Number(period.from)+handoverTolerance&&full.end>=Number(period.to)-handoverTolerance)return true;
  // A repeated pattern on the same weekday is evidence of a planned gap.
  // Never interpret a single missing overnight record as a closed store.
  const comparable=[7,14,21,28].map(offset=>{
    const pastDay=reportDayOffset(day,-offset);
    const bounds=reportBusinessPeriod(pastDay,pastDay,{dayStartHour});
    const from=Number(bounds.from),to=Number(bounds.to);
    const coverage=continuousShiftCoverage(history.filter(row=>{
      const opened=Number(new Date(row.openedAt));
      return opened>=from&&opened<to;
    }));
    if(!coverage||coverage.end>=to-handoverTolerance||from===to)return false;
    return Math.abs((owned.start-Number(period.from))-(coverage.start-from))<=handoverTolerance&&
      Math.abs((owned.end-Number(period.from))-(coverage.end-from))<=handoverTolerance;
  });
  return comparable.filter(Boolean).length>=3;
}

// No financial posting, employee liability transfer or speculative matching.
// Caller supplies ALL source sessions for the declared business day, plus an
// explicit per-store list of expected terminals. Missing/ambiguous data holds
// delivery. Merely seeing three closed rows is never sufficient.
export function dailyCashReportReadiness(sessions,{companyId,storeId,day,dayStartHour=7,secondShiftStartHour=15,thirdShiftStartHour=23,terminals=[],shiftCoverageHistory},now=new Date()){
  const period=reportBusinessPeriod(day,day,{dayStartHour}),holds=[];
  now=new Date(now);if(!Number.isFinite(now.getTime()))fail("Μη έγκυρη ώρα ελέγχου.");
  if(!companyId||!storeId)fail("Απαιτείται συγκεκριμένη εταιρεία και κατάστημα.");
  if(!Number.isInteger(secondShiftStartHour)||secondShiftStartHour<=dayStartHour||secondShiftStartHour>22||
    (thirdShiftStartHour!==null&&(!Number.isInteger(thirdShiftStartHour)||thirdShiftStartHour<=secondShiftStartHour||thirdShiftStartHour>23)))fail("Επίλεξε έγκυρες ώρες έναρξης βαρδιών. Η τρίτη ώρα μπορεί να μείνει κενή μόνο χωρίς αναμενόμενη τρίτη βάρδια.");
  if(!Array.isArray(sessions)||!Array.isArray(terminals)||terminals.length>100)fail("Μη έγκυρη λίστα βαρδιών ή τερματικών.");
  const policies=terminals.map(value=>typeof value==="string"?{terminalPos:value.trim(),requiredSlots:[1,2,3]}:value);
  if(policies.some(p=>!p||typeof p.terminalPos!=="string"||!p.terminalPos.trim()||p.terminalPos!==p.terminalPos.trim()||p.terminalPos.length>120||!Array.isArray(p.requiredSlots)||!p.requiredSlots.length||p.requiredSlots.some(slot=>![1,2,3].includes(slot))||new Set(p.requiredSlots).size!==p.requiredSlots.length))fail("Μη έγκυρος κανόνας βαρδιών τερματικού.");
  if(policies.some(p=>p.sundayFirstShiftOnly!==undefined&&typeof p.sundayFirstShiftOnly!=="boolean"))fail("Μη έγκυρος κανόνας βαρδιών Κυριακής.");
  const expected=policies.map(p=>p.terminalPos);
  if(new Set(expected).size!==expected.length)fail("Διπλός κανόνας τερματικού.");
  if(!expected.length)holds.push({code:"TERMINALS_NOT_CONFIGURED"});
  if(thirdShiftStartHour===null&&policies.some(p=>p.requiredSlots.includes(3)))fail("Συμπλήρωσε ώρα έναρξης τρίτης βάρδιας ή αφαίρεσε την τρίτη από τα αναμενόμενα ταμεία.");
  if(new Date(now)<period.to)holds.push({code:"BUSINESS_DAY_NOT_FINISHED"});
  const seen=new Set(),accepted=[],context=[];
  for(const row of sessions){
    const at=new Date(row.openedAt),closed=row.closedAt?new Date(row.closedAt):null;
    if(row.companyId!==companyId||row.storeId!==storeId||!row.id||seen.has(row.id)||!Number.isFinite(at.getTime())||at>=period.to){holds.push({code:"SOURCE_SCOPE_OR_ID_INVALID"});continue;}
    seen.add(row.id);
    // A valid closed predecessor belongs to its opening day. Keep it only as
    // interval evidence: it cannot fill a slot or contribute this day's totals.
    if(at<period.from){
      if(!(row.openedAt instanceof Date||typeof row.openedAt==="string"&&row.openedAt.trim())||!(row.closedAt instanceof Date||typeof row.closedAt==="string"&&row.closedAt.trim())||row.status!=="CLOSED"||!closed||!Number.isFinite(closed.getTime())||closed<at||closed>now||!expected.includes(row.terminalPos)||!knownAmount(row.variance))holds.push({code:"SOURCE_SCOPE_OR_ID_INVALID"});
      else context.push(row);
      continue;
    }
    accepted.push(row);
    if(!expected.includes(row.terminalPos))holds.push({code:"UNCONFIGURED_TERMINAL",terminalPos:row.terminalPos});
    if(row.status!=="CLOSED"||!closed||!Number.isFinite(closed.getTime())||closed<at||closed>now)holds.push({code:"SHIFT_NOT_CLOSED",sessionId:row.id});
    if(!knownAmount(row.variance))holds.push({code:"SHIFT_VARIANCE_UNKNOWN",sessionId:row.id});
  }
  let thirdShiftNotWorked=false,moreThanTwoShifts=false;
  const isSunday=new Date(day+"T12:00:00Z").getUTCDay()===0;
  for(const {terminalPos,requiredSlots,sundayFirstShiftOnly} of policies){
    const rows=accepted.filter(row=>row.terminalPos===terminalPos);
    const required=isSunday&&sundayFirstShiftOnly?[1]:requiredSlots;
    // Closed history can overlap even though the live one-OPEN-per-terminal
    // guard held at opening time. Compare actual positive UTC intervals, not
    // shift slots or a caller-supplied cash chain. Empty intervals stay empty.
    const intervals=[...rows,...context.filter(row=>row.terminalPos===terminalPos)].map(row=>({row,start:new Date(row.openedAt).getTime(),end:row.closedAt?new Date(row.closedAt).getTime():NaN}))
      .filter(value=>value.row.status==="CLOSED"&&Number.isFinite(value.start)&&Number.isFinite(value.end)&&value.end>value.start&&value.end<=now.getTime())
      .sort((a,b)=>a.start-b.start||a.end-b.end||(String(a.row.id)<String(b.row.id)?-1:String(a.row.id)>String(b.row.id)?1:0));
    let furthest=null;
    for(const interval of intervals){
      if(furthest&&interval.start<furthest.end)holds.push({code:"SOURCE_SCOPE_OR_ID_INVALID",terminalPos,sessionId:interval.row.id,overlappingSessionId:furthest.row.id});
      // Keep the longest active predecessor: a nested short interval must not
      // hide an overlap with the enclosing interval farther along the chain.
      if(!furthest||interval.end>furthest.end)furthest=interval;
    }
    if(shiftCoverageHistory){
      if(rows.length>2)moreThanTwoShifts=true;
      const covered=coversReportingDay(rows,context.filter(row=>row.terminalPos===terminalPos),
        shiftCoverageHistory.filter(row=>row.terminalPos===terminalPos),{day,dayStartHour,period});
      if(!covered)holds.push({code:"SHIFT_COVERAGE_UNCONFIRMED",terminalPos});
      else if(rows.length===2&&required.includes(3))thirdShiftNotWorked=true;
      continue;
    }
    if(rows.length<new Set(required).size)holds.push({code:"MISSING_SHIFTS",terminalPos});
    // Only a terminal expecting a third opening has a third-slot boundary.
    // Otherwise the afternoon opening can occur until next business morning;
    // actual closing after 23:00/midnight never fabricates a third shift.
    const expectsThird=required.includes(3);
    for(const [slot,start,end] of [[1,dayStartHour,secondShiftStartHour],[2,secondShiftStartHour,expectsThird?thirdShiftStartHour:null]]){
      if(required.includes(slot)&&!rows.some(row=>{const hour=+parts(new Date(row.openedAt)).hour;return end===null?(hour>=start||hour<dayStartHour):(hour>=start&&hour<end);})){holds.push({code:"SHIFT_SLOT_MISSING",terminalPos,slot});}
    }
    const third=expectsThird?rows.filter(row=>{const hour=+parts(new Date(row.openedAt)).hour;return hour>=thirdShiftStartHour||hour<dayStartHour;}):[];
    if(required.includes(3)&&!third.length)holds.push({code:"THIRD_SHIFT_MISSING",terminalPos});
    if(third.some(row=>row.status!=="CLOSED"))holds.push({code:"THIRD_SHIFT_OPEN",terminalPos});
  }
  return {ready:holds.length===0,holds,period,sessionIds:accepted.map(row=>row.id),...(thirdShiftNotWorked&&!moreThanTwoShifts&&holds.length===0?{thirdShiftNotWorked:true}:{})};
}

export function summarizeCashVariances(rows,{dayStartHour=7}={}){
  const groups=new Map(),seen=new Set();
  for(const row of rows){
    if(row.status!=="CLOSED"||!row.companyId||!row.storeId||!row.terminalPos||!["STORE","DELIVERY"].includes(row.cashChain)||!Number.isFinite(new Date(row.openedAt).getTime())||!knownAmount(row.variance))fail("Η βάρδια δεν έχει οριστική καταγεγραμμένη διαφορά και αλυσίδα ταμείου.");
    if(!row.id||seen.has(row.id))fail("Διπλή ή άγνωστη ταυτότητα βάρδιας.");seen.add(row.id);
    const p=parts(new Date(row.openedAt)),calendarDay=`${p.year}-${p.month}-${p.day}`,day=+p.hour<dayStartHour?reportDayOffset(calendarDay,-1):calendarDay;
    reportWallTime(day,dayStartHour);
    const key=JSON.stringify([row.companyId,row.storeId,row.terminalPos,row.cashChain,day]);
    const group=groups.get(key)||{companyId:row.companyId,storeId:row.storeId,terminalPos:row.terminalPos,cashChain:row.cashChain,day,originalShortageCents:0,originalSurplusCents:0,rows:[],ids:new Set()};
    if(!row.id||group.ids.has(row.id))fail("Διπλή ή άγνωστη ταυτότητα βάρδιας.");group.ids.add(row.id);
    const cents=Math.round(Number(row.variance)*100);
    if(!Number.isSafeInteger(cents))fail("Μη έγκυρη διαφορά ταμείου.");
    group.originalShortageCents+=Math.max(0,-cents);group.originalSurplusCents+=Math.max(0,cents);
    if(!Number.isSafeInteger(group.originalShortageCents)||!Number.isSafeInteger(group.originalSurplusCents))fail("Το σύνολο υπερβαίνει την ακρίβεια της αναφοράς.");
    group.rows.push({sessionId:row.id,employeeId:row.openedBy,employeeName:row.openedByName,variance:cents/100});groups.set(key,group);
  }
  return [...groups.values()].map(({ids,originalShortageCents,originalSurplusCents,...group})=>({...group,originalShortage:originalShortageCents/100,originalSurplus:originalSurplusCents/100,offset:Math.min(originalShortageCents,originalSurplusCents)/100,netVariance:(originalSurplusCents-originalShortageCents)/100,employeeLiabilityAdjusted:false}));
}

// Monthly description of recorded opening users, never Employee/payroll identity
// or liability. Consume the already validated original groups without changing
// their per-day/POS offset or attributing it to a person.
export function summarizeOpeningOperators(groups){
  const unavailable=()=>({complete:false,reason:"INVALID_OPERATOR_SUMMARY_SOURCE",operators:null});
  if(!Array.isArray(groups))return unavailable();
  const summaries=new Map(),seen=new Set();
  for(const group of groups){
    if(!group?.companyId||!group.storeId||!group.terminalPos||!/^\d{4}-\d{2}-\d{2}$/.test(group.day)||!["STORE","DELIVERY"].includes(group.cashChain)||!Array.isArray(group.rows))return unavailable();
    for(const row of group.rows){
      if(!row?.sessionId||seen.has(row.sessionId)||typeof row.variance!=="number"||!Number.isFinite(row.variance))return unavailable();
      seen.add(row.sessionId);
      const cents=Math.round(row.variance*100);
      if(!Number.isSafeInteger(cents)||Math.abs(row.variance-cents/100)>1e-9)return unavailable();
      const operatorId=typeof row.employeeId==="string"&&row.employeeId.trim()&&row.employeeId===row.employeeId.trim()?row.employeeId:null;
      // Missing identities remain individually traceable, never merged by name.
      const key=JSON.stringify([group.companyId,group.storeId,group.cashChain,operatorId,operatorId?null:row.sessionId]);
      const item=summaries.get(key)||{companyId:group.companyId,storeId:group.storeId,cashChain:group.cashChain,operatorId,identityStatus:operatorId?"RECORDED_OPENING_USER":"UNATTRIBUTED",recordedNames:[],sessionCount:0,originalShortageCents:0,originalSurplusCents:0,netVarianceCents:0,sessions:[],employeeLiabilityAdjusted:false};
      const name=typeof row.employeeName==="string"?row.employeeName.trim():"";
      if(name&&!item.recordedNames.includes(name))item.recordedNames.push(name);
      item.sessionCount++;item.originalShortageCents+=Math.max(0,-cents);item.originalSurplusCents+=Math.max(0,cents);item.netVarianceCents+=cents;
      if(![item.originalShortageCents,item.originalSurplusCents,item.netVarianceCents].every(Number.isSafeInteger))return unavailable();
      item.sessions.push({sessionId:row.sessionId,day:group.day,terminalPos:group.terminalPos,variance:row.variance});summaries.set(key,item);
    }
  }
  return {complete:true,reason:null,operators:[...summaries.values()].map(({originalShortageCents,originalSurplusCents,netVarianceCents,...item})=>({...item,originalShortage:originalShortageCents/100,originalSurplus:originalSurplusCents/100,netVariance:netVarianceCents/100}))};
}
