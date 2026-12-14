import {prisma} from '../../prisma.js';
import {authorizePlatformAssistant, createPlatformAssistantSession} from '../../services/platform-assistant-products.js';
import {authorizeOwnerAssistant} from '../../services/owner-assistant-access.js';
import {authorizePlatformSalesStores, authorizeOwnerSalesStores, salesAccessKey} from '../../services/assistant-sales-access.js';
import {salesStoresTool, readAssistantSalesStores} from '../../services/assistant-sales-stores.js';
import {assistantProductTools, readCanonicalOwnerSales} from '../../services/owner-sales-tools.js';
import {readCanonicalOwnerStock} from '../../services/owner-stock-tools.js';
import {reviewedCashTool, readAssistantReviewedCash} from '../../services/assistant-reviewed-cash.js';
import {consumptionTool, readAssistantConsumption} from '../../services/assistant-consumption.js';
import {businessTool, businessModule, readAssistantBusiness} from '../../services/assistant-business-reports.js';
import {parseAssistantSourceRead} from '../../services/assistant-source-read.js';
import {requirePersonnelPackage, PERSONNEL_BASIC} from '../../store-paid-modules.js';
import {readStockAnalysisReport} from '../../routes/kiosk-reports-stock-v3.js';
import {readSalesAnalysisReport} from '../../routes/kiosk-reports-sales-v4.js';
import {salesReportCalendar} from '../../services/sales-report-calendar.js';
import {deny} from './errors.js';

const totalsTool = {name: 'sales_totals', description: 'Πραγματικά σύνολα πωλήσεων ανά εξουσιοδοτημένο κατάστημα για συμπεριλαμβανόμενες ημερομηνίες Ελλάδας. Χρησιμοποίησέ το για γενικό αίτημα πωλήσεων χωρίς είδος. Διαβάζει την κανονική Ανάλυση Πωλήσεων με επιστροφές/ακυρώσεις και δηλώνει τη σημερινή περίοδο ως ανολοκλήρωτη.',
  parameters: {type: 'object', additionalProperties: false, properties: {from: {type: 'string'}, to: {type: 'string'}}, required: ['from', 'to']}};
export const realReadDefinitions = [totalsTool, reviewedCashTool, ...assistantProductTools,
  {...salesStoresTool, parameters: {...salesStoresTool.parameters, properties: {...salesStoresTool.parameters.properties,
    mode: {type: 'string', enum: ['names', 'family', 'category', 'offers', 'all']}}}}, consumptionTool, businessTool];
const same = (a, b) => a.companyId === b.companyId && a.storeId === b.storeId;
const strictSales = input => readSalesAnalysisReport(input, {strictRead: true});

export async function listNativeStores(grant, {db = prisma} = {}) {
  if (grant.platform) {
    const access = await authorizePlatformSalesStores(grant.req, null, true, {db});
    if (access.truncated) deny('MWS_STORE_LIST_LIMIT', 422);
    return access.stores;
  }
  // Only actor identity verified from the original native session reaches SQL.
  const stores = await db.$queryRaw`SELECT s."id" AS "storeId",s."name" AS "storeName",c."id" AS "companyId",c."name" AS "companyName"
    FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"=TRUE
    WHERE s."active"=TRUE AND (c."id"=${grant.user.companyId} OR EXISTS(SELECT 1 FROM "OwnerCompanyAccess" a WHERE a."ownerId"=${grant.user.id} AND a."companyId"=c."id"))
    ORDER BY c."id",s."id" LIMIT 101`;
  if (stores.length > 100) deny('MWS_STORE_LIST_LIMIT', 422);
  return stores;
}

