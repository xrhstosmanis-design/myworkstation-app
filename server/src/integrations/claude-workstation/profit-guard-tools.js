// 23/12/2026 — «Φύλακας κέρδους» στον Claude (μόνο με το module· Claude-only, χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
export const profitGuardTools = [
  {name: 'mws_profit_guard', title: 'Φύλακας κέρδους', readOnly: true,
    description: 'Μόνο ανάγνωση. Είδη ενός καταστήματος που ακρίβυναν στην αγορά (τιμολόγια τελευταίων ημερών): κόστος πριν/μετά, λιανική, περιθώριο πριν/μετά, απώλεια ανά μήνα με τις πωλήσεις 30 ημερών και προτεινόμενη λιανική που κρατά το προηγούμενο περιθώριο (στρογγυλοποίηση στα 5 λεπτά). Για εφαρμογή: mws_prepare_product_update με salePrice = suggestedRetail για τα είδη που θα επιλέξει ο χρήστης, μετά mws_confirm μόνο με ρητό ναι. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {
      storeId: {type: 'string'}, days: {type: 'integer', minimum: 1, maximum: 90, description: 'Διάστημα αυξήσεων (προεπιλογή 14)'},
      all: {type: 'boolean', description: 'Και είδη με μικρή επίπτωση ή ήδη αυξημένη λιανική'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Ο Φύλακας κέρδους είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      const extra = Object.keys(args || {}).filter(k => !['storeId', 'days', 'all'].includes(k));
      if (extra.length || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const query = {storeId: args.storeId, days: Number.isInteger(args.days) ? Math.min(Math.max(args.days, 1), 90) : 14, all: args.all === true ? 'true' : undefined};
      const request = {method: 'GET', path: '/api/commerce/profit-guard', query};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)}) : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Ο Φύλακας κέρδους δεν διαβάστηκε.'};
      return {ok: true, source: 'Φύλακας κέρδους MyWorkStation', ...r.data};
    }},
];
