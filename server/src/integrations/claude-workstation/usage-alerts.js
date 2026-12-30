import {permissionName} from './store-controls.js';

// Αίτημα ιδιοκτήτη 30/12/2026: email στον Super Admin όταν ένας χρήστης ζητά επανειλημμένα κάτι που δεν επιτρέπεται
// ή βγάζει μαζικά στοιχεία. Ένα email ανά χρήστη, κατάστημα, λόγο και ημέρα. Δεν κλειδώνει κανέναν και δεν αλλάζει την απάντηση.
export const DENIED_LIMIT = 3, HEAVY_LIMIT = 300;
const HEAVY_STEP = 20;
const line = v => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, 120);

export function createMisuseAlert({db, recipients, send, mark, now = () => new Date(), onError = error => console.error('claude misuse alert', error?.code || error?.message)}) {
  const calls = new Map();
  async function mail(kind, {userId, userName, storeId}, count, what) {
    const day = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Athens'}).format(now()), id = `CLAUDE_${kind}:${userId}:${storeId}:${day}`;
    const to = await recipients();
    if (!to.length || !(await mark(id, {kind, count}))) return false;
    const [store] = await db.$queryRaw`SELECT "name" FROM "Store" WHERE "id"=${storeId} LIMIT 1`;
    try {
      await send({to: to.join(','), subject: `MyWorkStation · Έλεγχος χρήσης Claude · ${line(store?.name) || 'κατάστημα'}`, text: [
        `Χρήστης: ${line(userName) || 'χωρίς όνομα'}`, `Κατάστημα: ${line(store?.name) || storeId}`, '',
        kind === 'DENIED' ? `Ζήτησε ${count} φορές μέσα σε 24 ώρες κάτι που δεν επιτρέπεται${what ? ` (${what})` : ''}. Το MyWorkStation το αρνήθηκε κάθε φορά.`
          : `Έκανε ${count} ζητήσεις σήμερα. Έλεγξε αν βγάζει μαζικά στοιχεία.`, '',
        'Δες αναλυτικά: Platform Admin → κατάστημα → Χρεώσιμα modules → Αναφορά χρήσης του Claude.',
        'Από την ίδια οθόνη μπορείς να κλείσεις διακόπτες. Η πρόσβασή του δεν άλλαξε αυτόματα.'].join('\n')});
      return true;
    } catch (error) {
      // Χωρίς email δεν μετράει ως ειδοποίηση: ξαναδοκιμάζει στην επόμενη αφορμή.
      await db.$executeRaw`DELETE FROM "PlatformAiCreditEvent" WHERE "id"=${id}`;
      throw error;
    }
  }
  async function check({grant, storeId, outcome}) {
    if (!storeId || grant.kind === 'SUPER_ADMIN') return;
    const who = {userId: grant.identity.userId, userName: grant.displayName, storeId};
    if (outcome === 'DENIED') {
      const rows = await db.$queryRaw`SELECT "permission",COUNT(*)::int AS "n" FROM "ClaudeUsageLog"
        WHERE "storeId"=${storeId} AND "userId"=${who.userId} AND "outcome"='DENIED' AND "at">NOW()-INTERVAL '24 hours' GROUP BY 1`;
      const count = rows.reduce((t, r) => t + r.n, 0);
      if (count >= DENIED_LIMIT) await mail('DENIED', who, count, rows.filter(r => r.permission).map(r => permissionName(r.permission)).join(', '));
    }
    // Για τον όγκο ρωτάμε τη βάση μία φορά κάθε λίγες κλήσεις, όχι σε κάθε κλήση.
    const key = `${who.userId}|${storeId}`, n = (calls.get(key) || 0) + 1;
    if (calls.size > 5000) calls.clear();
    calls.set(key, n);
    if (n % HEAVY_STEP) return;
    const [{n: today} = {n: 0}] = await db.$queryRaw`SELECT COUNT(*)::int AS "n" FROM "ClaudeUsageLog" WHERE "storeId"=${storeId} AND "userId"=${who.userId}
      AND "at">=(date_trunc('day',NOW() AT TIME ZONE 'Europe/Athens') AT TIME ZONE 'Europe/Athens')`;
    if (today >= HEAVY_LIMIT) await mail('HEAVY', who, today);
  }
  return {check: input => check(input).catch(onError)};
}
