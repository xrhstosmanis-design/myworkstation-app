// 29/12/2026, released only with the owner's approval of the PR: on 29/9/2026 a restart created the example employees
// of Κυλικείο ΚΑΤ again, next to the real cards. The old employee screen is gone, so no button can switch them off.
// Switches off only these nine old cards, only if nothing in the program uses them. Nothing is deleted. Runs once;
// a problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-kat-example-staff-20261229',STORE='kat-store';
export const STAFF=[
  ['cmun6wgnc000dni5twx8wig9k','Αθήνα'],['cmun6wgq5000hni5tu6da3851','Χριστίνα'],['cmun6wgqd000nni5t8hv9bey5','Σίσσυ'],
  ['cmun6wgt0000tni5torpjdu1i','Λασκώνη'],['cmun6wgvo000zni5tc0qug6rn','Γαρίνης'],['cmun6wgvv0015ni5tv2q22iyh','Άννα'],
  ['cmun6wgyk0019ni5tq6fubvdu','Μουτσοπούλου'],['cmun6wh1c001hni5t0lde2dpg','Όλγα'],['cmun6wh3z001lni5ta2kzjr4g','Δέσποινα']
];
const USES=[['AttendanceEvent','employeeId'],['LeaveRequest','employeeId'],['OnlineOrder','assignedEmployeeId'],['PayrollEntry','employeeId'],['Sale','operatorEmployeeId'],['ScheduleAssignment','employeeId'],['ShiftHandover','fromEmployeeId'],['ShiftHandover','toEmployeeId'],['StoreChatTask','assigneeEmployeeId'],['StoreOperatorCredential','employeeId'],['StoreOperatorProfile','employeeId'],['WorkforceEmployee','legacyEmployeeId']];

export async function closeStaff(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,closed:0};
  const [store]=await tx.$queryRaw`SELECT "companyId" FROM "Store" WHERE "id"=${STORE}`;
  if(!store)return {done:true,closed:0}; // other environments
  const closed=[],kept=[];
  for(const [id,name] of STAFF){
    let used='';
    for(const [table,column] of USES)if((await tx.$queryRawUnsafe(`SELECT 1 AS used FROM "${table}" WHERE "${column}"=$1 LIMIT 1`,id))[0]){used=table;break}
    const changed=used?0:await tx.$executeRaw`UPDATE "Employee" SET "active"=FALSE,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "storeId"=${STORE} AND "fullName"=${name} AND "active"=TRUE`;
    (changed===1?closed:kept).push({id,name,...(used?{used}:{})});
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${MARKER},${store.companyId},${STORE},NULL,${MARKER},'EXAMPLE_EMPLOYEES_DEACTIVATED',${JSON.stringify({closed,kept,reason:'29/12/2026: δοκιμαστικές καρτέλες που είχε ξαναδημιουργήσει η εκκίνηση στις 29/9/2026.'})}::jsonb)`;
  return {done:false,closed:closed.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(closeStaff,{maxWait:5000,timeout:30000});
    console.log(result.done?'KAT example staff 29/12: already closed.':`KAT example staff 29/12: ${result.closed} of ${STAFF.length} closed.`);
  }catch(error){console.error('KAT example staff 29/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
