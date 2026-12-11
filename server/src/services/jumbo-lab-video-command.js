const JUMBO_LAB_STORE_ID = "cmtpopbgo000trhb5ng9ytiru";

export function videoCommandPayload({storeId, commandType, cameraKey, payload}, labCameraKey = process.env.MWS_JUMBO_LAB_CAMERA_KEY) {
  const commandPayload = {...payload};
  delete commandPayload.jumboLabStoreId;
  if (storeId === JUMBO_LAB_STORE_ID && commandType === "SNAPSHOT" &&
      typeof labCameraKey === "string" && labCameraKey.trim() !== "" && cameraKey === labCameraKey) {
    commandPayload.jumboLabStoreId = JUMBO_LAB_STORE_ID;
  }
  return commandPayload;
}
