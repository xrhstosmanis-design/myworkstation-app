import {z} from 'zod';
import {greeceRangeDate} from '../../../shared/greece-time.mjs';
import {operatorActivityLabel,operatorActivityRequests} from '../../../shared/operator-activity.mjs';
import {authorizeStaffAdmin} from './backoffice-staff-accounts.js';
import {staffError} from './backoffice-staff-access.js';

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/),PAGE=100,MAX_DAYS=93;
const schema=z.object({from:day,to:day,userId:z.string().min(1).max(200).optional(),storeId:z.string().min(1).max(200).optional(),before:z.string().datetime().optional()}).strict();
const verbs={POST:'Καταχώριση',PUT:'Αλλαγή',PATCH:'Αλλαγή',DELETE:'Διαγραφή'};
const text=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,160):null;
const amount=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
const productOf=path=>/^\/api\/(?:owner-products|management\/preparation\/products)\/([^/]+)\/[^/]+/.exec(String(path||''))?.[1]||null;

// Owner-only history of what BackOffice operators did. It reads the records the
// native writers already keep and never returns raw details or personal fields.
export async function readOperatorActivity(db,user,rawQuery={}){
  await authorizeStaffAdmin(db,user);
  const parsed=schema.safeParse(rawQuery);if(!parsed.success)throw staffError(400,'ACTIVITY_QUERY','Έλεγξε το διάστημα.');
  const query=parsed.data,from=greeceRangeDate(query.from),end=greeceRangeDate(query.to,true);
  if(!Number.isFinite(from?.getTime?.())||!Number.isFinite(end?.getTime?.())||from>end)throw staffError(400,'ACTIVITY_QUERY','Έλεγξε το διάστημα.');
  if(end-from>MAX_DAYS*86400000)throw staffError(400,'ACTIVITY_RANGE','Διάλεξε έως τρεις μήνες.');
  const companyId=user.companyId,to=query.before&&new Date(query.before)<end?new Date(query.before):end;
  const operators=await db.$queryRaw`SELECT a."userId" AS "id",u."fullName" FROM "BackofficeStaffAccount" a JOIN "User" u ON u."id"=a."userId" AND u."companyId"=a."companyId" WHERE a."companyId"=${companyId} ORDER BY u."fullName" LIMIT 501`;
  const stores=await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "companyId"=${companyId} ORDER BY "name" LIMIT 201`;
  if(query.userId&&!operators.some(row=>row.id===query.userId)||query.storeId&&!stores.some(row=>row.id===query.storeId))throw staffError(404,'STAFF_OBJECT_NOT_FOUND','Δεν βρέθηκε στην εταιρεία.');
  const actors=query.userId?[query.userId]:operators.map(row=>row.id),storeIds=query.storeId?[query.storeId]:stores.map(row=>row.id),storeFilter=query.storeId||null;
  const base={operators:operators.map(({id,fullName})=>({id,fullName})),stores:stores.map(({id,name})=>({id,name}))};
  if(!actors.length)return {...base,items:[],nextBefore:null};
  const [present]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"') IS NOT NULL AS "operator",to_regclass('"WorkforceAuditLog"') IS NOT NULL AS "workforce",to_regclass('"StoreTransaction"') IS NOT NULL AS "transactions"`;
  const limit=PAGE+1,rows=[];
  rows.push(...await db.$queryRaw`SELECT 'STAFF' AS "kind","id","actorId","event","detail","detail"->>'storeId' AS "storeId","createdAt" FROM "BackofficeStaffAudit"
    WHERE "companyId"=${companyId} AND "actorId"=ANY(${actors}::text[]) AND "createdAt">=${from} AND "createdAt"<${to} AND (${storeFilter}::text IS NULL OR "detail"->>'storeId'=${storeFilter}) ORDER BY "createdAt" DESC LIMIT ${limit}`);
  if(present?.operator)rows.push(...await db.$queryRaw`SELECT 'STORE' AS "kind","id","actorId","eventType" AS "event","details" AS "detail","storeId","createdAt" FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=ANY(${storeIds}::text[]) AND "actorId"=ANY(${actors}::text[]) AND "createdAt">=${from} AND "createdAt"<${to} AND "eventType" NOT LIKE 'STORE_CHAT_%' ORDER BY "createdAt" DESC LIMIT ${limit}`);
  if(present?.workforce)rows.push(...await db.$queryRaw`SELECT 'WORKFORCE' AS "kind","id","actorUserId" AS "actorId","action" AS "event",NULL::jsonb AS "detail","storeId",("createdAt" AT TIME ZONE 'UTC') AS "createdAt" FROM "WorkforceAuditLog"
    WHERE "companyId"=${companyId} AND "actorUserId"=ANY(${actors}::text[]) AND "createdAt">=(${from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt"<(${to}::timestamptz AT TIME ZONE 'UTC') AND "action" NOT LIKE 'STORE_CHAT_%' AND (${storeFilter}::text IS NULL OR "storeId"=${storeFilter}) ORDER BY "createdAt" DESC LIMIT ${limit}`);
  if(present?.transactions)rows.push(...await db.$queryRaw`SELECT 'TRANSACTION' AS "kind","id","actorId","type" AS "event",jsonb_build_object('amount',"amount",'description',"description",'supplierName',"supplierName",'reversed',"reversedAt" IS NOT NULL) AS "detail","storeId","createdAt" FROM "StoreTransaction"
    WHERE "companyId"=${companyId} AND "storeId"=ANY(${storeIds}::text[]) AND "actorId"=ANY(${actors}::text[]) AND "createdAt">=${from} AND "createdAt"<${to} ORDER BY "createdAt" DESC LIMIT ${limit}`);
  rows.sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)||String(b.id).localeCompare(String(a.id)));
  // Same-instant rows stay together, so a page boundary never drops one.
  let page=rows.slice(0,PAGE);const more=rows.length>PAGE;
  if(more){const last=new Date(page.at(-1).createdAt).getTime(),whole=page.filter(row=>new Date(row.createdAt).getTime()!==last);if(whole.length)page=whole}
  const productIds=[...new Set(page.map(row=>productOf(row.detail?.path)).filter(Boolean))];
  const products=productIds.length?await db.$queryRaw`SELECT "id","name" FROM "Product" WHERE "companyId"=${companyId} AND "id"=ANY(${productIds}::text[])`:[];
  const names=new Map(products.map(row=>[row.id,row.name])),people=new Map(operators.map(row=>[row.id,row.fullName])),storeNames=new Map(stores.map(row=>[row.id,row.name]));
  return {...base,nextBefore:more?new Date(new Date(page.at(-1).createdAt).getTime()).toISOString():null,items:page.map(row=>{
    const detail=row.detail&&typeof row.detail==='object'?row.detail:{},requested=operatorActivityRequests.includes(row.event);
    const subject=text(names.get(productOf(detail.path)))||text(detail.productName)||text(detail.supplierName)||text(detail.name);
    return {id:`${row.kind}:${row.id}`,at:new Date(row.createdAt).toISOString(),operator:people.get(row.actorId)||'—',store:storeNames.get(row.storeId)||null,
      label:operatorActivityLabel(row.kind,row.event,detail.capability),action:requested?verbs[detail.method]||null:null,status:requested?'REQUESTED':row.kind==='TRANSACTION'&&detail.reversed===true?'REVERSED':'RECORDED',
      subject,document:text(detail.documentNumber),note:row.kind==='TRANSACTION'?text(detail.description):text(detail.reason),amount:row.kind==='TRANSACTION'?amount(detail.amount):amount(detail.totalGross)};
  })};
}
