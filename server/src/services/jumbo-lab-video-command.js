export const JUMBO_LAB_STORE_ID = "cmtpopbgo000trhb5ng9ytiru";
export const JUMBO_CONNECTOR_TYPE = "VIDEO_JUMBO_LAB_READONLY";
export const JUMBO_PROTOCOL = "JUMBO_RTSP";
export const JUMBO_SNAPSHOT_MAX_BYTES = 128 * 1024;

export function jumboCameraKey(storeId, configured = process.env.MWS_JUMBO_LAB_CAMERA_KEY) {
  return storeId === JUMBO_LAB_STORE_ID && typeof configured === "string" &&
    configured.length <= 80 && configured.trim() === configured && configured !== "" ? configured : null;
}

export function videoCommandPayload({storeId, commandType, cameraKey, payload, jumboTest = false}, labCameraKey = process.env.MWS_JUMBO_LAB_CAMERA_KEY) {
  const commandPayload = {...payload};
  delete commandPayload.jumboLabStoreId;
  if (jumboTest && commandType === "SNAPSHOT" && cameraKey && cameraKey === jumboCameraKey(storeId, labCameraKey)) {
    commandPayload.jumboLabStoreId = JUMBO_LAB_STORE_ID;
  }
  return commandPayload;
}

// Match the registered LAB POS 1 terminal and its existing POS display aliases.
export const JUMBO_LAB_POS1_PATTERN = "^(LAB[ _-]+)?POS[ _-]*0?1$";
