import { prisma } from "../prisma.js";
import {normalizeLabelDesign} from "../../../shared/label-design.mjs";

export const defaultLabelSettings = Object.freeze({widthMm:60,heightMm:38,printerName:""});

let ready;
async function createTable(){
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreLabelSettings" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"widthMm" INTEGER NOT NULL DEFAULT 60,"heightMm" INTEGER NOT NULL DEFAULT 38,"printerName" TEXT NOT NULL DEFAULT '',"updatedBy" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  // Το σχέδιο ετικέτας (27/12/2026). Πρώτα ανάγνωση καταλόγου: κανένα κλείδωμα όταν η στήλη υπάρχει.
  const column=await prisma.$queryRaw`SELECT 1 AS found FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='StoreLabelSettings' AND column_name='design'`;
  if(!column.length)await prisma.$executeRawUnsafe(`ALTER TABLE "StoreLabelSettings" ADD COLUMN IF NOT EXISTS "design" TEXT`);
}
async function ensureTable(){
  if(!ready)ready=createTable().catch(error=>{ready=null;throw error});
  await ready;
}

export async function getStoreLabelSettings(companyId,storeId){
  await ensureTable();
  const rows=await prisma.$queryRaw`SELECT "widthMm","heightMm","printerName","design" FROM "StoreLabelSettings" WHERE "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1`;
  const {design:stored,...settings}={...defaultLabelSettings,...rows[0]};
  let parsed=null;
  try{parsed=stored?JSON.parse(stored):null}catch{/* μη αναγνώσιμο σχέδιο: τυπώνεται η απλή ετικέτα */}
  const design=normalizeLabelDesign(parsed);
  // Με σχέδιο ισχύουν οι δικές του διαστάσεις, με ακρίβεια δεκαδικού.
  return design?{...settings,widthMm:design.paper.widthMm,heightMm:design.paper.heightMm,design}:settings;
}

// design: undefined = μένει όπως είναι, null = επιστροφή στην απλή ετικέτα.
export async function saveStoreLabelSettings(companyId,storeId,actorId,settings){
  await ensureTable();
  const keep=settings.design===undefined,design=settings.design?JSON.stringify(settings.design):null;
  await prisma.$executeRaw`INSERT INTO "StoreLabelSettings" ("companyId","storeId","widthMm","heightMm","printerName","design","updatedBy") VALUES (${companyId},${storeId},${Math.round(settings.widthMm)},${Math.round(settings.heightMm)},${settings.printerName},${design},${actorId}) ON CONFLICT ("storeId") DO UPDATE SET "widthMm"=EXCLUDED."widthMm","heightMm"=EXCLUDED."heightMm","printerName"=EXCLUDED."printerName","design"=CASE WHEN ${keep} THEN "StoreLabelSettings"."design" ELSE EXCLUDED."design" END,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW() WHERE "StoreLabelSettings"."companyId"=EXCLUDED."companyId"`;
  return getStoreLabelSettings(companyId,storeId);
}
