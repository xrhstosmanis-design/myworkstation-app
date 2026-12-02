import crypto from "node:crypto";
import {z} from "zod";

async function linkedWorkforceOperator(db,store,workforceId){
  const [operator]=await db.$queryRaw`
    SELECT c."id",c."employeeId",p."permissions"->'supplierComparisonPos' AS "enabled"
    FROM "WorkforceEmployee" w
    JOIN "Employee" e ON e."id"=w."legacyEmployeeId" AND e."storeId"=w."baseStoreId"
    JOIN "StoreOperatorCredential" c ON c."employeeId"=e."id" AND c."storeId"=e."storeId" AND c."companyId"=w."companyId"
    LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=e."id" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE w."id"=${workforceId} AND w."companyId"=${store.companyId} AND w."baseStoreId"=${store.id}
      AND w."active" AND e."active" AND c."active"`;
  if(!operator)throw Object.assign(new Error("Δεν βρέθηκε ενεργός χειριστής POS συνδεδεμένος με αυτή την καρτέλα."),{status:404});
  return operator;
}

export function registerWorkforceSupplierComparisonRoutes(router,{prisma,route,scopedStore,audit}){
  const workforceComparisonPath="/stores/:storeId/workforce-employees/:workforceId/supplier-comparison";
  router.get(workforceComparisonPath,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const operator=await linkedWorkforceOperator(prisma,store,req.params.workforceId);
    res.set("Cache-Control","private, no-store").json({enabled:operator.enabled===true});
  }));
  router.patch(workforceComparisonPath,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const {enabled}=z.object({enabled:z.boolean()}).strict().parse(req.body||{});
    await prisma.$transaction(async tx=>{
      const operator=await linkedWorkforceOperator(tx,store,req.params.workforceId);
      const updated=await tx.$executeRaw`
        INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","permissions","createdBy")
        VALUES (${crypto.randomUUID()},${store.companyId},${store.id},${operator.employeeId},
          jsonb_build_object('supplierComparisonPos',${enabled}::boolean),${req.user.id})
        ON CONFLICT ("storeId","employeeId") DO UPDATE SET
          "permissions"=jsonb_set("StoreOperatorProfile"."permissions",'{supplierComparisonPos}',to_jsonb(${enabled}::boolean)),
          "updatedAt"=NOW()
        WHERE "StoreOperatorProfile"."companyId"=EXCLUDED."companyId"`;
      if(updated!==1)throw Object.assign(new Error("Δεν βρέθηκε δικαίωμα για το συγκεκριμένο κατάστημα."),{status:404});
      await audit({store,operatorId:operator.id,actorId:req.user.id,eventType:"OPERATOR_SUPPLIER_COMPARISON_UPDATED",
        details:{workforceEmployeeId:req.params.workforceId,enabled}},tx);
    });
    res.json({enabled});
  }));
}
