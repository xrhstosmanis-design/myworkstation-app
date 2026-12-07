export const payrollCategoryLabel = "Μισθοδοσία";

function employeeScope(companyId, storeId) {
  return {
    companyId,
    active: true,
    OR: [{baseStoreId:storeId},{storeAccess:{some:{storeId,active:true}}}]
  };
}

export function listLedgerPayrollEmployees(db, companyId, storeId) {
  return db.workforceEmployee.findMany({
    where:employeeScope(companyId,storeId),
    select:{id:true,fullName:true},
    orderBy:[{fullName:"asc"},{id:"asc"}]
  });
}

export async function resolveLedgerPayroll(db, {companyId,storeId,payroll}) {
  const employee=await db.workforceEmployee.findFirst({
    where:{...employeeScope(companyId,storeId),id:payroll.employeeId},
    select:{id:true,fullName:true}
  });
  if(!employee)throw Object.assign(new Error("Ο εργαζόμενος δεν είναι διαθέσιμος στο επιλεγμένο κατάστημα."),{status:404});

  const categoryId=`payroll-expense:${companyId}`;
  await db.$executeRaw`
    INSERT INTO "ManagementExpenseCategory" ("id","companyId","description")
    VALUES (${categoryId},${companyId},${payrollCategoryLabel}) ON CONFLICT DO NOTHING
  `;
  // Reuse a company-created category if its name already matches.
  const [category]=await db.$queryRaw`
    SELECT "id" FROM "ManagementExpenseCategory"
    WHERE "companyId"=${companyId} AND LOWER("description")=LOWER(${payrollCategoryLabel})
      AND "active"=true FOR SHARE
  `;
  if(!category)throw Object.assign(new Error("Ενεργοποίησε την κατηγορία «Μισθοδοσία» στις κατηγορίες εξόδων."),{status:409});
  return {employee,categoryId:category.id};
}

export function linkLedgerPayroll(db,{companyId,storeId,userId,transaction,payroll}) {
  const {kind,employeeId,period,hours}=payroll;
  const note=[`Περίοδος ${period}`,hours?`Ώρες ${hours}`:null,transaction.description].filter(Boolean).join(" · ");
  return db.workforceEmployeePayment.create({
    data:{
      companyId,storeId,employeeId,paymentType:kind,paymentDate:transaction.occurredAt,
      amount:transaction.amount,paymentMethod:transaction.paymentMethod,note,
      sourceType:"STORE_TRANSACTION",sourceId:transaction.id,createdByUserId:userId
    }
  });
}
