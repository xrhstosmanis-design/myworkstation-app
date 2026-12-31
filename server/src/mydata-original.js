import {invoiceMeasureFactor, invoiceMeasureUnit, isExactInvoiceMeasureQuantity} from '../../shared/invoice-measured-units.mjs';
import {isWholeMeasuredQuantity} from './lib/assistant-measured-purchase-line.js';
import {ensureInvoiceCommonDraftSchema,lockInvoiceStore,attachInboundToExistingDraft,similarPurchasesOfOtherMarks,withoutOtherTypeOfOtherMark} from "./lib/invoice-common-draft.js";
import {assertCustomerDemoOutboundAllowed} from "./customer-demo-runtime.js";
import crypto from "node:crypto";
import {invoiceDetailLines,invoiceRecipientBranch} from "./mydata-xml.js";
import {evaluateStandaloneDeliveryAttachment} from './lib/mydata-standalone-original-eligibility.js';
import {readStandaloneOriginalSnapshot} from './lib/mydata-standalone-original-metadata.js';
import {matchesVerifiedEpsilonOriginal} from './lib/mydata-original-provider-profiles.js';
import {readOriginalIdentityHeader} from './lib/mydata-original-identity-ocr.js';

import {ALFA19_PROFILE,printedEconomicsProfileForUrl,parseMyDataPrintedLineEconomics} from './lib/mydata-printed-line-economics.js';
import {parseImpactCreditLines} from './lib/mydata-impact-credit-lines.js';
import {parseEpsilonAirtimeLines} from './lib/mydata-epsilon-airtime-lines.js';
import {parseRapidsignLines} from './lib/mydata-rapidsign-lines.js';
import {parseInvoiceportalLines} from './lib/mydata-invoiceportal-lines.js';
import {parseEntersoftLines} from './lib/mydata-entersoft-lines.js';
import {parseImpactViewerLines} from './lib/mydata-impact-viewer-lines.js';
import {parseAlphapsifiakiViewerLines} from './lib/mydata-alphapsifiaki-viewer-lines.js';
import {eskapViewerUrl,parseEskapViewerLines} from './lib/mydata-eskap-viewer-lines.js';
import {parochosDetailUrl,parseParochosDetailXml} from './lib/mydata-parochos-detail.js';
import {parseEntersoftSimpleLines} from './lib/mydata-entersoft-simple-lines.js';
import {parseSoftoneCartonLines} from './lib/mydata-softone-carton-lines.js';
import {parseSoftoneSimpleLines} from './lib/mydata-softone-simple-lines.js';
import {parseEpsilonTmLines} from './lib/mydata-epsilon-tm-lines.js';
import {parseEpsilon232Lines} from './lib/mydata-epsilon-232-lines.js';
import {parseEntersoftPaperlessLines} from './lib/mydata-entersoft-paperless-lines.js';
import {parseEntersoftReturnLines,parseIlydaLines,parseEpsilonCreditLines,parseAadeTimologioLines} from './lib/mydata-aggregate-original-lines.js';
import {myDataPrintedEconomicsRowsFingerprint} from './lib/mydata-printed-economics-review.js';
import {verifiedMyDataDraftPrintedEconomics} from './lib/mydata-draft-source-lines.js';
import {packSizeFromDescription,pieceLinePackSize} from './lib/pack-factor-guard.js';
import {isExciseChargeLine} from './lib/excise-line.js';
const invoiceVatRates=new Map([[1,24],[2,13],[3,6],[4,17],[5,9],[6,4],[7,0]]);
const textHash=value=>crypto.createHash('sha256').update(value).digest('hex');
function providerOriginalTextProof(row,pdf){
  if(typeof pdf.text!=='string'||pdf.text.length>200000||!Buffer.isBuffer(pdf.bytes)||pdf.bytes.length<100||pdf.bytes.length>3400000
    ||!Number.isInteger(pdf.pageCount)||pdf.pageCount<1||pdf.pageCount>20||textHash(pdf.bytes)!==pdf.checksum)return null;
  let profile;try{profile=printedEconomicsProfileForUrl(originalDownloadUrl(row.rawPayload?.xml,row.issuerVat))}catch{return null}
  return profile?{version:'SERVER_PROVIDER_PDF_V1',pdfChecksum:pdf.checksum,rawTextSHA256:textHash(pdf.text),pageCount:pdf.pageCount,profile}:null;
}
// Check each exact projected decimal against the actual SQL numeric capacity.
// A low-scale legacy column must never silently round a VERIFIED discount.
function decimalFitsColumn(value,column){
  if(!column||column.data_type!=='numeric')return false;
  if(column.numeric_precision==null&&column.numeric_scale==null)return true;
  const match=String(value).match(/^(\d+)(?:\.(\d+))?$/);
  if(!match||!Number.isInteger(column.numeric_precision)||!Number.isInteger(column.numeric_scale)||column.numeric_scale<0)return false;
  return match[1].replace(/^0+/,'').length<=column.numeric_precision-column.numeric_scale
    &&(match[2]||'').replace(/0+$/,'').length<=column.numeric_scale;
}
const error=(message,status=409)=>Object.assign(new Error(message),{status});
// Host and format-code pairs confirmed against provider PDFs. Each host is exact.
const epsilonOriginalFormats = new Map([
  ["epsilondigital.epsilonnet.gr", "8"],
  ["epsilondigital3.epsilonnet.gr", "84"],
  ["epsilondigital14.epsilonnet.gr", "160"],
  ["epsilondigital22.epsilonnet.gr", "190"],
  ["epsilondigital-enetgroup.epsilonnet.gr", "107"],
  ["epsilondigital-nbg.epsilonnet.gr", "109"],
  ["epsilondigitalsmart10.epsilonnet.gr", "227"],
  ["epsilondigitalsmart9.epsilonnet.gr", "217"],
  ["epsilondigital2.epsilonnet.gr", "72"],
  ["epsilondigital18.epsilonnet.gr", "172"],
  ["epsilondigital-3rdpartd.epsilonnet.gr", "159"],
  ["epsilondigital24.epsilonnet.gr", "209"],
  // 30/12/2026: ATHENS PRINTPACK 802908600 (ΤΔΑ 662, ΤΔΑ 753); PDF and identity verified.
  ["epsilondigital29.epsilonnet.gr", "232"],
]);

function originalRecoveryLinkPattern(formats) {
  return "<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:"
    + formats.join("|") + ")/?[[:space:]]*</(?:[[:alnum:]_]+:)?downloadingInvoiceUrl>";
}

const epsilonRecoveryFormats = Array.from(epsilonOriginalFormats, ([host, code]) =>
  host.replaceAll(".", "[.]") + "/fd/[a-f0-9]{32}:" + code);

const megasoftOriginalLink = "invoicelink[.]megasoft[.]gr/invoiceinspect/qr[?]QrCode=[A-Za-z0-9]{100}(?:/pdf)?";
const megasoftOriginalUrl = new RegExp("^https://" + megasoftOriginalLink + "$");

// PostgreSQL ARE syntax, with host and paths anchored inside the XML value.
export const panormouOriginalStoreId = "cmwqvuxrx001is8g4uqlyzwg2";

export function providerOriginalRecoveryLinkPattern({includeExistingImpact = false, includePanormouNovemberEpsilon = false, includeOneSign = false, includeCentralFormats = false, megasoftOnly = false, storeId} = {}) {
  if (megasoftOnly) return originalRecoveryLinkPattern([megasoftOriginalLink]);
  return originalRecoveryLinkPattern([
    ...epsilonRecoveryFormats,
    ...(storeId === panormouOriginalStoreId && includePanormouNovemberEpsilon ? [
      "epsilondigital9[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:145",
      "epsilondigital-3rdparte[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:169",
    ] : []),
    ...(includeOneSign ? ["onesign-api[.]onesys[.]gr/invoice/public/download/[0-9]{1,20}"] : []),
    ...(includeExistingImpact ? ["einvoice[.]impact[.]gr/p/EL[0-9]{9}/[a-f0-9]{40}/[a-f0-9]{32}"] : []),
    "einvoice[.]s1ecos[.]gr/p/EL[0-9]{9}/[a-f0-9]{40}/[a-f0-9]{32}",
    ...(storeId === panormouOriginalStoreId || includeCentralFormats ? ["mydata[.]primer[.]gr/[a-f0-9]{40}"] : []),
    ...(includeCentralFormats ? [megasoftOriginalLink] : []),
    "e-invoicing[.]gr/edocuments/ViewInvoice/-1/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}_[a-z0-9]{6,8}",
    String.raw`vs[.]gr/iv/invoice/download/([a-z0-9]{4}_[0-9])/\1~k1~[a-f0-9]{40}~[a-z0-9_-]{43}`,
  ]);
}

// Viewer links identify the source of an XML draft. They are never fetched here.
export function myDataXmlDraftProvider(xml, issuerVat){
  const raw=String(xml||"").match(/<(?:\w+:)?downloadingInvoiceUrl\b[^>]*>([^<]+)<\/(?:\w+:)?downloadingInvoiceUrl>/i)?.[1]?.trim();
  if(!raw||raw.length>2048||!/^\d{9}$/.test(issuerVat))return null;
  const link=raw.replace(/&amp;|&#38;|&#x26;/gi,"&");
  if(!link.startsWith("https://")||/[\s\\]/.test(link))return null;
  let url;try{url=new URL(link)}catch{return null}
  if(url.username||url.password||url.port||url.hash)return null;
  if(["beta-srv.parochos.gr","srv.parochos.gr"].includes(url.hostname)&&!url.search
      && /^\/FileDocument\/Get\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url.pathname))return "PAROCHOS";
  if(url.hostname==="srv2.parochos.gr"&&!url.search&&/^\/fd\/[a-f0-9]{32}:[0-9]$/i.test(url.pathname))return "PAROCHOS";
  const params=url.searchParams;
  if(url.hostname==="invosign.gr"&&url.pathname==="/viewinvoice.php"&&[...params].length===3
      && params.get("afm")==="EL"+issuerVat&&params.get("file")&&params.get("gvsenc"))return "INVOSIGN";
  return null;
}

export async function prepareMyDataXmlReviewDraft(tx,row,userId,provider){
  return attachReviewDraft(tx,row,row.companyId,row.storeId,row.inboxId,userId,true,{xmlProvider:provider});
}

const storedXmlReviewSource="AADE_STORED_XML";
const isStoredXmlDraft=row=>row?.status==="IN_REVIEW"&&row.rawPayload?.mydataViewerProvider===storedXmlReviewSource&&Boolean(row.rawPayload.mydataDraftOrderId);

export async function createStoredMyDataReviewDraft(db,{companyId,storeId,inboxId,actorId,allowMissingSupplier=false,includeCredits=false,includeStoredPdf=false}){
  await ensureInvoiceCommonDraftSchema(db);
  return db.$transaction(async tx=>{
    await lockInvoiceStore(tx,companyId,storeId);
    const rows=await lookupProviderInbox(tx,{companyId,storeId,inboxId},{lock:true});
    const row=rows[0];
    if(rows.length!==1)throw error("Δεν βρέθηκε μοναδική εγγραφή myDATA.",404);
    const {source,xml}=row.rawPayload||{};
    const totals=[row.totalNet,row.totalVat,row.totalGross].map(value=>Math.round(Number(value)*100));
    if(source!=="AADE_MYDATA_PRODUCTION"||!/^[0-9]+$/.test(row.mark)||!/^[0-9]{9}$/.test(row.issuerVat)
      ||!(includeCredits?/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/:/^(?:1\.[1-6]|2\.[1-4])$/).test(row.invoiceType)||!row.documentNumber||!row.issueDate
      ||(row.currency&&row.currency!=="EUR")||typeof xml!=="string"||!xml.trim()||xml.length>1000000
      ||totals.some(value=>!Number.isSafeInteger(value)||value<0)||totals[2]<=0||totals[0]+totals[1]!==totals[2]){
      throw error("Τα αποθηκευμένα στοιχεία myDATA χρειάζονται έλεγχο πριν δημιουργηθεί πρόχειρο.",409);
    }
    // 28/12/2026: the provider PDF is already stored but no draft was ever made
    // (documents before 01/12). On the owner's explicit request it follows the same
    // path as «Πρωτότυπο»: no download, no assistant, no charge.
    const storedPdf=Boolean(includeStoredPdf&&row.attachmentId&&row.status==="RECEIVED"&&!row.rawPayload?.mydataDraftOrderId);
    if((row.attachmentId&&!storedPdf)||(row.status!=="RECEIVED"&&!isStoredXmlDraft(row))){
      throw error("Χρησιμοποίησε το συνδεδεμένο παραστατικό ή τη ροή πρωτοτύπου.",409);
    }
    const suppliers=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "companyId"=${companyId}
      AND "active"=true AND regexp_replace(COALESCE("taxId",''),'[^0-9]','','g')=${row.issuerVat} LIMIT 2`;
    // A viewer-only original may draft without a supplier, exactly like the PDF
    // path; the operator chooses it in the draft. Ambiguous VATs never draft.
    if(suppliers.length>1||(suppliers.length===0&&!allowMissingSupplier))throw error("Απαιτείται μοναδικός ενεργός προμηθευτής με το ΑΦΜ του myDATA.",409);
    if(storedPdf)return {...await attachReviewDraft(tx,row,companyId,storeId,inboxId,actorId,true),storedPdfDraft:true};
    const result=await prepareMyDataXmlReviewDraft(tx,row,actorId,storedXmlReviewSource);
    return {...result,xmlReviewDraft:true};
  },{timeout:30000});
}

// When the original cannot become a verified PDF, the stored myDATA XML
// becomes the same reviewable draft the manual "Σύνοψη στοιχείων" action
// creates (invoices 1.x/2.x and credit notes 5.1/5.2), with the supplier left
// for the operator when none is registered. Covered: viewer-only providers,
// final failed attempts of any stage except identity (a downloaded PDF that
// does not match stays for review), and documents without a provider link
// two days after issue, so the POS photo flow can link first. Bounded rechecks
// still pending (Epsilon /fd/, Megasoft) are left to finish. Only documents
// issued from 01/12/2026, never a historic mass ingestion. No stock, fiscal or
// approval write. A row needing human review is marked once so it cannot
// starve later rows.
// 22/12/2026: whether a document without an original will still be retried by
// «Λήψη από myDATA». Below 3 attempts always; at exactly 3 only the bounded
// attempt-4 rechecks of the sync (Megasoft, Epsilon /fd/ transport/other,
// Impact/SoftOne transport/other/http/content_type). Everything else is final.
// Provider portals added centrally on 22/12/2026. Links that failed as
// unsupported ("other") before then get one more bounded attempt (4).
export const directPdfProviderHosts=["invoiceportal.gr","www.iview.gr","invoices.rapidsign.gr"];
export const directPdfProviderRecoveryLinkPattern="<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:invoiceportal[.]gr/invoices/|www[.]iview[.]gr/el[0-9]{9}-|invoices[.]rapidsign[.]gr/invoices/preview/qr/)";
export function myDataOriginalRetryPending({host,attempts,failureStage,xml}={}){
  const n=Number(attempts)||0;
  if(n<3)return true;
  if(n!==3)return false;
  const h=String(host||""),stage=String(failureStage||"");
  if(h==="invoicelink.megasoft.gr")return true;
  if(h.endsWith(".epsilonnet.gr")&&["transport","other"].includes(stage)&&/<(?:\w+:)?downloadingInvoiceUrl[^>]*>\s*https:\/\/[a-z0-9-]+\.epsilonnet\.gr\/fd\//i.test(String(xml||"")))return true;
  if(["einvoice.impact.gr","einvoice.s1ecos.gr"].includes(h)&&["transport","other","http","content_type"].includes(stage))return true;
  if(directPdfProviderHosts.includes(h)&&stage==="other")return true;
  // 30/12/2026: AADE «timologio» links were unsupported until today («other», or no stage recorded).
  if(h==="mydatapi.aade.gr"&&(stage==="other"||!stage))return true;
  return false;
}
const fallbackDraftFromDate="2026-12-01";
export async function createViewerOnlyXmlDrafts(db,{companyId,storeId,source,actorId,limit=10,create=createStoredMyDataReviewDraft}){
  if(source!=="AADE_MYDATA_PRODUCTION")return {created:0,failed:0};
  const megasoftPattern=providerOriginalRecoveryLinkPattern({megasoftOnly:true});
  const rows=await db.$queryRaw`
    SELECT m."inboxId" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId}
      AND m."rawPayload"->>'source'=${source}
      AND m."rawPayload"->>'originalPending'='true'
      AND m."rawPayload"->>'mydataDraftOrderId' IS NULL
      AND m."rawPayload"->>'viewerXmlDraftReview' IS NULL
      AND i."status"='RECEIVED' AND i."attachmentId" IS NULL
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."issueDate">=${fallbackDraftFromDate}::date
      AND (
        m."rawPayload"->>'originalFailureStage'='viewer'
        -- Owner rule 19/12/2026: any document still without an original two
        -- days after issue becomes an XML draft, whatever its provider; a later
        -- original attaches to the same draft.
        OR m."issueDate"<CURRENT_DATE-2
        OR (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)>=3
          AND COALESCE(m."rawPayload"->>'originalFailureStage','')<>'identity'
          AND NOT (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
            AND COALESCE(m."rawPayload"->>'originalFailureStage','') IN ('transport','other')
            AND COALESCE(m."rawPayload"->>'xml','') ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://[a-z0-9-]+[.]epsilonnet[.]gr/fd/')
          AND NOT (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
            AND COALESCE(m."rawPayload"->>'xml','') ~* ${megasoftPattern}))
      )
      AND (SELECT count(*) FROM "Supplier" s WHERE s."companyId"=m."companyId" AND s."active"=true
        AND regexp_replace(COALESCE(s."taxId",''),'[^0-9]','','g')=m."issuerVat")<=1
    ORDER BY m."fetchedAt",m."id" LIMIT ${limit}`;
  let created=0,failed=0;
  for(const {inboxId} of rows){
    let review=null;
    try{
      const result=await create(db,{companyId,storeId,inboxId,actorId,allowMissingSupplier:true,includeCredits:true});
      if(result?.reconciliationRequired){
        review="Υπάρχει πιθανή αντίστοιχη αγορά — απαιτείται έλεγχος";
        await db.$executeRaw`UPDATE "DocumentInbox" SET "note"=split_part("note",' • ',1)||' • '||${review}
          WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='RECEIVED'`;
      }else created++;
    }catch(cause){
      failed++;
      review=String(cause?.message||"Απαιτείται έλεγχος πριν από πρόχειρο myDATA.").slice(0,300);
    }
    if(review)await db.$executeRaw`
      UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('viewerXmlDraftReview',${review}::text)
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${inboxId}
        AND "rawPayload"->>'mydataDraftOrderId' IS NULL`;
  }
  return {created,failed};
}

export async function replayPanormouNovemberXmlDrafts(tx,{companyId,storeId,companyVat,branch,userId}){
  if(storeId!==panormouOriginalStoreId||!/^\d{9}$/.test(companyVat))return 0;
  await lockInvoiceStore(tx,companyId,storeId);
  const rows=await tx.$queryRaw`
    SELECT m.* FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."counterpartVat"=${companyVat}
      AND m."issueDate">=DATE '2026-11-01' AND m."issueDate"<DATE '2026-12-01'
      AND m."rawPayload"->>'source'='AADE_MYDATA_PRODUCTION'
      AND m."rawPayload"->>'mydataDraftOrderId' IS NULL
      AND m."rawPayload"->>'novemberXmlReplayReview' IS NULL
      AND i."status"='RECEIVED' AND i."attachmentId" IS NULL
      AND m."totalGross">0 AND m."documentNumber"<>'' AND COALESCE(m."currency",'EUR')='EUR'
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'xml' ~ 'https://(srv2[.]parochos[.]gr/fd/|invosign[.]gr/viewinvoice[.]php[?])'
    ORDER BY m."fetchedAt",m."id" LIMIT 10 FOR UPDATE OF m,i`;
  let created=0;
  for(const row of rows){
    const xml=row.rawPayload?.xml;
    const provider=myDataXmlDraftProvider(xml,row.issuerVat);
    if(!provider||(branch!==null&&invoiceRecipientBranch(xml)!==branch))continue;
    const result=await prepareMyDataXmlReviewDraft(tx,row,userId,provider);
    if(result.reconciliationRequired){
      await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('novemberXmlReplayReview',true)
        WHERE "id"=${row.id} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
      await tx.$executeRaw`UPDATE "DocumentInbox" SET "note"='Υπάρχει πιθανή αντίστοιχη αγορά — απαιτείται έλεγχος', "updatedAt"=NOW()
        WHERE "id"=${row.inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
    }else if(result.purchaseOrderId)created++;
  }
  return created;
}

