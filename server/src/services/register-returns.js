import {z} from "zod";

// Returns that POS recorded without any command to the fiscal register. The original receipt stays
// in the Z, so the Z exceeds the POS total. Settling only records who handled a return and how:
// it never changes a sale, payment, shift, stock or register command.
export const REGISTER_RETURN_ROW_LIMIT=300;
const modes=["INTERNAL_RETURN_PENDING_RBS","INTERNAL_RETURN_FTEXT","SCANNED_CASH_RETURN"];
export const registerReturnStatements=[
  `CREATE TABLE IF NOT EXISTS "RegisterReturnSettlement" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"saleId" TEXT NOT NULL,"action" TEXT NOT NULL,"method" TEXT,"documentNumber" TEXT,"documentDate" DATE,"note" TEXT,"actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE INDEX IF NOT EXISTS "RegisterReturnSettlement_sale_idx" ON "RegisterReturnSettlement" ("storeId","saleId","createdAt")`,
  `CREATE TABLE IF NOT EXISTS "RegisterReturnReportSettings" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"email" TEXT NOT NULL,"weekly" BOOLEAN NOT NULL DEFAULT false,"weeklySince" TIMESTAMPTZ,"updatedBy" TEXT NOT NULL,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE IF NOT EXISTS "RegisterReturnReport" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"periodKey" TEXT NOT NULL,"status" TEXT NOT NULL,"attempts" INTEGER NOT NULL DEFAULT 0,"email" TEXT NOT NULL,"saleIds" JSONB NOT NULL DEFAULT '[]'::jsonb,"total" NUMERIC(14,2) NOT NULL DEFAULT 0,"actorName" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE ("storeId","periodKey"))`
];
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{const at=new Date(`${value}T00:00:00Z`);return !Number.isNaN(at.getTime())&&at.toISOString().slice(0,10)===value});
const saleIds=z.array(z.string().min(1).max(200)).min(1).max(REGISTER_RETURN_ROW_LIMIT).refine(ids=>new Set(ids).size===ids.length);
const optionalText=max=>z.string().trim().max(max).optional().nullable().transform(value=>value||null);
export const settleRegisterReturnsSchema=z.object({saleIds,method:z.enum(["REGISTER","ACCOUNTANT"]),documentNumber:optionalText(80),documentDate:day,note:optionalText(500)}).strict().superRefine((value,ctx)=>{
  if(value.method==="REGISTER"&&!value.documentNumber)ctx.addIssue({code:z.ZodIssueCode.custom,path:["documentNumber"],message:"Γράψε τον αριθμό του παραστατικού της ταμειακής."});
  if(value.method==="ACCOUNTANT"&&!value.documentNumber&&!value.note)ctx.addIssue({code:z.ZodIssueCode.custom,path:["note"],message:"Γράψε πώς το τακτοποίησε ο λογιστής."});
});
export const reopenRegisterReturnSchema=z.object({saleIds:saleIds.refine(ids=>ids.length===1),note:z.string().trim().min(3).max(500)}).strict();

const reject=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const cents=value=>Math.round(Number(value||0)*100);
const euro=value=>value/100;

// One row per return with its latest settlement action. Reads only; the settlement table may not exist yet.
async function returnRows(db,{companyId,storeId,from=null,to=null,saleIds:ids=null}){
  const [tables]=await db.$queryRaw`SELECT to_regclass('"RegisterReturnSettlement"') IS NOT NULL AS "settlements",to_regclass('"RegisterReturnReport"') IS NOT NULL AS "reports",to_regclass('"PosSaleActionAudit"') IS NOT NULL AS "actions"`;
  const [sales,settlements,reports]=await Promise.all([
    db.$queryRaw`
      SELECT s."id",s."transactionMode" AS "mode",s."occurredAt",to_char(s."occurredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Athens','YYYY-MM-DD') AS "day",-s."total" AS "amount",
        o."occurredAt" AS "originalAt",o."total" AS "originalTotal",
        (SELECT MIN(p."method"::text) FROM "Payment" p WHERE p."saleId"=s."id") AS "paymentMethod",
        (SELECT string_agg(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM (-l."quantity")::numeric(14,3)::text))||' × '||l."description",', ' ORDER BY l."id") FROM "SaleLine" l WHERE l."saleId"=s."id") AS "items"
      FROM "Sale" s LEFT JOIN "Sale" o ON o."id"=s."originalSaleId" AND o."companyId"=s."companyId" AND o."storeId"=s."storeId"
      WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."transactionMode"=ANY(${modes}::text[]) AND s."status"='COMPLETED' AND s."total"<0
        AND (${from}::date IS NULL OR (s."occurredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Athens')::date BETWEEN ${from}::date AND ${to}::date)
        AND (${ids}::text[] IS NULL OR s."id"=ANY(${ids}::text[]))
      ORDER BY s."occurredAt" DESC,s."id"`,
    tables?.settlements?db.$queryRaw`SELECT DISTINCT ON ("saleId") "saleId","action","method","documentNumber",to_char("documentDate",'YYYY-MM-DD') AS "documentDate","note","actorName","createdAt" FROM "RegisterReturnSettlement" WHERE "companyId"=${companyId} AND "storeId"=${storeId} ORDER BY "saleId","createdAt" DESC,"id" DESC`:[],
    tables?.reports?db.$queryRaw`SELECT x."saleId",MAX(r."createdAt") AS "reportedAt" FROM "RegisterReturnReport" r CROSS JOIN LATERAL jsonb_array_elements_text(r."saleIds") AS x("saleId") WHERE r."companyId"=${companyId} AND r."storeId"=${storeId} AND r."status"='SENT' GROUP BY 1`:[]
  ]);
  const actions=tables?.actions&&sales.length?await db.$queryRaw`SELECT DISTINCT ON ("saleId") "saleId","reason","actorName","details"->>'terminalPos' AS "terminalPos" FROM "PosSaleActionAudit" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "saleId"=ANY(${sales.map(row=>row.id)}::text[]) AND "actionType" IN ('RETURN_ITEMS','SCANNED_CASH_RETURN') ORDER BY "saleId","createdAt"`:[];
  const reported=new Map(reports.map(row=>[row.saleId,row.reportedAt])),settled=new Map(settlements.map(row=>[row.saleId,row])),audit=new Map(actions.map(row=>[row.saleId,row]));
  return sales.map(row=>{
    const latest=settled.get(row.id),event=audit.get(row.id);
    return {id:row.id,day:row.day,occurredAt:row.occurredAt,cents:cents(row.amount),terminalPos:event?.terminalPos||null,actorName:event?.actorName||null,reason:event?.reason||null,
      paymentMethod:row.paymentMethod||null,items:row.items||"",withoutOriginal:row.mode==="SCANNED_CASH_RETURN",reportedAt:reported.get(row.id)||null,
      original:row.originalAt?{occurredAt:row.originalAt,total:Number(row.originalTotal)}:null,
      settlement:latest?.action==="SETTLED"?{method:latest.method,documentNumber:latest.documentNumber,documentDate:latest.documentDate,note:latest.note,actorName:latest.actorName,createdAt:latest.createdAt}:null};
  });
}
const publicRow=({cents:value,...row})=>({...row,amount:euro(value)});
const summary=rows=>({count:rows.length,total:euro(rows.reduce((sum,row)=>sum+row.cents,0))});

