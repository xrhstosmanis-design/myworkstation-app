// 26/12/2026, owner confirmation: three till payments of ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ (ΔΙΑΔΟΧΟΥ) recorded as
// rest-day pay were overtime. Only the payroll kind changes; the till and the note stay as written.
// Runs once, all or nothing. A problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-anastasiou-overtime-20261226';
export const SCOPE={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0',employeeId:'cmumq1l6c000spbbfnbc5dgz9'};
export const PAYMENTS=[['cmxxc7ebs000uq8god6i473up',18],['cmy1oy4dd000qlcj0gn2qdr88',36],['cmy33kgcx000pmrklbo1ggc73',36]];
const reason='Επιβεβαίωση ιδιοκτήτη 26/12/2026: ήταν υπερωρία και όχι ρεπό.',{companyId,storeId}=SCOPE;

export async function markOvertime(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true,changed:0};
  for(const [id,amount] of PAYMENTS){
    const result=await tx.workforceEmployeePayment.updateMany({where:{id,...SCOPE,amount,paymentType:'REST_DAY',payrollPeriodId:null},data:{paymentType:'OVERTIME'}});
    if(result.count!==1)throw new Error(`payment changed: ${id}`);
    await tx.workforceAuditLog.create({data:{id:`${MARKER}:${id}`,companyId,storeId,action:'WORKFORCE_EXPENSE_RELINKED',entityType:'WORKFORCE_EMPLOYEE_PAYMENT',entityId:id,beforeJson:{paymentType:'REST_DAY',amount},afterJson:{paymentType:'OVERTIME',amount},reason}});
  }
  await tx.workforceAuditLog.create({data:{id:MARKER,companyId,storeId,action:'WORKFORCE_OWNER_OVERTIME_CONFIRMED',entityType:'WORKFORCE_EMPLOYEE',entityId:SCOPE.employeeId,afterJson:{payments:PAYMENTS.length},reason}});
  return {done:false,changed:PAYMENTS.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{const result=await prisma.$transaction(markOvertime,{maxWait:5000,timeout:30000});console.log(result.done?'Anastasiou overtime 26/12: already applied.':`Anastasiou overtime 26/12: ${result.changed} changed.`)}
  catch(error){console.error('Anastasiou overtime 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
