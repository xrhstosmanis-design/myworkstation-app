import { Prisma } from "@prisma/client";

// Use the store returned by ownedStore, never company or store IDs from a query string.
// The existing (companyId, createdAt) index can supply the newest events in order.
export function cloudOverviewAuditQuery(store) {
  return Prisma.sql`SELECT * FROM "CloudAudit"
    WHERE "companyId"=${store.companyId} AND "storeId"=${store.id}
    ORDER BY "createdAt" DESC LIMIT 20`;
}