export async function readOpenRegisterReturns(db,scope){return (await returnRows(db,scope)).filter(row=>!row.settlement).map(publicRow)}

export async function readRegisterReturns(db,{companyId,storeId,from,to}){
  const rows=await returnRows(db,{companyId,storeId}),open=rows.filter(row=>!row.settlement);
  const days=new Map();
  for(const row of rows){
    if(row.day<from||row.day>to)continue;
    const key=`${row.day}\n${row.terminalPos||""}`,entry=days.get(key)||{day:row.day,terminalPos:row.terminalPos,rows:[]};
    entry.rows.push(row);days.set(key,entry);
  }
  return {
    open:{...summary(open),oldest:open.at(-1)?.day||null},
    // A register document dated the same day already corrected that day's Z.
    days:[...days.values()].map(({rows:list,...entry})=>{
      const outside=list.filter(row=>!(row.settlement?.method==="REGISTER"&&row.settlement.documentDate===row.day));
      return {...entry,...summary(list),methods:Object.fromEntries(["CASH","CARD","IRIS"].map(method=>[method,summary(list.filter(row=>row.paymentMethod===method)).total])),
        open:list.filter(row=>!row.settlement).length,zDifference:summary(outside).total,withoutOriginal:summary(outside.filter(row=>row.withoutOriginal)).total};
    }).sort((a,b)=>b.day.localeCompare(a.day)||String(a.terminalPos).localeCompare(String(b.terminalPos))),
    rows:open.slice(0,REGISTER_RETURN_ROW_LIMIT).map(publicRow),
    settled:rows.filter(row=>row.settlement&&row.day>=from&&row.day<=to).slice(0,REGISTER_RETURN_ROW_LIMIT).map(publicRow),
    limit:REGISTER_RETURN_ROW_LIMIT
  };
}

let schemaReady;
export function ensureRegisterReturnSchema(db,bootstrap){
  schemaReady??=bootstrap(db,registerReturnStatements,{lockTimeout:"3s"}).catch(error=>{schemaReady=undefined;throw error});
  return schemaReady;
}

export async function recordRegisterReturnAction(db,{companyId,storeId,actor},action,body){
  if(action==="SETTLED"&&body.documentDate>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Athens"}).format(new Date()))reject("Η ημερομηνία παραστατικού δεν μπορεί να είναι μελλοντική.",400);
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`register-returns:${storeId}`})) IS NULL) AS locked`;
    const rows=await returnRows(tx,{companyId,storeId,saleIds:body.saleIds});
    if(rows.length!==body.saleIds.length)reject("Μία επιστροφή δεν βρέθηκε στο κατάστημα. Ανανέωσε τη λίστα.",404);
    if(action==="SETTLED"&&rows.some(row=>row.settlement))reject("Μία επιστροφή έχει ήδη τακτοποιηθεί. Ανανέωσε τη λίστα.");
    if(action==="REOPENED"&&rows.some(row=>!row.settlement))reject("Η επιστροφή είναι ήδη ανοιχτή. Ανανέωσε τη λίστα.");
    if(action==="SETTLED"&&rows.some(row=>body.documentDate<row.day))reject("Η ημερομηνία παραστατικού είναι πριν από την επιστροφή.",400);
    await tx.$executeRaw`INSERT INTO "RegisterReturnSettlement" ("id","companyId","storeId","saleId","action","method","documentNumber","documentDate","note","actorId","actorName","createdAt") SELECT gen_random_uuid()::text,${companyId},${storeId},x."saleId",${action},${body.method||null},${body.documentNumber||null},${body.documentDate||null}::date,${body.note||null},${actor.id},${actor.name},clock_timestamp() FROM unnest(${rows.map(row=>row.id)}::text[]) AS x("saleId")`;
    return {ok:true,...summary(rows)};
  });
}
