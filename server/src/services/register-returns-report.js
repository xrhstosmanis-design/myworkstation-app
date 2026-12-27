import crypto from "node:crypto";
import XLSX from "../lib/xlsx.js";
import {z} from "zod";
import {readOpenRegisterReturns} from "./register-returns.js";

// Weekly file with every return the fiscal register still holds, for the store's accountant.
// Off until the owner sets an address. Sending never settles a return: the owner does that afterwards.
export const reportSettingsSchema=z.object({email:z.string().trim().toLowerCase().max(254).email().or(z.literal("")),weekly:z.boolean()}).strict()
  .refine(value=>value.email||!value.weekly,{message:"Συμπλήρωσε το email του λογιστή."});
export const reportSendSchema=z.object({requestId:z.string().uuid()}).strict();
const MAX_ATTEMPTS=5;
const reject=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const cents=value=>Math.round(Number(value||0)*100);
const clean=value=>String(value||"").replace(/[\u0000-\u001f\u007f]+/g," ").trim();
const greekDate=day=>day.split("-").reverse().join("/");
const methods={CASH:"Μετρητά",CARD:"Κάρτα",IRIS:"IRIS"};
const parts=at=>Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Athens",weekday:"short",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(at)).map(part=>[part.type,part.value]));
const shift=(day,days)=>{const at=new Date(`${day}T12:00:00Z`);at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10)};

// The current Athens week: its Monday, the Sunday that the file covers up to, and whether Monday 08:00 has passed.
export function reportWeek(now=new Date()){
  const p=parts(now),index=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(p.weekday),monday=shift(`${p.year}-${p.month}-${p.day}`,-index);
  return {monday,through:shift(monday,-1),due:index>0||Number(p.hour)>=8};
}
const today=now=>{const p=parts(now);return `${p.year}-${p.month}-${p.day}`};

export async function buildRegisterReturnsFile(db,{companyId,storeId,through}){
  const [store]=await db.$queryRaw`SELECT s."name" AS "store",c."name" AS "company",c."taxId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" WHERE s."id"=${storeId} AND s."companyId"=${companyId}`;
  if(!store)reject("Δεν βρέθηκε το κατάστημα.",404);
  const rows=(await readOpenRegisterReturns(db,{companyId,storeId})).filter(row=>row.day<=through).reverse(),ids=rows.map(row=>row.id);
  const lines=ids.length?await db.$queryRaw`SELECT l."saleId",l."description",-l."quantity" AS "quantity",l."vatRate",-l."lineTotal" AS "amount" FROM "SaleLine" l WHERE l."saleId"=ANY(${ids}::text[]) ORDER BY l."saleId",l."id"`:[];
  const [source]=await db.$queryRaw`SELECT to_regclass('"FtextCashRequest"') IS NOT NULL AS "ftext"`;
  const numbers=source?.ftext&&ids.length?await db.$queryRaw`SELECT s."id",r."result"->>'dayCounter' AS "number",r."result"->>'dayId' AS "z" FROM "Sale" s JOIN "FtextCashRequest" r ON r."saleId"=s."originalSaleId" AND r."companyId"=s."companyId" AND r."storeId"=s."storeId" WHERE s."id"=ANY(${ids}::text[]) AND r."result"->>'dayCounter' IS NOT NULL`:[];
  const number=new Map(numbers.map(row=>[row.id,row])),vat=new Map(),body=[];
  let total=0;
  rows.forEach((row,index)=>{
    const p=parts(row.occurredAt),original=row.original?parts(row.original.occurredAt):null,receipt=number.get(row.id);
    total+=cents(row.amount);
    for(const line of lines.filter(item=>item.saleId===row.id)){
      const rate=Number(line.vatRate||0),gross=cents(line.amount);
      vat.set(rate,(vat.get(rate)||0)+gross);
      body.push([index+1,`${p.day}/${p.month}/${p.year}`,`${p.hour}:${p.minute}`,row.terminalPos||"",clean(line.description),Number(line.quantity),rate,gross/100,methods[row.paymentMethod]||"",
        original?`${original.day}/${original.month}/${original.year} ${original.hour}:${original.minute}`:"Δεν δηλώθηκε",original?row.original.total:"",receipt?`Ζ ${receipt.z} · Νο ${receipt.number}`:"",clean(row.reason),row.reportedAt?"Και σε προηγούμενο αρχείο":"Νέα"]);
    }
  });
  const title=[[`Επιστροφές που δεν καταχωρίστηκαν στην ταμειακή — ${clean(store.store)}`],[`${clean(store.company)}${store.taxId?` · ΑΦΜ ${clean(store.taxId)}`:""}`],[`Έως ${greekDate(through)}`],[]];
  const sheet=XLSX.utils.aoa_to_sheet([...title,["Α/Α","Ημερομηνία","Ώρα","Ταμείο","Είδος","Ποσότητα","ΦΠΑ %","Αξία με ΦΠΑ","Πληρωμή επιστροφής","Αρχική απόδειξη","Ποσό αρχικής","Αριθμός αρχικής","Αιτία","Κατάσταση"],...body,[],["","","","","ΣΥΝΟΛΟ","","",total/100]]);
  sheet["!cols"]=[6,12,8,20,42,10,8,13,18,18,13,18,24,26].map(wch=>({wch}));
  const totals=XLSX.utils.aoa_to_sheet([...title,["ΦΠΑ %","Αξία με ΦΠΑ","Καθαρή αξία","ΦΠΑ"],...[...vat].sort((a,b)=>a[0]-b[0]).map(([rate,gross])=>{const net=Math.round(gross/(1+rate/100));return [rate,gross/100,net/100,(gross-net)/100]}),["ΣΥΝΟΛΟ",[...vat.values()].reduce((sum,value)=>sum+value,0)/100]]);
  totals["!cols"]=[10,14,14,12].map(wch=>({wch}));
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,"Επιστροφές");XLSX.utils.book_append_sheet(book,totals,"Σύνολα ΦΠΑ");
  const name=clean(store.store).replace(/[^\p{L}\p{N}]+/gu,"_").replace(/^_|_$/g,"");
  return {store:clean(store.store),company:clean(store.company),taxId:clean(store.taxId),through,ids,count:rows.length,fresh:rows.filter(row=>!row.reportedAt).length,total:total/100,
    filename:`Epistrofes_${name}_${through}.xlsx`,data:XLSX.write(book,{type:"buffer",bookType:"xlsx"})};
}

