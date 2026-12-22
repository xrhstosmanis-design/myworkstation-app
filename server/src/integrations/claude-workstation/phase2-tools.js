import {fail} from './errors.js';
import {n2, athensDay, athensTime, only, period, storeSelector, periodSchema, call, mapLimit, resolveStores, readShifts} from './cash-tools.js';

const athensHour = date => Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', hour: '2-digit', hour12: false}).format(date)) % 24;
const shiftDays = (day, delta) => new Date(Date.parse(day + 'T12:00:00Z') + delta * 86_400_000).toISOString().slice(0, 10);
const weekday = day => new Date(day + 'T12:00:00Z').getUTCDay();

// Health thresholds (documented in the checkpoint).
export const HEALTH = {openShiftHours: 14, zeroSalesMinAverage: 5, zeroSalesAfterHour: 10, silentHours: 3, deviceSilentMinutes: 60};

// Pure evaluation so it can be tested with fixed data.
export function evaluateHealth({today, nowHour, todaySummary, todayHours, history, terminals, devices}) {
  const findings = [];
  const sameWeekday = (history || []).filter(d => d.day !== today && weekday(d.day) === weekday(today));
  const weekdayAverage = sameWeekday.length ? sameWeekday.reduce((s, d) => s + Number(d.sales || 0), 0) / sameWeekday.length : null;
  // New or irregular stores: also compare with the last 7 days (missing days = 0).
  const recent = (history || []).filter(d => d.day < today && d.day >= shiftDays(today, -7));
  const recentAverage = recent.reduce((s, d) => s + Number(d.sales || 0), 0) / 7;
  const average = Math.max(weekdayAverage ?? 0, recentAverage) || (weekdayAverage === null && !recent.length ? null : 0);
  const lastSaleDay = (history || []).filter(d => Number(d.sales) > 0).map(d => d.day).sort().at(-1) || null;
  const salesToday = Number(todaySummary?.sales || 0);
  const lastHour = (todayHours || []).filter(h => Number(h.sales) > 0).reduce((m, h) => Math.max(m, Number(h.hour)), -1);
  if (salesToday === 0 && average !== null && average >= HEALTH.zeroSalesMinAverage && nowHour >= HEALTH.zeroSalesAfterHour)
    findings.push({rule: 'ZERO_SALES_UNUSUAL', severity: 'HIGH', expectedSales: n2(average), lastSaleDay, message: 'Καμία πώληση σήμερα, ενώ συνήθως υπάρχουν (ίδια μέρα εβδομάδας ή τελευταίες 7 ημέρες).'});
  else if (salesToday > 0 && average !== null && average >= HEALTH.zeroSalesMinAverage && lastHour >= 0 && nowHour - lastHour > HEALTH.silentHours)
    findings.push({rule: 'NO_RECENT_SALES', severity: 'MEDIUM', lastSalesHour: lastHour, message: `Καμία πώληση μετά τις ${String(lastHour).padStart(2, '0')}:00.`});
  for (const t of terminals || []) {
    if (t.openSession && t.openSession.hoursOpen > HEALTH.openShiftHours)
      findings.push({rule: 'OPEN_SHIFT_LONG', severity: 'MEDIUM', terminalPos: t.terminalPos, operator: t.openSession.operator, hoursOpen: t.openSession.hoursOpen, message: 'Βάρδια ανοιχτή πάνω από 14 ώρες.'});
    // Evidence not re-reported for 24h is no longer in a retrying queue: do not call it "waiting".
    const o = t.offlineSync || {}, staleFailed = o.staleFailed || 0, stalePending = o.stalePending || 0, stale = staleFailed + stalePending;
    const failed = (o.failed || 0) - staleFailed, pending = (o.pending || 0) - stalePending;
    if (stale > 0) findings.push({rule: 'OFFLINE_SALE_POSSIBLY_LOST', severity: 'MEDIUM', terminalPos: t.terminalPos, count: stale, since: o.oldestStaleAt ?? null, message: 'Παλιές πωλήσεις εκτός σύνδεσης που δεν επιβεβαιώθηκαν ποτέ: πιθανώς χαμένες, χρειάζονται έλεγχο.'});
    if (failed > 0) findings.push({rule: 'OFFLINE_SYNC_FAILED', severity: 'HIGH', terminalPos: t.terminalPos, failed, message: 'Πωλήσεις εκτός σύνδεσης που απέτυχαν να συγχρονιστούν.'});
    else if (pending > 0) findings.push({rule: 'OFFLINE_SYNC_PENDING', severity: 'MEDIUM', terminalPos: t.terminalPos, pending, message: 'Πωλήσεις εκτός σύνδεσης σε αναμονή συγχρονισμού.'});
  }
  // Never-activated terminals are listed but not alerted; short gaps (<60') are normal reporting intervals.
  const salesRecently = lastHour >= 0 && nowHour - lastHour <= HEALTH.silentHours;
  for (const d of devices || []) {
    if (!d.active || !d.lastSeenMs) continue;
    const minutes = Math.round((Date.now() - d.lastSeenMs) / 60_000);
    if (minutes >= HEALTH.deviceSilentMinutes)
      findings.push({rule: 'DEVICE_OFFLINE', severity: salesRecently ? 'MEDIUM' : 'HIGH', terminalPos: d.terminalPos, lastSeenAt: d.lastSeenAt, minutesSilent: minutes,
        message: salesRecently ? 'Το τερματικό δεν αναφέρει κατάσταση, αλλά υπάρχουν πρόσφατες πωλήσεις.' : 'Τερματικό χωρίς επικοινωνία και χωρίς πρόσφατες πωλήσεις.'});
  }
  return {salesToday, revenueToday: n2(todaySummary?.revenue), expectedSales: average === null ? null : n2(average),
    sameWeekdayAverage: weekdayAverage === null ? null : n2(weekdayAverage), last7DaysAverage: n2(recentAverage), lastSaleDay: salesToday > 0 ? today : lastSaleDay,
    lastSalesHour: lastHour >= 0 ? lastHour : null, findings, status: findings.some(f => f.severity === 'HIGH') ? 'ALERT' : findings.length ? 'WARNING' : 'OK'};
}

