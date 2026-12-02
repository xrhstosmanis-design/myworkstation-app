import {randomUUID} from "node:crypto";
import {z} from "zod";
import {POS_MENU_PERMISSIONS,POS_PERMISSIONS,POS_SUPPLIER_COMPARISON_PERMISSION} from "../../../shared/pos-operator-permissions.mjs";

const posKeys=[...POS_PERMISSIONS,POS_SUPPLIER_COMPARISON_PERMISSION].map(([key])=>key);
const menuKeys=POS_MENU_PERMISSIONS.map(([key])=>key);
const permissionPatch=keys=>z.object(Object.fromEntries(keys.map(key=>[key,z.boolean().optional()]))).strict();
const changes=z.object({
  revision:z.string().max(80).nullable(),
  posAccess:z.boolean(),
  permissions:permissionPatch(posKeys),
  backofficeMenu:permissionPatch(menuKeys)
}).strict();
const linkInput=z.object({operatorId:z.string().min(1).max(200)}).strict();
const missing=()=>Object.assign(new Error("Δεν υπάρχει συνδεδεμένος χειριστής POS για αυτό το κατάστημα."),{status:404});
const stale=()=>Object.assign(new Error("Τα δικαιώματα άλλαξαν. Άνοιξε ξανά την καρτέλα πριν αποθηκεύσεις."),{status:409});

async function linkedProfile(db,store,workforceId){
  const [profile]=await db.$queryRaw`
    SELECT c."id",e."id" AS "employeeId",c."active" AND e."active" AS "operatorActive",c."role",
      COALESCE(p."posAccess",true) AS "posAccess",p."updatedAt"::text AS "revision",
      p."permissions",p."backofficeMenu"
    FROM "WorkforceEmployee" w
    JOIN "Employee" e ON e."id"=w."legacyEmployeeId" AND e."storeId"=w."baseStoreId"
    JOIN "StoreOperatorCredential" c ON c."employeeId"=e."id" AND c."storeId"=e."storeId" AND c."companyId"=w."companyId"
    LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=e."id" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE w."id"=${workforceId} AND w."companyId"=${store.companyId} AND e."storeId"=${store.id}
      AND w."active"
    FOR SHARE OF w,e,c`;
  return profile;
}

async function linkableOperators(db,store,workforceId){
  return db.$queryRaw`
    SELECT c."id",c."displayName",c."role",p."username"
    FROM "WorkforceEmployee" w
    JOIN "StoreOperatorCredential" c ON c."storeId"=w."baseStoreId" AND c."companyId"=w."companyId"
    JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
    LEFT JOIN "WorkforceEmployee" linked ON linked."legacyEmployeeId"=e."id"
    LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=e."id" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE w."id"=${workforceId} AND w."companyId"=${store.companyId} AND w."baseStoreId"=${store.id}
      AND w."active" AND w."legacyEmployeeId" IS NULL AND linked."id" IS NULL AND e."active" AND c."active"
    ORDER BY c."displayName",c."id" LIMIT 500`;
}

async function linkOperator(tx,store,workforceId,operatorId){
  const [employee]=await tx.$queryRaw`
    SELECT "legacyEmployeeId" FROM "WorkforceEmployee"
    WHERE "id"=${workforceId} AND "companyId"=${store.companyId} AND "baseStoreId"=${store.id} AND "active"
    FOR UPDATE`;
  if(!employee)throw missing();
  const [operator]=await tx.$queryRaw`
    SELECT c."id",e."id" AS "employeeId" FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
    WHERE c."id"=${operatorId} AND c."companyId"=${store.companyId} AND c."storeId"=${store.id}
      AND c."active" AND e."active" FOR UPDATE OF c,e`;
  if(!operator)throw missing();
  if(employee.legacyEmployeeId===operator.employeeId)return null;
  const linked=await tx.workforceEmployee.findUnique({where:{legacyEmployeeId:operator.employeeId},select:{id:true}});
  if(employee.legacyEmployeeId||linked)throw stale();
  await tx.workforceEmployee.update({where:{id:workforceId},data:{legacyEmployeeId:operator.employeeId},select:{id:true}});
  return operator.id;
}

const boolValues=(keys,value)=>Object.fromEntries(keys.filter(key=>typeof value?.[key]==="boolean").map(key=>[key,value[key]]));
function visible(profile){
  if(!profile)return {linked:false};
  return {linked:true,revision:profile.revision,operatorActive:profile.operatorActive,role:profile.role,posAccess:profile.posAccess,
    permissions:boolValues(posKeys,profile.permissions),backofficeMenu:boolValues(menuKeys,profile.backofficeMenu)};
}

export function registerWorkforceOperatorPermissionRoutes(router,{prisma,route,scopedStore,audit}){
  const path="/stores/:storeId/workforce-employees/:workforceId/permissions";
  router.get(path,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const profile=await linkedProfile(prisma,store,req.params.workforceId);
    res.set("Cache-Control","private, no-store").json(profile?visible(profile):
      {linked:false,linkableOperators:await linkableOperators(prisma,store,req.params.workforceId)});
  }));
  router.put(`${path}/link`,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const {operatorId}=linkInput.parse(req.body);
    const {workforceId}=req.params;
    const result=await prisma.$transaction(async tx=>{
      const linked=await linkOperator(tx,store,workforceId,operatorId);
      if(linked)await audit({store,operatorId:linked,actorId:req.user.id,eventType:"WORKFORCE_POS_OPERATOR_LINKED",
        details:{workforceEmployeeId:workforceId}},tx);
      return visible(await linkedProfile(tx,store,workforceId));
    });
    res.json(result);
  }));
  router.patch(path,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const body=changes.parse(req.body);
    const result=await prisma.$transaction(async tx=>{
      const current=await linkedProfile(tx,store,req.params.workforceId);
      if(!current)throw missing();
      if(current.revision!==body.revision)throw stale();
      const changed=await tx.$executeRaw`
        INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","posAccess","permissions","backofficeMenu","createdBy")
        VALUES (${randomUUID()},${store.companyId},${store.id},${current.employeeId},${body.posAccess},
          ${JSON.stringify(body.permissions)}::jsonb,${JSON.stringify(body.backofficeMenu)}::jsonb,${req.user.id})
        ON CONFLICT ("storeId","employeeId") DO UPDATE SET
          "posAccess"=EXCLUDED."posAccess","permissions"="StoreOperatorProfile"."permissions"||EXCLUDED."permissions",
          "backofficeMenu"="StoreOperatorProfile"."backofficeMenu"||EXCLUDED."backofficeMenu","updatedAt"=clock_timestamp()
        WHERE "StoreOperatorProfile"."companyId"=EXCLUDED."companyId"
          AND "StoreOperatorProfile"."updatedAt"::text=${body.revision}`;
      if(changed!==1)throw stale();
      await audit({store,operatorId:current.id,actorId:req.user.id,eventType:"WORKFORCE_POS_RIGHTS_UPDATED",
        details:{workforceEmployeeId:req.params.workforceId,posAccess:body.posAccess,permissions:body.permissions,backofficeMenu:body.backofficeMenu}},tx);
      return visible(await linkedProfile(tx,store,req.params.workforceId));
    });
    res.json(result);
  }));
}