export function registerReturnsEmail(file){
  const euro=file.total.toLocaleString("el-GR",{style:"currency",currency:"EUR"});
  return {subject:`Επιστροφές προς ακύρωση · ${file.store} · έως ${greekDate(file.through)}`.slice(0,250),
    text:[`Επιχείρηση: ${file.company}${file.taxId?` (ΑΦΜ ${file.taxId})`:""}`,`Κατάστημα: ${file.store}`,"",
      `Στο συνημμένο Excel είναι οι επιστροφές έως ${greekDate(file.through)} που καταγράφηκαν στο πρόγραμμα, αλλά όχι στην ταμειακή. Η αρχική απόδειξη παραμένει στο Ζ.`,"",
      `Επιστροφές: ${file.count}`,`Σύνολο με ΦΠΑ: ${euro}`,...(file.count>file.fresh?[`Νέες: ${file.fresh}. Οι υπόλοιπες ήταν και σε προηγούμενο αρχείο και εκκρεμούν ακόμη.`]:[]),"",
      "Παρακαλούμε για την τακτοποίησή τους και για ενημέρωση του καταστήματος με τον αριθμό και την ημερομηνία των παραστατικών.","","Το μήνυμα στάλθηκε από το MyWorkStation για λογαριασμό της επιχείρησης."].join("\n")};
}

export async function readReportState(db,{companyId,storeId}){
  const [table]=await db.$queryRaw`SELECT to_regclass('"RegisterReturnReport"') IS NOT NULL AS "exists"`;
  if(!table?.exists)return {email:"",weekly:false,sent:[]};
  const [[settings],sent]=await Promise.all([
    db.$queryRaw`SELECT "email","weekly" FROM "RegisterReturnReportSettings" WHERE "storeId"=${storeId} AND "companyId"=${companyId}`,
    db.$queryRaw`SELECT "id","status","email","saleIds","total","actorName","createdAt" FROM "RegisterReturnReport" WHERE "storeId"=${storeId} AND "companyId"=${companyId} AND "status"<>'EMPTY' ORDER BY "createdAt" DESC,"id" LIMIT 6`
  ]);
  return {email:settings?.email||"",weekly:settings?.weekly===true,sent:sent.map(row=>({...row,total:Number(row.total),count:row.saleIds.length}))};
}

export async function saveReportSettings(db,{companyId,storeId,actor},body){
  // weeklySince keeps a change made midweek from sending at once: the first automatic file is the next Monday.
  await db.$executeRaw`INSERT INTO "RegisterReturnReportSettings" ("storeId","companyId","email","weekly","weeklySince","updatedBy","updatedAt") VALUES (${storeId},${companyId},${body.email},${body.weekly},CASE WHEN ${body.weekly} THEN clock_timestamp() END,${actor.id},clock_timestamp())
    ON CONFLICT ("storeId") DO UPDATE SET "companyId"=EXCLUDED."companyId","email"=EXCLUDED."email","weekly"=EXCLUDED."weekly","updatedBy"=EXCLUDED."updatedBy","updatedAt"=EXCLUDED."updatedAt",
      "weeklySince"=CASE WHEN NOT EXCLUDED."weekly" THEN NULL WHEN "RegisterReturnReportSettings"."weekly" THEN "RegisterReturnReportSettings"."weeklySince" ELSE EXCLUDED."weeklySince" END`;
  return {ok:true};
}

