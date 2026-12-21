// Αίτημα ιδιοκτήτη 21/12/2026: η σύνδεση με Claude είναι module ανά κατάστημα (εφάπαξ ενεργοποίηση +
// μηνιαία συνδρομή). Το Claude βλέπει και ενεργεί ΜΟΝΟ σε καταστήματα με ενεργό "CLAUDE_CONNECTOR"
// στο "StorePaidModule" (ενεργό, μέσα στις ημερομηνίες έναρξης/λήξης). Ο Super Admin βλέπει όλα τα
// καταστήματα (απόφαση ιδιοκτήτη). Δεν υπάρχει κληρονομιά από εταιρικό module: η χρέωση είναι ανά κατάστημα.
export const CLAUDE_MODULE_KEY = 'CLAUDE_CONNECTOR';
export const MODULE_INACTIVE_REASON = 'Η σύνδεση με Claude δεν είναι ενεργή σε αυτό το κατάστημα. Ενεργοποιείται ανά κατάστημα από τα module (εφάπαξ ενεργοποίηση + μηνιαία συνδρομή).';

export function rowActive(row, now = new Date()) {
  if (!row?.active) return false;
  const start = row.startsAt ? new Date(row.startsAt) : null, end = row.endsAt ? new Date(row.endsAt) : null;
  if (start && Number.isFinite(start.getTime()) && start > now) return false;
  if (end && Number.isFinite(end.getTime()) && end < now) return false;
  return true;
}

export function createModuleGate({db, now = () => new Date(), ttlMs = 30_000}) {
  const cache = new Map();
  async function enabled(storeIds) {
    const ids = [...new Set(storeIds.filter(id => typeof id === 'string' && id))];
    const out = new Set(), missing = [], t = Date.now();
    for (const id of ids) {const hit = cache.get(id); if (hit && hit.until > t) {if (hit.on) out.add(id);} else missing.push(id);}
    if (missing.length) {
      const [table] = await db.$queryRaw`SELECT to_regclass('"StorePaidModule"')::text AS "name"`;
      const rows = table?.name ? await db.$queryRaw`SELECT "storeId","active","startsAt","endsAt" FROM "StorePaidModule"
        WHERE "moduleKey"=${CLAUDE_MODULE_KEY} AND "storeId"=ANY(${missing}::text[])` : [];
      const at = now(), on = new Set(rows.filter(r => rowActive(r, at)).map(r => r.storeId));
      for (const id of missing) {cache.set(id, {on: on.has(id), until: t + ttlMs}); if (on.has(id)) out.add(id);}
      if (cache.size > 5000) cache.clear();
    }
    return out;
  }
  return {enabled};
}

// Τα storeId που ζητά ένα εργαλείο (storeId ή storeIds).
export function requestedStoreIds(args) {
  const ids = [];
  if (args && typeof args.storeId === 'string') ids.push(args.storeId);
  if (args && Array.isArray(args.storeIds)) for (const id of args.storeIds) if (typeof id === 'string') ids.push(id);
  return ids;
}
