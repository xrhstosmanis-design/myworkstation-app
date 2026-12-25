// 25/12/2026, owner instruction: Αντώνης Παπαδήμος (ΔΙΑΔΟΧΟΥ) stopped. Closes his payroll card and
// his till login, like the two deactivation buttons of the app. Shifts and payments stay.
// Runs once: a later reactivation by the owner is never undone. A problem never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-papadimos-off-20261225';
export const PERSON={employeeId:'cmulpxenl000qpaaxo6s17zcn',legacyEmployeeId:'cmulpxeo3000spaax5isatx1k',operatorId:'ab303d82-5566-424e-82f6-5b0b41ac2ecc',companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
const reason='Εντολή ιδιοκτήτη 25/12/2026: ο εργαζόμενος σταμάτησε.';

export async function deactivate(tx){
  const {employeeId,legacyEmployeeId,operatorId,companyId,storeId}=PERSON;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true};
  const [open]=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "storeId"=${storeId} AND "openedBy"=${operatorId} AND "status"='OPEN' LIMIT 1`;
  if(open)throw new Error('open till shift');
  const card=await tx.workforceEmployee.updateMany({where:{id:employeeId,companyId,baseStoreId:storeId,legacyEmployeeId},data:{active:false}});
  const login=await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "active"=FALSE,"updatedAt"=NOW() WHERE "id"=${operatorId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "employeeId"=${legacyEmployeeId}`;
  if(card.count!==1||login!==1)throw new Error('card or login not found');
  await tx.$executeRaw`UPDATE "StoreOperatorSession" SET "revokedAt"=NOW() WHERE "operatorId"=${operatorId} AND "revokedAt" IS NULL`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${MARKER},${companyId},${storeId},${operatorId},${MARKER},'OPERATOR_DEACTIVATED',CAST(${JSON.stringify({employeeId:legacyEmployeeId,reason})} AS jsonb))`;
  await tx.workforceAuditLog.create({data:{id:MARKER,companyId,storeId,action:'WORKFORCE_EMPLOYEE_DEACTIVATED',entityType:'WORKFORCE_EMPLOYEE',entityId:employeeId,beforeJson:{active:true},afterJson:{active:false,tillLogin:false},reason}});
  return {done:false};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{console.log((await prisma.$transaction(deactivate,{maxWait:5000,timeout:30000})).done?'Papadimos off 25/12: already applied.':'Papadimos off 25/12: applied.')}
  catch(error){console.error('Papadimos off 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
