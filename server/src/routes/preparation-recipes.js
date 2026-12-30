import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {readRecipeCosts} from "../services/recipe-cost.js";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
let ready;
const uid=()=>crypto.randomUUID();
const n=v=>Number(v||0);
const canWrite=req=>req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
async function ensure(){if(ready)return ready;ready=(async()=>{
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationRecipeLine" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"productId" TEXT NOT NULL,"ingredientProductId" TEXT NOT NULL,"quantity" NUMERIC(14,4) NOT NULL DEFAULT 0,"unit" TEXT NOT NULL DEFAULT 'PCS',"automatic" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PreparationRecipeLine_product_idx" ON "PreparationRecipeLine"("companyId","productId")`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationProductModifierGroup" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"productId" TEXT NOT NULL,"groupId" TEXT NOT NULL,"required" BOOLEAN NOT NULL DEFAULT false,"minSelections" INTEGER NOT NULL DEFAULT 0,"maxSelections" INTEGER NOT NULL DEFAULT 1,"sequence" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PreparationProductModifierGroup_key" ON "PreparationProductModifierGroup"("companyId","productId","groupId")`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationModifierConsumption" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"modifierId" TEXT NOT NULL,"ingredientProductId" TEXT NOT NULL,"quantity" NUMERIC(14,4) NOT NULL DEFAULT 0,"unit" TEXT NOT NULL DEFAULT 'PCS',"multiplierMode" TEXT NOT NULL DEFAULT 'FIXED',"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PreparationModifierConsumption_modifier_idx" ON "PreparationModifierConsumption"("companyId","modifierId")`);
 await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PreparationProductSettings" ("companyId" TEXT NOT NULL,"productId" TEXT NOT NULL,"preparationEnabled" BOOLEAN NOT NULL DEFAULT false,"environmentalFee" NUMERIC(14,4) NOT NULL DEFAULT 0,"productionStation" TEXT,"autoPrint" BOOLEAN NOT NULL DEFAULT true,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("companyId","productId"))`);
 })();return ready}
router.use(async(req,res,next)=>{try{await ensure();next()}catch(e){next(e)}});

router.get("/catalog",async(req,res,next)=>{try{const companyId=req.user.companyId;const [groups,ingredients]=await Promise.all([
 prisma.$queryRaw`SELECT g."id",g."description",g."active",COALESCE((SELECT json_agg(json_build_object('id',m."id",'description',m."description",'price',m."price",'sequence',m."sequence",'active',m."active") ORDER BY m."sequence",m."description") FROM "ManagementModifier" m WHERE m."companyId"=${companyId} AND m."groupId"=g."id" AND m."active"=true),'[]') AS "items" FROM "ManagementModifierGroup" g WHERE g."companyId"=${companyId} AND g."active"=true ORDER BY g."description"`,
 prisma.$queryRaw`
  SELECT p."id", p."sku", p."name"
  FROM "Product" p
  WHERE p."companyId"=${companyId} AND p."active"=true
    AND (
      p."sku" LIKE 'MWS-PREP-%'
      OR (p."trackStock"=true AND (p."sku" LIKE 'DB-PREP-%' OR COALESCE(p."salePrice",0)=0))
      OR p."id" IN (SELECT r."ingredientProductId" FROM "PreparationRecipeLine" r WHERE r."companyId"=${companyId})
      OR p."id" IN (SELECT c."ingredientProductId" FROM "PreparationModifierConsumption" c WHERE c."companyId"=${companyId})
    )
  ORDER BY p."name"`
 ]);res.json({groups:groups.map(g=>({...g,items:(g.items||[]).map(m=>({...m,price:n(m.price)}))})),ingredients})}catch(e){next(e)}});

