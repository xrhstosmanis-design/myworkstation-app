import bcrypt from "bcryptjs";

// The Super Admin password has one source: INITIAL_ADMIN_PASSWORD in the hosting
// environment. /auth/change-password refuses SUPER_ADMIN on purpose. Startup used to
// rewrite the hash on every deploy; now it writes only when the password was
// really changed, and then every session opened with the old one stops working.
export async function syncPlatformAdmin(db,{email,password,fullName,companyId}){
  const profile={fullName,role:"SUPER_ADMIN",companyId};
  const existing=await db.user.findUnique({where:{email}});
  if(!existing){
    await db.user.create({data:{email,passwordHash:await bcrypt.hash(password,12),...profile}});
    return "CREATED";
  }
  if(await bcrypt.compare(password,existing.passwordHash)){
    if(Object.entries(profile).some(([key,value])=>existing[key]!==value))await db.user.update({where:{id:existing.id},data:profile});
    return "UNCHANGED";
  }
  const passwordHash=await bcrypt.hash(password,12);
  await db.$transaction([
    db.user.update({where:{id:existing.id},data:{...profile,passwordHash,sessionVersion:{increment:1}}}),
    db.userSession.updateMany({where:{userId:existing.id,revokedAt:null},data:{revokedAt:new Date()}})
  ]);
  return "PASSWORD_CHANGED";
}
