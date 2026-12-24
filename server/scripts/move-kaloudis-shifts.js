// 24/12/2026, owner confirmation: Αντώνης Καλούδης worked these three ΔΙΑΔΟΧΟΥ morning shifts
// under another operator. Same change as «Άλλος δούλεψε»: only the payroll attendance moves.
// Runs once, all or nothing. A problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-kaloudis-shifts-20261224',CARD='card-kaloudis-diadoxou';
export const SCOPE={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
const PAPADIMOS='cmulpxenl000qpaaxo6s17zcn',ANASTASIOU='cmumq1l6c000spbbfnbc5dgz9';
export const SHIFTS=[
  {id:'cmx9w8kim000usdftuvcn7q78',from:PAPADIMOS,startedAt:'2026-12-05T04:09:30.323Z',endedAt:'2026-12-05T12:02:29.385Z'},
  {id:'cmxjvumng000unwg4ze47etgj',from:ANASTASIOU,startedAt:'2026-12-12T03:56:21.667Z',endedAt:'2026-12-12T12:02:52.401Z'},
  {id:'cmxtvqv530010rogiao1njc69',from:ANASTASIOU,startedAt:'2026-12-19T03:51:07.806Z',endedAt:'2026-12-19T11:57:14.262Z'}
];
const reason='Επιβεβαίωση ιδιοκτήτη 24/12/2026: τη βάρδια δούλεψε ο Αντώνης Καλούδης.';

export async function moveShifts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true,moved:0};
  if(!await tx.workforceEmployee.findFirst({where:{id:CARD,companyId:SCOPE.companyId,baseStoreId:SCOPE.storeId},select:{id:true}}))throw new Error('card missing');
  for(const shift of SHIFTS){
    const startedAt=new Date(shift.startedAt),endedAt=new Date(shift.endedAt);
    await tx.$queryRaw`SELECT "id" FROM "WorkforceAttendanceSession" WHERE "id"=${shift.id} FOR UPDATE`;
    const session=await tx.workforceAttendanceSession.findFirst({where:{id:shift.id,...SCOPE,employeeId:shift.from,startedAt,endedAt,status:{not:'OPEN'}}});
    if(!session)throw new Error(`shift changed: ${shift.id}`);
    if(await tx.workforcePayrollPeriod.findFirst({where:{...SCOPE,status:'CLOSED',periodStart:{lte:startedAt},periodEnd:{gt:startedAt}},select:{id:true}}))throw new Error('payroll period closed');
    if(await tx.workforceAttendanceSession.findFirst({where:{companyId:SCOPE.companyId,employeeId:CARD,startedAt:{lt:endedAt},OR:[{endedAt:null},{endedAt:{gt:startedAt}}]},select:{id:true}}))throw new Error(`overlap: ${shift.id}`);
    await tx.workforceAttendanceSession.update({where:{id:shift.id},data:{employeeId:CARD,scheduledAssignmentId:null,issueJson:{...(session.issueJson||{}),reassignedFrom:shift.from,reassignedBy:MARKER,reassignedAt:new Date().toISOString()}}});
    await tx.workforceAuditLog.create({data:{id:`${MARKER}:${shift.id}`,...SCOPE,action:'WORKFORCE_ATTENDANCE_REASSIGNED',entityType:'WORKFORCE_ATTENDANCE_SESSION',entityId:shift.id,beforeJson:{employeeId:shift.from},afterJson:{employeeId:CARD},reason}});
  }
  await tx.workforceAuditLog.create({data:{id:MARKER,...SCOPE,action:'WORKFORCE_OWNER_SHIFTS_MOVED',entityType:'WORKFORCE_EMPLOYEE',entityId:CARD,afterJson:{shifts:SHIFTS.length},reason}});
  return {done:false,moved:SHIFTS.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(moveShifts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Kaloudis shifts 24/12: already moved.':`Kaloudis shifts 24/12: ${result.moved} moved.`);
  }catch(error){console.error('Kaloudis shifts 24/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
