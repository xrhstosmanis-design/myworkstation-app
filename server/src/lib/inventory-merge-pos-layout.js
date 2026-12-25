// 25/12/2026 (Αχαρνών 309): η συγχώνευση απενεργοποιούσε το είδος αλλά το γρήγορο πλήκτρο του POS έμενε στην παλιά
// κάρτα και δεν πουλούσε. Τα πλήκτρα κρατούν το id του είδους σε productCodes, σε productQuery και μέσα σε
// κωδικοποιημένα κείμενα κατηγοριών· παλιές διατάξεις έχουν SKU μόνο σε productCodes/productQuery.
export function remapPosLayoutProducts(layout,sources,target){
 const ids=sources.map(row=>row.id),codes=new Set(sources.flatMap(row=>[row.id,row.sku]).filter(Boolean));
 const names=new Set(sources.map(row=>String(row.name||'').trim()).filter(Boolean));
 let changed=false;
 const text=value=>{let next=value;for(const id of ids)next=next.split(id).join(target.id);if(next!==value)changed=true;return next};
 const code=value=>{if(codes.has(value)){changed=true;return target.id}return value};
 const walk=(value,key)=>{
  if(Array.isArray(value)){
   if(key!=='productCodes')return value.map(item=>walk(item));
   const mapped=value.map(item=>code(item));
   // Μόνο το είδος που μένει μπορεί να διπλασιάστηκε από την αλλαγή.
   return mapped.filter((item,index)=>item!==target.id||mapped.indexOf(item)===index);
  }
  if(value&&typeof value==='object'){
   const own=Array.isArray(value.productCodes)&&value.productCodes.length===1&&codes.has(value.productCodes[0]);
   const next=Object.fromEntries(Object.entries(value).map(([name,item])=>[name,walk(item,name)]));
   if(own&&names.has(String(value.label||'').trim()))next.label=target.name;
   return next;
  }
  if(typeof value!=='string')return value;
  return key==='productQuery'&&codes.has(value)?code(value):text(value);
 };
 const next=walk(layout);
 return {layout:next,changed};
}
export async function remapMergedPosButtons(tx,companyId,storeId,userId,sources,target){
 if(!(await tx.$queryRaw`SELECT to_regclass('"StorePosLayout"')::text AS "tableName"`)[0]?.tableName)return false;
 const [row]=await tx.$queryRaw`SELECT "layoutJson" FROM "StorePosLayout" WHERE "storeId"=${storeId} AND "companyId"=${companyId} FOR UPDATE`;
 if(!row?.layoutJson||typeof row.layoutJson!=='object')return false;
 const {layout,changed}=remapPosLayoutProducts(row.layoutJson,sources,target);
 if(!changed)return false;
 await tx.$executeRaw`UPDATE "StorePosLayout" SET "layoutJson"=${JSON.stringify(layout)}::jsonb,"version"="version"+1,"publishedBy"=${userId},"publishedAt"=CURRENT_TIMESTAMP
  WHERE "storeId"=${storeId} AND "companyId"=${companyId}`;
 return true;
}