// alphapsifiaki.gr/invoices/<40hex> → its printable HTML page /invoices/<40hex>/pdf (fetched without redirects).
// Strict: https, exact host, no port/credentials/query/fragment. Returns null for anything else.
export function alphapsifiakiViewerUrl(xml){
  const raw=String(xml||"").match(/<(?:\w+:)?downloadingInvoiceUrl\b[^>]*>([\s\S]*?)<\/(?:\w+:)?downloadingInvoiceUrl>/i)?.[1];
  if(!raw)return null;
  const decoded=raw.trim().replace(/&amp;/g,"&");
  if(/[\u0000-\u0020\u007f]/.test(decoded))return null;
  let url;try{url=new URL(decoded)}catch{return null}
  if(url.protocol!=="https:"||url.hostname!=="alphapsifiaki.gr"||url.port||url.username||url.password||url.search||url.hash)return null;
  const token=url.pathname.match(/^\/invoices\/([A-Fa-f0-9]{40})(?:\/pdf)?\/?$/)?.[1];
  return token?`https://alphapsifiaki.gr/invoices/${token}/pdf`:null;
}
const aadeQuery=search=>/^\?q=[A-Za-z0-9%+\/=]{20,400}$/.test(search);
export function aadeTimologioViewUrl(url){
  return url.protocol==="https:"&&url.hostname==="mydatapi.aade.gr"&&!url.username&&!url.password&&!url.port&&!url.hash
    &&url.pathname==="/myDATA/TimologioQR/ViewTimologioAade"&&aadeQuery(url.search);
}
// Only the AADE print page on the same host is followed, never another location.
export function aadeTimologioPrintUrl(location){
  let url;try{url=new URL(String(location||""),"https://mydatapi.aade.gr")}catch{return null}
  return url.protocol==="https:"&&url.hostname==="mydatapi.aade.gr"&&!url.username&&!url.password&&!url.port&&!url.hash
    &&url.pathname==="/myDATA/timologioPub/PrintInvoiceByEmail"&&aadeQuery(url.search)?url.href:null;
}
export function originalDownloadUrl(xml,issuerVat,storeId){
  const raw=String(xml||"").match(/<(?:\w+:)?downloadingInvoiceUrl\b[^>]*>([\s\S]*?)<\/(?:\w+:)?downloadingInvoiceUrl>/i)?.[1];
  if(!raw)throw error("Ο πάροχος δεν έχει διαβιβάσει σύνδεσμο πρωτοτύπου.");
  const decoded=raw.trim().replace(/&amp;/g,"&").replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==="x"?parseInt(n.slice(1),16):Number(n)));
  if(/[\u0000-\u0020\u007f]/.test(decoded))throw error("Μη έγκυρος σύνδεσμος πρωτοτύπου.");
  let url;try{url=new URL(decoded)}catch{throw error("Μη έγκυρος σύνδεσμος πρωτοτύπου.")}
  const validIssuer = /^\d{9}$/.test(issuerVat);
  // 30/12/2026: the free AADE «timologio» application. Its link redirects once to the PDF on the
  // same host (see downloadOriginalPdf); the PDF identity (MARK, both VATs, number) is still verified.
  if (validIssuer && aadeTimologioViewUrl(url)) return url.href;
  if (validIssuer && megasoftOriginalUrl.test(decoded)) {
    return decoded.endsWith("/pdf") ? decoded : decoded + "/pdf";
  }
  const impact = validIssuer && ["einvoice.impact.gr","einvoice.s1ecos.gr"].includes(url.hostname)
    && new RegExp("^/p/EL" + issuerVat + "/[A-Fa-f0-9]{40}/[A-Fa-f0-9]{32}/?$").test(url.pathname);
  const epsilonFormat = url.pathname.match(/^\/fd\/[a-f0-9]{32}:(\d{1,3})\/?$/i)?.[1];
  const epsilon = validIssuer && (matchesVerifiedEpsilonOriginal(url,issuerVat)
    || (epsilonFormat !== undefined && epsilonOriginalFormats.get(url.hostname) === epsilonFormat));
  const einvoicing = validIssuer && url.hostname === "e-invoicing.gr"
    && /^\/edocuments\/ViewInvoice\/-1\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}_[A-Za-z0-9]{6,8}\/?$/i.test(url.pathname);
  const vs = validIssuer && url.hostname === "vs.gr"
    && /^\/iv\/invoice\/download\/([A-Za-z0-9]{4}_[0-9])\/\1~k1~[a-f0-9]{40}~[A-Za-z0-9_-]{43}\/?$/.test(url.pathname);
  const onesign = validIssuer && url.hostname === "onesign-api.onesys.gr"
    && /^\/invoice\/public\/download\/[0-9]{1,20}\/?$/.test(url.pathname);
  const primer = validIssuer && url.hostname === "mydata.primer.gr"
    && /^\/[a-f0-9]{40}\/?$/i.test(url.pathname);
  // 22/12/2026: three more provider portals serve the PDF directly. The PDF
  // identity (MARK, both VATs, number) is still verified after download.
  const invoiceportal = validIssuer && url.hostname === "invoiceportal.gr"
    && /^\/invoices\/20[0-9]{2}-[A-F0-9]{40}\/?$/i.test(url.pathname);
  const iview = validIssuer && url.hostname === "www.iview.gr"
    && new RegExp("^/EL" + issuerVat + "-[0-9]{1,6}-[A-F0-9]{40}/?$", "i").test(url.pathname);
  const rapidsign = validIssuer && url.hostname === "invoices.rapidsign.gr"
    && new RegExp("^/INVOICES/PREVIEW/QR/" + issuerVat + "/[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}/?$", "i").test(url.pathname);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || !(impact || epsilon || einvoicing || vs || onesign || primer || invoiceportal || iview || rapidsign)) {
    throw error("Ο σύνδεσμος απαιτεί διαφορετικό υποστηριζόμενο πάροχο ή δεν συμφωνεί με το ΑΦΜ εκδότη.");
  }
  url.pathname=url.pathname.replace(/\/$/,"")+(onesign||rapidsign?"":"/pdf");
  return url.href;
}
export async function readOriginalPdf(bytes){
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:new Uint8Array(bytes),disableFontFace:true,useSystemFonts:true});
  try{
    const doc=await task.promise;
    if(doc.numPages>20)throw error("Το πρωτότυπο υπερβαίνει τις 20 σελίδες.");
    const pages=[];
    for(let n=1;n<=doc.numPages;n++){const page=await doc.getPage(n),content=await page.getTextContent();pages.push(content.items.map(i=>i.str||"").join("\n"))}
    return {text:pages.join("\n\n"),pageCount:doc.numPages};
  }finally{await task.destroy()}
}
// The printed number may be zero-padded, and some providers (impact) print it
// glued to the series' trailing digits: ΤΔΑ1 57387 → 1057387, 410 2777 →
// 4100002777. Only those exact series digits may precede the padded number.
export function printedDocumentNumberMatches(tokens,row){
  const number=String(row.documentNumber??"");
  if(!number)return false;
  const unpad=value=>value.replace(/^0+(?=\d)/,"");
  const numeric=/^[0-9]+$/.test(number);
  const seriesDigits=String(row.series??"").match(/([0-9]+)$/)?.[1]||"";
  return tokens.some(token=>token===number||(numeric&&unpad(token)===unpad(number))
    ||(numeric&&seriesDigits&&token.length>seriesDigits.length&&token.startsWith(seriesDigits)
      &&unpad(token.slice(seriesDigits.length))===unpad(number)));
}
export function verifyOriginalText(text,row){
  const tokens=String(text||"").match(/[0-9]+/g)||[];
  const mismatch=()=>{throw error("Το πρωτότυπο δεν επιβεβαιώνει MARK, ΑΦΜ και αριθμό παραστατικού. Απαιτείται έλεγχος.")};
  // MARK and VAT identifiers remain exact.
  for(const value of [row.mark,row.issuerVat,row.counterpartVat])if(!value||!tokens.includes(String(value)))mismatch();
  if(!printedDocumentNumberMatches(tokens,row))mismatch();
}
// Read the linked original locally. The provider URL and PDF identity must
// independently match the same issuer, recipient, document number and MARK.
// 29/12/2026: impact may send one bare aggregate per unit (ΛΧ 7190: pieces + «Κυτίο»).
// Every aggregate stays bare and numbered 1..n, the sums equal the header, and the
// printed rows use only the aggregate VAT rates (per rate the net must match when several).
export function impactAggregatesMatch(aggregates,row,lines=null){
  const cents=value=>Math.round(Number(value)*100);
  if(!aggregates.length||aggregates.some((line,index)=>line.lineNumber!==index+1||line.description||line.itemCode
    ||line.netValue==null||line.vatAmount==null||!invoiceVatRates.has(line.vatCategory))
    ||cents(aggregates.reduce((sum,line)=>sum+Number(line.netValue),0))!==cents(row.totalNet)
    ||cents(aggregates.reduce((sum,line)=>sum+Number(line.vatAmount),0))!==cents(row.totalVat))return false;
  if(!lines)return true;
  const expected=new Map(),printed=new Map();
  for(const line of aggregates){const rate=invoiceVatRates.get(line.vatCategory);expected.set(rate,(expected.get(rate)||0)+cents(line.netValue))}
  for(const line of lines)printed.set(line.vatRate,(printed.get(line.vatRate)||0)+cents(line.netAmount));
  if(!lines.length||lines.some(line=>!expected.has(line.vatRate)))return false;
  return expected.size===1||[...expected].every(([rate,net])=>printed.get(rate)===net);
}

export async function readImpactCreditOriginal(row,attachment){
  // 27/12/2026: also Impact 1.1 invoices with one bare aggregate (same printed layout).
  const invoice=String(row.invoiceType)==='1.1';
  if(!(invoice||/^5\.[12]$/.test(String(row.invoiceType)))||(row.currency&&row.currency!=='EUR'))return null;
  try{
    const xml=row.rawPayload?.xml??row.xml;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    if(!['einvoice.impact.gr','einvoice.s1ecos.gr'].includes(provider.hostname)||(invoice&&provider.hostname!=='einvoice.impact.gr'))return null;
    const aggregates=invoiceDetailLines(xml);
    if(!impactAggregatesMatch(aggregates,row))return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    verifyOriginalText(text,row);
    const preview=parseImpactCreditLines(text,pageCount,{netAmount:row.totalNet,vatAmount:row.totalVat,grossAmount:row.totalGross});
    if(!preview||!impactAggregatesMatch(aggregates,row,preview.lines))return null;
    return {...preview,canPrefill:true};
  }catch{return null}
}

