import {prisma} from "../prisma.js";
import {companyModuleState,effectiveModuleEnabled,storeModuleOverride} from "../middleware/module-access.js";

export const CAMERA_CLIPS_PERMISSION="cameraClipsPos";
export const CAMERA_CLIPS_DENIED="Δεν έχετε δικαίωμα για αυτή τη λειτουργία.";

// Closed for everybody until the owner or Super Admin opens it for this operator, and only while the camera module is paid.
export async function requireCameraClipAccess({companyId,storeId,operatorId},{db=prisma,moduleState=companyModuleState,override=storeModuleOverride}={}){
  const denied=()=>Object.assign(new Error(CAMERA_CLIPS_DENIED),{status:403});
  const [row]=await db.$queryRaw`SELECT p."permissions"->${CAMERA_CLIPS_PERMISSION}::text='true'::jsonb AS "allowed" FROM "StoreOperatorCredential" c
    JOIN "StoreOperatorProfile" p ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
    WHERE c."id"=${operatorId} AND c."companyId"=${companyId} AND c."storeId"=${storeId} AND c."active"=TRUE AND p."posAccess" IS DISTINCT FROM FALSE LIMIT 1`;
  if(row?.allowed!==true)throw denied();
  const state=await moduleState(companyId);
  if(!state?.licenseAllowed||!effectiveModuleEnabled(state.activeModules.includes("VIDEO_EVENTS"),await override(storeId,"VIDEO_EVENTS")))throw denied();
}
