import {Prisma} from "@prisma/client";

// Cancelling an entered purchase cancels its posted document and the stock, but the
// original POS draft keeps settlementMode CREDIT for the history. When every purchase
// made from a draft is cancelled there is nothing to pay (26/12/2026).
export const cancelledPurchaseSource=()=>Prisma.sql`COALESCE((
  SELECT bool_and(co."status"='CANCELLED') FROM "PurchaseOrder" co
  WHERE co."sourceDocumentId"=d."id" AND co."companyId"=d."companyId" AND co."storeId"=d."storeId"
),false)`;

/** Refuses to pay or settle an invoice whose purchase was cancelled. */
export async function assertPurchasesNotCancelled(tx,companyId,documentIds){
  if(!documentIds.length)return;
  const [orders]=await tx.$queryRaw`SELECT to_regclass('"PurchaseOrder"') IS NOT NULL AS "ready"`;
  if(orders?.ready!==true)return;
  const rows=await tx.$queryRaw`SELECT d."id",d."documentNumber" FROM "PurchaseDocument" d
    WHERE d."companyId"=${companyId} AND d."id"=ANY(${documentIds}::text[]) AND ${cancelledPurchaseSource()} LIMIT 1`;
  if(rows[0])throw Object.assign(new Error(`Η αγορά του τιμολογίου ${rows[0].documentNumber||rows[0].id} έχει ακυρωθεί. Ανανέωσε.`),{status:409});
}
