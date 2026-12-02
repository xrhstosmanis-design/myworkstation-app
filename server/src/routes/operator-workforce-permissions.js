import {randomUUID} from "node:crypto";
import {z} from "zod";
import {POS_MENU_PERMISSIONS,POS_PERMISSIONS,POS_SUPPLIER_COMPARISON_PERMISSION} from "../../../shared/pos-operator-permissions.mjs";
import {existingAdditionalPosLink,saveAdditionalPosLink} from "../services/workforce-pos-account.js";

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

async function workforceAtStore(db,store,workforceId,write=false){
  if(write)await db.$queryRaw`
    SELECT "id" FROM "WorkforceEmployee" WHERE "id"=${workforceId} AND "companyId"=${store.companyId}
    FOR NO KEY UPDATE`;
  const [employee]=await db.$queryRaw`
    SELECT w."id",w."fullName",w."baseStoreId",w."legacyEmployeeId",
      CASE WHEN w."legacyEmployeeId" IS NULL THEN w."pinHash"
           WHEN base."active" THEN base."pinHash" END IS NOT NULL AS "hasPin"
    FROM "WorkforceEmployee" w
    LEFT JOIN "WorkforceEmployeeStoreAccess" access ON access."employeeId"=w."id" AND access."storeId"=${store.id} AND access."active"
    LEFT JOIN "StoreOperatorCredential" base ON base."companyId"=w."companyId" AND base."storeId"=w."baseStoreId"
      AND base."employeeId"=w."legacyEmployeeId"
    WHERE w."id"=${workforceId} AND w."companyId"=${store.companyId} AND w."active"
      AND (w."baseStoreId"=${store.id} OR access."id" IS NOT NULL)`;
  if(write&&!employee)throw missing();
  return employee;
}

async function linkedProfile(db,store,workforceId){
  const [profile]=await db.$queryRaw`
    SELECT c."id",e."id" AS "employeeId",c."active" AND e."active" AS "operatorActive",c."role",
      COALESCE(p."posAccess",true) AS "posAccess",p."updatedAt"::text AS "revision",
      p."permissions",p."backofficeMenu"
    FROM "WorkforceEmployee" w
    LEFT JOIN "WorkforceEmployeeStoreAccess" access ON access."employeeId"=w."id" AND access."storeId"=${store.id} AND access."active"
    LEFT JOIN "StoreOperatorProfile" link ON link."permissions"->'workforcePosLink'->>'employeeId'=w."id"
      AND link."companyId"=w."companyId" AND link."storeId"=${store.id}
    JOIN "Employee" e ON e."storeId"=${store.id} AND e."id"=COALESCE(link."employeeId",
      CASE WHEN w."baseStoreId"=${store.id} THEN w."legacyEmployeeId" END)
    JOIN "StoreOperatorCredential" c ON c."employeeId"=e."id" AND c."storeId"=e."storeId" AND c."companyId"=w."companyId"
    LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=e."id" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE w."id"=${workforceId} AND w."companyId"=${store.companyId} AND e."storeId"=${store.id}
      AND w."active" AND (w."baseStoreId"=${store.id} OR access."id" IS NOT NULL)
    FOR SHARE OF w,e,c`;
  return profile;
}

async function linkableOperators(db,store){
  return db.$queryRaw`
    SELECT c."id",c."displayName",c."role",p."username"
    FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
    LEFT JOIN "WorkforceEmployee" linked ON linked."legacyEmployeeId"=e."id"
    LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=e."id" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE c."companyId"=${store.companyId} AND c."storeId"=${store.id}
      AND linked."id" IS NULL AND NOT COALESCE(p."permissions"?'workforcePosLink',false) AND e."active" AND c."active"
    ORDER BY c."displayName",c."id" LIMIT 500`;
}

