import {createHash} from "node:crypto";
import {greeceDateInput, greeceDateTimeToIso, greeceRangeDate} from "../../../shared/greece-time.mjs";
import {buildPriceCheckerDailyEmail, buildPriceCheckerReport} from "../../../shared/price-checker-report.mjs";
import {PRICE_CHECKER_DAILY_FORMAT} from "./automatic-report-kinds.js";

const hash = text => createHash("sha256").update(text).digest("hex");

export function buildPriceCheckerDailyMailPayload(receipt, {companyId, storeId, storeName, settingsVersion}) {
  if (receipt.companyId !== companyId || receipt.storeId !== storeId) throw new Error("Price Checker snapshot scope mismatch.");
  const capturedAt = new Date(receipt.capturedAt);
  const {reportDay, snapshot} = receipt;
  if (!Number.isFinite(capturedAt.getTime()) || greeceDateInput(capturedAt) !== reportDay) {
    throw new Error("Invalid Price Checker snapshot date.");
  }
  const boundary = new Date(greeceDateTimeToIso(`${reportDay}T08:00:00`));
  if (capturedAt < boundary) throw new Error("Price Checker snapshot predates the scheduled check.");
  const message = buildPriceCheckerDailyEmail(buildPriceCheckerReport(snapshot), storeName, capturedAt);
  const metadata = {
    format: PRICE_CHECKER_DAILY_FORMAT,
    scope: {companyId, storeId},
    frequency: "DAILY",
    period: {from: greeceRangeDate(reportDay).toISOString(), to: boundary.toISOString()},
    sourceFingerprint: hash(JSON.stringify([companyId, storeId, reportDay, capturedAt.toISOString(), snapshot])),
    financialFinality: "PROVISIONAL",
    financialLimitations: ["Η αναφορά περιέχει τις εκκρεμότητες του διαθέσιμου στιγμιότυπου Price Checker."]
  };
  const body = JSON.stringify({...metadata, settingsVersion, financialReconciliationComplete: false,
    employeeLiabilityAdjusted: false, ...message});
  return {...metadata, contentType: "application/json; charset=utf-8", body, byteLength: Buffer.byteLength(body),
    payloadFingerprint: hash(body)};
}

export async function readPriceCheckerDailyMailReceipt(tx, {companyId, storeId}, now) {
  const reportDay = greeceDateInput(now);
  if (new Date(now) < new Date(greeceDateTimeToIso(`${reportDay}T08:00:00`))) return null;
  const [present] = await tx.$queryRaw`SELECT to_regclass('"PriceCheckerDailyReport"') IS NOT NULL AS "available"`;
  if (!present?.available) return null;
  const [receipt] = await tx.$queryRaw`
    SELECT "companyId", "storeId", "reportDay"::text, "capturedAt", "snapshot"
    FROM "PriceCheckerDailyReport"
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "reportDay" = ${reportDay}::date
      AND "capturedAt" <= ${new Date(now)}
    FOR SHARE NOWAIT`;
  return receipt ?? null;
}
