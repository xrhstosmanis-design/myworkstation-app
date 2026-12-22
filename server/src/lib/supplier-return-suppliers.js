// Names only, for the form that drafts a supplier return.
export function readSupplierReturnSuppliers(db,companyId){
  return db.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name"`;
}
