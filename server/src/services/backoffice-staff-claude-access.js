// 21/12/2026 (αίτημα ιδιοκτήτη): «όλοι οι συνεργάτες αυτού του καταστήματος» για το δικαίωμα «Χρήση του Claude».
// Αλλάζει ΜΟΝΟ το "claude.use" στις ενεργές εκχωρήσεις του καταστήματος· τα υπόλοιπα δικαιώματα και τα όρια
// (POS / ανάγνωση) μένουν ίδια. Κάθε λογαριασμός παίρνει νέα αναθεώρηση και εγγραφή στο ιστορικό δικαιωμάτων.
// Μόνο Ιδιοκτήτης (ή Super Admin με πρόσβαση υποστήριξης), όπως όλη η διαχείριση Προσωπικού.
import {z} from "zod";
import {authorizeStaffAdmin,auditStaffGrantChange} from "./backoffice-staff-accounts.js";
import {staffError} from "./backoffice-staff-access.js";
import {bindFreshLifecycleRead} from "./store-lifecycle-generation.js";
import {decodeStoredStaffCapabilities,encodeStoredStaffCapabilities} from "./staff-pos-permission-ceiling.js";
import {changeStaffCapability,validStaffCapabilities,claudeUseCapability} from "../../../shared/backoffice-staff.mjs";

const input=z.object({enabled:z.boolean(),userIds:z.array(z.string().min(1).max(200)).max(500).optional()}).strict();

export async function setStoreClaudeAccess(db,user,storeId,body){
  const b=input.parse(body||{});
  if(typeof storeId!=="string"||!storeId||storeId.length>200)throw staffError(400,"STAFF_STORE_INVALID","Μη έγκυρο κατάστημα.");
  return db.$transaction(async tx=>{
    await authorizeStaffAdmin(tx,user);
    const companyId=user.companyId;
    const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;
    if(!store)throw staffError(404,"STAFF_STORE_INVALID","Δεν βρέθηκε ενεργό κατάστημα της εταιρείας.");
    const state=await bindFreshLifecycleRead(tx,{companyId,storeId});
    await tx.$executeRaw`SELECT set_config('mws.lifecycle_generations',${JSON.stringify({[storeId]:state.generation})},true)`;
    const rows=await tx.$queryRaw`SELECT g."userId",g."capabilities",a."revision" FROM "BackofficeStaffGrant" g
      JOIN "BackofficeStaffAccount" a ON a."userId"=g."userId" AND a."companyId"=g."companyId" AND a."active"=true
      WHERE g."companyId"=${companyId} AND g."storeId"=${storeId} AND g."active"=true ORDER BY g."userId" FOR UPDATE OF g,a`;
    const wanted=b.userIds?new Set(b.userIds):null,changed=[],unchanged=[];
    for(const row of rows){
      if(wanted&&!wanted.has(row.userId))continue;
      const decoded=decodeStoredStaffCapabilities(row.capabilities);
      const has=Array.isArray(decoded.capabilities)&&decoded.capabilities.includes(claudeUseCapability);
      if(has===b.enabled){unchanged.push(row.userId);continue}
      const next=changeStaffCapability(decoded.capabilities,claudeUseCapability,b.enabled);
      if(!validStaffCapabilities(next))throw staffError(409,"STAFF_GRANT_INVALID","Τα δικαιώματα ενός συνεργάτη δεν είναι έγκυρα· άνοιξέ τον και έλεγξέ τα.");
      const stored=encodeStoredStaffCapabilities(next,decoded.posPermissionCeiling??null,decoded.backofficeReadDelegationCeiling??[]);
      await tx.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(stored)}::jsonb,"revision"="revision"+1,"updatedAt"=NOW()
        WHERE "userId"=${row.userId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
      await tx.$executeRaw`UPDATE "BackofficeStaffAccount" SET "revision"="revision"+1,"updatedAt"=NOW() WHERE "userId"=${row.userId} AND "companyId"=${companyId}`;
      await auditStaffGrantChange(tx,user,row.userId,"CLAUDE_ACCESS_"+(b.enabled?"GRANTED":"REVOKED"),{storeId,revision:Number(row.revision)+1,bulk:true});
      changed.push(row.userId);
    }
    return {ok:true,storeId,enabled:b.enabled,changed:changed.length,unchanged:unchanged.length,userIds:changed};
  },{timeout:20000});
}
