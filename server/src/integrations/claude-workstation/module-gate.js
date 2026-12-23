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

// Προσωπικό (συνέταιρος/υπεύθυνος κ.λπ.): επιπλέον του module, ο ιδιοκτήτης δίνει ανά χρήστη και κατάστημα
// το δικαίωμα "claude.use" (Ρυθμίσεις Προσωπικού). Χωρίς αυτό το Claude δεν βλέπει το κατάστημα.
export const CLAUDE_USE_CAPABILITY = 'claude.use';
export async function staffClaudeStores(grant, ctx) {
  const me = await ctx.native(grant, {method: 'GET', path: '/api/backoffice-staff/me'});
  if (!me.ok) return new Set();
  return new Set((me.data?.stores || []).filter(s => Array.isArray(s.capabilities) && s.capabilities.includes(CLAUDE_USE_CAPABILITY)).map(s => s.id));
}
// Τα καταστήματα όπου ο χρήστης μπορεί να χρησιμοποιήσει το Claude (για Super Admin: null = όλα).
export async function claudeEnabledFor(grant, ctx, storeIds) {
  if (grant.kind === 'SUPER_ADMIN' || !ctx?.moduleGate) return null;
  const on = await ctx.moduleGate.enabled(storeIds);
  // 23/12/2026: η Βοήθεια Claude είναι για ΟΛΟ το προσωπικό του καταστήματος (απόφαση ιδιοκτήτη)·
  // τα δικαιώματα κάθε ενέργειας τα αποφασίζει ο native έλεγχος του BackOffice, όπως πάντα.
  if (grant.kind !== 'STAFF' || ctx.helpChat === true) return on;
  const allowed = await staffClaudeStores(grant, ctx);
  return new Set([...on].filter(id => allowed.has(id)));
}
export const STAFF_NOT_ALLOWED_REASON = 'Ο ιδιοκτήτης δεν σου έχει δώσει πρόσβαση στο Claude σε αυτό το κατάστημα (Ρυθμίσεις Προσωπικού → «Σύνδεση με Claude»).';
