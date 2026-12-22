// The POS polls GET /api/store-pos/stores/:storeId/access every 30 seconds.
// Until 22/12/2026 "lastSeenAt" was written only at login/activation, so every
// terminal looked OFFLINE two minutes after the operator signed in.
// Only the terminal bound to the verified operator token is touched, at most
// once per interval, and a failure never affects the POS response.
export const HEARTBEAT_MIN_SECONDS=45;

export async function touchPosTerminal(db,user){
  if(user?.tokenType!=="STORE_OPERATOR"||!user.terminalId||!user.storeId||!user.companyId)return 0;
  try{
    return await db.$executeRaw`
      UPDATE "StoreInstallationTerminal" SET "lastSeenAt"=NOW()
      WHERE "id"=${user.terminalId} AND "companyId"=${user.companyId} AND "storeId"=${user.storeId}
        AND "active"=TRUE
        AND ("lastSeenAt" IS NULL OR "lastSeenAt"<NOW()-(${HEARTBEAT_MIN_SECONDS}::int*INTERVAL '1 second'))`;
  }catch{return 0}
}