// Entersoft originals through e-invoicing.gr (e.g. ΚΑΠΝΟΠΟΛΙΣ): myDATA has one bare
// aggregate per VAT category. Returns the groups {rate,net,vat,category} only when
// they are numbered 1..n, distinct, and add up to the document totals.
// 28/12/2026: Entersoft retail originals (JUMBO) print the environmental fee (myDATA recType 2, e.g.
// «ΠΕΡΙΒΑΛΛΟΝΤΙΚΟ ΤΕΛΟΣ» 0,15 €) as an ordinary row of its VAT group. Fold each such fee line into the
// one item aggregate of the same VAT category; any other shape leaves the XML lines unchanged.
export function entersoftLinesWithFees(xml){
  const lines=invoiceDetailLines(xml);
  const recTypes=[...String(xml||"").matchAll(/<(?:[A-Za-z0-9_-]+:)?invoiceDetails(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?invoiceDetails>/gi)]
    .map(([,detail])=>/<(?:[A-Za-z0-9_-]+:)?recType>\s*([0-9]+)\s*</i.exec(detail)?.[1]||null);
  if(recTypes.length!==lines.length||!recTypes.includes('2'))return lines;
  const items=lines.filter((_,index)=>recTypes[index]===null);
  if(recTypes.some(type=>type!==null&&type!=='2'))return lines;
  const cents=value=>Math.round(Number(value)*100);
  const merged=items.map(line=>({...line}));
  for(const [index,fee] of lines.entries()){
    if(recTypes[index]!=='2')continue;
    const owners=merged.filter(line=>line.vatCategory===fee.vatCategory);
    if(owners.length!==1||fee.description||fee.itemCode||fee.netValue==null||fee.vatAmount==null||cents(fee.netValue)<=0||cents(fee.vatAmount)<0)return lines;
    owners[0].netValue=(cents(owners[0].netValue)+cents(fee.netValue))/100;
    owners[0].vatAmount=(cents(owners[0].vatAmount)+cents(fee.vatAmount))/100;
  }
  return merged.map((line,index)=>({...line,lineNumber:index+1}));
}
// 30/12/2026: the AADE «timologio» XML has one line per printed row (quantity, net, VAT, no
// description/code), so several lines share a VAT rate. Groups are their sums per rate; the printed
// rows must then equal these lines one by one (see aadeRowsMatch).
export function aadeTimologioGroups(lines,row){
  const cents=value=>Math.round(Number(value)*100);
  if(!Array.isArray(lines)||!lines.length||lines.length>250)return null;
  const groups=[];
  for(const [index,line] of lines.entries()){
    const rate=invoiceVatRates.get(line.vatCategory);
    if(line.lineNumber!==index+1||line.description||line.itemCode||rate===undefined
      ||line.netValue==null||line.vatAmount==null||cents(line.netValue)<=0||cents(line.vatAmount)<0)return null;
    const group=groups.find(item=>item.rate===rate);
    if(group){group.net=(cents(group.net)+cents(line.netValue))/100;group.vat=(cents(group.vat)+cents(line.vatAmount))/100}
    else groups.push({rate,net:Number(line.netValue),vat:Number(line.vatAmount),category:line.vatCategory});
  }
  const sum=key=>groups.reduce((total,group)=>total+cents(group[key]),0);
  return sum('net')===cents(row.totalNet)&&sum('vat')===cents(row.totalVat)?groups:null;
}
export function aadeRowsMatch(printed,lines){
  const cents=value=>Math.round(Number(value)*100);
  return Array.isArray(printed)&&printed.length===lines.length&&printed.every((line,index)=>{
    const xml=lines[index];
    return cents(line.netAmount)===cents(xml.netValue)&&cents(line.vatAmount)===cents(xml.vatAmount)
      &&line.vatRate===invoiceVatRates.get(xml.vatCategory)
      &&(xml.quantity==null||Math.round(Number(xml.quantity)*1000)===Math.round(Number(line.quantity)*1000));
  });
}
export function entersoftAggregateGroups(lines,row){
  const cents=value=>Math.round(Number(value)*100);
  if(!Array.isArray(lines)||!lines.length||lines.length>4)return null;
  const groups=[];
  for(const [index,line] of lines.entries()){
    const rate=invoiceVatRates.get(line.vatCategory);
    if(line.lineNumber!==index+1||line.description||line.itemCode||rate===undefined||groups.some(group=>group.rate===rate)
      ||line.netValue==null||line.vatAmount==null||cents(line.netValue)<=0||cents(line.vatAmount)<0)return null;
    groups.push({rate,net:Number(line.netValue),vat:Number(line.vatAmount),category:line.vatCategory});
  }
  const sum=key=>groups.reduce((total,group)=>total+cents(group[key]),0);
  return sum('net')===cents(row.totalNet)&&sum('vat')===cents(row.totalVat)?groups:null;
}

// Every printed VAT group of the simple layout must equal its myDATA aggregate.
function simpleLinesMatchingGroups(preview,groups){
  if(!preview)return null;
  const cents=value=>Math.round(Number(value)*100);
  for(const group of groups){
    const lines=preview.lines.filter(line=>line.vatRate===group.rate);
    if(!lines.length||lines.reduce((t,l)=>t+cents(l.netAmount),0)!==cents(group.net)||lines.reduce((t,l)=>t+cents(l.vatAmount),0)!==cents(group.vat))return null;
  }
  return preview.lines.every(line=>groups.some(group=>group.rate===line.vatRate))?preview:null;
}
export async function readEntersoftOriginal(row,attachment){
  try{
    // 28/12/2026: also 1.4 (sale on behalf of third parties, e.g. ΚΑΡΑΔΗΜΑΣ for Froneri).
    if(!['1.1','1.4'].includes(String(row.invoiceType))||(row.currency&&row.currency!=='EUR'))return null;
    const xml=row.rawPayload?.xml??row.xml;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    if(provider.hostname!=='e-invoicing.gr')return null;
    const groups=entersoftAggregateGroups(entersoftLinesWithFees(xml),row);
    if(!groups)return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    verifyAirtimeOriginalIdentity(text,row);
    const totals={netAmount:row.totalNet,vatAmount:row.totalVat,grossAmount:row.totalGross};
    // 22/12/2026: the Entersoft ONE simple layout (e.g. ΜΑΝΕΤΑΣ) is read when the returns layout does not match.
    const preview=parseEntersoftLines(text,pageCount,totals,groups)||simpleLinesMatchingGroups(parseEntersoftSimpleLines(text,pageCount,totals),groups)
      // 28/12/2026: Entersoft «Paperless» layout (4-decimal quantity and price).
      ||simpleLinesMatchingGroups(parseEntersoftPaperlessLines(text,pageCount,totals),groups);
    return preview?{...preview,groups,canPrefill:true}:null;
  }catch{return null}
}

// Stored originals of aggregate-only XML (1.1 invoices, 5.1/5.2 credits) from
// providers whose printed rows are read locally, without the AI assistant:
// Entersoft returns layout (e-invoicing.gr), ILYDA (vs.gr) and Epsilon Digital
// format 8 single-row credits. Same identity, checksum and totals guards as the
// other provider readers; any doubt returns null and the draft stays manual.
export async function readAggregateOriginal(row,attachment){
  try{
    const type=String(row.invoiceType);
    if(!['1.1','5.1','5.2'].includes(type)||(row.currency&&row.currency!=='EUR'))return null;
    const xml=row.rawPayload?.xml??row.xml;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    // 29/12/2026: e-invoicing originals may also carry a recType 2 fee row (e.g. 094173365 ΤΙΜ 20254).
    const aade=provider.hostname==='mydatapi.aade.gr';
    const groups=aade?aadeTimologioGroups(invoiceDetailLines(xml),row)
      :entersoftAggregateGroups(provider.hostname==='e-invoicing.gr'?entersoftLinesWithFees(xml):invoiceDetailLines(xml),row);
    if(!groups)return null;
    const epsilon8=provider.hostname==='epsilondigital.epsilonnet.gr'&&/:8\/pdf$/.test(provider.pathname);
    const parser=provider.hostname==='e-invoicing.gr'?parseEntersoftReturnLines
      :provider.hostname==='vs.gr'?parseIlydaLines
      :epsilon8&&type!=='1.1'?parseEpsilonCreditLines
      // 27/12/2026: Softone through s1ecos with sales unit + pieces per row (e.g. PREMIUM BRANDS).
      :provider.hostname==='einvoice.s1ecos.gr'&&type==='1.1'?parseSoftoneCartonLines
      // 28/12/2026: Epsilon format 159 rows «ΤΜ qty pieces price value disc% net VAT%» (e.g. Ε.Ι. ΠΑΠΑΔΟΠΟΥΛΟΣ).
      :provider.hostname==='epsilondigital-3rdpartd.epsilonnet.gr'&&/:159\/pdf$/.test(provider.pathname)?parseEpsilonTmLines
      // 30/12/2026: AADE «timologio» application PDF (e.g. ΚΟΣΣΙΕΡΗ 0 3601).
      :provider.hostname==='mydatapi.aade.gr'?parseAadeTimologioLines
      // 30/12/2026: Epsilon format 232 «VAT% price net code … unit qty disc%» (e.g. ATHENS PRINTPACK).
      :provider.hostname==='epsilondigital29.epsilonnet.gr'&&/:232\/pdf$/.test(provider.pathname)?parseEpsilon232Lines:null;
    if(!parser)return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    if(epsilon8)verifyAirtimeOriginalIdentity(text,row);else verifyOriginalText(text,row);
    const totals={netAmount:row.totalNet,vatAmount:row.totalVat,grossAmount:row.totalGross};
    const preview=parser(text,pageCount,totals,groups)||(parser===parseEntersoftReturnLines?parseEntersoftSimpleLines(text,pageCount,totals)
      // 28/12/2026: Softone simple rows through s1ecos (e.g. ΚΩΣΤΑΡΟΓΛΟΥ).
      :parser===parseSoftoneCartonLines?parseSoftoneSimpleLines(text,pageCount,totals)
        // 29/12/2026: s1ecos 1.1 in the impact/Softone table (e.g. 801910289 ΤΔΑ 129).
        ??parseImpactCreditLines(text,pageCount,totals):null);
    if(!preview)return null;
    // Every printed VAT group must equal its myDATA aggregate.
    const cents=value=>Math.round(Number(value)*100);
    for(const group of groups){
      const lines=preview.lines.filter(line=>line.vatRate===group.rate);
      if(lines.reduce((t,l)=>t+cents(l.netAmount),0)!==cents(group.net)||lines.reduce((t,l)=>t+cents(l.vatAmount),0)!==cents(group.vat))return null;
    }
    if(preview.lines.some(line=>!groups.some(group=>group.rate===line.vatRate)))return null;
    if(aade&&!aadeRowsMatch(preview.lines,invoiceDetailLines(xml)))return null;
    return {...preview,groups,canPrefill:true};
  }catch{return null}
}

// Epsilon format 8 prints the issuer VAT only inside the logo image. The
// download already proved it by header OCR of the same checksummed bytes; MARK,
// recipient VAT and document number must still be in the PDF text layer.
export function verifyAirtimeOriginalIdentity(text,row){
  try{verifyOriginalText(text,row)}catch(cause){
    const proven=row.identityVerified===true||(row.rawPayload?.originalIdentityVerified===true&&!row.rawPayload?.originalIdentityWarning);
    if(!proven)throw cause;
    verifyOriginalText(text,{...row,issuerVat:row.counterpartVat});
  }
}
// Epsilon Digital airtime-card delivery notes (2.1, VAT exempt) carry one
// aggregate XML line. Rows come only from the stored, checksummed original.
// Epsilon airtime ΤΠΥ report only VAT-exempt aggregates to myDATA: one line, or one
// per exemption category (e.g. 6 and 21). Every line must be a bare category-7
// aggregate, numbered 1..n, with zero VAT, and together equal the myDATA net.
export function isAirtimeAggregateXml(lines,totalNet){
  const cents=value=>Math.round(Number(value)*100);
  if(!Array.isArray(lines)||!lines.length||lines.length>10)return false;
  let sum=0;
  for(const [index,line] of lines.entries()){
    if(line.lineNumber!==index+1||line.description||line.itemCode||line.vatCategory!==7
      ||line.netValue==null||!Number.isFinite(Number(line.netValue))||cents(line.netValue)<=0||cents(line.vatAmount)!==0)return false;
    sum+=cents(line.netValue);
  }
  return sum===cents(totalNet);
}

export async function readEpsilonAirtimeOriginal(row,attachment){
  try{
    const xml=row.rawPayload?.xml??row.xml;
    if(String(row.invoiceType)!=='2.1'||Math.round(Number(row.totalVat)*100)!==0)return null;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    if(provider.hostname!=='epsilondigital.epsilonnet.gr')return null;
    if(!isAirtimeAggregateXml(invoiceDetailLines(xml),row.totalNet))return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    verifyAirtimeOriginalIdentity(text,row);
    const preview=parseEpsilonAirtimeLines(text,pageCount,{netAmount:row.totalNet,vatAmount:row.totalVat,grossAmount:row.totalGross});
    return preview?{...preview,canPrefill:true}:null;
  }catch{return null}
}

// 25/12/2026: rapidsign.gr (MAT A.E.) 1.1 invoices whose XML lines carry only amounts
// (e.g. airtime/prepaid codes). Code, description and quantity come from the stored,
// checksummed original; net and VAT stay those of the XML line at the same position.
export function isBareAmountXml(lines,totalNet,totalVat){
  const cents=value=>Math.round(Number(value)*100);
  if(!Array.isArray(lines)||!lines.length||lines.length>200)return false;
  let net=0,vat=0;
  for(const [index,line] of lines.entries()){
    if(line.lineNumber!==index+1||line.description||line.itemCode||!Number.isFinite(Number(line.netValue))||cents(line.netValue)<=0
      ||!Number.isFinite(Number(line.vatAmount)))return false;
    net+=cents(line.netValue);vat+=cents(line.vatAmount);
  }
  return net===cents(totalNet)&&vat===cents(totalVat);
}
export async function readRapidsignOriginal(row,attachment){
  try{
    const xml=row.rawPayload?.xml??row.xml;
    if(String(row.invoiceType)!=='1.1')return null;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    if(provider.hostname!=='invoices.rapidsign.gr')return null;
    const xmlLines=invoiceDetailLines(xml);
    if(!isBareAmountXml(xmlLines,row.totalNet,row.totalVat))return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    verifyOriginalText(text,row);
    const preview=parseRapidsignLines(text,pageCount,{xmlLines,totalNet:row.totalNet,totalVat:row.totalVat,totalGross:row.totalGross});
    return preview?{...preview,canPrefill:true}:null;
  }catch{return null}
}

// 27/12/2026: invoiceportal.gr 1.1 invoices whose XML lines carry quantity/unit/amounts but no
// description (e.g. DELI TERRA). Only the description comes from the stored, checksummed original.
export async function readInvoiceportalOriginal(row,attachment){
  try{
    const xml=row.rawPayload?.xml??row.xml;
    if(String(row.invoiceType)!=='1.1')return null;
    const provider=new URL(originalDownloadUrl(xml,row.issuerVat));
    if(provider.hostname!=='invoiceportal.gr')return null;
    const xmlLines=invoiceDetailLines(xml);
    if(!isBareAmountXml(xmlLines,row.totalNet,row.totalVat)||!xmlLines.every(line=>[1,2,3].includes(Number(line.measurementUnit))&&Number(line.quantity)>0))return null;
    const prefix='data:application/pdf;base64,';
    const data=attachment?.contentData;
    if(typeof data!=='string'||data.length>4533400||!data.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(attachment.checksum))return null;
    const bytes=Buffer.from(data.slice(prefix.length),'base64');
    if(bytes.length<100||bytes.length>3400000||bytes.subarray(0,5).toString()!=='%PDF-'||textHash(bytes)!==attachment.checksum)return null;
    const {text,pageCount}=await readOriginalPdf(bytes);
    verifyOriginalText(text,row);
    const preview=parseInvoiceportalLines(text,pageCount,{xmlLines,totalNet:row.totalNet,totalVat:row.totalVat,totalGross:row.totalGross});
    return preview?{...preview,canPrefill:true}:null;
  }catch{return null}
}

export async function fetchOriginalPdf(row,fetcher=fetch,reader=readOriginalPdf,identityReader=readOriginalIdentityHeader,allowIdentityMismatch=false){
  assertCustomerDemoOutboundAllowed(row);
  const signal=AbortSignal.timeout(45000);
  try{return await downloadOriginalPdf(row,fetcher,reader,signal,identityReader,allowIdentityMismatch)}catch(cause){
    if(cause?.name==="TimeoutError"||(signal.aborted&&signal.reason?.name==="TimeoutError"))throw error("Η λήψη του πρωτοτύπου δεν ολοκληρώθηκε εντός 45 δευτερολέπτων. Ο πάροχος δεν απάντησε εγκαίρως. Το παραστατικό παραμένει σε αναμονή· δοκιμάστε αργότερα.",504);
    throw cause;
  }
}
export const myDataViewerOnlyMessage = "Ο πάροχος δείχνει το παραστατικό μόνο σε σελίδα προβολής, χωρίς αρχείο PDF. Το πρόχειρο δημιουργείται από τα στοιχεία myDATA· για τα είδη ανεβάστε φωτογραφία ή PDF.";
// Epsilon now answers some /fd/ links with a same-host redirect to its
// interactive DocViewer. Only that exact shape is classified as viewer-only.
export function isEpsilonViewerRedirect(sourceUrl, location) {
  if (!(sourceUrl instanceof URL) || typeof location !== "string" || !location || location.length > 300) return false;
  let target;
  try { target = new URL(location, sourceUrl); } catch { return false; }
  return target.protocol === "https:" && target.hostname === sourceUrl.hostname && !target.port
    && !target.username && !target.password && !target.search && !target.hash
    && /^\/DocViewer\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i.test(target.pathname);
}
// The Impact viewer page of SoftOne issuers links exactly one TradeDoc.pdf on
// the issuer's SoftOne cloud host. Only that exact link shape is accepted; the
// downloaded bytes still pass the same MARK/ΑΦΜ/number identity check.
const impactSoftOneLink=/https:\/\/[0-9]{6,15}\.oncloud\.gr\/s1services\/ecos\?cid=[a-f0-9]{32}(?:&amp;|&)sales=1(?:&amp;|&)tradeid=[A-Za-z0-9%=+\/_-]{4,200}(?:&amp;|&)filename=TradeDoc\.pdf/g;
export function impactViewerOriginalUrl(html){
  if(typeof html!=="string"||html.length>1500000)return null;
  const links=[...new Set((html.match(impactSoftOneLink)||[]).map(link=>link.replace(/&amp;/g,"&")))];
  if(links.length!==1)return null;
  const url=new URL(links[0]);
  return url.protocol==="https:"&&!url.port&&!url.username&&!url.password&&!url.hash?url.href:null;
}
async function impactViewerOriginalResponse(sourceUrl,fetcher,options){
  const viewer=new URL(sourceUrl.href);
  viewer.pathname=viewer.pathname.replace(/\/pdf$/,"");
  const page=await fetcher(viewer.href,{...options,headers:{Accept:"text/html"}});
  if(!page.ok||!/^text\/html\b/i.test(page.headers.get("content-type")||"")){await page.body?.cancel?.().catch(()=>{});return null}
  const chunks=[];let size=0;
  for await(const chunk of page.body){size+=chunk.length;if(size>1500000){await page.body.cancel?.().catch(()=>{});return null}chunks.push(Buffer.from(chunk))}
  const link=impactViewerOriginalUrl(Buffer.concat(chunks).toString("utf8"));
  if(!link)return null;
  const response=await fetcher(link,options);
  if(response.ok&&/^application\/octet-stream\b/i.test(response.headers.get("content-type")||"")){
    // SoftOne may label the PDF generically; the %PDF- magic is checked below.
    return {ok:true,status:response.status,body:response.body,headers:{get:name=>name.toLowerCase()==="content-type"?"application/pdf":response.headers.get(name)}};
  }
  return response;
}
async function downloadOriginalPdf(row,fetcher,reader,signal,identityReader,allowIdentityMismatch=false){
  const url=originalDownloadUrl(row.rawPayload?.xml,row.issuerVat,row.storeId);
  const sourceUrl = new URL(url);
  const primer = sourceUrl.hostname === "mydata.primer.gr";
  const megasoft = sourceUrl.hostname === "invoicelink.megasoft.gr";
  const epsilon = sourceUrl.hostname.endsWith(".epsilonnet.gr");
  const aade = sourceUrl.hostname === "mydatapi.aade.gr";
  const options = {redirect:"error",signal,headers:{Accept:"application/pdf"}};
  const impactViewer = ["einvoice.impact.gr","einvoice.s1ecos.gr"].includes(sourceUrl.hostname);
  let response;
  try {
    response = await fetcher(url, (primer || megasoft || epsilon || aade) ? {...options,redirect:"manual"} : options);
  } catch (cause) {
    if (signal.aborted || cause?.name === "TimeoutError" || Number.isInteger(cause?.status)) throw cause;
    const alternate = impactViewer ? await impactViewerOriginalResponse(sourceUrl,fetcher,options).catch(()=>null) : null;
    if (!alternate) throw Object.assign(error("Απέτυχε η επικοινωνία με τον πάροχο."), {originalStage:"transport"});
    response = alternate;
  }
  if (megasoft && [301,302,303,307,308].includes(response.status)) {
    await response.body?.cancel().catch(()=>{});
    throw Object.assign(error("Η Megasoft επέστρεψε ανακατεύθυνση."), {
      originalStage:"redirect", originalHttpStatus:response.status,
    });
  }
  if (epsilon && [301,302,303,307,308].includes(response.status)) {
    await response.body?.cancel().catch(()=>{});
    // The redirect is never followed: a same-host DocViewer page is an
    // interactive viewer without a downloadable PDF, not an original.
    const viewer = isEpsilonViewerRedirect(sourceUrl, response.headers.get("location"));
    throw Object.assign(error(viewer ? myDataViewerOnlyMessage : "Ο πάροχος επέστρεψε μη αναμενόμενη ανακατεύθυνση για το PDF."), {
      originalStage:viewer ? "viewer" : "redirect",
      originalHttpStatus:response.status,
    });
  }
  if (aade && [301,302,303,307,308].includes(response.status)) {
    const print = aadeTimologioPrintUrl(response.headers.get("location"));
    await response.body?.cancel?.().catch(()=>{});
    if (!print) throw Object.assign(error("Η ΑΑΔΕ επέστρεψε μη αναμενόμενη ανακατεύθυνση για το PDF."), {originalStage:"redirect",originalHttpStatus:response.status});
    response = await fetcher(print, options);
  }
  if (primer && response.status === 301) {
    const expected = `https://mydata-backend.primer.gr/invoice${sourceUrl.pathname}`;
    await response.body?.cancel();
    if (response.headers.get("location") !== expected) {
      throw error("Η Primer επέστρεψε μη αναμενόμενη ανακατεύθυνση για το PDF.");
    }
    response = await fetcher(expected, options);
  }
  if(impactViewer&&(!response.ok||!/^application\/pdf\b/i.test(response.headers.get("content-type")||""))){
    // Some Impact issuers (SoftOne ERP, e.g. ΜΑΝΤΖΙΛΑΣ) keep the PDF on their
    // own SoftOne cloud: the viewer page links one TradeDoc.pdf on *.oncloud.gr.
    await response.body?.cancel?.().catch(()=>{});
    const alternate=await impactViewerOriginalResponse(sourceUrl,fetcher,options);
    if(alternate)response=alternate;
  }
  if(!response.ok||!/^application\/pdf\b/i.test(response.headers.get("content-type")||"")){
    throw Object.assign(error("Ο πάροχος δεν επέστρεψε πρωτότυπο PDF."), {
      originalStage:response.ok?"content_type":"http", originalHttpStatus:response.status,
    });
  }
  const max=3400000;
  if(Number(response.headers.get("content-length"))>max)throw error("Το PDF υπερβαίνει τα 3,4 MB.");
  const chunks=[];let size=0;
  for await(const chunk of response.body){size+=chunk.length;if(size>max){await response.body.cancel?.().catch(()=>{});throw error("Το PDF υπερβαίνει τα 3,4 MB.")}chunks.push(Buffer.from(chunk))}
  const bytes=Buffer.concat(chunks);
  if(bytes.length<100||bytes.subarray(0,5).toString()!=="%PDF-")throw error("Το αρχείο δεν είναι PDF.");
  let {text,pageCount}=await reader(bytes);
  signal.throwIfAborted();
  const checksum=crypto.createHash("sha256").update(bytes).digest("hex");
  try{verifyOriginalText(text,row)}catch(cause){
    if(allowIdentityMismatch)return {bytes,text,pageCount,checksum,filename:`mydata-${row.documentNumber}-${row.mark}.pdf`,identityVerified:false,identityWarning:cause.message};
    if(!canReadIdentityHeader(url,text,pageCount,row))throw Object.assign(cause,{originalStage:"identity"});
    // Expected identity fields never enter OCR generation. Only the same PDF
    // bytes and cancellation signal cross the isolated local reader boundary.
    const header=await identityReader(bytes,pageCount===1?{signal}:{signal,expectedPageCount:pageCount});
    signal.throwIfAborted();
    if(header?.checksum!==checksum||header?.pageCount!==pageCount||header?.region!=="FIRST_PAGE_TOP_45_PERCENT"
      ||!Number.isFinite(header?.confidence)||(header.confidence<50||header.confidence>100)
      ||typeof header.text!=="string"||!header.text.trim()||header.text.length>20000)throw cause;
    text=String(text)+"\n"+header.text;
    verifyOriginalText(text,row);
  }
  return {bytes,text,pageCount,checksum,filename:`mydata-${row.documentNumber}-${row.mark}.pdf`,identityVerified:true};
}

function canReadIdentityHeader(downloadUrl,text,pageCount,row){
  if(!Number.isInteger(pageCount)||pageCount<1||pageCount>20||!/^\d{9}$/.test(String(row.issuerVat??"")))return false;
  const url=new URL(downloadUrl);
  const profiles=new Map([
    ["epsilondigital-3rdparte.epsilonnet.gr","169"],
    ["epsilondigital-cosmote.epsilonnet.gr","22"],
    ["epsilondigital-telekom.epsilonnet.gr","22"],
  ]);
  const format=url.pathname.match(/^\/fd\/[a-f0-9]{32}:(\d{1,3})\/pdf$/i)?.[1];
  // Epsilon Digital format 8 prints the issuer VAT only as an image. The
  // first-page header read, proven on 31 Panormou November originals, now
  // applies to every store and date (owner request 19/12/2026, central).
  const epsilonDigital8=url.hostname==="epsilondigital.epsilonnet.gr" && format==="8";
  // e-invoicing.gr also prints the issuer VAT only as an image (observed
  // 19/12/2026, issuer 094340713; first-page header read confidence 65).
  const einvoicing=url.hostname==="e-invoicing.gr"
    && /^\/edocuments\/ViewInvoice\/-1\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}_[A-Za-z0-9]{6,8}\/pdf$/i.test(url.pathname);
  if(!epsilonDigital8&&!einvoicing&&(pageCount!==1||!format||profiles.get(url.hostname)!==format))return false;
  const tokens=String(text||"").match(/[0-9]+/g)||[];
  if(tokens.includes(String(row.issuerVat)))return false;
  for(const value of [row.mark,row.counterpartVat])if(!value||!tokens.includes(String(value)))return false;
  return printedDocumentNumberMatches(tokens,row);
}