async function linkOperator(tx,store,workforceId,operatorId,actorId){
  const employee=await workforceAtStore(tx,store,workforceId,true);
  const profile=await linkedProfile(tx,store,workforceId);
  if(profile?.id===operatorId)return null;
  if(profile||employee.baseStoreId===store.id&&employee.legacyEmployeeId)throw stale();
  const [operator]=await tx.$queryRaw`
    SELECT c."id",e."id" AS "employeeId" FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
    WHERE c."id"=${operatorId} AND c."companyId"=${store.companyId} AND c."storeId"=${store.id}
      AND c."active" AND e."active" FOR UPDATE OF c,e`;
  if(!operator)throw missing();
  const linked=await tx.workforceEmployee.findUnique({where:{legacyEmployeeId:operator.employeeId},select:{id:true}});
  if(linked||await existingAdditionalPosLink(tx,store,operator.employeeId))throw stale();
  if(employee.baseStoreId===store.id){
    await tx.workforceEmployee.update({where:{id:workforceId},data:{legacyEmployeeId:operator.employeeId},select:{id:true}});
  }else{
    if(await saveAdditionalPosLink(tx,store,workforceId,operator.employeeId,actorId,false)!==1)throw stale();
  }
  return operator.id;
}

async function activateAdditionalOperator(tx,store,workforceId,actorId){
  const employee=await workforceAtStore(tx,store,workforceId,true);
  if(employee.baseStoreId===store.id||!employee.hasPin)throw missing();
  const current=await linkedProfile(tx,store,workforceId);
  if(current)return {current,created:false};
  const [existing]=await tx.$queryRaw`
    SELECT 1 FROM "Employee" WHERE "storeId"=${store.id} AND "active"
      AND lower(trim("fullName"))=lower(trim(${employee.fullName})) LIMIT 1`;
  if(existing)throw Object.assign(new Error("Υπάρχει χειριστής με αυτό το όνομα στο κατάστημα. Έλεγξε και σύνδεσε το υπάρχον προφίλ."),{status:409});
  const legacy=await tx.employee.create({data:{storeId:store.id,fullName:employee.fullName,position:"Εργαζόμενος",active:true},select:{id:true}});
  await tx.$executeRaw`
    INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","role","createdBy")
    VALUES (${randomUUID()},${store.companyId},${store.id},${legacy.id},${employee.fullName},'EMPLOYEE',${actorId})`;
  // An additional shop starts with no POS access until the administrator
  // explicitly selects sales access and the desired permissions.
  if(await saveAdditionalPosLink(tx,store,workforceId,legacy.id,actorId,true)!==1)throw stale();
  return {current:await linkedProfile(tx,store,workforceId),created:true};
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
    if(profile)return res.set("Cache-Control","private, no-store").json(visible(profile));
    const employee=await workforceAtStore(prisma,store,req.params.workforceId);
    const additional=employee&&employee.baseStoreId!==store.id;
    res.set("Cache-Control","private, no-store").json({
      linked:false,canActivate:Boolean(additional&&employee.hasPin),
      linkableOperators:employee&&(additional||!employee.legacyEmployeeId)?await linkableOperators(prisma,store):[],
    });
  }));
  router.post(`${path}/activate`,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const {workforceId}=req.params;
    const data=await prisma.$transaction(async tx=>{
      const {current,created}=await activateAdditionalOperator(tx,store,workforceId,req.user.id);
      if(created)await audit({store,operatorId:current.id,actorId:req.user.id,eventType:"WORKFORCE_POS_OPERATOR_ACTIVATED",
        details:{workforceEmployeeId:workforceId}},tx);
      return visible(current);
    });
    res.json(data);
  }));
  router.put(`${path}/link`,route(async(req,res)=>{
    const store=await scopedStore(req,req.params.storeId);
    const {operatorId}=linkInput.parse(req.body);
    const {workforceId}=req.params;
    const result=await prisma.$transaction(async tx=>{
      const linked=await linkOperator(tx,store,workforceId,operatorId,req.user.id);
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
      await workforceAtStore(tx,store,req.params.workforceId,true);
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
      if(current.posAccess&&!body.posAccess){
        const [sessions]=await tx.$queryRaw`SELECT to_regclass('"StoreOperatorSession"')::text AS "tableName"`;
        if(sessions?.tableName)await tx.$executeRaw`
          UPDATE "StoreOperatorSession" SET "revokedAt"=clock_timestamp()
          WHERE "operatorId"=${current.id} AND "storeId"=${store.id} AND "companyId"=${store.companyId} AND "revokedAt" IS NULL`;
      }
      await audit({store,operatorId:current.id,actorId:req.user.id,eventType:"WORKFORCE_POS_RIGHTS_UPDATED",
        details:{workforceEmployeeId:req.params.workforceId,posAccess:body.posAccess,permissions:body.permissions,backofficeMenu:body.backofficeMenu}},tx);
      return visible(await linkedProfile(tx,store,req.params.workforceId));
    });
    res.json(result);
  }));
}
