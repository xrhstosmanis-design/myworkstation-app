import {LabPreviewError} from './preview-core.js';

export const LAB_BINDING = Object.freeze({environment: 'MYWORKSTATION_LAB',
  companyId: 'cmtpopbgk000prhb5qc60zxus', storeId: 'cmtpopbgo000trhb5ng9ytiru'});
const deny = () => { throw new LabPreviewError('LAB_AUTHORITY_REJECTED', 403); };

// Every consent and bearer use rechecks the existing session and actual LAB.
// No schema creation, role assignment or entitlement mutation is performed.
export function createLabAuthority({db, actorId, checkEntitlement, now = Date.now}) {
  if (!actorId || typeof checkEntitlement !== 'function' || typeof db?.userSession?.findUnique !== 'function' ||
      typeof db?.store?.findUnique !== 'function') throw new Error('Invalid LAB authority configuration');
  async function verify(identity) {
    if (!identity || identity.userId !== actorId || typeof identity.sessionId !== 'string' ||
        !Number.isInteger(identity.sessionVersion) || !['OWNER', 'SUPER_ADMIN'].includes(identity.role)) deny();
    const time = now();
    const session = await db.userSession.findUnique({where: {id: identity.sessionId}, include: {user: {select: {
      id: true, role: true, companyId: true, sessionVersion: true, mustChangePassword: true, totpEnabled: true, fullName: true,
    }}}});
    const user = session?.user;
    const expiresAt = new Date(session?.expiresAt ?? 0).getTime();
    if (!session || session.userId !== actorId || user?.id !== actorId || session.revokedAt ||
        !Number.isFinite(expiresAt) || expiresAt <= time || user.sessionVersion !== identity.sessionVersion ||
        user.role !== identity.role || user.mustChangePassword !== false ||
        (user.role === 'SUPER_ADMIN' ? user.totpEnabled !== true : user.companyId !== LAB_BINDING.companyId)) deny();
    const store = await db.store.findUnique({where: {id: LAB_BINDING.storeId}, select: {
      id: true, name: true, active: true, companyId: true, company: {select: {id: true, name: true, active: true}},
    }});
    if (store?.id !== LAB_BINDING.storeId || store.companyId !== LAB_BINDING.companyId || store.active !== true ||
        store.name !== 'ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ' || store.company?.id !== LAB_BINDING.companyId ||
        store.company.name !== 'MYWORKSTATION LAB' || store.company.active !== true ||
        await checkEntitlement(store) !== true || expiresAt <= now()) deny();
    return {identity: {...identity}, expiresAt, displayName: user.fullName || 'Χρήστης MyWorkStation'};
  }
  return {
    verify,
    async fromRequest(user) {
      if (user?.tokenType !== 'BACKOFFICE_USER' || user.id !== actorId || user.staffAccess ||
          user.supportContext || user.ownerCompanyId || !user.sessionId || user.mustChangePassword) deny();
      const role = user.platformRole;
      if (role === 'SUPER_ADMIN' ? user.isSuperAdmin !== true || user.role !== 'OWNER' :
        role !== 'OWNER' || user.isSuperAdmin || user.role !== 'OWNER' || user.companyId !== LAB_BINDING.companyId) deny();
      return verify({userId: user.id, sessionId: user.sessionId, sessionVersion: user.sessionVersion, role});
    },
  };
}
