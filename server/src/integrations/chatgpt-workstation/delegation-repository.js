import {deny} from './errors.js';

// Dedicated auth records in an explicitly qualified, non-business schema only.
// Do not change search_path or enroll auth records in the store lifecycle.
// Schema provisioning is intentionally absent.
// No native session, store, payment, stock or backup record is written here.
export function createDelegationRepository(db, {now = Date.now} = {}) {
  const bounded = async tx => {
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout='2s'");
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5s'");
  };
  const active = row => row && !row.revokedAt && Number(new Date(row.grantExpiresAt)) > now() &&
    Number(new Date(row.expiresAt)) > now() && row.epoch === row.currentEpoch;
  const tokenRow = async (tx, hash, binding, lock = false) => {
    const query = `SELECT g."id" AS "grantId",g."actorId",g."epoch",a."epoch" AS "currentEpoch",g."identityEnc",g."binding",
      g."expiresAt" AS "grantExpiresAt",g."revokedAt",t."kind",t."usedAt",t."expiresAt"
      FROM "mws_chatgpt_auth"."ChatgptOAuthToken" t JOIN "mws_chatgpt_auth"."ChatgptOAuthGrant" g ON g."id"=t."grantId"
      JOIN "mws_chatgpt_auth"."ChatgptOAuthActor" a ON a."actorId"=g."actorId"
      WHERE t."hash"=$1 AND g."binding"=$2${lock ? ' FOR UPDATE OF g,t' : ''}`;
    return (await tx.$queryRawUnsafe(query, hash, binding))[0] || null;
  };
  const insertTokens = async (tx, grantId, tokens) => {
    for (const token of tokens) await tx.$executeRaw`
      INSERT INTO "mws_chatgpt_auth"."ChatgptOAuthToken" ("hash","grantId","kind","expiresAt")
      VALUES (${token.hash},${grantId},${token.kind},${new Date(token.expiresAt)})`;
  };
  return {
    async cleanup(binding, limit = 1) {
      if (typeof binding !== 'string' || binding.length > 4096 || !Number.isInteger(limit) || limit < 1 || limit > 10) deny('invalid_request', 400);
      return db.$transaction(async tx => {
        await bounded(tx);
        // Never remove active refresh lineage or actor epochs. Cleanup cannot
        // resurrect a grant and never touches native tables or other bindings.
        const grants = await tx.$queryRaw`DELETE FROM "mws_chatgpt_auth"."ChatgptOAuthGrant" WHERE "id" IN (
          SELECT "id" FROM "mws_chatgpt_auth"."ChatgptOAuthGrant" WHERE "binding"=${binding}
            AND ("revokedAt" IS NOT NULL OR "expiresAt"<=${new Date(now())})
          ORDER BY "expiresAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED) RETURNING "id"`;
        const requests = await tx.$queryRaw`DELETE FROM "mws_chatgpt_auth"."ChatgptOAuthRequest" WHERE "id" IN (
          SELECT "id" FROM "mws_chatgpt_auth"."ChatgptOAuthRequest" WHERE "binding"=${binding} AND "expiresAt"<=${new Date(now())}
          ORDER BY "expiresAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED) RETURNING "id"`;
        return {grants: grants.length, requests: requests.length};
      }, {timeout: 10000, maxWait: 2000});
    },
    async saveRequest(request) {
      await db.$transaction(async tx => {
        await bounded(tx);
        // Lock only the dedicated, tiny authorization-request table. Never wait
        // behind another begin and never lock a native business/auth table.
        try {await tx.$executeRawUnsafe('LOCK TABLE "mws_chatgpt_auth"."ChatgptOAuthRequest" IN SHARE ROW EXCLUSIVE MODE NOWAIT');}
        catch {deny('temporarily_unavailable', 503);}
        await tx.$executeRaw`DELETE FROM "mws_chatgpt_auth"."ChatgptOAuthRequest" WHERE "expiresAt"<=${new Date(now())}`;
        const [count] = await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "mws_chatgpt_auth"."ChatgptOAuthRequest" WHERE "binding"=${request.binding}`;
        if (count.count >= 40) deny('temporarily_unavailable', 503);
        await tx.$executeRaw`INSERT INTO "mws_chatgpt_auth"."ChatgptOAuthRequest" ("id","binding","csrfHash","cookieHash","payloadEnc","expiresAt")
          VALUES (${request.id},${request.binding},${request.csrfHash},${request.cookieHash},${request.payloadEnc},${new Date(request.expiresAt)})`;
      }, {timeout: 10000, maxWait: 2000});
    },
    async pendingRequest(id, binding, csrfHash, cookieHash, consume = false) {
      return db.$transaction(async tx => {
        await bounded(tx);
        const condition = [id, binding, csrfHash, cookieHash, new Date(now())];
        const sql = consume ? 'DELETE FROM "mws_chatgpt_auth"."ChatgptOAuthRequest"' : 'SELECT * FROM "mws_chatgpt_auth"."ChatgptOAuthRequest"';
        const rows = await tx.$queryRawUnsafe(sql +
          ' WHERE "id"=$1 AND "binding"=$2 AND "csrfHash"=$3 AND "cookieHash"=$4 AND "expiresAt">$5' + (consume ? ' RETURNING *' : ''), ...condition);
        return rows[0] || null;
      }, {timeout: 10000, maxWait: 2000});
    },
    async exchangeCode(hash, binding, verifierMatches, tokens) {
      return db.$transaction(async tx => {
        await bounded(tx);
        const row = await tokenRow(tx, hash, binding, true);
        if (!active(row) || row.kind !== 'CODE' || row.usedAt) return null;
        await tx.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthToken" SET "usedAt"=${new Date(now())} WHERE "hash"=${hash}`;
        if (!verifierMatches) {
          await tx.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())} WHERE "id"=${row.grantId}`;
          return null;
        }
        if (tokens.some(t => t.expiresAt > Number(new Date(row.grantExpiresAt)) || t.expiresAt <= now())) return null;
        await insertTokens(tx, row.grantId, tokens);
        return row;
      }, {timeout: 10000, maxWait: 2000});
    },
    async actorEpoch(actorId) {
      const rows = await db.$queryRaw`SELECT "epoch" FROM "mws_chatgpt_auth"."ChatgptOAuthActor" WHERE "actorId"=${actorId}`;
      return rows[0]?.epoch ?? 0;
    },
    async create(grant, tokens) {
      return db.$transaction(async tx => {
        await bounded(tx);
        await tx.$executeRaw`INSERT INTO "mws_chatgpt_auth"."ChatgptOAuthActor" ("actorId") VALUES (${grant.actorId}) ON CONFLICT DO NOTHING`;
        const [actor] = await tx.$queryRaw`SELECT "epoch" FROM "mws_chatgpt_auth"."ChatgptOAuthActor" WHERE "actorId"=${grant.actorId} FOR UPDATE`;
        if (actor.epoch !== grant.epoch || grant.expiresAt <= now()) deny('invalid_grant', 400);
        const [count] = await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "mws_chatgpt_auth"."ChatgptOAuthGrant"
          WHERE "actorId"=${grant.actorId} AND "revokedAt" IS NULL AND "expiresAt">${new Date(now())}
            AND EXISTS (SELECT 1 FROM "mws_chatgpt_auth"."ChatgptOAuthToken" t WHERE t."grantId"="ChatgptOAuthGrant"."id"
              AND t."usedAt" IS NULL AND t."expiresAt">${new Date(now())})`;
        if (count.count >= 8) deny('temporarily_unavailable', 503);
        await tx.$executeRaw`INSERT INTO "mws_chatgpt_auth"."ChatgptOAuthGrant" ("id","actorId","epoch","binding","identityEnc","expiresAt")
          VALUES (${grant.grantId},${grant.actorId},${grant.epoch},${grant.binding},${grant.identityEnc},${new Date(grant.expiresAt)})`;
        await insertTokens(tx, grant.grantId, tokens);
      }, {timeout: 10000, maxWait: 2000});
    },
    async lookup(hash, binding) {const row = await tokenRow(db, hash, binding); return active(row) ? row : null;},
    async rotate(hash, binding, tokens) {
      return db.$transaction(async tx => {
        await bounded(tx);
        const row = await tokenRow(tx, hash, binding, true);
        if (!active(row) || row.kind !== 'REFRESH') return null;
        if (row.usedAt) {
          // A genuine used refresh secret proves replay: revoke its whole family.
          await tx.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())} WHERE "id"=${row.grantId}`;
          return null;
        }
        if (tokens.some(t => t.expiresAt > Number(new Date(row.grantExpiresAt)) || t.expiresAt <= now())) return null;
        const [count] = await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "mws_chatgpt_auth"."ChatgptOAuthToken" WHERE "grantId"=${row.grantId}`;
        if (count.count >= 16384) return null;
        await tx.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthToken" SET "usedAt"=${new Date(now())} WHERE "hash"=${hash}`;
        await insertTokens(tx, row.grantId, tokens); return row;
      }, {timeout: 10000, maxWait: 2000});
    },
    async revoke(hash, binding) {
      await db.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())}
        WHERE "binding"=${binding} AND "id" IN (SELECT "grantId" FROM "mws_chatgpt_auth"."ChatgptOAuthToken" WHERE "hash"=${hash})`;
    },
    async disconnect(actorId) {
      await db.$transaction(async tx => {
        await bounded(tx);
        await tx.$executeRaw`INSERT INTO "mws_chatgpt_auth"."ChatgptOAuthActor" ("actorId","epoch") VALUES (${actorId},1)
          ON CONFLICT ("actorId") DO UPDATE SET "epoch"="mws_chatgpt_auth"."ChatgptOAuthActor"."epoch"+1`;
        await tx.$executeRaw`UPDATE "mws_chatgpt_auth"."ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())} WHERE "actorId"=${actorId} AND "revokedAt" IS NULL`;
      }, {timeout: 10000, maxWait: 2000});
    },
  };
}
