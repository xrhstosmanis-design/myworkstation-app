// 25/12/2026, owner instruction: Αντώνης Παπαδήμος (ΔΙΑΔΟΧΟΥ) stopped after one December shift.
// His pay becomes 50 € per 8 hours instead of 1.200 € fixed. Same change as the app's pay form.
// Runs once: later owner edits are never overwritten. A problem is logged, never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-papadimos-pay-20261225';
export const EMPLOYEE={id:'cmulpxenl000qpaaxo6s17zcn',companyId:'cmulmjjoa000oqlbfyi0h53ju',baseStoreId:'cmulmjjoc000qqlbf2bn2ifj0'};

export async function setDailyRate(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true};
  const changed=await tx.workforceEmployee.updateMany({where:{...EMPLOYEE,paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:1200},data:{paymentType:'DAILY',dailyRate:50,fixedMonthlyAmount:null}});
  if(changed.count!==1)throw new Error('pay already changed');
  await tx.workforceAuditLog.create({data:{id:MARKER,companyId:EMPLOYEE.companyId,storeId:EMPLOYEE.baseStoreId,action:'WORKFORCE_EMPLOYEE_PAY_UPDATED',entityType:'WORKFORCE_EMPLOYEE',entityId:EMPLOYEE.id,beforeJson:{paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:1200},afterJson:{paymentType:'DAILY',amount:50},reason:'Εντολή ιδιοκτήτη 25/12/2026: σταμάτησε, μία βάρδια τον Δεκέμβριο, 50 € για 8 ώρες.'}});
  return {done:false};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{console.log((await prisma.$transaction(setDailyRate,{maxWait:5000,timeout:30000})).done?'Papadimos pay 25/12: already applied.':'Papadimos pay 25/12: applied.')}
  catch(error){console.error('Papadimos pay 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
