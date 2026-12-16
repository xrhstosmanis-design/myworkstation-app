import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "./prisma.js";
import { ensurePlatformSchemaOnly } from "./platform-schema-only.js";

const katPilotModules=[
  "CORE",
  "PERSONNEL",
  "SHIFTS",
  "LEAVES",
  "CASH_CONTROL",
  "STORE_MODE",
  "PILOT_REPORT"
];

export async function ensurePlatformSchema(){
  await ensurePlatformSchemaOnly(prisma);

  const company=await prisma.company.findUnique({where:{id:"pilot-company"}});
  if(!company) throw new Error("Δεν βρέθηκε η πιλοτική εταιρεία pilot-company.");

  await prisma.company.update({
    where:{id:company.id},
    data:{
      name:"Κυλικείο ΚΑΤ",
      active:true,
      plan:"PILOT",
      licenseStatus:"PILOT",
      subscriptionStartsAt:company.subscriptionStartsAt||new Date()
    }
  });

  for(const moduleKey of katPilotModules){
    await prisma.companyModule.upsert({
      where:{companyId_moduleKey:{companyId:company.id,moduleKey}},
      update:{active:true},
      create:{companyId:company.id,moduleKey,active:true,notes:"Αρχικό πιλοτικό module ΚΑΤ"}
    });
  }

  const adminEmail=process.env.INITIAL_ADMIN_EMAIL;
  const adminPassword=process.env.INITIAL_ADMIN_PASSWORD;
  if(!adminEmail) throw new Error("Λείπει το INITIAL_ADMIN_EMAIL.");

  const existingAdmin=await prisma.user.findUnique({where:{email:adminEmail}});
  if(existingAdmin){
    await prisma.user.update({
      where:{id:existingAdmin.id},
      data:{fullName:"Χρήστος Μάνης",role:"SUPER_ADMIN",companyId:company.id,mustChangePassword:false}
    });
  }else{
    if(!adminPassword) throw new Error("Λείπει το INITIAL_ADMIN_PASSWORD για δημιουργία Platform Super Admin.");
    await prisma.user.create({
      data:{
        email:adminEmail,
        passwordHash:await bcrypt.hash(adminPassword,12),
        mustChangePassword:false,
        fullName:"Χρήστος Μάνης",
        role:"SUPER_ADMIN",
        companyId:company.id
      }
    });
  }

  const ownerEmail=process.env.KAT_OWNER_EMAIL||"nikirazatou@hotmail.gr";
  const ownerName=process.env.KAT_OWNER_NAME||"Νίκη Ραζάτου";
  const existingOwner=await prisma.user.findUnique({where:{email:ownerEmail}});
  if(existingOwner){
    await prisma.user.update({
      where:{id:existingOwner.id},
      data:{fullName:ownerName,role:"OWNER",companyId:company.id}
    });
  }else{
    const lockedPasswordHash=await bcrypt.hash(crypto.randomBytes(32).toString("hex"),12);
    await prisma.user.create({
      data:{
        email:ownerEmail,
        passwordHash:lockedPasswordHash,
        mustChangePassword:false,
        fullName:ownerName,
        role:"OWNER",
        companyId:company.id
      }
    });
  }

  await prisma.userSession.updateMany({
    where:{expiresAt:{lt:new Date()},revokedAt:null},
    data:{revokedAt:new Date()}
  }).catch(()=>{});

  console.log("Platform schema, MFA, password change, customer licenses and module entitlements bootstrap completed.");
}
