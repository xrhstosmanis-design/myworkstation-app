export async function readUnsuccessfulEftposAttempts(db, {
  companyId, storeId, terminalPos = null, operatorId = null, activeShift = false,
  from = null, to = null, text = null, limit = 10000,
}) {
  const [schema] = await db.$queryRaw`
    SELECT to_regclass('"RbsCapDriverV1Request"') IS NOT NULL AS available
  `;
  if (!schema?.available) return [];
  return db.$queryRaw`
    SELECT r.id,r."companyId",r."storeId",s.name AS "storeName",r."terminalPos",
      r."operatorId" AS "actorId",o."displayName" AS "actorName",
      r."operatorOutcome",r."updatedAt" AS "createdAt",r.total AS amount
    FROM "RbsCapDriverV1Request" r
    JOIN "Store" s ON s.id=r."storeId" AND s."companyId"=r."companyId"
    LEFT JOIN "StoreOperatorCredential" o ON o.id=r."operatorId"
      AND o."companyId"=r."companyId" AND o."storeId"=r."storeId"
    WHERE r."paymentMethod"='CARD' AND r."saleId" IS NULL
      AND ((r.status='DECLINED' AND r."operatorOutcome"='NO')
        OR (r.status='REQUIRES_CHECK' AND r."operatorOutcome"='UNCERTAIN'))
      AND (${companyId}::text IS NULL OR r."companyId"=${companyId})
      AND (${storeId}::text IS NULL OR r."storeId"=${storeId})
      AND (${terminalPos}::text IS NULL OR r."terminalPos"=${terminalPos})
      AND (${operatorId}::text IS NULL OR r."operatorId"=${operatorId})
      AND (${from}::timestamp IS NULL OR r."updatedAt">=${from})
      AND (${to}::timestamp IS NULL OR r."updatedAt"<${to})
      AND (${text}::text IS NULL OR r."terminalPos" ILIKE ${text}
        OR o."displayName" ILIKE ${text} OR r."operatorOutcome" ILIKE ${text}
        OR 'EFTPOS' ILIKE ${text})
      AND (NOT ${activeShift} OR EXISTS (
        SELECT 1 FROM "CashShiftSession" sh
        WHERE sh."companyId"=r."companyId" AND sh."storeId"=r."storeId"
          AND sh."terminalPos"=r."terminalPos" AND sh.status='OPEN'
          AND r."createdAt">=sh."openedAt"
      ))
    ORDER BY r."updatedAt" DESC,r.id LIMIT ${limit}
  `;
}
