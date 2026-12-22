import {posShiftIdFromClockNote} from "../workforce-v2-payroll.js";

// Real end of attendances that the 12h safety clock-out cut short: the closing time of the
// POS shift that opened them. Attendances without a closed POS shift are left out.
export async function posShiftEndTimes(db,{companyId,storeId},sessions){
  const ends=new Map(),entryIds=sessions.map(session=>session.clockInEntryId).filter(Boolean);
  if(!entryIds.length)return ends;
  const entries=await db.workforceTimeClockEntry.findMany({where:{id:{in:entryIds},companyId,storeId,method:"POS_SHIFT"},select:{id:true,note:true}});
  const shiftByEntry=new Map(entries.map(entry=>[entry.id,posShiftIdFromClockNote(entry.note)]));
  const shiftIds=[...new Set([...shiftByEntry.values()].filter(Boolean))];
  if(!shiftIds.length)return ends;
  const shifts=await db.$queryRaw`SELECT "id","closedAt" FROM "CashShiftSession" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "id"=ANY(${shiftIds}) AND "status"='CLOSED' AND "closedAt" IS NOT NULL`;
  const closed=new Map(shifts.map(shift=>[shift.id,new Date(shift.closedAt)]));
  for(const session of sessions){
    const end=closed.get(shiftByEntry.get(session.clockInEntryId));
    if(end&&end>new Date(session.startedAt))ends.set(session.id,end);
  }
  return ends;
}
