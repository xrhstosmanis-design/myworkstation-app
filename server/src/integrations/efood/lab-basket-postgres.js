import { applyEfoodLabOrder } from './lab-order-postgres.js';
import { efoodLabBasket } from './lab-basket.js';
import { assertEfoodLabContext, normalizeEfoodWebhook } from './foundation.js';
import { planEfoodLabOrder } from './lab-order.js';


// Use the original LAB tables. Keep the reviewed legacy installation source intact.
export async function applyEfoodLabBasket(db, { context, integrationId, vendorId, runId, payload, scenario = 'single' }) {
  if (scenario === 'single') {
    return applyEfoodLabOrder(db, { context, integrationId, vendorId, runId, payload });
  }
  assertEfoodLabContext(context);
  const event = normalizeEfoodWebhook(payload);
  if (context.environment !== 'SANDBOX' || vendorId !== '9344842' || event.providerStoreId !== vendorId) {
    throw Object.assign(new Error('Expected test vendor 9344842'), { status: 409 });
  }
  const basket = efoodLabBasket(scenario);
  const initialStock = basket.products.reduce((n, p) => n + p.availableStock, 0);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "EfoodLabOrderRun" ("integrationId", "runId", "stock")
      VALUES (${integrationId}, ${runId}::uuid, ${initialStock}::integer)
      ON CONFLICT ("integrationId", "runId") DO NOTHING
    `;
    const [run] = await tx.$queryRaw`
      SELECT "stock", "orderRecord" FROM "EfoodLabOrderRun"
      WHERE "integrationId" = ${integrationId} AND "runId" = ${runId}::uuid
      FOR UPDATE
    `;
    if (run.orderRecord && (run.orderRecord.scenario ?? 'single') !== scenario) {
      throw Object.assign(new Error('LAB scenario mismatch'), { status: 409 });
    }
    const [appliedEvent] = await tx.$queryRaw`
      SELECT "eventKey" AS "idempotencyKey", "payloadHash" FROM "EfoodLabOrderRunEvent"
      WHERE "integrationId" = ${integrationId} AND "runId" = ${runId}::uuid
        AND "eventKey" = ${event.idempotencyKey}
    `;
    const plan = planEfoodLabOrder({
      context, vendorId, payload, order: run.orderRecord, appliedEvent,
      products: basket.products,
      syntheticPayment: { state: 'PREPAID', grossCents: basket.grossCents },
    });
    if (plan.order) plan.order.scenario = scenario;
    if (plan.action !== 'NONE') {
      await tx.$executeRaw`
        UPDATE "EfoodLabOrderRun"
        SET "stock" = "stock" + ${plan.stockDelta}::integer,
            "orderRecord" = ${JSON.stringify(plan.order)}::jsonb
        WHERE "integrationId" = ${integrationId} AND "runId" = ${runId}::uuid
      `;
    }
    if (plan.receipt) {
      await tx.$executeRaw`
        INSERT INTO "EfoodLabOrderRunEvent" ("integrationId", "runId", "eventKey", "payloadHash", "stockDelta")
        VALUES (${integrationId}, ${runId}::uuid, ${plan.receipt.idempotencyKey}, ${plan.receipt.payloadHash}, ${plan.stockDelta}::integer)
      `;
    }
    return { action: plan.action, order: plan.order ?? run.orderRecord, stock: run.stock + plan.stockDelta, chargeCents: 0 };
  });
}