// Network work precedes the row lock; competing downloads can only attach once.
export async function acquireOriginal(prisma,companyId,storeId,inboxId,userId,createAiJob,download=fetchOriginalPdf,{reconcileExisting=false}={}){
  assertCustomerDemoOutboundAllowed({companyId,storeId});
  await ensureInvoiceCommonDraftSchema(prisma);
  const rows=await prisma.$queryRaw`SELECT m.*,i."attachmentId",i."status" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId" WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."inboxId"=${inboxId} LIMIT 1`;
  const row=rows[0];if(!row)throw error("Δεν βρέθηκε το παραστατικό.",404);
  if(createAiJob===true&&row.invoiceType==='9.3')return acquireStandaloneOriginal(prisma,row,{companyId,storeId,inboxId},download);
  if(row.attachmentId)return prisma.$transaction(tx=>attachReviewDraft(tx,row,companyId,storeId,inboxId,userId,createAiJob));
  if(row.status!=="RECEIVED"&&!isStoredXmlDraft(row))throw error("Το παραστατικό έχει ήδη μεταφερθεί για έλεγχο.");
  let pdf;
  try{
    pdf=await download(row);
  }catch(cause){
    if(download===fetchOriginalPdf&&cause?.originalStage==="identity"){
      pdf=await fetchOriginalPdf(row,fetch,undefined,undefined,true);
    }else throw cause;
  }
  return prisma.$transaction(async tx=>{
    await lockInvoiceStore(tx,companyId,storeId);
    const current=await tx.$queryRaw`SELECT "id","attachmentId","status" FROM "DocumentInbox" WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1 FOR UPDATE`;
    if(!current[0])throw error("Δεν βρέθηκε το παραστατικό.",404);
    if(current[0].attachmentId)return attachReviewDraft(tx,{...row,attachmentId:current[0].attachmentId},companyId,storeId,inboxId,userId,createAiJob);
    if(current[0].status!=="RECEIVED"){
      const [fresh]=await lookupProviderInbox(tx,{companyId,storeId,inboxId},{lock:true});
      if(!isStoredXmlDraft(fresh)||providerOriginalIdentity(fresh)!==providerOriginalIdentity(row))throw error("Το παραστατικό έχει ήδη μεταφερθεί για έλεγχο.");
    }
    const attachmentId=crypto.randomUUID(),jobId=createAiJob?crypto.randomUUID():null;
    await tx.$executeRaw`INSERT INTO "DocumentAttachment" ("id","companyId","storeId","documentType","filename","mimeType","storageKey","checksum","contentData") VALUES (${attachmentId},${companyId},${storeId},'AI_READER_SOURCE',${pdf.filename},'application/pdf',${"DATABASE:"+pdf.checksum},${pdf.checksum},${"data:application/pdf;base64,"+pdf.bytes.toString("base64")})`;
    if(jobId)await tx.$executeRaw`INSERT INTO "AiReaderJob" ("id","companyId","storeId","attachmentId","stage","status","localConfidence","resultJson","requestedByUserId") VALUES (${jobId},${companyId},${storeId},${attachmentId},'LOCAL','LOCAL_COMPLETE',0,${JSON.stringify({rawText:pdf.text,lines:[],pageCount:pdf.pageCount,source:"MYDATA_PROVIDER_ORIGINAL",myDataMark:row.mark,requiresHumanReview:true,providerOriginalTextProof:providerOriginalTextProof(row,pdf)})}::jsonb,${userId})`;
    await tx.$executeRaw`UPDATE "DocumentInbox" SET "attachmentId"=${attachmentId},"note"=${"Πρωτότυπο παρόχου • MARK "+row.mark+" • "+Number(row.totalGross).toFixed(2)+" € • Έλεγχος από βοηθό πριν από την καταχώρηση"},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
    await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"=("rawPayload"-'originalPending'-'originalError')||${JSON.stringify({originalDownloaded:true,originalJobId:jobId,originalIdentityVerified:pdf.identityVerified!==false,originalIdentityWarning:pdf.identityWarning||null})}::jsonb WHERE "inboxId"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
    const draft=reconcileExisting && !createAiJob
      ? await attachInboundToExistingDraft(tx,{companyId,storeId,inboxId},userId)
      : await attachReviewDraft(tx,{...row,attachmentId},companyId,storeId,inboxId,userId,createAiJob);
    return {...draft,downloaded:true,reused:false,jobId};
  });
}

const providerOriginalIdentity=row=>JSON.stringify([
  ['id','companyId','storeId','inboxId','mark','issuerVat','counterpartVat','series','documentNumber','invoiceType','currency','totalNet','totalVat','totalGross']
    .map(key=>row[key]==null?null:String(row[key])),
  row.issueDate?new Date(row.issueDate).toISOString():null,row.rawPayload?.xml??null
]);

function lookupProviderInbox(db,{companyId,storeId,inboxId},{lock=false}={}){
  return lock?db.$queryRaw`
    SELECT m.*,i."attachmentId",i."status" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i
      ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."inboxId"=${inboxId}
    LIMIT 2 FOR UPDATE OF m,i`
  :db.$queryRaw`
    SELECT m.*,i."attachmentId",i."status" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i
      ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."inboxId"=${inboxId}
    LIMIT 2`;
}

async function storeProviderInboxAttachment(tx,scope,row,pdf){
  const {companyId,storeId,inboxId}=scope,attachmentId=crypto.randomUUID();
  await tx.$executeRaw`INSERT INTO "DocumentAttachment" ("id","companyId","storeId","documentType","filename","mimeType","storageKey","checksum","contentData") VALUES (${attachmentId},${companyId},${storeId},'AI_READER_SOURCE',${pdf.filename},'application/pdf',${'DATABASE:'+pdf.checksum},${pdf.checksum},${'data:application/pdf;base64,'+pdf.bytes.toString('base64')})`;
  await tx.$executeRaw`UPDATE "DocumentInbox" SET "attachmentId"=${attachmentId},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
  await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"=("rawPayload"-'originalPending'-'originalError')||jsonb_build_object('originalDownloaded',true) WHERE "id"=${row.id} AND "inboxId"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
  return attachmentId;
}

export async function fetchStaffMyDataInboxOriginal(db,scope,verify,download=fetchOriginalPdf){
  assertCustomerDemoOutboundAllowed(scope);
  const {companyId,storeId,inboxId,actorId}=scope;
  await verify(db);
  const sources=await lookupProviderInbox(db,scope);
  if(sources.length!==1)throw error("Δεν βρέθηκε το παραστατικό στο επιλεγμένο κατάστημα.",404);
  const source=sources[0];
  if(typeof source.rawPayload?.xml!=="string"||(!source.attachmentId&&source.status!=="RECEIVED"))
    throw error("Το παραστατικό χρειάζεται έλεγχο πριν από τη λήψη πρωτοτύπου.");
  const pdf=source.attachmentId?null:await download(source);
  return db.$transaction(async tx=>{
    await verify(tx);
    await lockInvoiceStore(tx,companyId,storeId);
    const current=await lookupProviderInbox(tx,scope,{lock:true}),row=current[0];
    if(current.length!==1||providerOriginalIdentity(row)!==providerOriginalIdentity(source))
      throw error("Τα στοιχεία του παραστατικού άλλαξαν. Ανανεώστε τη θυρίδα πριν από νέα λήψη.");
    if(row.invoiceType==="9.3"){
      const snapshot=await readStandaloneOriginalSnapshot(tx,scope,row);
      if(!evaluateStandaloneDeliveryAttachment(snapshot,scope).eligible)
        throw error("Το δελτίο αποστολής χρειάζεται έλεγχο ταυτότητας ή συνδέσεων.");
    }
    if(row.attachmentId){
      const [stored]=await tx.$queryRaw`
        SELECT "id" FROM "DocumentAttachment" WHERE "id"=${row.attachmentId} AND "companyId"=${companyId}
          AND "storeId"=${storeId} AND "contentData" IS NOT NULL LIMIT 1`;
      if(!stored)throw error("Το συνημμένο πρωτότυπο δεν είναι πλέον διαθέσιμο.");
      return {id:inboxId,downloaded:false,reused:true,attachmentOnly:true};
    }
    if(row.status!=="RECEIVED"||!pdf)throw error("Η θυρίδα άλλαξε. Ανανέωσε πριν από νέα λήψη.");
    const attachmentId=await storeProviderInboxAttachment(tx,scope,row,pdf);
    await tx.$executeRaw`
      INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${actorId},'MYDATA_PROVIDER_ORIGINAL_ATTACHED',
        ${JSON.stringify({inboxId,attachmentId,mark:row.mark})}::jsonb)`;
    return {id:inboxId,downloaded:true,reused:false,attachmentOnly:true};
  },{timeout:30000});
}

// Ordinary UI only. The existing false/bulk and invoice paths above retain
// their draft/worker contract. No job, purchase or financial writer is called.
async function acquireStandaloneOriginal(prisma,source,scope,download){
  if(typeof source.rawPayload?.xml!=='string')throw error('Τα στοιχεία ταυτότητας του πρωτοτύπου χρειάζονται χειροκίνητο έλεγχο.');
  const pdf=source.attachmentId?null:await download(source);
  return prisma.$transaction(async tx=>{
    await lockInvoiceStore(tx,scope.companyId,scope.storeId);
    const rows=await tx.$queryRaw`SELECT m.*,i."attachmentId",i."status" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId" WHERE m."companyId"=${scope.companyId} AND m."storeId"=${scope.storeId} AND m."inboxId"=${scope.inboxId} FOR UPDATE OF m,i`;
    const row=rows[0];
    if(rows.length!==1||providerOriginalIdentity(row)!==providerOriginalIdentity(source))throw error('Τα στοιχεία του παραστατικού άλλαξαν. Ανανεώστε τη θυρίδα πριν από νέα λήψη.');
    const snapshot=await readStandaloneOriginalSnapshot(tx,scope,row);
    const decision=evaluateStandaloneDeliveryAttachment(snapshot,scope);
    if(!decision.eligible)throw error('Το δελτίο αποστολής χρειάζεται έλεγχο ταυτότητας ή συνδέσεων. Δεν δημιουργήθηκε αγορά.');
    if(decision.replay)return {downloaded:false,reused:true,attachmentOnly:true};
    if(!pdf)throw error('Το πρωτότυπο δεν είναι πλέον διαθέσιμο. Ανανεώστε τη θυρίδα.');
    await storeProviderInboxAttachment(tx,scope,row,pdf);
    return {downloaded:true,reused:false,attachmentOnly:true};
  });
}


// The verified provider PDF can include zero-value carton supplies absent from XML.
export function pdfPackagingLines(rawText, xmlLines) {
  if (!xmlLines.length || xmlLines.some(line => !line.itemCode && line.netValue === 0)) return [];
  const normalizeCode = value => value.replace(/[\s\u00ad]/g, "").toUpperCase();
  const known = new Set(xmlLines.filter(line => line.itemCode).map(line => normalizeCode(line.itemCode)));
  const candidates = new Map();
  const rows = /(?:^|\n)[ \t]*(\d{5}\s*-\s*\d{1,3}(?:\s*-\s*\d{3})?)[ \t]*\n\s*(Χ\s*\/\s*Κ[\s\S]{1,230}?)\n[ \t]*(\d+(?:[,.]\d{2})?)[ \t]*\n\s*ΤΕΜΑΧΙΟ\s+0[,.]00\s+(?:ΤΕΜΑΧΙΟ\s+)?H87(?:\s+0[,.]00){9}\s+24\s+0(?=\s|$)/gu;
  for (const [, code, label, printedQuantity] of String(rawText || "").matchAll(rows)) {
    const itemCode = normalizeCode(code);
    const quantity = Number(printedQuantity.replace(",", "."));
    if (known.has(itemCode) || !Number.isSafeInteger(quantity) || quantity < 1) continue;
    if (candidates.has(itemCode)) {
      candidates.set(itemCode, null);
      continue;
    }
    candidates.set(itemCode, {
      itemCode, quantity, measurementUnit: 1, netValue: 0, vatAmount: 0, vatCategory: 1,
      description: label.replace(/^Χ\s*\/\s*Κ/u, "Χ/Κ").replace(/\s+/g, " ").trim(),
    });
  }
  return [...candidates.values()].filter(Boolean);
}

// Reuse the existing review draft contract. Verified source rows can be filled locally.
async function attachReviewDraft(tx,row,companyId,storeId,inboxId,userId,enabled,{xmlProvider=null}={}){
  if(!enabled)return {reused:true,downloaded:false};
  await lockInvoiceStore(tx,companyId,storeId);
  const inbox=await tx.$queryRaw`SELECT "id","attachmentId","status" FROM "DocumentInbox" WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1 FOR UPDATE`;
  if(!inbox[0]||(!inbox[0].attachmentId&&!xmlProvider))throw error("Δεν βρέθηκε το παραστατικό για το πρόχειρο.",404);
  if(inbox[0].status==="ARCHIVED")throw error("Το τιμολόγιο έχει αρχειοθετηθεί.",409);
  const jobs=inbox[0].attachmentId?await tx.$queryRaw`SELECT "id","companyId","storeId","attachmentId","purchaseDocumentId","resultJson" FROM "AiReaderJob" WHERE "attachmentId"=${inbox[0].attachmentId} AND "companyId"=${companyId} AND "storeId"=${storeId} ORDER BY "createdAt","id" LIMIT 1 FOR UPDATE`:[];
  const job=jobs[0];
  const common=await attachInboundToExistingDraft(tx,{companyId,storeId,inboxId},userId,{reviewOnly:Boolean(xmlProvider)});
  if(common){
    if(common.ok && job?.id && ["RECEIVED","IN_REVIEW"].includes(inbox[0].status)
      && /^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||"")) && (!row.currency||row.currency==="EUR") && Number(row.totalGross)>0){
      const drafts=await tx.$queryRaw`SELECT o."id",o."supplierId" FROM "PurchaseOrder" o
        JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
        WHERE o."id"=${common.purchaseOrderId} AND d."id"=${common.documentId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}
          AND o."status"='NEW' AND d."status"='DRAFT' AND d."documentType"=${/^5\.[12]$/.test(String(row.invoiceType))?"CREDIT_NOTE":"INVOICE"}
          AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
          AND NOT EXISTS (SELECT 1 FROM "PurchaseDocumentLine" l WHERE l."purchaseDocumentId"=d."id") FOR UPDATE OF o,d`;
      const draft=drafts[0];
      const diagnostics={};
      if(draft && await prefillReviewDraft(tx,row,job,companyId,storeId,draft.id,draft.supplierId,diagnostics)){
        await tx.$executeRaw`UPDATE "DocumentInbox" SET "status"='IN_REVIEW',"note"=${"myDATA • MARK "+row.mark+" • Κοινό πρόχειρο POS/myDATA — Έλεγχος γραμμών"},"updatedAt"=NOW() WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
      }
      if(diagnostics.prefillReason)return {...common,...diagnostics};
    }
    return common;
  }
  if(job?.purchaseDocumentId||row.rawPayload?.mydataDraftOrderId){
    const orders=await tx.$queryRaw`SELECT o."id",o."status",o."supplierId" FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId" WHERE d."id"=${job?.purchaseDocumentId||row.rawPayload.mydataDraftDocumentId} AND o."companyId"=${companyId} AND o."storeId"=${storeId} LIMIT 1 FOR UPDATE OF o`;
    if(!orders[0])throw error("Το συνδεδεμένο πρόχειρο έχει διαγραφεί. Δεν δημιουργείται δεύτερο.");
    if(orders[0].status!=="NEW")throw error("Το παραστατικό έχει ήδη προχωρήσει. Ελέγξτε την υπάρχουσα αγορά.");
    const diagnostics={};
    if(row.rawPayload?.mydataDraftOrderId===orders[0].id && inbox[0].status==="IN_REVIEW"){
      const existingLines=await tx.$queryRaw`SELECT 1 FROM "PurchaseOrderLine" WHERE "orderId"=${orders[0].id} LIMIT 1`;
      if(!existingLines.length){
        const filled=await prefillReviewDraft(tx,row,job,companyId,storeId,orders[0].id,orders[0].supplierId,diagnostics);
        await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('automaticPrefillChecked',true,'packagingPrefillChecked',true,'providerLinesPrefillV2',true,'providerLinesPrefillV3',true,'providerLinesPrefillV6',true,'entersoftLinesPrefillV1',true) WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${inboxId}`;
        if(!filled)await tx.$executeRaw`UPDATE "DocumentInbox" SET "note"=${"myDATA • MARK "+row.mark+" • Χρειάζεται έλεγχος γραμμών XML, συσκευασίας ή συνόλων."},"updatedAt"=NOW() WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
      }
    }
    return {reused:true,downloaded:false,jobId:job?.id,purchaseOrderId:orders[0].id,...diagnostics};
  }
  if(!["RECEIVED","IN_REVIEW"].includes(inbox[0].status))throw error("Το παραστατικό έχει ήδη ελεγχθεί.");
  if(!/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||""))||(row.currency&&row.currency!=="EUR")||!(Number(row.totalGross)>0)||!row.issueDate)throw error("Ο τύπος, η ημερομηνία ή το νόμισμα απαιτούν χειροκίνητο έλεγχο πριν δημιουργηθεί αγορά.");
  const suppliers=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "companyId"=${companyId} AND "active"=true AND regexp_replace(COALESCE("taxId",''),'[^0-9]','','g')=${row.issuerVat} LIMIT 2`;
  const supplierId=suppliers.length===1?suppliers[0].id:null;
  const number=[row.series,row.documentNumber].filter(Boolean).join(" ");
  const sameNumber=await tx.$queryRaw`SELECT "id","documentType","sourceType","purchaseOrderId" FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "supplierId" IS NOT DISTINCT FROM ${supplierId} AND UPPER(regexp_replace("documentNumber",'\\s','','g'))=UPPER(regexp_replace(${number},'\\s','','g')) AND "status" IN ('DRAFT','APPROVED') LIMIT 50`;
  const duplicate=await withoutOtherTypeOfOtherMark(tx,{...row,companyId,storeId,inboxId},sameNumber);
  if(duplicate.length&&xmlProvider)return {reconciliationRequired:true};
  if(duplicate.length)throw error("Υπάρχει ήδη αγορά με τον ίδιο προμηθευτή και αριθμό. Ελέγξτε την υπάρχουσα εγγραφή.");
  const similar=await similarPurchasesOfOtherMarks(tx,{companyId,storeId,inboxId});
  const warning=similar.length?` — ΠΡΟΣΟΧΗ: μοιάζει με ${similar.join(", ")} (άλλο ΜΑΡΚ)`:"";
  const documentId=crypto.randomUUID(),orderId=crypto.randomUUID(),jobId=job?.id||(xmlProvider?null:crypto.randomUUID());
  if(!job&&jobId)await tx.$executeRaw`INSERT INTO "AiReaderJob" ("id","companyId","storeId","attachmentId","stage","status","localConfidence","resultJson","requestedByUserId") VALUES (${jobId},${companyId},${storeId},${inbox[0].attachmentId},'LOCAL','LOCAL_COMPLETE',0,${JSON.stringify({source:"MYDATA_PROVIDER_ORIGINAL",myDataMark:row.mark,requiresHumanReview:true})}::jsonb,${userId})`;
  await tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId","purchaseOrderId") VALUES (${documentId},${companyId},${storeId},${supplierId},${String(row.invoiceType).startsWith("5.")?"CREDIT_NOTE":"INVOICE"},${number},${new Date(row.issueDate)},0,0,${Number(row.totalGross)},'POS_OCR_DRAFT','DRAFT',${userId},${orderId})`;
  await tx.$executeRaw`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","supplierId","status","invoiceNumber","description","createdByUserId","createdByName","updatedByName","sourceType","sourceDocumentId") VALUES (${orderId},${companyId},${storeId},${supplierId},'NEW',${number},${"myDATA • MARK "+row.mark+(xmlProvider?" — Στοιχεία XML myDATA":" — Ανάγνωση από βοηθό")+" — ΠΡΟΣ ΕΛΕΓΧΟ"+warning},${userId},'Λήψη myDATA','Λήψη myDATA','POS_OCR_DRAFT',${documentId})`;
  const filled=await prefillReviewDraft(tx,row,job||(jobId?{id:jobId,companyId,storeId,attachmentId:inbox[0].attachmentId,resultJson:{}}:null),companyId,storeId,orderId,supplierId);
  if(jobId)await tx.$executeRaw`UPDATE "AiReaderJob" SET "purchaseDocumentId"=${documentId},"stage"='MYDATA_DRAFT_READY',"status"='AWAITING_APPROVAL',"resultJson"=COALESCE("resultJson",'{}'::jsonb)||${JSON.stringify({source:"MYDATA_PROVIDER_ORIGINAL",myDataMark:row.mark,requiresHumanReview:true,mydataDraftOrderId:orderId})}::jsonb,"updatedAt"=NOW() WHERE "id"=${jobId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
  await tx.$executeRaw`UPDATE "DocumentInbox" SET "status"='IN_REVIEW',"note"=${"myDATA • MARK "+row.mark+" • Πρόχειρο στις Παραγγελίες & Αγορές"+(xmlProvider?(filled?" — XML myDATA, προς έλεγχο":" — XML myDATA, χρειάζεται συμπλήρωση γραμμών"):" — Ανάγνωση από βοηθό")},"updatedAt"=NOW() WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
  await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||${JSON.stringify({mydataDraftOrderId:orderId,mydataDraftDocumentId:documentId,...(xmlProvider?{mydataDraftSource:"AADE_XML",mydataViewerProvider:xmlProvider}:{})})}::jsonb WHERE "inboxId"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
  return {reused:true,downloaded:false,jobId,purchaseOrderId:orderId};
}

