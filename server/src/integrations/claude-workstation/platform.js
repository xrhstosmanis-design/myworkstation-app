import {fail} from './errors.js';

const SUPPORT_REUSE_MS = 100 * 60_000; // native support token lives 120 minutes

// Super Admin reaches customer data ONLY through the existing native
// "support access" (POST /api/platform/companies/:id/support-access), which
// re-checks the platform session and writes SUPER_ADMIN_SUPPORT_ACCESS audit.
export function createPlatformAccess({db, native, now = Date.now}) {
  const cache = new Map();
  async function listStores() {
    const rows = await db.$queryRaw`SELECT s."id" AS "storeId",s."name" AS "storeName",c."id" AS "companyId",c."name" AS "companyName"
      FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"=TRUE
      WHERE s."active"=TRUE ORDER BY c."name",s."name" LIMIT 501`;
    if (rows.length > 500) fail('MWS_STORE_LIST_LIMIT', 422);
    return rows;
  }
  async function scoped(grant, storeId) {
    if (grant.kind !== 'SUPER_ADMIN') fail('MWS_ROLE_NOT_SUPPORTED', 403);
    const [store] = await db.$queryRaw`SELECT s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"=TRUE
      WHERE s."id"=${storeId} AND s."active"=TRUE LIMIT 1`;
    if (!store) fail('MWS_STORE_NOT_FOUND', 404);
    const key = `${grant.identity.sessionId}:${grant.identity.sessionVersion}:${store.companyId}:${storeId}`;
    for (const [k, v] of cache) if (v.expiresAt <= now()) cache.delete(k);
    const hit = cache.get(key);
    if (hit) return hit.authorization;
    if (cache.size >= 500) cache.clear();
    const result = await native(grant, {method: 'POST', path: `/api/platform/companies/${encodeURIComponent(store.companyId)}/support-access`,
      body: {storeId, destination: 'ALL'}});
    if (!result.ok || typeof result.data?.token !== 'string') fail(result.status === 403 ? 'MWS_ROLE_NOT_SUPPORTED' : 'MWS_NATIVE_UNAVAILABLE', result.status === 403 ? 403 : 503);
    const authorization = 'Bearer ' + result.data.token;
    cache.set(key, {authorization, expiresAt: now() + SUPPORT_REUSE_MS});
    return authorization;
  }
  return {listStores, scoped};
}
