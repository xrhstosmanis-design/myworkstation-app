import {randomBytes, createHash} from 'node:crypto';
import {fail} from './errors.js';

const TTL = 30 * 60_000, RESULT_TTL = 24 * 60 * 60_000;

// Two-phase writes. prepare_* stores the exact validated payload and returns
// a preview; only mws_confirm with that id executes it, once. The id is bound
// to the same native user/session/company; a repeated confirm returns the
// first result (never a second draft or payment). Nothing is stored in chat
// text: Claude cannot change the payload between preview and confirm.
export function createConfirmations({now = Date.now} = {}) {
  const pending = new Map();
  const owner = grant => `${grant.identity.userId}:${grant.identity.sessionId}:${grant.identity.companyId}:${grant.kind}`;
  const sweep = () => {for (const [k, v] of pending) if (v.expiresAt <= now()) pending.delete(k);};
  return {
    create(grant, {action, storeId, payload, preview, terminalPos, tool, stores}) {
      sweep();
      if (pending.size >= 2000) fail('temporarily_unavailable', 503);
      const id = 'mwsc_cf_' + randomBytes(18).toString('base64url');
      pending.set(id, {owner: owner(grant), action, storeId, payload, preview, terminalPos: terminalPos || null, tool: tool || null, stores: stores || null, state: 'PENDING', expiresAt: now() + TTL,
        idempotencyKey: 'claude-' + createHash('sha256').update(id).digest('hex').slice(0, 40)});
      return {confirmationId: id, expiresInMinutes: TTL / 60_000};
    },
    async run(grant, id, execute) {
      sweep();
      const item = typeof id === 'string' && /^mwsc_cf_[A-Za-z0-9_-]{24}$/.test(id) && pending.get(id);
      if (!item || item.owner !== owner(grant)) fail('MWS_CONFIRMATION_NOT_FOUND', 404);
      if (item.state === 'DONE') return {...item.result, replay: true};
      if (item.state === 'RUNNING') fail('MWS_CONFIRMATION_RUNNING', 409);
      item.state = 'RUNNING'; // claimed before any await
      try {
        const result = await execute(item);
        item.state = 'DONE'; item.result = result; item.expiresAt = now() + RESULT_TTL;
        return result;
      } catch (error) {
        // Unknown outcome after a native call is never retried blindly.
        item.state = 'DONE'; item.result = {ok: false, outcome: 'UNKNOWN', reason: 'Η ενέργεια δεν επιβεβαιώθηκε. Έλεγξε στο MyWorkStation πριν δοκιμάσεις ξανά με νέα προετοιμασία.'};
        item.expiresAt = now() + RESULT_TTL;
        throw error;
      }
    },
  };
}
