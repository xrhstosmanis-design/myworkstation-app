import {randomUUID} from "node:crypto";
import {z} from "zod";
import {isFixedRbsStore} from "../rbs-capdriver-v1.js";

const stop=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const number=z.number().int().min(1).max(99);
const vatRate=z.number().finite().min(0).max(100);
export const rbsDepartmentsSchema=z.object({
  confirmed:z.literal(true,{errorMap:()=>({message:"Επιβεβαίωσε ότι τα τμήματα είναι ίδια με της ταμειακής."})}),
  rows:z.array(z.object({id:z.string().min(1).max(200),number:number.nullable(),vatRate}).strict()).max(99),
  added:z.array(z.object({number,name:z.string().trim().min(2).max(80),vatRate}).strict()).max(40).default([])
}).strict();

// A department counts as confirmed only while its number, VAT and state are exactly what was saved in the RBS settings.
// Both sides use the database session zone, like the CURRENT_TIMESTAMP that wrote them. The millisecond covers TIMESTAMP(3) rounding of a row written in the same transaction as the confirmation.
const confirmedUntil=settings=>settings?.confirmedAt?new Date(new Date(settings.confirmedAt).getTime()+1):null;

export async function readRbsDepartments(db,{companyId,storeId,settings}){
  const until=confirmedUntil(settings);
  const rows=await db.$queryRaw`SELECT v."id",v."cashRegisterDepartment" AS "number",v."description" AS "name",v."vatRate"::float8 AS "vatRate",
      COALESCE(v."updatedAt"<=${until}::timestamptz::timestamp,FALSE) AS "confirmed",
      COUNT(p."id")::int AS "products",(COUNT(p."id") FILTER (WHERE p."vatRate"<>v."vatRate"))::int AS "otherVat"
    FROM "ManagementVatDepartment" v LEFT JOIN "Product" p ON p."vatDepartmentId"=v."id" AND p."companyId"=v."companyId" AND p."active"=TRUE
    WHERE v."companyId"=${companyId} AND v."active"=TRUE GROUP BY v."id" ORDER BY v."cashRegisterDepartment" NULLS LAST,v."vatRate",v."description"`;
  const [{count}]=await db.$queryRaw`SELECT COUNT(*)::int AS "count" FROM "Product" WHERE "companyId"=${companyId} AND "active"=TRUE AND "vatDepartmentId" IS NULL`;
  const fixed=isFixedRbsStore({companyId,storeId,storeCompanyId:companyId}),sharedWith=fixed?null:await sharedStore(db,{companyId,storeId});
  return {fixed,sharedWith,rows,productsWithoutDepartment:count,confirmed:fixed||Boolean(settings&&rows.length&&rows.every(row=>row.confirmed)&&!departmentProblem(rows))};
}

// VAT departments belong to the company. Numbers may not change under another store that already prints with them.
async function sharedStore(db,{companyId,storeId}){
  const others=await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "companyId"=${companyId} AND "id"<>${storeId}`;
  if(!others.length)return null;
  const fixed=others.find(store=>isFixedRbsStore({companyId,storeId:store.id,storeCompanyId:companyId}));
  if(fixed)return fixed.name;
  const [table]=await db.$queryRaw`SELECT to_regclass('"StoreRbsInstallationSettings"')::text AS "name"`;
  if(!table?.name)return null;
  const [saved]=await db.$queryRaw`SELECT s."name" FROM "StoreRbsInstallationSettings" r JOIN "Store" s ON s."id"=r."storeId" WHERE r."companyId"=${companyId} AND r."storeId"<>${storeId} LIMIT 1`;
  return saved?.name||null;
}

export function departmentProblem(rows){
  if(!rows.some(row=>row.number!==null))return "Συμπλήρωσε τα τμήματα της ταμειακής.";
  const used=new Map();
  for(const row of rows){
    if(row.number===null){if(row.products)return `Το «${row.name}» έχει ${row.products} είδη και δεν έχει αριθμό τμήματος.`;continue}
    if(row.number<1||row.number>99)return `Ο αριθμός τμήματος στο «${row.name}» πρέπει να είναι από 1 έως 99.`;
    const other=used.get(row.number);
    if(other&&other.vatRate!==row.vatRate)return `Το τμήμα ${row.number} υπάρχει δύο φορές με διαφορετικό ΦΠΑ: «${other.name}» ${other.vatRate}% και «${row.name}» ${row.vatRate}%.`;
    used.set(row.number,row);
  }
  return null;
}

// Runs in the same transaction that saves the RBS settings.
export async function saveRbsDepartments(tx,{companyId,storeId,departments}){
  if(isFixedRbsStore({companyId,storeId,storeCompanyId:companyId}))return;
  const parsed=rbsDepartmentsSchema.safeParse(departments||{});
  if(!parsed.success)stop(parsed.error.issues.some(issue=>issue.path[0]==="confirmed")?"Επιβεβαίωσε ότι τα τμήματα είναι ίδια με της ταμειακής.":"Έλεγξε τα τμήματα της ταμειακής: αριθμός από 1 έως 99, όνομα και ΦΠΑ.",400);
  const body=parsed.data;
  const current=await tx.$queryRaw`SELECT "id","cashRegisterDepartment" AS "number","vatRate"::float8 AS "vatRate" FROM "ManagementVatDepartment" WHERE "companyId"=${companyId} AND "active"=TRUE ORDER BY "id" FOR UPDATE`;
  const sent=new Map(body.rows.map(row=>[row.id,row]));
  if(sent.size!==current.length||current.some(row=>sent.get(row.id)?.vatRate!==row.vatRate))stop("Τα τμήματα ΦΠΑ άλλαξαν στο μεταξύ. Άνοιξε ξανά την οθόνη και έλεγξέ τα.");
  const changed=current.filter(row=>sent.get(row.id).number!==row.number);
  if(changed.length||body.added.length){
    const shared=await sharedStore(tx,{companyId,storeId});
    if(shared)stop(`Τα τμήματα είναι κοινά με το κατάστημα «${shared}», που έχει ήδη ταμειακή. Δεν αλλάζουν από εδώ.`);
  }
  for(const row of changed)await tx.$executeRaw`UPDATE "ManagementVatDepartment" SET "cashRegisterDepartment"=${sent.get(row.id).number},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${row.id} AND "companyId"=${companyId}`;
  for(const row of body.added)await tx.$executeRaw`INSERT INTO "ManagementVatDepartment" ("id","companyId","cashRegisterDepartment","description","vatRate","commerce","active") VALUES (${randomUUID()},${companyId},${row.number},${row.name},${row.vatRate},TRUE,TRUE)`;
  const problem=departmentProblem((await readRbsDepartments(tx,{companyId,storeId,settings:null})).rows);
  if(problem)stop(problem);
}

// Null for stores with a reviewed profile in code. Every other store prints only from its own confirmed departments.
export async function confirmedRbsDepartments(db,{companyId,storeId,storeCompanyId,settings}){
  if(isFixedRbsStore({companyId,storeId,storeCompanyId}))return null;
  if(!settings)stop("Δεν έχουν αποθηκευτεί οι Ρυθμίσεις RBS για αυτό το POS.");
  return db.$queryRaw`SELECT "cashRegisterDepartment" AS "department","vatRate"::float8 AS "vatRate",
      "updatedAt"<=${confirmedUntil(settings)}::timestamptz::timestamp AS "confirmed"
    FROM "ManagementVatDepartment" WHERE "companyId"=${companyId} AND "active"=TRUE AND "cashRegisterDepartment" BETWEEN 1 AND 99`;
}
