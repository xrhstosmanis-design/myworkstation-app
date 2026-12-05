import {requireStaffAction, requireStaffGrant, staffError} from './backoffice-staff-access.js';

// Delegated playback never exposes the global station catalogue or configuration.
export async function staffRadioControl(db, req, storeId, nextState = null) {
  if (req.user?.staffAccess !== true || req.user.storeId !== storeId || req.staffGrant?.capability !== 'radio.control') throw staffError();
  return db.$transaction(async tx => {
    await requireStaffGrant(tx, req.user, storeId, 'radio.control');
    const companyId = req.user.companyId;
    const terminalPos = String(req.user.terminalPos || 'MAIN').trim().toUpperCase();
    const config = (await tx.$queryRaw`SELECT cfg."enabled",cfg."allowedStationIds" FROM "StoreOnlineRadioConfig" cfg JOIN "StorePaidModule" m ON m."storeId"=cfg."storeId" AND m."companyId"=cfg."companyId" AND m."moduleKey"='ONLINE_RADIO' WHERE cfg."companyId"=${companyId} AND cfg."storeId"=${storeId} AND m."active"=TRUE AND (m."startsAt" IS NULL OR m."startsAt"<=NOW()) AND (m."endsAt" IS NULL OR m."endsAt">=NOW()) FOR SHARE OF cfg,m`)[0];
    if (!config) throw staffError(403, 'MODULE_DISABLED', 'Το πληρωμένο Online Ράδιο δεν είναι ενεργό.');
    const ids = Array.isArray(config.allowedStationIds) ? config.allowedStationIds : [];
    const stations = config.enabled && ids.length ? await tx.$queryRaw`SELECT "id","name","streamUrl" FROM "OnlineRadioStation" WHERE "active"=TRUE AND "id"=ANY(${ids}::text[]) ORDER BY "sortOrder","name" FOR SHARE` : [];
    if (nextState) {
      if (!config.enabled || nextState.stationId && !stations.some(row => row.id === nextState.stationId)) throw staffError(403, 'RADIO_STATION_DENIED', 'Ο σταθμός δεν είναι ενεργός για αυτό το κατάστημα.');
      await requireStaffAction(tx, req, storeId, 'radio.control');
      await tx.$executeRaw`INSERT INTO "PosOnlineRadioState" ("companyId","storeId","terminalPos","stationId","volume") VALUES (${companyId},${storeId},${terminalPos},${nextState.stationId || null},${nextState.volume}) ON CONFLICT ("companyId","storeId","terminalPos") DO UPDATE SET "stationId"=EXCLUDED."stationId","volume"=EXCLUDED."volume","updatedAt"=NOW()`;
      return {ok:true};
    }
    const state = (await tx.$queryRaw`SELECT "stationId","volume" FROM "PosOnlineRadioState" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "terminalPos"=${terminalPos} LIMIT 1`)[0];
    await requireStaffGrant(tx, req.user, storeId, 'radio.control');
    return {companyId,storeId,moduleActive:true,enabled:Boolean(config.enabled),stations,state:{stationId:stations.some(row=>row.id===state?.stationId)?state.stationId:null,volume:state?.volume==null?.7:Number(state.volume)},terminalPos};
  });
}
