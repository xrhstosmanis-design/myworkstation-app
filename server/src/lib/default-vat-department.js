// The POS refuses to sell a card without a register department. Equal VAT rates
// may still use different departments (tobacco, press, cards), so a department is
// filled in only when the company itself uses one for practically every such card.
const MIN_CARDS=20,MIN_SHARE=0.95;

export function chooseDefaultVatDepartment(rows){
  const departments=(rows||[]).map(row=>({id:row.id,cards:Number(row.cards||0)}));
  if(departments.length===1)return departments[0].id;
  const total=departments.reduce((sum,row)=>sum+row.cards,0);
  const top=[...departments].sort((a,b)=>b.cards-a.cards)[0];
  return top&&top.cards>=MIN_CARDS&&top.cards/total>=MIN_SHARE?top.id:null;
}

export async function defaultVatDepartment(tx,companyId,vatRate){
  const rows=await tx.$queryRaw`SELECT v."id",COUNT(p."id")::int AS "cards" FROM "ManagementVatDepartment" v
    LEFT JOIN "Product" p ON p."vatDepartmentId"=v."id" AND p."companyId"=v."companyId" AND p."active"=true
    WHERE v."companyId"=${companyId} AND v."active"=true AND v."cashRegisterDepartment" IS NOT NULL AND v."vatRate"=${Number(vatRate)}::numeric
    GROUP BY v."id"`;
  return chooseDefaultVatDepartment(rows);
}

// For routes without a department field. An ambiguous rate stays empty, as before.
export async function fillDefaultVatDepartment(tx,{companyId,productId,vatRate}){
  const id=await defaultVatDepartment(tx,companyId,vatRate);
  if(id)await tx.$executeRaw`UPDATE "Product" SET "vatDepartmentId"=${id} WHERE "id"=${productId} AND "companyId"=${companyId} AND "vatDepartmentId" IS NULL`;
  return id;
}
