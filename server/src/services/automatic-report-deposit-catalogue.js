import {readFileSync} from 'node:fs';
import {readWeeklyAlarmCatalogue} from './weekly-stock-alarm-catalogue.js';

export const reportSupplierDepositTables=Object.freeze(['SupplierDeposit','SupplierDepositActivity']);
const expected=JSON.parse(readFileSync(new URL('./report-supplier-deposits.reviewed.json',import.meta.url),'utf8'));
const canonical=value=>JSON.stringify(value,(_,entry)=>entry&&typeof entry==='object'&&!Array.isArray(entry)
 ?Object.fromEntries(Object.entries(entry).sort(([a],[b])=>a.localeCompare(b))):entry);
const reviewedPlans=new Set([
 '93d396e07f7909f017731f4cc92ae5cc31beaf1dce34f6a754800b2e8d922b7d',
 '371d006bfc2bcdc491ef3fdc8d0b4ac68fb6d861520b0f6924a8da1657edc912'
]);
function fail(){
 throw Object.assign(new Error('Supplier deposit catalogue differs from the reviewed report installation scope.'),{status:409,code:'REPORT_EVENT_INSTALL_DEPOSIT_CATALOGUE_CHANGED'});
}

export async function prepareReportSupplierDepositInspection(tx,schema,planHash){
 if(!reviewedPlans.has(planHash))fail();
 const catalogue=await readWeeklyAlarmCatalogue(tx,schema,{names:reportSupplierDepositTables});
 if(!catalogue.relations.length)return {tx,evidence:null};
 if(canonical(catalogue)!==canonical(expected))fail();

 const [checks]=await tx.$queryRawUnsafe(`SELECT
   NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND c.relowner IS DISTINCT FROM
       (SELECT s.relowner FROM pg_class s WHERE s.relnamespace=n.oid AND s.relname='Store')) AS "ownersMatch",
   NOT EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[])
     AND (NOT k.convalidated OR k.condeferrable OR k.condeferred)) AS "constraintsValid",
   (SELECT count(*)::int FROM pg_constraint k JOIN pg_class p ON p.oid=k.confrelid
     JOIN pg_namespace n ON n.oid=p.relnamespace WHERE n.nspname=$1 AND p.relname=ANY($2::text[])
     AND k.contype='f') AS "incomingForeignKeys",
   EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
     JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname=$1 AND p.relnamespace=n.oid AND c.relname='SupplierDepositActivity'
     AND p.relname='SupplierDeposit' AND k.conname='SupplierDepositActivity_depositId_fkey'
     AND k.contype='f') AS "expectedForeignKey"`,schema,reportSupplierDepositTables);
 if(!checks?.ownersMatch||!checks.constraintsValid||checks.incomingForeignKeys!==1||!checks.expectedForeignKey)fail();
 const preserved=new Set(reportSupplierDepositTables);
 const inspection=new Proxy(tx,{get(target,key){
  const original=Reflect.get(target,key);
  if(key!=='$queryRawUnsafe')return typeof original==='function'?original.bind(target):original;
  return async(sql,...args)=>{
   const rows=await original.apply(target,[sql,...args]);
   if(typeof sql!=='string'||!Array.isArray(rows)||!/\bFROM (?:pg_|information_schema\.)/.test(sql))return rows;
   return rows.filter(row=>!['name','table','child','parent','table_name','tableName'].some(field=>preserved.has(row[field])));
  };
 }});
 return {tx:inspection,evidence:catalogue};
}
