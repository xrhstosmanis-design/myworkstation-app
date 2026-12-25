// 25/12/2026, owner instruction: ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ (ΔΙΑΔΟΧΟΥ) is inactive, but her till login was reopened
// by the employee list. Closes it through the same rule the status button uses. Runs once.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {syncTillLoginWithStatus} from '../src/services/workforce-pos-account.js';

export const MARKER='owner-tsitsika-login-20261225';
export const PERSON={id:'cmumq54to0010pbbfnwo3l7yv',companyId:'cmulmjjoa000oqlbfyi0h53ju',baseStoreId:'cmulmjjoc000qqlbf2bn2ifj0'};
const reason='Εντολή ιδιοκτήτη 25/12/2026: ανενεργή εργαζόμενη, κλείσιμο εισόδου ταμείου.';

export async function closeLogin(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true,closed:0};
  const employee=await tx.workforceEmployee.findFirst({where:{...PERSON,active:false}});
  if(!employee)throw new Error('employee is active or missing');
  const closed=await syncTillLoginWithStatus(tx,{employee,active:false,actorId:MARKER,reason});
  await tx.workforceAuditLog.create({data:{id:MARKER,companyId:PERSON.companyId,storeId:PERSON.baseStoreId,action:'WORKFORCE_TILL_LOGIN_CLOSED',entityType:'WORKFORCE_EMPLOYEE',entityId:PERSON.id,afterJson:{closed},reason}});
  return {done:false,closed};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{const result=await prisma.$transaction(closeLogin,{maxWait:5000,timeout:30000});console.log(result.done?'Tsitsika login 25/12: already applied.':`Tsitsika login 25/12: ${result.closed} closed.`)}
  catch(error){console.error('Tsitsika login 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