// For delegated prefill, the source is already attached to the specific
// draft. Never invoke the download, draft creation or reconciliation paths.
// Aggregate-only XML drafts whose provider PDF cannot be downloaded: read the
// lines from the impact viewer page instead (no AI, no wallet). The page is
// fetched outside the transaction; the draft is then locked and re-checked.
export async function prefillMyDataDraftFromProviderViewer(db,{companyId,storeId,orderId,actorId,operatorId=null},verify,fetcher=fetch){
  const select=async(q)=>q`SELECT m.*,i."attachmentId",o."supplierId",o."sourceDocumentId"
      FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
      JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."id"=m."rawPayload"->>'mydataDraftDocumentId'
        AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId} AND i."status"='IN_REVIEW' AND i."attachmentId" IS NULL
        AND (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)>=3
          -- 30/12/2026: eskap.gr gives no PDF at all; its page is the only original.
          OR (m."rawPayload"->>'source'='AADE_MYDATA_PRODUCTION' AND m."rawPayload"->>'xml' ~ 'https://www[.]eskap[.]gr/invoice/[A-Za-z0-9]{20,64}<'))
        AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT' AND d."documentType"=CASE WHEN m."invoiceType" IN ('5.1','5.2') THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
        AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
      LIMIT 2`;
  const first=await select((...a)=>db.$queryRaw(...a));
  const row=first[0];
  if(first.length!==1||!/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||""))||(row.currency&&row.currency!=="EUR")||!(Number(row.totalGross)>0))
    throw error("Δεν βρέθηκε μοναδικό ανοιχτό πρόχειρο myDATA χωρίς πρωτότυπο, μετά από αποτυχημένη λήψη.",409);
  const xml=row.rawPayload?.xml;
  const xmlLines=invoiceDetailLines(xml);
  // 22/12/2026: alphapsifiaki.gr answers a printable HTML page instead of a PDF; its XML has one row per printed row without description.
  const alpha=alphapsifiakiViewerUrl(xml);
  // 30/12/2026: eskap.gr (e.g. BAZAAR EXPRESS / ΜΑΡΗΣ) — same XML shape as alphapsifiaki, HTML page only.
  const eskap=alpha?null:eskapViewerUrl(xml);
  const rowPage=alpha||eskap;
  const groups=rowPage?null:entersoftAggregateGroups(xmlLines,row);
  if(rowPage&&!(xmlLines.length>0&&xmlLines.every(line=>!line.description)))return {lineCount:0,prefillReason:"Το XML έχει ήδη περιγραφές· δεν χρειάζεται η σελίδα του παρόχου."};
  if(!rowPage&&!groups)return {lineCount:0,prefillReason:"Το XML δεν έχει μόνο σύνολα ανά ΦΠΑ· δεν χρειάζεται η σελίδα του παρόχου."};
  let viewer;
  if(rowPage)viewer=new URL(rowPage);
  else{
    try{viewer=new URL(originalDownloadUrl(xml,row.issuerVat))}catch{return {lineCount:0,prefillReason:"Μη υποστηριζόμενος σύνδεσμος παρόχου."}}
    if(!["einvoice.impact.gr","einvoice.s1ecos.gr"].includes(viewer.hostname))return {lineCount:0,prefillReason:"Η σελίδα γραμμών υποστηρίζεται μόνο για impact και alphapsifiaki."};
    viewer.pathname=viewer.pathname.replace(/\/pdf$/,"");
  }
  let html;
  try{
    const response=await fetcher(viewer.href,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{Accept:"text/html"}});
    if(!response.ok||!/^text\/html\b/i.test(response.headers.get("content-type")||""))return {lineCount:0,transient:true,prefillReason:"Η σελίδα του παρόχου δεν απάντησε."};
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>1500000)return {lineCount:0,prefillReason:"Η σελίδα του παρόχου είναι πολύ μεγάλη."};chunks.push(Buffer.from(chunk))}
    html=Buffer.concat(chunks).toString("utf8");
  }catch{return {lineCount:0,transient:true,prefillReason:"Η σελίδα του παρόχου δεν απάντησε."}}
  const viewerLines=eskap
    ?parseEskapViewerLines(html,{mark:row.mark,issuerVat:row.issuerVat,counterpartVat:row.counterpartVat,series:row.series,documentNumber:row.documentNumber,
      totalNet:row.totalNet,totalVat:row.totalVat,totalGross:row.totalGross,xmlLines,vatRates:invoiceVatRates})
    :alpha
    ?parseAlphapsifiakiViewerLines(html,{mark:row.mark,issuerVat:row.issuerVat,series:row.series,documentNumber:row.documentNumber,totalGross:row.totalGross,xmlLines,vatRates:invoiceVatRates})
    :parseImpactViewerLines(html,{mark:row.mark,issuerVat:row.issuerVat,series:row.series,documentNumber:row.documentNumber,groups,vatRates:invoiceVatRates});
  if(!viewerLines)return {lineCount:0,prefillReason:"Οι γραμμές της σελίδας του παρόχου δεν συμφωνούν με το myDATA."};
  return db.$transaction(async tx=>{
    await verify(tx);
    await lockInvoiceStore(tx,companyId,storeId);
    const locked=await select((...a)=>tx.$queryRaw(...a));
    const again=locked[0];
    if(locked.length!==1||again.id!==row.id||again.rawPayload?.xml!==xml)throw error("Το πρόχειρο άλλαξε στο μεταξύ.",409);
    const diagnostics={};
    const filled=await prefillReviewDraft(tx,again,undefined,companyId,storeId,orderId,again.supplierId,diagnostics,viewerLines);
    const [count]=await tx.$queryRaw`SELECT COUNT(*)::int AS "lineCount" FROM "PurchaseOrderLine" WHERE "orderId"=${orderId}`;
    if(!filled)return {lineCount:count.lineCount,...(!count.lineCount?diagnostics:{})};
    if(Math.round((Number(again.totalNet)+Number(again.totalVat))*100)===Math.round(Number(again.totalGross)*100)){
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${Number(again.totalNet)},"totalVat"=${Number(again.totalVat)},"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${again.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='DRAFT'
          AND "totalNet"=0 AND "totalVat"=0 AND "totalGross"=${Number(again.totalGross)}`;
    }
    const details=JSON.stringify({orderId,documentId:again.sourceDocumentId,inboxId:again.inboxId,lineCount:count.lineCount,source:'PROVIDER_VIEWER'});
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${operatorId},${actorId},'PURCHASE_MYDATA_PREFILLED',${details}::jsonb)`;
    return {lineCount:count.lineCount,prefillSource:'PROVIDER_VIEWER'};
  },{timeout:30000});
}