export const phase2Tools = [
  {name: 'mws_operator_anomalies', title: 'Ασυνήθιστες κινήσεις χειριστών', readOnly: true,
    description: 'Το αποτέλεσμα του module «Ασυνήθιστες Κινήσεις Χειριστών» (αφαιρέσεις ειδών, ακυρώσεις, μειώσεις τιμής, επιστροφές, εκπτώσεις ανά χειριστή, με ενδείξεις). Ιδιοκτήτης, υπεύθυνος, Super Admin. Μόνο όπου το module είναι ενεργό.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to']);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/operator-anomalies', query: {storeId: store.storeId, ...p}});
        if (r.ok) return {store, ...r.data};
        return {store, ok: false, status: r.status, reason: r.status === 403
          ? 'Το module «Ασυνήθιστες Κινήσεις Χειριστών» δεν είναι ενεργό ή ο ρόλος δεν επιτρέπεται.' : 'Το MyWorkStation δεν επέστρεψε στοιχεία.', ...(r.message ? {nativeMessage: r.message} : {})};
      });
      return {ok: true, from: p.from, to: p.to, source: 'Ασυνήθιστες Κινήσεις Χειριστών (module)', stores: out};
    }},
  {name: 'mws_store_health', title: 'Υγεία καταστημάτων', readOnly: true,
    description: 'Εικόνα τώρα για ένα, πολλά ή όλα τα καταστήματα: πωλήσεις σήμερα έναντι του μέσου όρου της ίδιας μέρας τις 4 τελευταίες εβδομάδες (ειδοποίηση για 0 πωλήσεις ή σιωπή >3 ωρών), ανοιχτές βάρδιες ανά τερματικό (ειδοποίηση >14 ωρών), πωλήσεις εκτός σύνδεσης σε αναμονή ή αποτυχία, και για Super Admin η κατάσταση των τερματικών (online/offline).',
    inputSchema: {type: 'object', additionalProperties: false, properties: {...storeSelector}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all']);
      const stores = await resolveStores(grant, ctx, args);
      const now = new Date(), today = athensDay(now), nowHour = athensHour(now);
      const platformStores = grant.kind === 'SUPER_ADMIN' ? await ctx.platform.listStores() : [];
      const out = await mapLimit(stores, 3, async store => {
        const sales = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', query: {storeId: store.storeId, from: today, to: today}});
        const hist = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', query: {storeId: store.storeId, from: shiftDays(today, -28), to: shiftDays(today, -1)}});
        const terminals = [];
        if (grant.kind !== 'STAFF') {
          const recent = await readShifts(grant, ctx, store, {from: shiftDays(today, -7), to: today});
          const names = [...new Set((recent.shifts || []).map(s => s.terminalPos).filter(Boolean))].slice(0, 6);
          for (const terminalPos of names.length ? names : ['MAIN']) {
            const o = await call(grant, ctx, store.storeId, {method: 'GET', path: `/api/cash/stores/${encodeURIComponent(store.storeId)}/overview`, terminalPos});
            if (!o.ok) {terminals.push({terminalPos, available: false}); continue;}
            const open = o.data?.openSession, c = o.data?.offlineSync?.counts || {};
            terminals.push({terminalPos, available: true,
              openSession: open ? {operator: open.openedByName ?? null, openedAt: athensTime(open.openedAt), hoursOpen: n2((Date.now() - Date.parse(open.openedAt)) / 3_600_000)} : null,
              offlineSync: {pending: Number(c.pending || 0), failed: Number(c.failed || 0), stalePending: Number(c.stalePending || 0), staleFailed: Number(c.staleFailed || 0), oldestStaleAt: c.oldestStaleAt ? athensDay(new Date(c.oldestStaleAt)) + ' ' + athensTime(c.oldestStaleAt).split(', ').at(-1) : null}});
          }
        }
        let devices = null;
        const ps = platformStores.find(s => s.storeId === store.storeId);
        if (grant.kind === 'SUPER_ADMIN' && ps) {
          const d = await ctx.native(grant, {method: 'GET', path: `/api/platform/device-operations/companies/${encodeURIComponent(ps.companyId)}/stores/${encodeURIComponent(store.storeId)}/device-health`});
          if (d.ok) devices = (d.data?.devices || []).map(x => ({terminalPos: x.terminalPos, displayName: x.displayName, active: x.active, health: x.health, online: x.online, lastSeenAt: athensTime(x.lastSeenAt), lastSeenMs: x.lastSeenAt ? Date.parse(x.lastSeenAt) : null, neverActivated: !x.lastSeenAt, appRevision: x.appRevision ?? null}));
        }
        if (!sales.ok) return {store: {...store, name: store.name || ps?.storeName || null}, ok: false, status: sales.status, reason: 'Δεν διαβάστηκαν οι πωλήσεις (δικαίωμα ή module).'};
        const health = evaluateHealth({today, nowHour, todaySummary: sales.data?.summary, todayHours: sales.data?.hours,
          history: hist.ok ? hist.data?.daily?.map(d => ({day: String(d.day).slice(0, 10), sales: d.sales})) : [], terminals, devices: devices || []});
        return {store: {storeId: store.storeId, name: store.name || ps?.storeName || null}, ...health, terminals, ...(devices ? {devices} : {})};
      });
      return {ok: true, checkedAt: athensTime(now), today, stores: out,
        summary: {alert: out.filter(s => s.status === 'ALERT').length, warning: out.filter(s => s.status === 'WARNING').length, ok: out.filter(s => s.status === 'OK').length}};
    }},
];
