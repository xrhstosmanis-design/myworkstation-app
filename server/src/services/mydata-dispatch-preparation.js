/**
 * Existing receiving configuration is evidence of setup only. This check must
 * never decrypt it, call AADE, or enable the dispatch outbox.
 */
export async function readMyDataDispatchPreparation(db, companyId, storeId) {
  const store = await db.store.findFirst({
    where: {id: storeId, companyId, active: true},
    select: {id: true, address: true, city: true, company: {select: {taxId: true}}}
  });
  if (!store) {
    throw Object.assign(new Error("Δεν βρέθηκε το κατάστημα."), {status: 404});
  }

  const [schema] = await db.$queryRaw`
    SELECT to_regclass('"StoreIntegrationCredential"') IS NOT NULL AS "available"`;
  const [integration] = schema?.available ? await db.$queryRaw`
    SELECT "enabled", "environment"
    FROM "StoreIntegrationCredential"
    WHERE "companyId"=${companyId} AND "storeId"=${store.id} AND "kind"='MYDATA'
    LIMIT 1` : [];
  const environment = ["SANDBOX", "PRODUCTION"].includes(integration?.environment)
    ? integration.environment
    : null;
  const connectionStatus = !integration ? "NOT_CONFIGURED"
    : !integration.enabled ? "DISABLED"
      : environment ? "CONFIGURED" : "INVALID_ENVIRONMENT";
  const missingIssuerFields = [];
  if (!/^\d{9}$/.test(String(store.company?.taxId || "").replace(/\s/g, ""))) {
    missingIssuerFields.push("ΑΦΜ εταιρείας");
  }
  if (!store.address?.trim()) missingIssuerFields.push("Διεύθυνση καταστήματος");
  if (!store.city?.trim()) missingIssuerFields.push("Πόλη καταστήματος");

  return {
    storeId: store.id,
    connectionStatus,
    environment,
    missingIssuerFields,
    transmissionStatus: "NOT_VALIDATED"
  };
}