// 27/12/2026: srv2.parochos.gr (π.χ. ZAGKAS) — έκδοση με «Απώλεια Διασύνδεσης»: στο myDATA ένα σύνολο ανά ΦΠΑ,
// χωρίς PDF. Ο πάροχος δίνει το αναλυτικό XML myDATA του ίδιου παραστατικού· γίνεται δεκτό μόνο όταν
// είναι ακριβώς το ίδιο (lib/mydata-parochos-detail.js). Ίδιος writer και φρουροί με τη σελίδα του παρόχου.
// `transient` = ο πάροχος δεν απάντησε (ξαναδοκιμάζεται στον επόμενο συγχρονισμό).
export async function prefillMyDataDraftFromParochosDetail(db,{companyId,storeId,orderId,actorId,operatorId=null},verify,fetcher=fetch){
  const select=async(q)=>q`SELECT m.*,i."attachmentId",o."supplierId",o."sourceDocumentId"
      FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
      JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."id"=m."rawPayload"->>'mydataDraftDocumentId'
        AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId} AND i."status"='IN_REVIEW' AND i."attachmentId" IS NULL
        AND m."rawPayload"->>'source'='AADE_MYDATA_PRODUCTION'
        AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT' AND d."documentType"=CASE WHEN m."invoiceType" IN ('5.1','5.2') THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
        AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
      LIMIT 2`;
  const first=await select((...a)=>db.$queryRaw(...a));
  const row=first[0];
  if(first.length!==1||!/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||""))||(row.currency&&row.currency!=="EUR")||!(Number(row.totalGross)>0))
    throw error("Δεν βρέθηκε μοναδικό ανοιχτό πρόχειρο myDATA χωρίς πρωτότυπο.",409);
  const xml=row.rawPayload?.xml;
  const url=parochosDetailUrl(xml);
  const xmlLines=invoiceDetailLines(xml);
  if(!url)return {lineCount:0,prefillReason:"Δεν είναι σύνδεσμος srv2.parochos.gr."};
  if(!xmlLines.length||xmlLines.some(line=>line.description||line.itemCode))return {lineCount:0,prefillReason:"Το XML έχει ήδη γραμμές ειδών."};
  let text;
  try{
    const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{Accept:"application/xml"}});
    if(!response.ok||!/^(?:application|text)\/xml\b/i.test(response.headers.get("content-type")||""))return {lineCount:0,transient:true,prefillReason:"Ο πάροχος δεν έδωσε το αναλυτικό XML."};
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>1000000)return {lineCount:0,prefillReason:"Το αναλυτικό XML είναι πολύ μεγάλο."};chunks.push(Buffer.from(chunk))}
    text=Buffer.concat(chunks).toString("utf8");
  }catch{return {lineCount:0,transient:true,prefillReason:"Ο πάροχος δεν απάντησε."}}
  const detailLines=parseParochosDetailXml(text,row);
  if(!detailLines)return {lineCount:0,prefillReason:"Το αναλυτικό XML του παρόχου δεν συμφωνεί με το myDATA."};
  return db.$transaction(async tx=>{
    await verify(tx);
    await lockInvoiceStore(tx,companyId,storeId);
    const locked=await select((...a)=>tx.$queryRaw(...a));
    const again=locked[0];
    if(locked.length!==1||again.id!==row.id||again.rawPayload?.xml!==xml)throw error("Το πρόχειρο άλλαξε στο μεταξύ.",409);
    const diagnostics={};
    const filled=await prefillReviewDraft(tx,again,undefined,companyId,storeId,orderId,again.supplierId,diagnostics,detailLines);
    const [count]=await tx.$queryRaw`SELECT COUNT(*)::int AS "lineCount" FROM "PurchaseOrderLine" WHERE "orderId"=${orderId}`;
    if(!filled)return {lineCount:count.lineCount,...(!count.lineCount?diagnostics:{})};
    if(Math.round((Number(again.totalNet)+Number(again.totalVat))*100)===Math.round(Number(again.totalGross)*100)){
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${Number(again.totalNet)},"totalVat"=${Number(again.totalVat)},"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${again.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='DRAFT'
          AND "totalNet"=0 AND "totalVat"=0 AND "totalGross"=${Number(again.totalGross)}`;
    }
    const details=JSON.stringify({orderId,documentId:again.sourceDocumentId,inboxId:again.inboxId,lineCount:count.lineCount,source:'PROVIDER_DETAIL_XML'});
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${operatorId},${actorId},'PURCHASE_MYDATA_PREFILLED',${details}::jsonb)`;
    return {lineCount:count.lineCount,prefillSource:'PROVIDER_DETAIL_XML'};
  },{timeout:30000});
}

