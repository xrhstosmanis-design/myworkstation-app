import {fail} from './errors.js';
import {n2, only, period, storeSelector, periodSchema, call, mapLimit, resolveStores} from './cash-tools.js';

// Exact UTC instant of 00:00 Europe/Athens on a calendar day (DST-safe).
export function athensMidnight(day) {
  const guess = Date.parse(day + 'T00:00:00Z');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'})
    .formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return new Date(guess - (local - guess)).toISOString();
}
const nextDay = day => new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);

const clock = seconds => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(v => String(v).padStart(2, '0')).join(':');

export function summarizeWorkforce(preview, revenue) {
  const entries = (preview?.entries || []).map(e => ({employee: e.employeeName, paymentType: e.paymentType, workDays: e.workDays ?? 0,
    hours: n2((e.actualSeconds ?? (e.actualMinutes || 0) * 60) / 3600), ...(e.actualSeconds === undefined ? {} : {exactTime: clock(e.actualSeconds)}),
    overtimeHours: n2((e.overtimeMinutes || 0) / 60), hourlyRate: e.hourlyRate ?? null, grossAmount: n2(e.grossAmount), ...(e.holidayPay ? {holidayPay: e.holidayPay} : {}),
    ...(e.deductions ? {alreadyPaid: e.deductions, balance: e.balanceAmount} : {}), ...(e.missingEndCount ? {shiftsWithoutRealEnd: e.missingEndCount} : {})}))
    .sort((a, b) => (b.hours || 0) - (a.hours || 0));
  const totalHours = n2(entries.reduce((s, e) => s + (e.hours || 0), 0));
  const cost = preview?.totalAmount ?? null;
  return {employees: entries, totalHours, payrollCost: cost === null ? null : n2(cost),
    pendingRemunerationCount: preview?.pendingRemunerationCount ?? 0, ...(preview?.totalDeductions === undefined ? {} : {alreadyPaid: preview.totalDeductions, balance: preview.totalBalance, pendingApprovalCount: preview.pendingApprovalCount}), revenue: revenue === null ? null : n2(revenue),
    laborCostPercent: cost !== null && revenue ? n2(cost / revenue * 100) : null,
    revenuePerHour: revenue && totalHours ? n2(revenue / totalHours) : null,
    ...(preview?.note ? {note: preview.note} : {})};
}

export const workforceTools = [
  {name: 'mws_workforce', title: 'Προσωπικό: ώρες, κόστος, % τζίρου', readOnly: true,
    description: 'Ανά κατάστημα και περίοδο (ώρα Ελλάδας, έως 62 ημέρες): ακριβής χρόνος βαρδιών (με δευτερόλεπτα), μικτά, όσα έχει ήδη πάρει (προκαταβολές, ρεπό, υπερωρίες) και υπόλοιπο, υπερωρίες και ημέρες ανά εργαζόμενο από το Workforce (προεπισκόπηση μισθοδοσίας, χωρίς δημιουργία περιόδου), κόστος μισθοδοσίας, τζίρος, κόστος προσωπικού ως % τζίρου και τζίρος ανά ώρα εργασίας. Αν λείπουν αμοιβές εργαζομένων, το κόστος δεν υπολογίζεται.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to']);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      const platformStores = grant.kind === 'SUPER_ADMIN' ? await ctx.platform.listStores() : [];
      const out = await mapLimit(stores, 3, async store => {
        const companyId = grant.kind === 'SUPER_ADMIN' ? platformStores.find(s => s.storeId === store.storeId)?.companyId : grant.identity.companyId;
        if (!companyId) return {store, ok: false, reason: 'Δεν βρέθηκε η εταιρεία του καταστήματος.'};
        const base = `/api/platform/store-modules/companies/${encodeURIComponent(companyId)}/stores/${encodeURIComponent(store.storeId)}/workforce-v2`;
        const preview = await call(grant, ctx, store.storeId, {method: 'GET', path: `${base}/payroll/preview`, maxBytes: 2 << 20,
          query: {from: athensMidnight(p.from), to: athensMidnight(nextDay(p.to))}});
        if (!preview.ok) return {store, ok: false, status: preview.status, reason: preview.status === 403
          ? 'Το Workforce δεν είναι ενεργό ή δεν επιτρέπεται η μισθοδοσία για αυτόν τον ρόλο.' : 'Το MyWorkStation δεν επέστρεψε στοιχεία προσωπικού.', ...(preview.message ? {nativeMessage: preview.message} : {})};
        const sales = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', query: {storeId: store.storeId, ...p}});
        const revenue = sales.ok && sales.data?.summary?.revenue !== undefined ? Number(sales.data.summary.revenue) : null;
        return {store, ...summarizeWorkforce(preview.data, Number.isFinite(revenue) ? revenue : null)};
      });
      return {ok: true, ...p, timeZone: 'Europe/Athens', source: 'Workforce: προεπισκόπηση μισθοδοσίας (δεν δημιουργείται περίοδος)', stores: out};
    }},
];