export async function createNativeReadSession(grant, {selection, allStores}, {db = prisma, signal = AbortSignal.timeout(60000),
  platformSessionFactory = createPlatformAssistantSession, platformAccess = authorizePlatformSalesStores,
  ownerAuthorize = authorizeOwnerAssistant, ownerAccess = authorizeOwnerSalesStores, readSales = strictSales} = {}) {
  let selected = selection;
  if (!grant.platform && allStores) {
    const anchor = await db.store.findFirst({where: {companyId: grant.user.companyId, active: true}, select: {id: true}});
    if (!anchor) deny('MWS_OWNER_ANCHOR_REQUIRED', 422);
    selected = {companyId: grant.user.companyId, storeId: anchor.id};
  }
  const req = {...grant.req, params: {...grant.req.params, storeId: selected?.storeId}};
  if (!grant.platform && selected?.companyId !== grant.user.companyId) deny('MWS_NATIVE_COMPANY_SELECTION_REQUIRED', 403);
  const platformSession = grant.platform ? await platformSessionFactory(req, selected, {allStores, signal, readSalesReport: strictSales, readStockReport: input => readStockAnalysisReport(input, {strictRead: true})}) : null;
  const scope = grant.platform ? platformSession.scope : await ownerAuthorize(req, {requiredModules: []});
  const required = new Set(); let access = null, personnel = false;
  const resolveAccess = () => grant.platform ? platformAccess(req, selected, allStores) : ownerAccess(req, allStores);
  const verify = async ({signal: verificationSignal = signal} = {}) => {
    verificationSignal.throwIfAborted();
    if (grant.platform) await platformSession.verify({signal: verificationSignal});
    else {
      const current = await ownerAuthorize(req, {requiredModules: [...required]});
      if (!same(current, scope)) deny('MWS_STORE_CONTEXT_CHANGED');
      if (personnel) {const result = await requirePersonnelPackage(req, scope.storeId, PERSONNEL_BASIC); if (result.store.companyId !== scope.companyId) deny();}
    }
    if (access && salesAccessKey(await resolveAccess()) !== salesAccessKey(access)) deny('MWS_STORE_CONTEXT_CHANGED');
    verificationSignal.throwIfAborted();
  };
  // The original timeout bounds the read, not the five-minute lifetime of its
  // report. Every later export/download gets a new bounded rights check while
  // retaining the original scope, module requirements and store-access snapshot.
  return {verify: () => verify({signal: AbortSignal.timeout(60000)}), async replay(reads) {
    if (!Array.isArray(reads) || reads.length !== 1) deny('MWS_INVALID_READ', 422);
    const raw = reads[0];
    if (raw?.name === 'sales_totals') {
      const args = raw.args;
      if (!args || Object.keys(args).sort().join(',') !== 'from,to' || !/^\d{4}-\d{2}-\d{2}$/.test(args.from) || !/^\d{4}-\d{2}-\d{2}$/.test(args.to)) deny('MWS_INVALID_PERIOD', 422);
      const calendar = salesReportCalendar(args.from, args.to), observed = new Date();
      required.add('INVENTORY'); access = await resolveAccess(); await verify();
      if (access.truncated || access.stores.length > 100) deny('MWS_STORE_LIST_LIMIT', 422);
      const rows = [], stores = [], unavailable = [...access.excluded]; let cents = 0;
      for (const store of access.stores) {
        await verify();
        const report = await readSales({companyId: store.companyId, storeId: store.storeId,
          from: calendar.from, to: calendar.to, calendar, q: null, observedThrough: observed});
        await verify();
        if (report.companyId !== store.companyId || report.storeId !== store.storeId || report.period?.calendarFrom !== args.from || report.period?.calendarTo !== args.to ||
            report.period?.timeZone !== 'Europe/Athens' || report.period?.from !== calendar.from.toISOString() || report.period?.toExclusive !== calendar.to.toISOString() ||
            report.sourceCoverage?.complete !== true || !Array.isArray(report.items) || report.count !== report.items.length ||
            report.items.some(r => r.storeId !== store.storeId) || report.reversalAware !== true || ![report.totalGross, report.totalNet, report.totalVat].every(Number.isFinite)) deny('MWS_INCOMPLETE_SALES_SOURCE', 502);
        const amount = Math.round(report.totalGross * 100); cents += amount;
        if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(cents)) deny('MWS_AMOUNT_LIMIT', 422);
        rows.push({...store, name: 'Σύνολο πωλήσεων', unit: null, salesQuantity: null, grossSales: report.totalGross, netSales: report.totalNet, vatValue: report.totalVat});
        stores.push({...store, result: 'complete', grossSales: report.totalGross, quantities: []});
      }
      await verify();
      return [{kind: 'sales_by_store', source: 'Κανονική Ανάλυση Πωλήσεων', scope: access.scope, mode: 'all', names: [], from: args.from, to: args.to,
        timeZone: 'Europe/Athens', observedAt: observed.toISOString(), asOf: observed.toISOString(), incompletePeriod: calendar.to > observed,
        rows, stores, unavailable, totals: unavailable.length ? null : {grossSales: cents / 100, quantities: []},
        complete: unavailable.length === 0, truncated: false, reversalAware: true, nonFiscal: true, result: rows.length ? 'matched' : 'no_sales'}];
    }
    const read = parseAssistantSourceRead(raw);
    // The legacy daily-cash GET route executes lazy schema initializers. This
    // read-only connector must not invoke it, even through an injected catalog.
    if (read.name === 'cash_details') deny('MWS_READONLY_CASH_SOURCE_REQUIRED', 403);
    if (platformSession) return platformSession.replay([read]);
    if (allStores && read.name !== 'sales_by_store') deny('MWS_SELECTED_STORE_REQUIRED', 422);
    const evidence = [];
    if (read.name === 'sales_by_store') {
      required.add('INVENTORY'); access = await resolveAccess(); await verify();
      evidence.push(await readAssistantSalesStores(read.args, access, {readReport: readSales, verify, signal}));
    } else {
      let result;
      if (read.name === 'sales_by_product') {required.add('INVENTORY'); await verify(); result = await readCanonicalOwnerSales(req, read.args, scope, {signal});}
      if (read.name === 'stock_by_product') {required.add('INVENTORY'); await verify(); result = await readCanonicalOwnerStock(req, read.args, scope, {signal});}
      if (read.name === 'consumption_details') {required.add('INVENTORY'); await verify(); result = await readAssistantConsumption(read.args, scope, {signal});}
      if (read.name === 'business_records') {const module = businessModule(read.args.domain); if (module) required.add(module); else personnel = true; await verify(); result = await readAssistantBusiness(read.args, scope, {signal});}
      if (read.name === 'cash_review') {for (const module of ['CASH_CONTROL', 'STORE_CHAT', 'AI_READER']) required.add(module); await verify(); result = await readAssistantReviewedCash(req, read.args, scope, {signal});}
      if (!result) deny('MWS_INVALID_READ', 422); evidence.push(result);
    }
    await verify(); return evidence;
  }};
}
