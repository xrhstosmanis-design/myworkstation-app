import {invoiceMeasureLabels} from '../../../shared/invoice-measured-units.mjs';
import { createHash } from 'node:crypto';
import { invoiceDetailLines, invoiceSummary } from '../mydata-xml.js';
import { originalDownloadUrl, readEpsilonAirtimeOriginal,readEntersoftOriginal, readImpactCreditOriginal, verifyOriginalText } from '../mydata-original.js';
import { parseMyDataPrintedAggregateEconomics, printedEconomicsProfileForUrl } from './mydata-printed-line-economics.js';

const units = new Map([
  [1, 'τεμ.'], [2, 'kg'], [3, 'L'], [4, 'm'], [5, 'm²'], [6, 'm³'], [7, 'άλλη μονάδα'],
]);
const vatRates = new Map([[1, 24], [2, 13], [3, 6], [4, 17], [5, 9], [6, 4], [7, 0]]);
const cents = value => {
  if (value == null || value === '') return null;
  const scaled = Number(value) * 100;
  const rounded = Math.round(scaled);
  return Number.isSafeInteger(rounded) && rounded >= 0 && Math.abs(scaled - rounded) < 0.00001
    ? rounded : null;
};

function sourceTotals(source) {
  const { xml } = source;
  if (typeof xml !== 'string' || xml.length > 1000000) return null;
  const header = invoiceSummary(xml, { requireExplicitTotals: true });
  if (!header) return null;
  for (const key of ['mark', 'issuerVat', 'counterpartVat', 'documentNumber', 'series',
    'issueDate', 'currency', 'invoiceType']) {
    if (header[key] !== (source[key] ?? null)) return null;
  }
  if (!header.mark || !header.issuerVat || !header.counterpartVat || !header.documentNumber
    || !header.issueDate || header.currency !== 'EUR' || !/^(?:1\.[1-6]|2\.[1-4])$/.test(header.invoiceType)) return null;
  const net = cents(source.totalNet);
  const vat = cents(source.totalVat);
  const gross = cents(source.totalGross);
  if (net === null || vat === null || gross === null || gross <= 0 || net + vat !== gross
    || cents(header.totalNet) !== net || cents(header.totalVat) !== vat || cents(header.totalGross) !== gross) return null;
  return { net, vat, gross };
}

export function myDataDraftSourceLines(source) {
  const totals = sourceTotals(source);
  if (!totals) return null;
  const { net, vat, gross } = totals;
  const sourceLines = invoiceDetailLines(source.xml);
  if (!sourceLines.length || sourceLines.length > 250) return null;
  const lineNumbers = new Set();
  const lines = [];
  let netSum = 0;
  let vatSum = 0;
  for (const line of sourceLines) {
    const netCents = cents(line.netValue);
    const vatCents = cents(line.vatAmount);
    const vatRate = vatRates.get(line.vatCategory);
    if (!Number.isSafeInteger(line.lineNumber) || line.lineNumber < 1 || lineNumbers.has(line.lineNumber)
      || !line.description || line.description.length > 250 || !Number.isFinite(line.quantity)
      || line.quantity <= 0 || !units.has(line.measurementUnit) || vatRate === undefined
      || netCents === null || vatCents === null || (vatRate === 0 && vatCents !== 0)) return null;
    lineNumbers.add(line.lineNumber);
    netSum += netCents;
    vatSum += vatCents;
    lines.push({
      lineNumber: line.lineNumber,
      itemCode: line.itemCode?.slice(0, 100) ?? null,
      description: line.description,
      quantity: line.quantity,
      unit: line.measurementUnit === 7 ? line.measurementUnitTitle?.slice(0, 80) || units.get(7) : units.get(line.measurementUnit),
      netAmount: netCents / 100,
      vatRate,
      vatAmount: vatCents / 100,
      grossAmount: (netCents + vatCents) / 100,
    });
  }
  if (netSum !== net || vatSum !== vat) return null;
  return { source: 'AADE_XML', lines, totalGross: gross / 100 };
}

export function verifiedMyDataDraftPrintedEconomics(source, {allowMeasured=false}={}) {
  const totals = sourceTotals(source);
  const job = source.jobResult;
  const proof = job?.providerOriginalTextProof;
  const rawText = job?.rawText;
  if (!totals || job?.source !== 'MYDATA_PROVIDER_ORIGINAL' || String(job.myDataMark) !== source.mark
    || proof?.version !== 'SERVER_PROVIDER_PDF_V1' || proof.pageCount !== job.pageCount
    || !/^[a-f0-9]{64}$/.test(source.pdfChecksum || '') || proof.pdfChecksum !== source.pdfChecksum
    || typeof rawText !== 'string' || rawText.length > 200000
    || createHash('sha256').update(rawText).digest('hex') !== proof.rawTextSHA256) return null;
  let profile;
  try {
    profile = printedEconomicsProfileForUrl(originalDownloadUrl(source.xml, source.issuerVat));
    if (!profile || profile !== proof.profile) return null;
    verifyOriginalText(rawText, source);
  } catch { return null; }
  const xmlLines = invoiceDetailLines(source.xml);
  if (xmlLines.length !== 1) return null;
  // The writer reads PostgreSQL numerics as Prisma Decimal objects.
  return parseMyDataPrintedAggregateEconomics({
    text: rawText, aggregate: xmlLines[0], totalNet: String(source.totalNet), totalVat: String(source.totalVat),
    totalGross: String(source.totalGross), pageCount: job.pageCount, profile, allowMeasured,
  });
}

