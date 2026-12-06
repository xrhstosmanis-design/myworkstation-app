import "dotenv/config";
import {readFile} from "node:fs/promises";
import {runLifecycleDemoSeed} from "../src/services/store-lifecycle-demo-seed.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { PrismaClient, UserRole, EmployeeType } from "@prisma/client";

const prisma = new PrismaClient();

const people = [
  ["Αθήνα","Προσωπικό",["MORNING"],5],
  ["Χριστίνα","Προσωπικό",["MORNING","AFTERNOON"],5],
  ["Σίσσυ","Προσωπικό",["MORNING","AFTERNOON"],5],
  ["Λασκώνη","Προσωπικό",["AFTERNOON","NIGHT"],5],
  ["Γαρίνης","Προσωπικό",["NIGHT"],5],
  ["Νικόλ","Delivery",["DELIVERY"],5],
  ["Άννα","Προσωπικό",["MORNING"],5],
  ["Μουτσοπούλου","Προσωπικό",["MORNING","AFTERNOON"],5],
  ["Λευτέρης","Υπεύθυνος",["MANAGER"],5],
  ["Όλγα","Προσωπικό",["AFTERNOON"],5],
  ["Δέσποινα","Προσωπικό",["MORNING","MIDDLE","AFTERNOON"],5]
];

async function main() {
  const seeded=await runLifecycleDemoSeed(prisma,{companyId:"pilot-company",storeId:"kat-store"},async()=>{
  const company = await prisma.company.upsert({
    where: { id: "pilot-company" },
    update: { name:"Κυλικείο ΚΑΤ", active:true, plan:"PILOT" },
    create: { id:"pilot-company", name:"Κυλικείο ΚΑΤ", active:true, plan:"PILOT" }
  });

  const store = await prisma.store.upsert({
    where: { id: "kat-store" },
    update: { name:"Κυλικείο ΚΑΤ", companyId:company.id },
    create: { id:"kat-store", name:"Κυλικείο ΚΑΤ", companyId:company.id, city:"Αθήνα" }
  });

  const shiftData = [
    ["MORNING","Πρωί","06:00","14:00",6],
    ["MIDDLE","Ενδιάμεση","11:00","19:00",1],
    ["AFTERNOON","Απόγευμα","14:00","22:00",2],
    ["NIGHT","Βράδυ","22:00","06:00",1],
    ["DELIVERY","Delivery","06:00","14:00",1],
    ["MANAGER","Υπεύθυνος","07:00","15:00",1]
  ];
  const shifts = {};
  for (const [code,name,startTime,endTime,requiredCount] of shiftData) {
    shifts[code] = await prisma.shiftType.upsert({
      where:{storeId_code:{storeId:store.id,code}},
      update:{name,startTime,endTime,requiredCount},
      create:{storeId:store.id,code,name,startTime,endTime,requiredCount}
    });
  }

  for (const [fullName, position, allowed, maxDaysPerWeek] of people) {
    const existing = await prisma.employee.findFirst({where:{storeId:store.id,fullName}});
    const employee = existing || await prisma.employee.create({
      data:{fullName,position,storeId:store.id,type:EmployeeType.PERMANENT,maxDaysPerWeek,allowSixthDay:true,maxHoursPerWeek:48}
    });
    for (const code of allowed) {
      await prisma.employeeRule.create({
        data:{employeeId:employee.id,shiftTypeId:shifts[code].id,allowed:true,note:"Αρχικός κανόνας"}
      }).catch(()=>{});
    }
  }

  return {company,store};
  });
  const company=seeded.skipped?await prisma.company.findUnique({where:{id:"pilot-company"}}):seeded.value.company;
  if(!company)throw new Error("Δεν υπάρχει η εταιρεία της προστατευμένης εγκατάστασης ΚΑΤ.");
  if(seeded.skipped)console.log("KAT startup demo seed skipped: lifecycle maintenance or previous new start.");

  const email = process.env.INITIAL_ADMIN_EMAIL;
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if(!email || !password) throw new Error("Λείπουν τα INITIAL_ADMIN_EMAIL ή INITIAL_ADMIN_PASSWORD.");

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({
    where:{email},
    update:{passwordHash,fullName:"Χρήστος Μάνης",role:UserRole.SUPER_ADMIN,companyId:company.id},
    create:{email,passwordHash,fullName:"Χρήστος Μάνης",role:UserRole.SUPER_ADMIN,companyId:company.id}
  });

  const katOwnerEmail=process.env.KAT_OWNER_EMAIL||"nikirazatou@hotmail.gr";
  const katOwnerName=process.env.KAT_OWNER_NAME||"Νίκη Ραζάτου";
  const katOwner=await prisma.user.findUnique({where:{email:katOwnerEmail}});
  if(katOwner){
    await prisma.user.update({
      where:{id:katOwner.id},
      data:{fullName:katOwnerName,role:UserRole.OWNER,companyId:company.id}
    });
  }else{
    const lockedPasswordHash=await bcrypt.hash(crypto.randomBytes(32).toString("hex"),12);
    await prisma.user.create({
      data:{email:katOwnerEmail,passwordHash:lockedPasswordHash,fullName:katOwnerName,role:UserRole.OWNER,companyId:company.id}
    });
  }

  // Render uses prisma db push, so apply this SQL-managed catalog on startup.
  const expenseCatalogSql = await readFile(new URL(
    "./migrations/20261206170000_shared_expense_categories/migration.sql", import.meta.url
  ), "utf8");
  await prisma.$transaction(expenseCatalogSql.split(";").map(statement=>statement.trim()).filter(Boolean)
    .map(statement=>prisma.$executeRawUnsafe(statement)));

  console.log(`Platform Super Admin: ${email}`);
  console.log(`KAT customer owner: ${katOwnerEmail}`);
}

main().finally(()=>prisma.$disconnect());
