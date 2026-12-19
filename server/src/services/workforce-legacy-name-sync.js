// Sales analysis and operator reports read operator names from the legacy
// Employee row linked to a Workforce v2 card, and the POS shows the
// StoreOperatorCredential display name. A rename of the Workforce card must
// reach both, otherwise reports keep showing the previous person's name.
// Scope is strictly the employee's own base store.
export async function syncLegacyEmployeeName(tx,employee){
  if(!employee?.legacyEmployeeId||!employee.baseStoreId)return false;
  const fullName=typeof employee.fullName==="string"?employee.fullName.trim():"";
  if(!fullName)return false;
  const renamed=await tx.employee.updateMany({
    where:{id:employee.legacyEmployeeId,storeId:employee.baseStoreId,NOT:{fullName}},
    data:{fullName}
  });
  if(!renamed?.count)return false;
  await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "displayName"=${fullName},"updatedAt"=NOW() WHERE "employeeId"=${employee.legacyEmployeeId} AND "storeId"=${employee.baseStoreId} AND "displayName" IS DISTINCT FROM ${fullName}`;
  return true;
}