function myDataDraftPrintedLines(source) {
  const printed = verifiedMyDataDraftPrintedEconomics(source,{allowMeasured:true});
  if (!printed) return null;
  return {
    source: 'PROVIDER_PDF',
    totalGross: Number(printed.totals.gross),
    requiresMeasureConfirmation: printed.rows.some(line=>line.printedMeasureUnit),
    lines: printed.rows.map(line => ({
      lineNumber: line.lineNumber, itemCode: line.itemCode, description: line.description,
      quantity: Number(line.quantity), unit: invoiceMeasureLabels[line.printedMeasureUnit]??units.get(1), netAmount: Number(line.netValue),
      vatRate: line.vatRate, vatAmount: Number(line.vatAmount), grossAmount: Number(line.grossAmount),
    })),
  };
}

export async function readMyDataDraftSourceLines(db, { companyId, storeId, orderId }) {
  const [schema] = await db.$queryRaw`
    SELECT to_regclass('"MyDataInboundDocument"') IS NOT NULL AND to_regclass('"DocumentInbox"') IS NOT NULL
      AND to_regclass('"DocumentAttachment"') IS NOT NULL AND to_regclass('"AiReaderJob"') IS NOT NULL AS ready`;
  if (schema?.ready !== true) return null;
  const rows = await db.$queryRaw`
    SELECT m."mark", m."issuerVat", m."counterpartVat", m."documentNumber", m."series",
      m."issueDate"::date::text AS "issueDate", m."currency", m."invoiceType",
      m."totalNet"::text AS "totalNet", m."totalVat"::text AS "totalVat", m."totalGross"::text AS "totalGross",
      CASE WHEN length(m."rawPayload"->>'xml') <= 1000000 THEN m."rawPayload"->>'xml' END AS xml,
      a."checksum" AS "pdfChecksum", job.result AS "jobResult",
      (m."rawPayload"->>'originalIdentityVerified'='true' AND m."rawPayload"->>'originalIdentityWarning' IS NULL) AS "identityVerified",
      CASE WHEN ((m."invoiceType" IN ('5.1','5.2') AND m."rawPayload"->>'xml' LIKE '%://einvoice.%')
          OR (m."invoiceType"='2.1' AND m."rawPayload"->>'xml' LIKE '%://epsilondigital.epsilonnet.gr/%')
          OR (m."invoiceType"='1.1' AND m."rawPayload"->>'xml' LIKE '%://e-invoicing.gr/%'))
        AND length(a."contentData")<=4533400 THEN a."contentData" END AS "contentData"
    FROM "PurchaseOrder" o
    JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
    JOIN "MyDataInboundDocument" m ON m."companyId"=o."companyId" AND m."storeId"=o."storeId"
      AND m."rawPayload"->>'mydataDraftOrderId'=o."id" AND m."rawPayload"->>'mydataDraftDocumentId'=d."id"
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    LEFT JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=i."companyId" AND a."storeId"=i."storeId"
      AND a."mimeType"='application/pdf' AND a."contentData" IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT CASE WHEN length(j."resultJson"::text)<=220000 THEN j."resultJson" END AS result
      FROM "AiReaderJob" j WHERE j."attachmentId"=a."id" AND j."companyId"=o."companyId" AND j."storeId"=o."storeId"
        AND j."purchaseDocumentId"=d."id" ORDER BY j."createdAt",j."id" LIMIT 1
    ) job ON TRUE
    WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}
      AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT' AND d."documentType"=CASE WHEN m."invoiceType" IN ('5.1','5.2') THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
      AND i."status"='IN_REVIEW' AND m."rawPayload"->>'source'='AADE_MYDATA_PRODUCTION'
      AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
      AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
      AND NOT EXISTS (SELECT 1 FROM "PurchaseDocumentLine" l WHERE l."purchaseDocumentId"=d."id")
    LIMIT 2`;
  if(rows.length!==1)return null;
  const source=rows[0];
  return myDataDraftSourceLines(source)??myDataDraftPrintedLines(source)
    ??await readImpactCreditOriginal(source,{contentData:source.contentData,checksum:source.pdfChecksum})
    ??await readEpsilonAirtimeOriginal(source,{contentData:source.contentData,checksum:source.pdfChecksum})
    ??await readEntersoftOriginal(source,{contentData:source.contentData,checksum:source.pdfChecksum});
}
