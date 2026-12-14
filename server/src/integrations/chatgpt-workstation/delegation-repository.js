import {deny} from './errors.js';

// Dedicated auth records only. Schema provisioning is intentionally absent.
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
      FROM "ChatgptOAuthToken" t JOIN "ChatgptOAuthGrant" g ON g."id"=t."grantId"
      JOIN "ChatgptOAuthActor" a ON a."actorId"=g."actorId"
      WHERE t."hash"=$1 AND g."binding"=$2${lock ? ' FOR UPDATE OF g,t' : ''}`;
    return (await tx.$queryRawUnsafe(query, hash, binding))[0] || null;
  };
  const insertTokens = async (tx, grantId, tokens) => {
    for (const token of tokens) await tx.$executeRaw`
      INSERT INTO "ChatgptOAuthToken" ("hash","grantId","kind","expiresAt")
      VALUES (${token.hash},${grantId},${token.kind},${new Date(token.expiresAt)})`;
  };
  return {
    async actorEpoch(actorId) {
      const rows = await db.$queryRaw`SELECT "epoch" FROM "ChatgptOAuthActor" WHERE "actorId"=${actorId}`;
      return rows[0]?.epoch ?? 0;
    },
    async create(grant, tokens) {
      return db.$transaction(async tx => {
        await bounded(tx);
        await tx.$executeRaw`INSERT INTO "ChatgptOAuthActor" ("actorId") VALUES (${grant.actorId}) ON CONFLICT DO NOTHING`;
        const [actor] = await tx.$queryRaw`SELECT "epoch" FROM "ChatgptOAuthActor" WHERE "actorId"=${grant.actorId} FOR UPDATE`;
        if (actor.epoch !== grant.epoch || grant.expiresAt <= now()) deny('invalid_grant', 400);
        const [count] = await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "ChatgptOAuthGrant"
          WHERE "actorId"=${grant.actorId} AND "revokedAt" IS NULL AND "expiresAt">${new Date(now())}`;
        if (count.count >= 8) deny('temporarily_unavailable', 503);
        await tx.$executeRaw`INSERT INTO "ChatgptOAuthGrant" ("id","actorId","epoch","binding","identityEnc","expiresAt")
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
          await tx.$executeRaw`UPDATE "ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())} WHERE "id"=${row.grantId}`;
          return null;
        }
        if (tokens.some(t => t.expiresAt > Number(new Date(row.grantExpiresAt)) || t.expiresAt <= now())) return null;
        const [count] = await tx.$queryRaw`SELECT COUNT(*)::int AS count FROM "ChatgptOAuthToken" WHERE "grantId"=${row.grantId}`;
        if (count.count >= 16384) return null;
        await tx.$executeRaw`UPDATE "ChatgptOAuthToken" SET "usedAt"=${new Date(now())} WHERE "hash"=${hash}`;
        await insertTokens(tx, row.grantId, tokens); return row;
      }, {timeout: 10000, maxWait: 2000});
    },
    async revoke(hash, binding) {
      await db.$executeRaw`UPDATE "ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())}
        WHERE "binding"=${binding} AND "id" IN (SELECT "grantId" FROM "ChatgptOAuthToken" WHERE "hash"=${hash})`;
    },
    async disconnect(actorId) {
      await db.$transaction(async tx => {
        await bounded(tx);
        await tx.$executeRaw`INSERT INTO "ChatgptOAuthActor" ("actorId","epoch") VALUES (${actorId},1)
          ON CONFLICT ("actorId") DO UPDATE SET "epoch"="ChatgptOAuthActor"."epoch"+1`;
        await tx.$executeRaw`UPDATE "ChatgptOAuthGrant" SET "revokedAt"=${new Date(now())} WHERE "actorId"=${actorId} AND "revokedAt" IS NULL`;
      }, {timeout: 10000, maxWait: 2000});
    },
  };
}
