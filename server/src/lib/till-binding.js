// A till signed in without its installation binding works as MAIN (or as the
// profile's till). When the store has a fiscal device on another till, a sale from
// here finds no fiscal route. This only reads and reports; sign-in is never blocked.
const normal=value=>String(value||'').trim().toUpperCase()||'MAIN';
export async function readTillBinding(db,user){
  const clear={warn:false,terminalPos:null,expected:[]};
  if(user?.tokenType!=='STORE_OPERATOR'||user.terminalId)return clear;
  const [table]=await db.$queryRaw`SELECT to_regclass('"StoreFiscalDevice"')::text AS "name"`;
  if(!table?.name)return clear;
  const rows=await db.$queryRaw`
    SELECT DISTINCT UPPER(TRIM("terminalPos")) AS "terminalPos" FROM "StoreFiscalDevice"
    WHERE "companyId"=${user.companyId} AND "storeId"=${user.storeId} AND "active"=TRUE AND NULLIF(TRIM("terminalPos"),'') IS NOT NULL
    ORDER BY 1 LIMIT 20`;
  const terminalPos=normal(user.terminalPos),expected=rows.map(row=>normal(row.terminalPos));
  return {warn:expected.length>0&&!expected.includes(terminalPos),terminalPos,expected};
}
