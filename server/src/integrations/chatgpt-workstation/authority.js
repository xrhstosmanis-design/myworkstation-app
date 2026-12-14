import {deny} from './errors.js';

// Delegate the ORIGINAL first-party bearer to the ORIGINAL auth middleware.
// Never manufacture an Owner/support JWT or accept identity fields from MCP.
export function createWorkstationAuthority({authenticate, db, allowedActorIds, now = Date.now}) {
  const allowed = new Set(allowedActorIds);
  if (!allowed.size || typeof authenticate !== 'function' || !db?.userSession?.findUnique) throw Error('Invalid real-data authority');
  async function fresh(authorization) {
    if (typeof authorization !== 'string' || !/^Bearer \S{1,16000}$/.test(authorization)) deny('MWS_SESSION_REQUIRED', 401);
    const req = {headers: {authorization}, method: 'POST', body: {}, originalUrl: '/api/chatgpt-workstation/session'};
    req.get = name => req.headers[String(name).toLowerCase()];
    try {await new Promise((resolve, reject) => {
      let settled = false;
      const done = error => {if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve();};
      const timer = setTimeout(() => done(Object.assign(Error('MWS_AUTH_UNAVAILABLE'), {status: 503})), 15000);
      const res = {statusCode: 200, status(code) {this.statusCode = code; return this;},
        json() {done(Object.assign(Error('MWS_SESSION_REJECTED'), {status: this.statusCode >= 500 ? 503 : 401})); return this;}};
      try {Promise.resolve(authenticate(req, res, done)).catch(done);} catch (error) {done(error);}
    });} catch (error) {deny(error.status >= 400 && error.status < 500 ? 'MWS_SESSION_REVOKED' : 'MWS_AUTH_UNAVAILABLE', error.status >= 400 && error.status < 500 ? 401 : 503);}
    const user = req.user;
    if (!user || !allowed.has(user.id) || user.tokenType !== 'BACKOFFICE_USER' || user.staffAccess || user.supportContext ||
        !user.sessionId || user.mustChangePassword || !['OWNER', 'SUPER_ADMIN'].includes(user.role)) deny();
    const session = await db.userSession.findUnique({where: {id: user.sessionId}, include: {user: {select: {
      id: true, role: true, companyId: true, sessionVersion: true, mustChangePassword: true, totpEnabled: true, fullName: true,
    }}}});
    const actor = session?.user, sessionExpiresAt = Number(new Date(session?.expiresAt ?? 0));
    // Native UI refresh may extend the persisted session, but cannot extend
    // the original delegated JWT. Never advertise or issue past either bound.
    const expiresAt = Math.min(sessionExpiresAt, Number.isFinite(user.exp) ? user.exp * 1000 : sessionExpiresAt);
    const platform = actor?.role === 'SUPER_ADMIN' && user.isSuperAdmin === true && user.platformRole === 'SUPER_ADMIN' && actor.totpEnabled === true;
    const owner = actor?.role === 'OWNER' && user.role === 'OWNER' && !user.isSuperAdmin && user.platformRole !== 'SUPER_ADMIN';
    if (!session || session.userId !== user.id || actor?.id !== user.id || session.revokedAt || !Number.isFinite(expiresAt) ||
        expiresAt <= now() || actor.sessionVersion !== user.sessionVersion || actor.mustChangePassword || (!platform && !owner)) deny('MWS_SESSION_REVOKED', 401);
    return {req, user, platform, expiresAt, displayName: actor.fullName || 'Χρήστης MyWorkStation',
      identity: {userId: user.id, sessionId: user.sessionId, sessionVersion: user.sessionVersion,
        platform, authorization}};
  }
  return {
    async fromRequest(req) {return fresh(req?.headers?.authorization);},
    async verify(identity) {
      const current = await fresh(identity?.authorization);
      if (['userId', 'sessionId', 'sessionVersion', 'platform'].some(k => current.identity[k] !== identity[k])) deny('MWS_CONTEXT_CHANGED', 401);
      return current;
    },
  };
}
