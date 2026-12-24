// 24/12/2026, owner instruction: payroll cards for Τόνια (300 €/month in three stores) and
// Αντώνης Καλούδης (60 € per 8 hours, ΔΙΑΔΟΧΟΥ), and their six known cash payments.
// Runs once: the marker row stops every later start, so owner edits are never overwritten.
// No till movement is created or changed. A problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-cards-20261224';
const DIADOXOU={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
export const CARDS=[
  {id:'card-tonia-diadoxou',...DIADOXOU,fullName:'Τόνια',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:300},
  {id:'card-tonia-kat',companyId:'pilot-company',storeId:'kat-store',fullName:'Τόνια',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:300},
  {id:'card-tonia-psychiko',companyId:'cmwxd35ec000oq8frt6gckxi4',storeId:'cmwxd35fi000qq8frsb1jl3cq',fullName:'Τόνια',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:300},
  {id:'card-kaloudis-diadoxou',...DIADOXOU,fullName:'Αντώνης Καλούδης',paymentType:'DAILY',dailyRate:60}
];
const ANASTASIOU='cmumq1l6c000spbbfnbc5dgz9',PAPADIMOS='cmulpxenl000qpaaxo6s17zcn';
export const PAYMENTS=[
  {tx:'pay_6d4e1972329a09f3f0a63b00072651dd92efe3572a6558318aea7ef2c9324a63',card:'card-tonia-diadoxou',amount:300,month:'2026-10',from:null},
  {tx:'pay_657e23ffbf7e3827da91ebb07943d5e4edd0dede8504251543e6abe4e1fd89cd',card:'card-tonia-diadoxou',amount:300,month:'2026-11',from:null},
  {tx:'pay_adaf5ff4200ce6f7b44c7ae4d233cfa126b88ef2c3e5207ac7c338f6c6d79c9c',card:'card-tonia-diadoxou',amount:300,month:'2026-12',from:null},
  {tx:'pay_a600ce1e75c303f95e8f6566ff6de7b44781c1e09c9806b20beeb560c13b1e74',card:'card-kaloudis-diadoxou',amount:60,month:'2026-12',from:null},
  {tx:'pay_c2286ea1c6fecd44db40f876d0e9eae9b92283f45ef1cf84d33cf600b1a94533',card:'card-kaloudis-diadoxou',amount:60,month:'2026-12',from:ANASTASIOU},
  {tx:'pay_c2832dfbea868b8ea852cd32d50c4d344cf83d1c098ab91b642d87e050797557',card:'card-kaloudis-diadoxou',amount:60,month:'2026-12',from:PAPADIMOS}
];
const REASON='Εντολή ιδιοκτήτη 24/12/2026. Καμία νέα κίνηση ταμείου.';

// All or nothing: any row that is not exactly as reviewed aborts the whole change.
export async function applyCards(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if(await tx.workforceAuditLog.findUnique({where:{id:MARKER},select:{id:true}}))return {done:true,cards:0,payments:0};
  const log=(id,row)=>tx.workforceAuditLog.create({data:{id,reason:REASON,...row}});
  for(const {id,companyId,storeId,fullName,...pay} of CARDS){
    const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId}`;
    if(!store)throw new Error(`store mismatch ${storeId}`);
    if(await tx.workforceEmployee.findFirst({where:{companyId,fullName:{equals:fullName,mode:'insensitive'}},select:{id:true}}))throw new Error(`card exists: ${id}`);
    await tx.workforceEmployee.create({data:{id,companyId,baseStoreId:storeId,fullName,...pay,storeAccess:{create:{id:`access-${id}`,storeId,isBaseStore:true,canSchedule:pay.paymentType==='DAILY',active:true}}}});
    await log(`audit-${id}`,{companyId,storeId,action:'WORKFORCE_EMPLOYEE_CREATED',entityType:'WORKFORCE_EMPLOYEE',entityId:id,afterJson:{fullName,...pay}});
  }
  for(const item of PAYMENTS){
    const [source]=await tx.$queryRaw`SELECT "id","occurredAt","paymentMethod" FROM "StoreTransaction" WHERE "id"=${item.tx} AND "companyId"=${DIADOXOU.companyId} AND "storeId"=${DIADOXOU.storeId} AND "amount"=${item.amount}::numeric AND "type"='OTHER_EXPENSE' AND "supplierId" IS NULL AND "reversedAt" IS NULL FOR SHARE`;
    if(!source)throw new Error(`payment changed: ${item.tx}`);
    const linked=await tx.workforceEmployeePayment.findMany({where:{sourceId:item.tx}}),current=linked[0]||null;
    if(linked.length>1||(current?.employeeId||null)!==item.from||current?.payrollPeriodId)throw new Error(`link changed: ${item.tx}`);
    const data={employeeId:item.card,paymentType:'PAYROLL',note:`Περίοδος ${item.month} · Σύνδεση εξόδου ταμείου: ${REASON}`};
    const row=current?await tx.workforceEmployeePayment.update({where:{id:current.id},data}):await tx.workforceEmployeePayment.create({data:{id:`link-${item.tx}`,...DIADOXOU,...data,amount:item.amount,paymentDate:source.occurredAt,paymentMethod:source.paymentMethod||'CASH_SHIFT',sourceType:'STORE_TRANSACTION',sourceId:item.tx,requestKey:`link:${item.tx}`}});
    await log(`${MARKER}:${item.tx}`,{...DIADOXOU,action:current?'WORKFORCE_EXPENSE_RELINKED':'WORKFORCE_EXPENSE_LINKED_TO_PAYROLL',entityType:'WORKFORCE_EMPLOYEE_PAYMENT',entityId:row.id,...(current?{beforeJson:{employeeId:current.employeeId,paymentType:current.paymentType,note:current.note}}:{}),afterJson:{employeeId:item.card,amount:item.amount,period:item.month}});
  }
  await log(MARKER,{...DIADOXOU,action:'WORKFORCE_OWNER_CARDS_APPLIED',entityType:'WORKFORCE_EMPLOYEE',entityId:MARKER,afterJson:{cards:CARDS.length,payments:PAYMENTS.length}});
  return {done:false,cards:CARDS.length,payments:PAYMENTS.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(applyCards,{maxWait:5000,timeout:30000});
    console.log(result.done?'Payroll cards 24/12: already applied.':`Payroll cards 24/12: ${result.cards} cards, ${result.payments} payments linked.`);
  }catch(error){console.error('Payroll cards 24/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
