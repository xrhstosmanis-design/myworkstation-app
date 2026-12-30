import {fail} from './errors.js';

// Αναφορά χρήσης του Claude (30/12/2026): μόνο Super Admin.
export const usageTools = [
  {name: 'mws_claude_usage', title: 'Χρήση του Claude από τους πελάτες', readOnly: true,
    description: 'Μόνο Super Admin, μόνο ανάγνωση. Ποιοι χρησιμοποίησαν το Claude, σε ποιο κατάστημα, πόσες αναφορές ζήτησαν, ποιες αλλαγές έγιναν, τι αρνήθηκε το MyWorkStation και τι θέλει προσοχή. Προαιρετικά για ένα κατάστημα. Η συνομιλία των χρηστών δεν φαίνεται.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {storeId: {type: 'string', description: 'Προαιρετικά: ένα κατάστημα'},
      days: {type: 'integer', minimum: 1, maximum: 92, description: 'Τελευταίες ημέρες (προεπιλογή 30)'}}},
    async run(grant, args, ctx) {
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, code: 'MWS_NOT_PERMITTED', reason: 'Μόνο ο διαχειριστής του MyWorkStation βλέπει την αναφορά χρήσης.'};
      if (Object.keys(args).some(k => !['storeId', 'days'].includes(k)) || (args.storeId !== undefined && !/^[A-Za-z0-9_-]{1,180}$/.test(args.storeId)) ||
          (args.days !== undefined && !Number.isInteger(args.days))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!ctx.usageReport) return {ok: false, reason: 'Η αναφορά χρήσης δεν είναι διαθέσιμη.'};
      return {ok: true, ...(await ctx.usageReport({storeId: args.storeId ?? null, days: args.days ?? 30}))};
    }},
];