router.get("/products/:productId",async(req,res,next)=>{try{const companyId=req.user.companyId,productId=req.params.productId;const product=(await prisma.$queryRaw`SELECT "id","name","sku" FROM "Product" WHERE "id"=${productId} AND "companyId"=${companyId} LIMIT 1`)[0];if(!product)return res.status(404).json({error:"Δεν βρέθηκε προϊόν."});const cost=(await readRecipeCosts(prisma,{companyId})).items.find(i=>i.productId===productId)||null;const [settings,recipe,groups]=await Promise.all([
 prisma.$queryRaw`SELECT * FROM "PreparationProductSettings" WHERE "companyId"=${companyId} AND "productId"=${productId} LIMIT 1`,
 prisma.$queryRaw`SELECT r.*,p."name" AS "ingredientName",p."sku" AS "ingredientSku" FROM "PreparationRecipeLine" r JOIN "Product" p ON p."id"=r."ingredientProductId" WHERE r."companyId"=${companyId} AND r."productId"=${productId} ORDER BY p."name"`,
 prisma.$queryRaw`SELECT pg.*,g."description" AS "groupName" FROM "PreparationProductModifierGroup" pg JOIN "ManagementModifierGroup" g ON g."id"=pg."groupId" WHERE pg."companyId"=${companyId} AND pg."productId"=${productId} ORDER BY pg."sequence",g."description"`]);res.json({product,cost,settings:settings[0]||{preparationEnabled:false,environmentalFee:0,productionStation:null,autoPrint:true},recipe:recipe.map(x=>({...x,quantity:n(x.quantity)})),groups})}catch(e){next(e)}});

