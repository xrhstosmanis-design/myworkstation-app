import {payrollWorkDate,STANDARD_DAY_SECONDS} from "./workforce-v2-payroll.js";
import {fullMonthSeconds} from "./workforce-pay-timeline.js";

// The nine mandatory public holidays of the private sector. Time worked on them is paid double,
// so the payroll adds the same amount once more. Months before this rule keep their amounts.
export const HOLIDAY_PAY_FROM="2026-12-01";
const FIXED={"01-01":"Πρωτοχρονιά","01-06":"Θεοφάνια","03-25":"25η Μαρτίου","05-01":"Πρωτομαγιά","08-15":"Δεκαπενταύγουστος","10-28":"28η Οκτωβρίου","12-25":"Χριστούγεννα","12-26":"2η ημέρα Χριστουγέννων"};
// A ministerial decision may move May Day (it does so near Easter): {"YYYY-05-01":"YYYY-MM-DD"}.
export const MOVED_HOLIDAYS=Object.freeze({});

// Orthodox Easter Sunday (Julian computus, 13 days later in the Gregorian calendar until 2099).
export function orthodoxEaster(year){
  const d=(19*(year%19)+15)%30,e=(2*(year%4)+4*(year%7)-d+34)%7,sum=d+e+114;
  return new Date(Date.UTC(year,Math.floor(sum/31)-1,sum%31+1+13)).toISOString().slice(0,10);
}
const nextDay=day=>new Date(Date.parse(`${day}T00:00:00Z`)+86400000).toISOString().slice(0,10);
export function publicHolidays(year,moved=MOVED_HOLIDAYS){
  const days=Object.entries(FIXED).map(([day,name])=>{const date=`${year}-${day}`;return [moved[date]||date,name]});
  return new Map([...days,[nextDay(orthodoxEaster(year)),"Δευτέρα του Πάσχα"]].sort(([a],[b])=>a<b?-1:1));
}
export const holidayName=day=>day>=HOLIDAY_PAY_FROM?publicHolidays(Number(day.slice(0,4))).get(day)||null:null;

// The instant a Greek calendar day begins, in winter or summer time.
export function dayStart(day){
  const utc=Date.parse(`${day}T00:00:00Z`);
  return [3,2].map(hours=>utc-hours*3600000).find(at=>payrollWorkDate(new Date(at))===day&&payrollWorkDate(new Date(at-1))!==day);
}
// Seconds of one attendance on each holiday it touches, from midnight to midnight.
export function holidaySeconds(startedAt,seconds){
  const start=new Date(startedAt).getTime(),end=start+seconds*1000,found=[];
  for(let day=payrollWorkDate(new Date(start));dayStart(day)<end;day=nextDay(day)){
    const name=holidayName(day),shared=Math.floor((Math.min(end,dayStart(nextDay(day)))-Math.max(start,dayStart(day)))/1000);
    if(name&&shared>0)found.push({day,name,seconds:shared});
  }
  return found;
}

const money=value=>Math.round((value+Number.EPSILON)*100)/100;
// A fixed wage has no hourly price: the 8 hours set for the person, or the wage over a 5x8 month.
export function extraPerSecond(term,day){
  if(!term||term.amount==null)return 0;
  if(term.paymentType==="HOURLY")return term.amount/3600;
  if(term.paymentType==="DAILY")return term.amount/STANDARD_DAY_SECONDS;
  return term.dayValue?term.dayValue/STANDARD_DAY_SECONDS:term.amount/fullMonthSeconds(day);
}
export function holidayPay(byDay,terms){
  const days=[...byDay.values()].sort((a,b)=>a.day<b.day?-1:1).map(item=>{
    const term=terms.filter(row=>row.from===null||row.from<=item.day).at(-1)||terms[0];
    return {...item,amount:money(item.seconds*extraPerSecond(term,item.day))};
  });
  return days.length?{amount:money(days.reduce((sum,item)=>sum+item.amount,0)),seconds:days.reduce((sum,item)=>sum+item.seconds,0),days}:null;
}
