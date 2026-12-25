import {randomUUID} from "node:crypto";

// The server-owned link is stored with the existing store-scoped POS profile.
export async function workforcePosPin(db,{employeeId,companyId,storeId,pinHash}){
  const [link]=await db.$queryRaw`
    SELECT w."id" IS NOT NULL AND (w."baseStoreId"=p."storeId" OR access."id" IS NOT NULL) AS "allowed",
      p."permissions"->'workforcePosLink'->>'usesWorkforcePin'='true' AS "usesWorkforcePin",
      CASE WHEN w."legacyEmployeeId" IS NULL THEN w."pinHash"
           WHEN base."active" THEN base."pinHash" END AS "workforcePinHash"
    FROM "StoreOperatorProfile" p
    LEFT JOIN "WorkforceEmployee" w ON w."id"=p."permissions"->'workforcePosLink'->>'employeeId'
      AND w."companyId"=p."companyId" AND w."active"
    LEFT JOIN "WorkforceEmployeeStoreAccess" access ON access."employeeId"=w."id" AND access."storeId"=p."storeId" AND access."active"
    LEFT JOIN "StoreOperatorCredential" base ON base."companyId"=w."companyId" AND base."storeId"=w."baseStoreId"
      AND base."employeeId"=w."legacyEmployeeId"
    WHERE p."employeeId"=${employeeId} AND p."companyId"=${companyId} AND p."storeId"=${storeId}
      AND p."permissions"?'workforcePosLink'`;
  if(!link)return {allowed:true,pinHash};
  return {allowed:link.allowed===true,pinHash:link.usesWorkforcePin?link.workforcePinHash:pinHash};
}

export async function lockWorkforcePosOwner(db,{employeeId,companyId,storeId}){
  await db.$queryRaw`
    SELECT w."id" FROM "StoreOperatorProfile" p
    JOIN "WorkforceEmployee" w ON w."id"=p."permissions"->'workforcePosLink'->>'employeeId' AND w."companyId"=p."companyId"
    WHERE p."employeeId"=${employeeId} AND p."companyId"=${companyId} AND p."storeId"=${storeId}
    FOR SHARE OF w`;
}

export async function revokeUnassignedPosSessions(db,companyId,workforceEmployeeId){
  const [present]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorSession"')::text AS "tableName"`;
  if(!present?.tableName)return;
  await db.$executeRaw`
    UPDATE "StoreOperatorSession" s SET "revokedAt"=clock_timestamp()
    FROM "StoreOperatorProfile" p
    JOIN "StoreOperatorCredential" c ON c."employeeId"=p."employeeId"
      AND c."companyId"=p."companyId" AND c."storeId"=p."storeId"
    WHERE p."companyId"=${companyId} AND p."permissions"->'workforcePosLink'->>'employeeId'=${workforceEmployeeId}
      AND s."operatorId"=c."id" AND s."companyId"=c."companyId" AND s."storeId"=c."storeId" AND s."revokedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "WorkforceEmployee" w
        WHERE w."id"=${workforceEmployeeId} AND w."companyId"=p."companyId" AND w."active"
          AND (w."baseStoreId"=p."storeId" OR EXISTS (
            SELECT 1 FROM "WorkforceEmployeeStoreAccess" a
            WHERE a."employeeId"=w."id" AND a."storeId"=p."storeId" AND a."active"
          ))
      )`;
}