// 22/12/2026: κενό πρόχειρο myDATA ΧΩΡΙΣ πρωτότυπο PDF, όταν το ίδιο το XML έχει πλήρεις γραμμές (κωδικό/περιγραφή/ποσότητα):
// γραμμές από το XML με τον ίδιο writer (prefillReviewDraft) και τους ίδιους φρουρούς. Κανένα AI, καμία λήψη.
export function myDataXmlHasItemLines(xml){
  const lines=invoiceDetailLines(xml);
  return lines.length>0&&lines.every(line=>String(line.description||"").trim()&&Number(line.quantity)>0);
}
export async function prefillMyDataDraftFromXml(db,{companyId,storeId,orderId,actorId,operatorId=null},verify){
  const select=async(q)=>q`SELECT m.*,i."attachmentId",o."supplierId",o."sourceDocumentId"
      FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
      JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."id"=m."rawPayload"->>'mydataDraftDocumentId'
        AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId} AND i."status"='IN_REVIEW' AND i."attachmentId" IS NULL
        AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT' AND d."documentType"=CASE WHEN m."invoiceType" IN ('5.1','5.2') THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
        AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
      LIMIT 2`;
  const first=await select((...a)=>db.$queryRaw(...a));
  const row=first[0];
  if(first.length!==1||!/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||""))||(row.currency&&row.currency!=="EUR")||!(Number(row.totalGross)>0))
    throw error("Δεν βρέθηκε μοναδικό ανοιχτό πρόχειρο myDATA χωρίς πρωτότυπο.",409);
  if(!myDataXmlHasItemLines(row.rawPayload?.xml))return {lineCount:0,prefillReason:"Το XML του myDATA δεν έχει κωδικό/περιγραφή/ποσότητα σε κάθε γραμμή."};
  return db.$transaction(async tx=>{
    await verify(tx);
    await lockInvoiceStore(tx,companyId,storeId);
    const locked=await select((...a)=>tx.$queryRaw(...a));
    const again=locked[0];
    if(locked.length!==1||again.id!==row.id||again.rawPayload?.xml!==row.rawPayload?.xml)throw error("Το πρόχειρο άλλαξε στο μεταξύ.",409);
    const diagnostics={};
    const filled=await prefillReviewDraft(tx,again,undefined,companyId,storeId,orderId,again.supplierId,diagnostics);
    const [count]=await tx.$queryRaw`SELECT COUNT(*)::int AS "lineCount" FROM "PurchaseOrderLine" WHERE "orderId"=${orderId}`;
    if(!filled)return {lineCount:count.lineCount,...(!count.lineCount?diagnostics:{})};
    const details=JSON.stringify({orderId,documentId:again.sourceDocumentId,inboxId:again.inboxId,lineCount:count.lineCount,source:'MYDATA_XML'});
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${operatorId},${actorId},'PURCHASE_MYDATA_PREFILLED',${details}::jsonb)`;
    return {lineCount:count.lineCount,prefillSource:'MYDATA_XML'};
  },{timeout:30000});
}

// 25/12/2026: version of the local PDF line readers. Raise it whenever a reader is added or widened,
// so empty drafts whose PDF was stored before that reader existed are retried once, automatically,
// by the myDATA sync (also the 15′ sweep) — not by hand.
export const LOCAL_PDF_READERS_VERSION='2026-12-30-aade-timologio-rows';
export async function prefillStoredMyDataDraft(db,{companyId,storeId,orderId,actorId,operatorId=null},verify){
  return db.$transaction(async tx=>{
    await verify(tx);
    await lockInvoiceStore(tx,companyId,storeId);
    const sources=await tx.$queryRaw`SELECT m.*,i."attachmentId",o."supplierId",o."sourceDocumentId"
      FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
      JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."id"=m."rawPayload"->>'mydataDraftDocumentId'
        AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=m."companyId" AND a."storeId"=m."storeId"
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId} AND i."status"='IN_REVIEW'
        AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT' AND d."documentType"=CASE WHEN m."invoiceType" IN ('5.1','5.2') THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
        AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
      LIMIT 2 FOR UPDATE OF m,i,o,d`;
    const row=sources[0];
    if(sources.length!==1||!/^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(String(row.invoiceType||""))||
      (row.currency&&row.currency!=="EUR")||!(Number(row.totalGross)>0)){
      throw error("Δεν βρέθηκε μοναδικό ανοιχτό πρόχειρο τιμολογίου myDATA με συνημμένο πρωτότυπο.",409);
    }
    const jobs=await tx.$queryRaw`SELECT "id","companyId","storeId","attachmentId","purchaseDocumentId","resultJson"
      FROM "AiReaderJob" WHERE "attachmentId"=${row.attachmentId} AND "companyId"=${companyId} AND "storeId"=${storeId}
        AND "purchaseDocumentId"=${row.sourceDocumentId} ORDER BY "createdAt","id" LIMIT 1 FOR UPDATE`;
    const diagnostics={};
    const filled=await prefillReviewDraft(tx,row,jobs[0],companyId,storeId,orderId,row.supplierId,diagnostics);
    const [count]=await tx.$queryRaw`SELECT COUNT(*)::int AS "lineCount" FROM "PurchaseOrderLine" WHERE "orderId"=${orderId}`;
    const lineCount=count.lineCount;
    if(!filled)return {lineCount,...(!lineCount?diagnostics:{})};
    // XML drafts start with net/VAT 0 on the header; once lines exist, take the
    // myDATA net/VAT (same source as the gross already stored), never overwriting
    // a header someone already set.
    if(Math.round((Number(row.totalNet)+Number(row.totalVat))*100)===Math.round(Number(row.totalGross)*100)){
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${Number(row.totalNet)},"totalVat"=${Number(row.totalVat)},"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${row.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='DRAFT'
          AND "totalNet"=0 AND "totalVat"=0 AND "totalGross"=${Number(row.totalGross)}`;
    }
    const details=JSON.stringify({orderId,documentId:row.sourceDocumentId,inboxId:row.inboxId,lineCount,...(diagnostics.prefillSource?{source:diagnostics.prefillSource}:{})});
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${operatorId},${actorId},'PURCHASE_MYDATA_PREFILLED',${details}::jsonb)`;
    return {lineCount,...(diagnostics.prefillSource?{prefillSource:diagnostics.prefillSource}:{})};
  },{timeout:30000});
}

async function prefillReviewDraft(tx,row,job,companyId,storeId,orderId,supplierId,diagnostics={},viewerLines=null){
  const skip=reason=>{diagnostics.prefillReason=reason;return false};
  const locked=await tx.$queryRaw`SELECT o."id",o."supplierId",d."id" AS "documentId" FROM "PurchaseOrder" o
    JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
    WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}
      AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND d."status"='DRAFT'
      AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0' FOR UPDATE OF o,d`;
  const target=locked[0];
  if(!target||target.supplierId!==supplierId)return false;
  let counts=await tx.$queryRaw`SELECT (SELECT COUNT(*) FROM "PurchaseOrderLine" WHERE "orderId"=${orderId})::int AS orders,
    (SELECT COUNT(*) FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=${target.documentId})::int AS documents`;
  if(!counts[0]?.orders&&counts[0]?.documents){
    // Older line deletions removed only the order line and left its synced copy
    // on the paired draft document. Such orphan copies are not user work: drop
    // them so an empty, unapproved draft can be refilled exactly once.
    await tx.$executeRaw`DELETE FROM "PurchaseDocumentLine" dl WHERE dl."purchaseDocumentId"=${target.documentId}
      AND to_jsonb(dl)->>'purchaseOrderLineId' IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" ol WHERE ol."id"=to_jsonb(dl)->>'purchaseOrderLineId')`;
    counts=await tx.$queryRaw`SELECT 0::int AS orders,(SELECT COUNT(*) FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=${target.documentId})::int AS documents`;
  }
  if(counts[0]?.orders||counts[0]?.documents)return false;
  const sources=await tx.$queryRaw`SELECT m.* FROM "MyDataInboundDocument" m WHERE m."id"=${row.id} AND m."companyId"=${companyId}
    AND m."storeId"=${storeId} AND m."inboxId"=${row.inboxId} FOR UPDATE`;
  const source=sources[0];
  if(!source||typeof source.rawPayload?.xml!=='string'||source.rawPayload.xml.length>1000000)
    return skip("Δεν βρέθηκε διαθέσιμο XML myDATA για το συγκεκριμένο πρόχειρο.");
  if(source.rawPayload?.printedEconomicsReview)
    return skip("Το πρόχειρο έχει ήδη προηγούμενο έλεγχο γραμμών myDATA. Έλεγξε το ιστορικό του.");
  const identity=x=>JSON.stringify(['mark','issuerVat','counterpartVat','series','documentNumber','invoiceType','currency','totalNet','totalVat','totalGross'].map(k=>x[k]==null?null:String(x[k])) .concat(x.issueDate?new Date(x.issueDate).toISOString():null));
  if(identity(source)!==identity(row)||source.rawPayload.xml!==row.rawPayload?.xml)return skip("Τα στοιχεία του XML δεν συμφωνούν με το συνδεδεμένο παραστατικό.");
  const xmlLines = invoiceDetailLines(source.rawPayload.xml);
  if(!xmlLines.length)return skip("Το XML myDATA δεν περιέχει αναλυτικές γραμμές ειδών.");
  const [attachment] = job ? await tx.$queryRaw`SELECT a."id",a."checksum",
    a."mimeType"='application/pdf' AND a."contentData" IS NOT NULL AS "storedPdf"
    FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
    WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}` : [];
  const result = job?.resultJson;
  const scopedJob = attachment && job.companyId===companyId && job.storeId===storeId
    && job.attachmentId===attachment.id && (!job.purchaseDocumentId||job.purchaseDocumentId===target.documentId);
  const aggregatePdfSource = scopedJob && attachment.storedPdf && source.rawPayload.source==='AADE_MYDATA_PRODUCTION'
    && xmlLines.length===1 && !xmlLines[0].description && !xmlLines[0].itemCode
    ? {
      ...source, issueDate: source.issueDate ? new Date(source.issueDate).toISOString().slice(0,10) : null,
      xml: source.rawPayload.xml, pdfChecksum: attachment.checksum, jobResult: result,
    } : null;
  const aggregatePdf = aggregatePdfSource
    ? verifiedMyDataDraftPrintedEconomics(aggregatePdfSource,{allowMeasured:true}) : null;
  let lines = aggregatePdf ? aggregatePdf.rows.map(line => ({
    ...line, quantity: Number(line.quantity), measurementUnit: 1, vatCategory: xmlLines[0].vatCategory,
    netValue: Number(line.netValue), vatAmount: Number(line.vatAmount),
  })) : [...xmlLines, ...pdfPackagingLines(result?.rawText, xmlLines)];
  if(viewerLines){
    // Lines already verified against the impact viewer page (MARK, ΑΦΜ, number, VAT groups).
    lines=viewerLines.map(line=>({...line}));
    diagnostics.prefillSource='PROVIDER_VIEWER';
  }
  const vatRates = invoiceVatRates;
  const impactInvoice=String(source.invoiceType)==='1.1'&&source.rawPayload.xml.includes('://einvoice.impact.gr/');
  // 29/12/2026: one or more bare aggregates (ΛΧ 7190 sends one per unit), same rule as the reader.
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&(impactInvoice||/^5\.[12]$/.test(String(source.invoiceType)))&&impactAggregatesMatch(xmlLines,source)
    &&source.rawPayload.xml.includes('://einvoice.')){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readImpactCreditOriginal(source,original);
    // An unread 1.1 keeps its earlier path (the bare aggregate is then refused as before).
    if(!pdf&&!impactInvoice)return skip("Το XML έχει μόνο σύνολα και οι γραμμές του πρωτότυπου PDF δεν επιβεβαιώθηκαν.");
    if(pdf){
    const category=new Map(xmlLines.map(line=>[invoiceVatRates.get(line.vatCategory),line.vatCategory]));
    lines=pdf.lines.map(line=>({description:line.description,itemCode:line.itemCode,measurementUnit:1,quantity:line.quantity,
      netValue:line.netAmount,vatAmount:line.vatAmount,vatCategory:category.get(line.vatRate),
      ...(line.printedMeasureUnit?{printedMeasureUnit:line.printedMeasureUnit,pdfMeasured:true}:{})}));
    diagnostics.prefillSource='PROVIDER_PDF';
    }
  }
  // The caller uses the same XML rule as the reader (one aggregate per VAT exemption).
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&String(source.invoiceType)==='2.1'&&isAirtimeAggregateXml(xmlLines,source.totalNet)
    &&source.rawPayload.xml.includes('://epsilondigital.epsilonnet.gr/')){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readEpsilonAirtimeOriginal(source,original);
    if(pdf){
      lines=pdf.lines.map(line=>({description:line.description,itemCode:line.itemCode,measurementUnit:1,quantity:line.quantity,
        netValue:line.netAmount,vatAmount:0,vatCategory:7}));
      diagnostics.prefillSource='PROVIDER_PDF';
    }
  }
  // rapidsign.gr 1.1 with amount-only XML lines: printed code/description/quantity per position.
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&String(source.invoiceType)==='1.1'&&!aggregatePdf
    &&diagnostics.prefillSource!=='PROVIDER_PDF'&&/:\/\/invoices\.rapidsign\.gr\//i.test(source.rawPayload.xml)
    &&isBareAmountXml(xmlLines,source.totalNet,source.totalVat)){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readRapidsignOriginal(source,original);
    if(pdf){
      lines=pdf.lines.map((line,index)=>({description:line.description,itemCode:line.itemCode,measurementUnit:1,quantity:line.quantity,
        netValue:line.netAmount,vatAmount:line.vatAmount,vatCategory:xmlLines[index].vatCategory}));
      diagnostics.prefillSource='PROVIDER_PDF';
    }
  }
  // invoiceportal.gr 1.1 with XML lines without description: printed description per position;
  // quantity, unit (κιλά/λίτρα όπως στο XML), net and VAT stay those of the XML line.
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&String(source.invoiceType)==='1.1'&&!aggregatePdf
    &&!diagnostics.prefillSource&&/:\/\/invoiceportal\.gr\/invoices\//i.test(source.rawPayload.xml)
    &&isBareAmountXml(xmlLines,source.totalNet,source.totalVat)){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readInvoiceportalOriginal(source,original);
    if(pdf){
      lines=xmlLines.map((line,index)=>({...line,description:pdf.lines[index].description}));
      diagnostics.prefillSource='PROVIDER_PDF_DESCRIPTION';
    }
  }
  // Entersoft (e-invoicing.gr) 1.1 with one aggregate per VAT category: the
  // reconciled printed rows replace the aggregates.
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&['1.1','1.4'].includes(String(source.invoiceType))&&!aggregatePdf
    &&diagnostics.prefillSource!=='PROVIDER_PDF'&&source.rawPayload.xml.includes('://e-invoicing.gr/')&&entersoftAggregateGroups(entersoftLinesWithFees(source.rawPayload.xml),source)){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readEntersoftOriginal(source,original);
    if(pdf){
      const category=new Map(pdf.groups.map(group=>[group.rate,group.category]));
      lines=pdf.lines.map(line=>({description:line.description,itemCode:line.itemCode,measurementUnit:1,quantity:line.quantity,
        netValue:line.netAmount,vatAmount:line.vatAmount,vatCategory:category.get(line.vatRate)}));
      diagnostics.prefillSource='PROVIDER_PDF';
    }
  }
  // Other providers with aggregate-only XML whose printed rows are read locally.
  if(!viewerLines&&source.rawPayload.source==='AADE_MYDATA_PRODUCTION'&&/^(?:1\.1|5\.[12])$/.test(String(source.invoiceType))&&!aggregatePdf
    &&diagnostics.prefillSource!=='PROVIDER_PDF'
    // 29/12/2026: same groups as readAggregateOriginal (e-invoicing fee rows fold into their VAT group, ΤΙΜ 20254).
    &&(/:\/\/mydatapi\.aade\.gr\/myDATA\/TimologioQR\/ViewTimologioAade\?/.test(source.rawPayload.xml)?aadeTimologioGroups(xmlLines,source)
      :entersoftAggregateGroups(source.rawPayload.xml.includes('://e-invoicing.gr/')?entersoftLinesWithFees(source.rawPayload.xml):xmlLines,source))
    &&/:\/\/(?:e-invoicing\.gr|vs\.gr|epsilondigital\.epsilonnet\.gr|einvoice\.s1ecos\.gr|epsilondigital-3rdpartd\.epsilonnet\.gr|mydatapi\.aade\.gr|epsilondigital29\.epsilonnet\.gr)\//.test(source.rawPayload.xml)){
    const [original]=await tx.$queryRaw`SELECT a."checksum",a."contentData" FROM "DocumentAttachment" a JOIN "DocumentInbox" i
      ON i."attachmentId"=a."id" AND i."companyId"=a."companyId" AND i."storeId"=a."storeId"
      WHERE i."id"=${row.inboxId} AND i."companyId"=${companyId} AND i."storeId"=${storeId}
        AND a."mimeType"='application/pdf' AND length(a."contentData")<=4533400`;
    const pdf=await readAggregateOriginal(source,original);
    if(pdf){
      const category=new Map(pdf.groups.map(group=>[group.rate,group.category]));
      lines=pdf.lines.map(line=>({description:line.description,itemCode:line.itemCode,measurementUnit:1,quantity:line.quantity,
        netValue:line.netAmount,vatAmount:line.vatAmount,vatCategory:category.get(line.vatRate),
        ...(line.printedMeasureUnit?{printedMeasureUnit:line.printedMeasureUnit,pdfMeasured:true}:{})}));
      diagnostics.prefillSource='PROVIDER_PDF';
    }
  }
  const isCarton = line => line.measurementUnit === 7
    && /^(κιβώτιο|κιβωτια|κιβώτια|κυτίο|κυτιο|κυτία|κυτια|κιβ\.?|κβ\.?|carton)$/iu.test(line.measurementUnitTitle || "");
  const supplierCodes = [...new Set(lines.map(line => line.itemCode).filter(Boolean))];
  const byCode = await readConfirmedInvoiceMappings(tx,{companyId,storeId,supplierId,supplierCodes});
  // myDATA states kilograms (2) or litres (3) on the line itself. Such a line
  // no longer rejects the whole invoice: without a compatible confirmed item it
  // is transferred unmatched and posting stays blocked until it is matched.
  const xmlMeasured=!viewerLines&&!aggregatePdf&&diagnostics.prefillSource!=='PROVIDER_PDF'
    ?lines.filter(line=>[2,3].includes(line.measurementUnit)&&isExactInvoiceMeasureQuantity(line.quantity)):[];
  for(const line of xmlMeasured)line.printedMeasureUnit=line.measurementUnit===2?'KG':'LITER';
  const measuredLines=lines.filter(line=>line.printedMeasureUnit);
  if(measuredLines.length){
    const productIds=[...new Set(measuredLines.map(line=>byCode.get(line.itemCode)?.productId).filter(Boolean))].sort();
    const products=productIds.length?await tx.$queryRaw`SELECT p."id",p."unit" FROM "Product" p
      JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"
      WHERE p."companyId"=${companyId} AND p."active" AND p."id"=ANY(${productIds}::text[])
      ORDER BY p."id" FOR SHARE OF p,sp`:[];
    const stockUnits=new Map(products.map(product=>[product.id,invoiceMeasureUnit(product.unit)]));
    for(const line of measuredLines){
      line.stockMeasureUnit=stockUnits.get(byCode.get(line.itemCode)?.productId);
      line.measureFactor=invoiceMeasureFactor(line.printedMeasureUnit,line.stockMeasureUnit);
      const confirmed=byCode.get(line.itemCode);
      // 24/12/2026: είδος σε τεμάχια με επιβεβαιωμένη αντιστοίχιση 1 προς 1 και ακέραια ποσότητα: κανονική γραμμή,
      // είτε τα κιλά/λίτρα δηλώνονται στο XML είτε τυπώνονται μόνο στο PDF του παρόχου (π.χ. «1,00 ΚΙΛ»).
      if(!line.measureFactor&&stockUnits.has(confirmed?.productId)&&!line.stockMeasureUnit
        &&Number(confirmed.unitsPerPackage||1)===1&&isWholeMeasuredQuantity(line.quantity)){
        line.printedMeasureUnit=null;line.stockMeasureUnit=null;line.measureFactor=1;
        continue;
      }
      // 29/12/2026: kilograms printed by the impact/Softone layout follow the same rule as myDATA units.
      if(!line.measureFactor&&(xmlMeasured.includes(line)||line.pdfMeasured)){
        line.measurePending=true;line.stockMeasureUnit=null;line.measureFactor=0;
        continue;
      }
      if(!line.measureFactor||!isExactInvoiceMeasureQuantity(line.quantity))
        return skip(`Ο κωδικός ${line.itemCode} έχει μονάδα ${line.printedMeasureUnit==='KG'?'κιλά':'λίτρα'} στο PDF. Χρειάζεται επιβεβαιωμένη αντιστοίχιση προμηθευτή σε ενεργό είδος με συμβατή μονάδα αποθήκης.`);
    }
  }
  // 23/12/2026: γραμμή ΕΦΚ δεν παίρνει ποτέ είδος, ακόμη κι αν κάποιος την αντιστοίχισε παλιότερα.
  const productFor = line => line.measurePending || isExciseChargeLine({description:line.description,itemCode:line.itemCode}) ? null : byCode.get(line.itemCode)?.productId ?? null;
  // Κιβώτιο δηλωμένο ως «τεμάχιο»: κιβώτιο × N από την επιβεβαιωμένη αντιστοίχιση, μόνο όταν το δείχνει η λιανική.
  const pieceAsPack = line => line.measurementUnit === 1 && line.measureFactor == null && !line.printedMeasureUnit
    ? pieceLinePackSize({quantity:line.quantity,grossValue:Number(line.netValue)+Number(line.vatAmount)}, byCode.get(line.itemCode)) : null;
  const invoiceUnit = line => line.printedMeasureUnit||line.measurementUnit===7||pieceAsPack(line)?'PACKAGE':'PIECE';
  const unitsFor = line => line.measureFactor ?? (line.measurementUnit === 1 ? (pieceAsPack(line) ?? 1)
    : isCarton(line) ? Number(byCode.get(line.itemCode)?.unitsPerPackage || 0)
    : line.measurementUnit === 7 ? 0 : undefined);
  const prepared = lines.length > 0 && lines.every(line => line.description && line.description.length <= 250
    && Number.isInteger(unitsFor(line)) && unitsFor(line) >= 0 && unitsFor(line) <= 100000 && line.quantity > 0 && line.netValue !== null
    && line.netValue >= 0 && line.vatAmount !== null && line.vatAmount >= 0
    && vatRates.has(line.vatCategory)
    && (line.vatCategory !== 7 || line.vatAmount === 0));
  const cents = amount => Math.round(Number(amount) * 100);
  const netCents = lines.reduce((sum, line) => sum + cents(line.netValue), 0);
  const vatCents = lines.reduce((sum, line) => sum + cents(line.vatAmount), 0);
  const creditTolerance = /^5\.[12]$/.test(String(source.invoiceType)) ? 5 : 0;
  const sumsMatch = Math.abs(netCents - cents(row.totalNet)) <= creditTolerance
    && Math.abs(vatCents - cents(row.totalVat)) <= creditTolerance
    && Math.abs(netCents + vatCents - cents(row.totalGross)) <= creditTolerance
    && Math.abs(cents(row.totalNet) + cents(row.totalVat) - cents(row.totalGross)) <= creditTolerance;
  if (prepared && sumsMatch) {
    const proof=result?.providerOriginalTextProof;
    let profile;try{profile=printedEconomicsProfileForUrl(originalDownloadUrl(source.rawPayload.xml,source.issuerVat))}catch{}
    const proven=scopedJob&&result?.source==='MYDATA_PROVIDER_ORIGINAL'
      &&String(result.myDataMark)===String(source.mark)&&proof?.version==='SERVER_PROVIDER_PDF_V1'&&profile&&proof.profile===profile
      &&proof.pdfChecksum===attachment.checksum&&typeof result.rawText==='string'&&result.rawText.length<=200000
      &&proof.rawTextSHA256===textHash(result.rawText)&&proof.pageCount===result.pageCount;
    let printed=aggregatePdf ?? (proven&&/^(?:1\.[1-6]|2\.[1-4])$/.test(String(source.invoiceType))&&(!source.currency||source.currency==='EUR')
      ?parseMyDataPrintedLineEconomics({text:result.rawText,xmlLines,totalNet:String(source.totalNet),totalVat:String(source.totalVat),totalGross:String(source.totalGross),pageCount:result.pageCount,profile}):null);
    if(printed&&(printed.profile!==profile||printed.rows.length!==lines.length||printed.rows.some((p,i)=>p.itemCode!==lines[i].itemCode||Number(p.quantity)!==lines[i].quantity)))printed=null;
    if(printed?.profile===ALFA19_PROFILE){
      const physical=printed.rows.map(p=>p.physicalLineNumber);
      if(physical.some(n=>!Number.isInteger(n)||n<1||n>printed.rows.length)||new Set(physical).size!==physical.length)printed=null;
    }
    if(printed){
      const columns=await tx.$queryRaw`SELECT column_name,data_type,numeric_precision,numeric_scale FROM information_schema.columns
        WHERE table_schema=current_schema() AND table_name='PurchaseOrderLine'
          AND column_name IN ('unitCost','initialUnitCost','discount1','discount2','discount3')`;
      const byName=new Map(columns.map(c=>[c.column_name,c]));
      if(printed.rows.some(p=>['unitCost','initialUnitCost','discount1','discount2','discount3'].some(k=>!decimalFitsColumn(p[k],byName.get(k)))))printed=null;
    }
    if(aggregatePdf&&!printed)return skip("Οι γραμμές του πρωτοτύπου δεν μπορούν να μεταφερθούν με την ακρίβεια του παραστατικού.");
    const inserted=[];
    for (const [index,line] of lines.entries()) {
      const id=crypto.randomUUID(),economics=printed?.rows[index];inserted.push({id,line,economics});
      if(economics){
        // Keep the confirmed decimal amounts exact across the driver boundary.
        // A JS float parameter can otherwise become 8.130000000000001 in an
        // unconstrained numeric column and invalidate the persisted proof.
        const exactPrinted=aggregatePdf||printed.profile===ALFA19_PROFILE;
        const netAmount=exactPrinted?economics.netValue:line.netValue;
        const vatAmount=exactPrinted?economics.vatAmount:line.vatAmount;
        const grossCents=cents(line.netValue)+cents(line.vatAmount);
        const grossAmount=exactPrinted?`${Math.floor(grossCents/100)}.${String(grossCents%100).padStart(2,'0')}`:grossCents/100;
        await tx.$executeRaw`INSERT INTO "PurchaseOrderLine"
          ("id","orderId","productId","supplierCode","description","quantity","unitCost","initialUnitCost","discount1","discount2","discount3",
           "invoiceUnit","stockUnitsPerInvoiceUnit","vatRate","netAmount","vatAmount","grossAmount")
          VALUES (${id},${orderId},${productFor(line)},${line.itemCode},${line.description},${line.quantity},
           ${economics.unitCost}::numeric,${economics.initialUnitCost}::numeric,${economics.discount1}::numeric,${economics.discount2}::numeric,${economics.discount3}::numeric,
           ${invoiceUnit(line)},${unitsFor(line)},${vatRates.get(line.vatCategory)},${netAmount}::numeric,${vatAmount}::numeric,${grossAmount}::numeric)`;
        if(line.printedMeasureUnit)await tx.$executeRaw`UPDATE "PurchaseOrderLine"
          SET "printedMeasureUnit"=${line.printedMeasureUnit},"stockMeasureUnit"=${line.stockMeasureUnit}
          WHERE "id"=${id} AND "orderId"=${orderId}`;
        continue;
      }
      const unitCost = line.netValue / line.quantity;
      await tx.$executeRaw`INSERT INTO "PurchaseOrderLine"
        ("id","orderId","productId","supplierCode","description","quantity","unitCost","initialUnitCost",
         "invoiceUnit","stockUnitsPerInvoiceUnit","vatRate","netAmount","vatAmount","grossAmount")
        VALUES (${id},${orderId},${productFor(line)},${line.itemCode},${line.description},${line.quantity},
          ${unitCost},${unitCost},${invoiceUnit(line)},${unitsFor(line)},${vatRates.get(line.vatCategory)},${line.netValue},${line.vatAmount},
          ${(cents(line.netValue) + cents(line.vatAmount)) / 100})`;
      if(line.printedMeasureUnit)await tx.$executeRaw`UPDATE "PurchaseOrderLine"
        SET "printedMeasureUnit"=${line.printedMeasureUnit},"stockMeasureUnit"=${line.stockMeasureUnit}
        WHERE "id"=${id} AND "orderId"=${orderId}`;
    }
    if(aggregatePdf){
      await tx.$executeRaw`UPDATE "PurchaseOrderLine" AS l
        SET "ocrSequence"=p."lineNumber", "resolutionStatus"=CASE WHEN l."productId" IS NULL THEN 'UNRESOLVED' ELSE 'MATCHED' END
        FROM unnest(${inserted.map(row=>row.id)}::text[], ${lines.map(line=>line.lineNumber)}::int[]) AS p("id","lineNumber")
        WHERE l."orderId"=${orderId} AND l."id"=p."id"`;
    }
    const persisted=lines.length<=250?await tx.$queryRaw`SELECT (SELECT jsonb_object_agg(e.key,CASE WHEN jsonb_typeof(e.value)='number' THEN to_jsonb(e.value::text) ELSE e.value END)
      FROM jsonb_each(to_jsonb(l)) e) AS row FROM "PurchaseOrderLine" l WHERE l."orderId"=${orderId} ORDER BY l."id" LIMIT 251`:[];
    const rowsFingerprint=myDataPrintedEconomicsRowsFingerprint(persisted.map(x=>x.row));
    if(printed){
      const expected=new Map(inserted.map(({id,line,economics:p})=>[id,{productId:productFor(line),
        supplierCode:line.itemCode,description:line.description,quantity:line.quantity,unitCost:p.unitCost,initialUnitCost:p.initialUnitCost,
        discount1:p.discount1,discount2:p.discount2,discount3:p.discount3,exciseTotal:0,vatRate:vatRates.get(line.vatCategory),
        netAmount:line.netValue,vatAmount:line.vatAmount,grossAmount:(cents(line.netValue)+cents(line.vatAmount))/100,
        invoiceUnit:invoiceUnit(line),stockUnitsPerInvoiceUnit:unitsFor(line),
        printedMeasureUnit:line.printedMeasureUnit,stockMeasureUnit:line.stockMeasureUnit}]));
      const expectedFingerprint=myDataPrintedEconomicsRowsFingerprint(persisted.map(({row:r})=>({...r,...expected.get(r.id)})));
      if(!rowsFingerprint||expected.size!==persisted.length||persisted.some(({row:r})=>{
        const values=expected.get(r.id);
        return !values||(values.printedMeasureUnit&&(r.printedMeasureUnit!==values.printedMeasureUnit||r.stockMeasureUnit!==values.stockMeasureUnit));
      })||expectedFingerprint!==rowsFingerprint)printed=null;
    }
    if(aggregatePdf&&!printed)throw error("Οι αποθηκευμένες γραμμές δεν συμφωνούν με το πρωτότυπο. Η συμπλήρωση ακυρώθηκε.");
    if(attachment&&job?.id&&(rowsFingerprint||lines.length>250)){
      const marker={version:'MYDATA_PRINTED_ECONOMICS_V1',state:printed?'VERIFIED':'UNKNOWN',companyId,storeId,inboxId:row.inboxId,mark:source.mark,
        orderId,documentId:target.documentId,jobId:job.id,attachmentId:attachment.id,supplierId:target.supplierId??null,
        attachmentChecksum:attachment.checksum,rawTextSHA256:proven?textHash(result.rawText):null,xmlSHA256:textHash(source.rawPayload.xml),rowsFingerprint,
        ...(proven?{printedProfile:profile,pageCount:result.pageCount}:{}),
        lineCount:lines.length,reason:printed?'PRINTED_LINE_AMOUNT_CONFIRMED':lines.length>250?'ROW_LIMIT':!proven?'MISSING_ORIGINAL_TEXT_PROOF':'PRINTED_ECONOMICS_NOT_PROVEN',
        ...(printed?{discountAmountTotal:printed.totals.discount,rows:inserted.map(({id,economics:p})=>({lineId:id,lineNumber:p.lineNumber,itemCode:p.itemCode,
          originalUnitCost:p.unitCost,printedInitialAmount:p.printedInitialAmount,printedDiscountSteps:p.printedDiscountSteps,
          ...(Number.isInteger(p.physicalLineNumber)?{physicalLineNumber:p.physicalLineNumber}:{}),storageEquivalentPercents:[p.discount1,p.discount2,p.discount3]}))}:{rows:[]})};
      await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||${JSON.stringify({printedEconomicsReview:marker})}::jsonb
        WHERE "id"=${source.id} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${row.inboxId}`;
    }
    return true;
  }
  if(lines.some(line=>isCarton(line)&&!unitsFor(line)))
    return skip("Το XML περιέχει κιβώτιο χωρίς επιβεβαιωμένα τεμάχια ανά συσκευασία.");
  if(!prepared)return skip("Το XML έχει γραμμές με ελλιπή περιγραφή, μονάδα, ποσότητα, αξίες ή ΦΠΑ.");
  return skip("Τα αθροίσματα των γραμμών XML διαφέρουν από τα σύνολα του παραστατικού.");
}

// 22/12/2026: κανόνας που κρατά «σύνολο τεμαχίων» αντί για «τεμάχια ανά κιβώτιο» (λάθος διόρθωση χειριστή,
// π.χ. 70 κιβ. νερό 24άρι → 70) δεν ξαναμεταφέρεται σε νέα τιμολόγια: όταν η περιγραφή γράφει καθαρά
// τη συσκευασία N και ο αποθηκευμένος αριθμός είναι ποσότητα × N ή ίσος με την ποσότητα εκείνης
// της γραμμής, χρησιμοποιείται το N.
export function sanitizePackMapping(mapping){
  const units=Number(mapping?.unitsPerPackage),n=packSizeFromDescription(mapping?.mappingDescription);
  if(!n||!Number.isInteger(units)||units<=n)return mapping;
  const quantity=Number(mapping.mappingQuantity);
  // Μόνο όταν το επιβεβαιώνει η ποσότητα της ίδιας γραμμής (κανόνας από διόρθωση χειριστή): units = ποσότητα × N ή = ποσότητα.
  const confirmed=Number.isFinite(quantity)&&Math.abs(quantity-1)>1e-9&&quantity>0&&(Math.abs(units-quantity*n)<1e-6||(quantity>1&&Math.abs(units-quantity)<1e-6));
  return confirmed?{...mapping,unitsPerPackage:n,packFactorRepaired:{from:units,to:n}}:mapping;
}

// 27/12/2026 (Λυκόβρυση): η διόρθωση γραμμής του προσωπικού (κανόνας καταστήματος) νικούσε πάντα τον κανόνα του
// προμηθευτή, ακόμη κι όταν εκείνος διορθώθηκε αργότερα, οπότε το λάθος ξαναερχόταν στο επόμενο τιμολόγιο
// (σοκοφρέτα 40 αντί 20). Ισχύει η νεότερη επιβεβαίωση. Αν λείπει ημερομηνία ή το είδος του προμηθευτή δεν είναι
// ενεργό στο κατάστημα, μένει ο κανόνας του καταστήματος, όπως πριν.
export function newestInvoiceMapping(supplierRule,storeRule){
  if(!supplierRule||!storeRule)return storeRule||supplierRule;
  const time=value=>value?new Date(value).getTime():NaN;
  const supplierAt=time(supplierRule.confirmedAt),storeAt=time(storeRule.confirmedAt);
  if(!supplierRule.productId||!(supplierAt>storeAt))return storeRule;
  // Νεότερος κανόνας χωρίς τεμάχια για το ίδιο είδος: κρατάμε τα τεμάχια του καταστήματος.
  return supplierRule.unitsPerPackage==null&&supplierRule.productId===storeRule.productId?storeRule:supplierRule;
}

// Κωδικός χωρίς γράμμα ή ψηφίο (π.χ. «-») δεν δείχνει κάποιο είδος: ο προμηθευτής τον βάζει σε όλες τις γραμμές.
const isRealSupplierCode=code=>/[\p{L}\p{N}]/u.test(String(code??''));

export async function readConfirmedInvoiceMappings(tx,{companyId,storeId,supplierId,supplierCodes:requestedCodes}){
  const supplierCodes=requestedCodes.filter(isRealSupplierCode);
  const mappings = supplierId && supplierCodes.length ? await tx.$queryRaw`
    SELECT m."supplierItemCode",m."unitsPerPackage",sp."productId",m."lastDescription" AS "mappingDescription",m."confirmedAt",
      COALESCE(sp."salePrice",p."salePrice")::float8 AS "salePrice"
    FROM "SupplierProductMapping" m
    LEFT JOIN "Product" p ON p."id"=m."productId" AND p."companyId"=m."companyId" AND p."active"
    LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"
    WHERE m."companyId"=${companyId} AND m."supplierId"=${supplierId}
      AND m."supplierItemCode"=ANY(${supplierCodes}::text[]) AND m."confirmedAt" IS NOT NULL` : [];
  const [auditTable] = supplierId && supplierCodes.length ? await tx.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid=to_regclass('"StoreOperatorAudit"') AND attname='createdAt' AND NOT attisdropped
    ) AS "available"` : [];
  const storeMappings = auditTable?.available ? await tx.$queryRaw`
    SELECT DISTINCT ON (a."details"->'after'->>'supplierCode')
      a."details"->'after'->>'supplierCode' AS "supplierItemCode",
      a."details"->'after'->>'stockUnitsPerInvoiceUnit' AS "unitsPerPackage",
      a."details"->'after'->>'description' AS "mappingDescription",
      a."details"->'after'->>'quantity' AS "mappingQuantity",
      a."createdAt" AS "confirmedAt",
      COALESCE(sp."salePrice",p."salePrice")::float8 AS "salePrice",
      sp."productId"
    FROM "StoreOperatorAudit" a
    JOIN "Product" p ON p."id"=a."details"->'after'->>'productId' AND p."companyId"=a."companyId" AND p."active"
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=a."storeId" AND sp."active"
    WHERE a."companyId"=${companyId} AND a."storeId"=${storeId}
      AND a."eventType"='INVOICE_LINE_CORRECTED' AND a."details"->>'storeMappingConfirmed'='true'
      AND a."details"->>'supplierId'=${supplierId}
      AND (a."details"->'after'->>'supplierCode')=ANY(${supplierCodes}::text[])
    ORDER BY a."details"->'after'->>'supplierCode',a."createdAt" DESC,a."id" DESC` : [];
  const byCode=new Map(mappings.map(mapping=>[mapping.supplierItemCode,mapping]));
  for(const mapping of storeMappings)byCode.set(mapping.supplierItemCode,newestInvoiceMapping(byCode.get(mapping.supplierItemCode),mapping));
  return new Map([...byCode.values()].map(mapping => [mapping.supplierItemCode, sanitizePackMapping(mapping)]));
}
