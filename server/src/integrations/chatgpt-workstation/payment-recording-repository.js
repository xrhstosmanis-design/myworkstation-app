import {deny} from './errors.js';

// Installation is an explicit reviewed operation; NEVER DDL during HTTP/startup.
// No native/tenant table is mutated by the intent repository.
export function createPaymentRecordingRepository(db) {
  if (!db?.$queryRaw || !db?.$executeRaw) throw Error('Native database required');
  const decode = row => row ? {...row.payload, state: row.state, ...(row.receipt ? {receipt: row.receipt} : {})} : null;
  return {
    async create(row) {
      await db.$executeRaw`INSERT INTO "mws_chatgpt_payments"."PaymentIntent" ("id","payload","confirmationDigest","expiresAt")
        VALUES (${row.id},${JSON.stringify(row)}::jsonb,${row.confirmationDigest},${new Date(row.expiresAt)})`;
    },
    async get(id) {
      const rows = await db.$queryRaw`SELECT "payload","state","receipt" FROM "mws_chatgpt_payments"."PaymentIntent" WHERE "id"=${id}`;
      return decode(rows[0]);
    },
    async claim(id, digest, time) {
      const rows = await db.$queryRaw`UPDATE "mws_chatgpt_payments"."PaymentIntent" SET "state"='EXECUTING',"updatedAt"=clock_timestamp()
        WHERE "id"=${id} AND "confirmationDigest"=${digest} AND "state"='PREPARED' AND "expiresAt">${new Date(time)}
        RETURNING "id"`;
      return rows.length === 1;
    },
    async finish(id, receipt) {
      const rows = await db.$queryRaw`UPDATE "mws_chatgpt_payments"."PaymentIntent" SET "state"='RECORDED',"receipt"=${JSON.stringify(receipt)}::jsonb,"updatedAt"=clock_timestamp()
        WHERE "id"=${id} AND "state" IN ('EXECUTING','UNKNOWN') RETURNING "id"`;
      if (rows.length === 1) return;
      const prior = await this.get(id);
      if (prior?.state !== 'RECORDED' || ['transactionId', 'settlementId', 'idempotencyKey', 'inputDigest'].some(key => prior.receipt?.[key] !== receipt[key])) deny('MWS_PAYMENT_RECEIPT_CONFLICT', 409);
    },
    async markUnknown(id) {
      await db.$executeRaw`UPDATE "mws_chatgpt_payments"."PaymentIntent" SET "state"='UNKNOWN',"updatedAt"=clock_timestamp() WHERE "id"=${id} AND "state"='EXECUTING'`;
    },
    async markStale(id) {
      await db.$executeRaw`UPDATE "mws_chatgpt_payments"."PaymentIntent" SET "state"='STALE',"updatedAt"=clock_timestamp() WHERE "id"=${id} AND "state"='PREPARED'`;
    },
  };
}