const STATUS_SOURCE="WORKFORCE_STATUS";
// The employee card decides who may sign in at the till. Switching it off closes the person's own
// login and ends live sessions; switching it on reopens only a login that this same action closed.
export async function syncTillLoginWithStatus(tx,{employee,active,actorId,reason}){
  const [present]=await tx.$queryRaw`SELECT to_regclass('"StoreOperatorCredential"')::text AS "tableName"`;
  if(!present?.tableName)return 0;
  const logins=await tx.$queryRaw`
    SELECT c."id",c."storeId",c."employeeId",c."active",c."employeeId"=${employee.legacyEmployeeId||null} AS "own"
    FROM "StoreOperatorCredential" c
    WHERE c."companyId"=${employee.companyId} AND (c."employeeId"=${employee.legacyEmployeeId||null}
      OR EXISTS (SELECT 1 FROM "StoreOperatorProfile" p WHERE p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
        AND p."permissions"->'workforcePosLink'->>'employeeId'=${employee.id}))
    ORDER BY c."id" FOR UPDATE OF c`;
  if(!active)for(const login of logins){
    const [shift]=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "storeId"=${login.storeId} AND "openedBy"=${login.id} AND "status"='OPEN' LIMIT 1`;
    if(shift)throw Object.assign(new Error("Ο εργαζόμενος έχει ανοιχτή βάρδια στο ταμείο. Κλείσε πρώτα τη βάρδια και μετά απενεργοποίησέ τον."),{status:409});
  }
  let changed=0;
  for(const login of logins){
    if(!login.own||login.active===active)continue;
    if(active){
      const [last]=await tx.$queryRaw`SELECT "details"->>'source' AS "source" FROM "StoreOperatorAudit" WHERE "storeId"=${login.storeId} AND "operatorId"=${login.id} AND "eventType"='OPERATOR_DEACTIVATED' ORDER BY "createdAt" DESC LIMIT 1`;
      if(last?.source!==STATUS_SOURCE)continue;
    }
    await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "active"=${active},"updatedAt"=NOW() WHERE "id"=${login.id}`;
    if(!active)await tx.$executeRaw`UPDATE "StoreOperatorSession" SET "revokedAt"=clock_timestamp() WHERE "operatorId"=${login.id} AND "revokedAt" IS NULL`;
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${randomUUID()},${employee.companyId},${login.storeId},${login.id},${actorId||"system"},${active?"OPERATOR_ACTIVATED":"OPERATOR_DEACTIVATED"},CAST(${JSON.stringify({employeeId:login.employeeId,source:STATUS_SOURCE,reason})} AS jsonb))`;
    changed++;
  }
  return changed;
}

export async function additionalPosProfiles(db,companyId,storeId=null){
  const [table]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorProfile"')::text AS "tableName"`;
  if(!table?.tableName)return [];
  return db.$queryRaw`
    SELECT "employeeId" FROM "StoreOperatorProfile"
    WHERE "companyId"=${companyId} AND (${storeId}::text IS NULL OR "storeId"=${storeId})
      AND "permissions"?'workforcePosLink'`;
}

export async function existingAdditionalPosLink(db,store,legacyEmployeeId){
  const [present]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorProfile"')::text AS "tableName"`;
  if(!present?.tableName)return false;
  const [profile]=await db.$queryRaw`
    SELECT 1 FROM "StoreOperatorProfile"
    WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "employeeId"=${legacyEmployeeId}
      AND "permissions"?'workforcePosLink'`;
  return Boolean(profile);
}

export async function saveAdditionalPosLink(db,store,workforceId,legacyEmployeeId,actorId,usesWorkforcePin){
  return db.$executeRaw`
    INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","posAccess","permissions","createdBy")
    VALUES (${randomUUID()},${store.companyId},${store.id},${legacyEmployeeId},${!usesWorkforcePin},
      jsonb_build_object('workforcePosLink',jsonb_build_object('employeeId',${workforceId}::text,'usesWorkforcePin',${usesWorkforcePin}::boolean)),${actorId})
    ON CONFLICT ("storeId","employeeId") DO UPDATE SET
      "permissions"="StoreOperatorProfile"."permissions"||EXCLUDED."permissions","updatedAt"=clock_timestamp()
    WHERE "StoreOperatorProfile"."companyId"=EXCLUDED."companyId"
      AND NOT ("StoreOperatorProfile"."permissions"?'workforcePosLink')`;
}
