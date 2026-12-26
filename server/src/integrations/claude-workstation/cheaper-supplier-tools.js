// 23/12/2026 — «Φθηνότερος προμηθευτής» στον Claude (module Claude· χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
export const cheaperSupplierTools = [
  {name: 'mws_cheaper_suppliers', title: 'Φθηνότερος προμηθευτής', readOnly: true,
    description: 'Μόνο ανάγνωση. Είδη που το κατάστημα αγοράζει τώρα ακριβότερα από ό,τι τα έχει πάρει από άλλον προμηθευτή ή από τον ίδιο παλιότερα (τελευταίοι 6 μήνες, κοινή μονάδα από την ελεγμένη σύγκριση προμηθευτών), με ετήσια διαφορά βάσει πωλήσεων. Τα offers ήταν αγορές σε προσφορά (π.χ. 3+1)· ανέφερέ τα χωριστά, δεν είναι μόνιμη διαφορά. Αν ο χρήστης ζητήσει μήνυμα προς προμηθευτή, γράψε ευγενικό κείμενο για να το στείλει ο ίδιος (ο σύνδεσμος δεν στέλνει email σε προμηθευτές). Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Ο Φθηνότερος προμηθευτής είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      if (Object.keys(args || {}).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const request = {method: 'GET', path: '/api/commerce/cheaper-suppliers', query: {storeId: args.storeId}};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)})
        : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Ο Φθηνότερος προμηθευτής δεν διαβάστηκε.'};
      return {ok: true, source: 'Φθηνότερος προμηθευτής MyWorkStation', ...r.data};
    }},
];