// One claimed row per store and key is written before any email, so a restart or a second server never sends it twice.
async function deliver(db,{companyId,storeId,periodKey,through,email,actorName,send}){
  const id=crypto.randomUUID();
  const claimed=await db.$queryRaw`INSERT INTO "RegisterReturnReport" ("id","companyId","storeId","periodKey","status","attempts","email","saleIds","total","actorName","createdAt") VALUES (${id},${companyId},${storeId},${periodKey},'SENDING',1,${email},'[]'::jsonb,0,${actorName},clock_timestamp())
    ON CONFLICT ("storeId","periodKey") DO UPDATE SET "status"='SENDING',"attempts"="RegisterReturnReport"."attempts"+1,"email"=EXCLUDED."email","createdAt"=EXCLUDED."createdAt" WHERE "RegisterReturnReport"."status"='FAILED' AND "RegisterReturnReport"."attempts"<${MAX_ATTEMPTS} RETURNING "id"`;
  if(!claimed.length)return {status:"ALREADY_DONE"};
  const key=claimed[0].id,finish=(status,file)=>db.$executeRaw`UPDATE "RegisterReturnReport" SET "status"=${status},"saleIds"=${JSON.stringify(file?.ids||[])}::jsonb,"total"=${file?.total||0}::numeric WHERE "id"=${key}`;
  let file;
  try{file=await buildRegisterReturnsFile(db,{companyId,storeId,through})}catch(error){await finish("FAILED");throw error}
  if(!file.count){await finish("EMPTY");return {status:"EMPTY"}}
  try{
    const receipt=await send({companyId,storeId,to:email,...registerReturnsEmail(file),attachments:[{filename:file.filename,content:file.data}]});
    if(!receipt?.accepted?.includes(email)){await finish("FAILED",file);return {status:"FAILED"}}
  }catch(error){
    // A definite refusal may be retried. Anything unclear may have been delivered, so it is never repeated by itself.
    const cause=error?.cause||error,refused=error?.status===503||error?.status===422||Number(cause?.responseCode)>=400||["EAUTH","ENOAUTH","ECONNREFUSED","EDNS"].includes(String(cause?.code||"").toUpperCase());
    const status=refused?"FAILED":"UNCONFIRMED";await finish(status,file);return {status};
  }
  await finish("SENT",file);
  return {status:"SENT",count:file.count,total:file.total};
}

export async function sendRegisterReturnsNow(db,{companyId,storeId,actor},{requestId},{send,now=new Date()}){
  const state=await readReportState(db,{companyId,storeId});
  if(!state.email)reject("Αποθήκευσε πρώτα το email του λογιστή.",422);
  const result=await deliver(db,{companyId,storeId,periodKey:`manual:${requestId}`,through:today(now),email:state.email,actorName:actor.name,send});
  if(result.status==="EMPTY")reject("Δεν υπάρχουν ανοιχτές επιστροφές για αποστολή.");
  if(result.status==="FAILED")reject("Το email δεν στάλθηκε. Έλεγξε τη διεύθυνση και δοκίμασε ξανά.",502);
  if(result.status==="UNCONFIRMED")reject("Δεν επιβεβαιώθηκε αν το email έφυγε. Ρώτησε τον λογιστή πριν το ξαναστείλεις.",502);
  return {...result,email:state.email};
}

export function createRegisterReturnsScheduler({db,work,send,moduleEnabled,intervalMs=15*60_000,now=()=>new Date()}){
  let timer=null,inflight=false;
  work.onStop(()=>clearInterval(timer));
  async function sweep(){
    const at=now(),week=reportWeek(at);
    if(inflight||work.stopping||!week.due)return;
    inflight=true;
    try{
      const [table]=await db.$queryRaw`SELECT to_regclass('"RegisterReturnReport"') IS NOT NULL AS "exists"`;
      if(!table?.exists)return;
      const stores=await db.$queryRaw`SELECT r."storeId",r."companyId",r."email" FROM "RegisterReturnReportSettings" r JOIN "Store" s ON s."id"=r."storeId" AND s."companyId"=r."companyId" AND s."active" JOIN "Company" c ON c."id"=r."companyId" AND c."active"
        WHERE r."weekly" AND r."email"<>'' AND r."weeklySince"<((${week.monday}::date+interval '8 hours') AT TIME ZONE 'Europe/Athens')
          AND NOT EXISTS(SELECT 1 FROM "RegisterReturnReport" d WHERE d."storeId"=r."storeId" AND d."periodKey"=${week.monday} AND NOT (d."status"='FAILED' AND d."attempts"<${MAX_ATTEMPTS})) ORDER BY r."storeId" LIMIT 2000`;
      for(const {companyId,storeId,email} of stores){
        if(work.stopping)break;
        try{if(await moduleEnabled({companyId,storeId}))await deliver(db,{companyId,storeId,periodKey:week.monday,through:week.through,email,actorName:"Αυτόματα",send})}
        catch(error){console.error("REGISTER_RETURNS_REPORT_FAILED",storeId,error?.code||error?.name)}
      }
    }finally{inflight=false}
  }
  return {sweep,start(){
    if(timer||work.stopping)return;
    timer=setInterval(()=>{if(!work.stopping&&!inflight)work.track(sweep()).catch(()=>console.error("REGISTER_RETURNS_SWEEP_FAILED"))},intervalMs);
    timer.unref?.();
  }};
}