const settingsSchema=z.object({preparationEnabled:z.boolean().default(false),environmentalFee:z.coerce.number().min(0).max(100).default(0),productionStation:z.string().trim().max(120).optional().nullable(),autoPrint:z.boolean().default(true)});
router.put("/products/:productId/settings",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει συνταγές."});const b=settingsSchema.parse(req.body||{});await prisma.$executeRaw`INSERT INTO "PreparationProductSettings" ("companyId","productId","preparationEnabled","environmentalFee","productionStation","autoPrint") VALUES (${req.user.companyId},${req.params.productId},${b.preparationEnabled},${b.environmentalFee},${b.productionStation||null},${b.autoPrint}) ON CONFLICT ("companyId","productId") DO UPDATE SET "preparationEnabled"=EXCLUDED."preparationEnabled","environmentalFee"=EXCLUDED."environmentalFee","productionStation"=EXCLUDED."productionStation","autoPrint"=EXCLUDED."autoPrint","updatedAt"=NOW()`;res.json({ok:true})}catch(e){next(e)}});

const recipeSchema=z.object({ingredientProductId:z.string().min(1),quantity:z.coerce.number().positive(),unit:z.enum(["PCS","GR","ML"]).default("PCS"),automatic:z.boolean().default(true)});
router.post("/products/:productId/recipe",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει συνταγές."});const b=recipeSchema.parse(req.body||{}),id=uid();await prisma.$executeRaw`INSERT INTO "PreparationRecipeLine" ("id","companyId","productId","ingredientProductId","quantity","unit","automatic") VALUES (${id},${req.user.companyId},${req.params.productId},${b.ingredientProductId},${b.quantity},${b.unit},${b.automatic})`;res.status(201).json({id})}catch(e){next(e)}});
router.put("/recipe/:id",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει συνταγές."});const b=recipeSchema.parse(req.body||{});await prisma.$executeRaw`UPDATE "PreparationRecipeLine" SET "ingredientProductId"=${b.ingredientProductId},"quantity"=${b.quantity},"unit"=${b.unit},"automatic"=${b.automatic},"updatedAt"=NOW() WHERE "id"=${req.params.id} AND "companyId"=${req.user.companyId}`;res.json({ok:true})}catch(e){next(e)}});
router.delete("/recipe/:id",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει συνταγές."});await prisma.$executeRaw`DELETE FROM "PreparationRecipeLine" WHERE "id"=${req.params.id} AND "companyId"=${req.user.companyId}`;res.json({ok:true})}catch(e){next(e)}});

const groupSchema=z.object({groupId:z.string().min(1),required:z.boolean().default(false),minSelections:z.coerce.number().int().min(0).max(20).default(0),maxSelections:z.coerce.number().int().min(1).max(20).default(1),sequence:z.coerce.number().int().min(0).max(999).default(0)}).refine(v=>v.maxSelections>=v.minSelections,{message:"Το μέγιστο πρέπει να είναι >= από το ελάχιστο."});
router.post("/products/:productId/groups",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει Modifiers."});const b=groupSchema.parse(req.body||{}),id=uid();await prisma.$executeRaw`INSERT INTO "PreparationProductModifierGroup" ("id","companyId","productId","groupId","required","minSelections","maxSelections","sequence") VALUES (${id},${req.user.companyId},${req.params.productId},${b.groupId},${b.required},${b.minSelections},${b.maxSelections},${b.sequence}) ON CONFLICT ("companyId","productId","groupId") DO UPDATE SET "required"=EXCLUDED."required","minSelections"=EXCLUDED."minSelections","maxSelections"=EXCLUDED."maxSelections","sequence"=EXCLUDED."sequence"`;res.json({ok:true})}catch(e){next(e)}});
router.delete("/products/:productId/groups/:groupId",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει Modifiers."});await prisma.$executeRaw`DELETE FROM "PreparationProductModifierGroup" WHERE "companyId"=${req.user.companyId} AND "productId"=${req.params.productId} AND "groupId"=${req.params.groupId}`;res.json({ok:true})}catch(e){next(e)}});

const consumptionSchema=z.object({ingredientProductId:z.string().min(1),quantity:z.coerce.number().positive(),unit:z.enum(["PCS","GR","ML"]).default("PCS"),multiplierMode:z.enum(["FIXED","MULTIPLIER"]).default("FIXED")});
router.get("/modifiers/:modifierId/consumption",async(req,res,next)=>{try{const rows=await prisma.$queryRaw`SELECT c.*,p."name" AS "ingredientName",p."sku" AS "ingredientSku" FROM "PreparationModifierConsumption" c JOIN "Product" p ON p."id"=c."ingredientProductId" WHERE c."companyId"=${req.user.companyId} AND c."modifierId"=${req.params.modifierId} ORDER BY p."name"`;res.json({rows:rows.map(x=>({...x,quantity:n(x.quantity)}))})}catch(e){next(e)}});
router.post("/modifiers/:modifierId/consumption",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει κατανάλωση Modifier."});const b=consumptionSchema.parse(req.body||{}),existing=await prisma.$queryRaw`SELECT "id" FROM "PreparationModifierConsumption" WHERE "companyId"=${req.user.companyId} AND "modifierId"=${req.params.modifierId} AND "ingredientProductId"=${b.ingredientProductId} LIMIT 1`;if(existing[0])await prisma.$executeRaw`UPDATE "PreparationModifierConsumption" SET "quantity"=${b.quantity},"unit"=${b.unit},"multiplierMode"=${b.multiplierMode},"updatedAt"=NOW() WHERE "id"=${existing[0].id}`;else await prisma.$executeRaw`INSERT INTO "PreparationModifierConsumption" ("id","companyId","modifierId","ingredientProductId","quantity","unit","multiplierMode") VALUES (${uid()},${req.user.companyId},${req.params.modifierId},${b.ingredientProductId},${b.quantity},${b.unit},${b.multiplierMode})`;res.json({ok:true})}catch(e){next(e)}});
router.delete("/modifiers/:modifierId/consumption/:id",async(req,res,next)=>{try{if(!canWrite(req))return res.status(403).json({error:"Μόνο η διαχείριση μπορεί να αλλάζει κατανάλωση Modifier."});await prisma.$executeRaw`DELETE FROM "PreparationModifierConsumption" WHERE "id"=${req.params.id} AND "companyId"=${req.user.companyId} AND "modifierId"=${req.params.modifierId}`;res.json({ok:true})}catch(e){next(e)}});

export default router;
