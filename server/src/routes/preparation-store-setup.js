import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {readRecipeCosts} from "../services/recipe-cost.js";

// Συνταγές καταστήματος: ποια κάρτα αγοράς αφαιρεί κάθε υλικό, τι περιέχει ένα τεμάχιο, και οι δόσεις ανά ρόφημα.
// «Περιεχόμενο» = γραμμή PreparationRecipeLine με automatic=FALSE (υλικό → κάρτα). Οι δόσεις είναι automatic=TRUE.
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
// Μεγαλύτερο από κάθε RECIPE_PROFILE_VERSION: το αρχικό πρότυπο δεν ξαναγράφει συνταγές που όρισε το κατάστημα.
const OWN_RECIPE_VERSION=1000000;
const UNIT_OF={KG:["GR",1000],LITER:["ML",1000]};
const n=value=>Number(value||0);
const fail=(status,error)=>{throw Object.assign(new Error(error),{status})};
const unit=z.enum(["PCS","GR","ML"]),id=z.string().min(1).max(180);
export const setupSchema=z.object({
  version:z.string().length(64),preview:z.boolean().default(false),
  contents:z.array(z.object({materialProductId:id.nullable(),stockProductId:id,quantity:z.number().min(0).max(1000000),unit}).strict()).max(100).default([]),
  recipes:z.array(z.object({productId:id,lines:z.array(z.object({ingredientProductId:id,quantity:z.number().positive().max(100000),unit}).strict()).min(1).max(30)}).strict()).max(100).default([]),
  // Επιλογές (μέτριος, γλυκός, καστανή ζάχαρη…): τι ξοδεύει η καθεμία. Ποσότητα 0 = δεν ξοδεύει τίποτα.
  modifiers:z.array(z.object({modifierId:id,ingredientProductId:id,quantity:z.number().min(0).max(100000),unit}).strict()).max(100).default([])
}).strict().refine(v=>v.contents.length+v.recipes.length+v.modifiers.length>0,{message:"Δεν δόθηκε αλλαγή."});

export async function readSetup(db,{companyId,storeId}){
  const drinks=await db.$queryRaw`SELECT p."id",p."name",p."sku",(SELECT COUNT(*)::int FROM "StoreProduct" o JOIN "Store" s ON s."id"=o."storeId" AND s."active"=TRUE WHERE o."productId"=p."id" AND o."active"=TRUE AND o."storeId"<>${storeId}) AS "otherStores"
    FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=TRUE
    JOIN "PreparationProductSettings" ps ON ps."companyId"=p."companyId" AND ps."productId"=p."id" AND ps."preparationEnabled"=TRUE
    WHERE p."companyId"=${companyId} AND p."active"=TRUE ORDER BY p."name",p."id"`;
  const ids=drinks.map(x=>x.id);
  const lines=await db.$queryRaw`SELECT r."id",r."productId",r."ingredientProductId",r."quantity",r."unit",i."name" AS "ingredient",i."sku" AS "ingredientSku" FROM "PreparationRecipeLine" r JOIN "Product" i ON i."id"=r."ingredientProductId" WHERE r."companyId"=${companyId} AND r."automatic"=TRUE AND r."productId"=ANY(${ids}::text[]) ORDER BY r."productId",i."name",r."id"`;
  const contents=await db.$queryRaw`SELECT r."id",r."productId" AS "materialProductId",m."name" AS "material",m."sku" AS "materialSku",r."ingredientProductId" AS "stockProductId",c."name" AS "card",c."sku" AS "cardSku",c."unit" AS "cardUnit",r."quantity",r."unit",COALESCE(sp."currentStock",0) AS "currentStock"
    FROM "PreparationRecipeLine" r JOIN "Product" m ON m."id"=r."productId" JOIN "Product" c ON c."id"=r."ingredientProductId"
    JOIN "StoreProduct" sp ON sp."productId"=c."id" AND sp."storeId"=${storeId}
    WHERE r."companyId"=${companyId} AND r."automatic"=FALSE ORDER BY m."name",c."name",r."id"`;
  const materials=await db.$queryRaw`SELECT p."id",p."name",p."sku",p."unit" FROM "Product" p WHERE p."companyId"=${companyId} AND p."active"=TRUE AND (p."sku" LIKE 'MWS-PREP-%' OR p."sku" LIKE 'DB-PREP-%') ORDER BY p."name",p."id"`;
  const version=crypto.createHash("sha256").update(JSON.stringify([
    lines.map(x=>[x.id,x.ingredientProductId,n(x.quantity),x.unit]),contents.map(x=>[x.id,x.materialProductId,x.stockProductId,n(x.quantity),x.unit]).sort()])).digest("hex");
  return {version,materials,
    contents:contents.map(({id:_,...x})=>({...x,selfContent:x.materialProductId===x.stockProductId,quantity:n(x.quantity),currentStock:n(x.currentStock)})),
    drinks:drinks.map(d=>({...d,lines:lines.filter(l=>l.productId===d.id).map(l=>({ingredientProductId:l.ingredientProductId,ingredient:l.ingredient,ingredientSku:l.ingredientSku,quantity:n(l.quantity),unit:l.unit}))}))};
}

async function apply(tx,{companyId,storeId,user,body}){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`preparation-setup:${companyId}`}))`;
  const before=await readSetup(tx,{companyId,storeId});
  if(before.version!==body.version)fail(409,"Οι συνταγές άλλαξαν στο μεταξύ. Διάβασέ τες ξανά.");
  const wanted=[...new Set([...body.contents.flatMap(c=>[c.materialProductId,c.stockProductId]),...body.recipes.flatMap(r=>[r.productId,...r.lines.map(l=>l.ingredientProductId)]),...body.modifiers.map(m=>m.ingredientProductId)].filter(Boolean))];
  const found=new Map((await tx.$queryRaw`SELECT p."id",p."name",p."sku",p."unit",p."active",COALESCE(sp."active",FALSE) AS "here" FROM "Product" p LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} WHERE p."companyId"=${companyId} AND p."id"=ANY(${wanted}::text[])`).map(x=>[x.id,x]));
  const product=pid=>found.get(pid)||fail(422,"Δεν βρέθηκε είδος της συνταγής.");
  const seen=new Set();
  for(const c of body.contents){
    const card=product(c.stockProductId),material=c.materialProductId?product(c.materialProductId):card,key=[material.id,card.id].join("|");
    if(seen.has(key))fail(422,`Διπλό περιεχόμενο: ${card.name}.`);seen.add(key);
    if(material!==card&&!/^(MWS|DB)-PREP-/.test(String(material.sku||"")))fail(422,`Το «${material.name}» δεν είναι γενικό υλικό.`);
    if(c.quantity===0){await tx.$executeRaw`DELETE FROM "PreparationRecipeLine" WHERE "companyId"=${companyId} AND "productId"=${material.id} AND "ingredientProductId"=${card.id} AND "automatic"=FALSE`;continue}
    if(!card.active||!card.here)fail(422,`Η κάρτα «${card.name}» δεν είναι ενεργή στο κατάστημα.`);
    const measured=UNIT_OF[card.unit];
    if(measured&&(c.unit!==measured[0]||c.quantity!==measured[1]))fail(422,`Η κάρτα «${card.name}» μετράει σε ${card.unit}: περιεχόμενο ${measured[1]} ${measured[0]}.`);
    if(!measured&&!["PIECE","PCS","PACKAGE"].includes(card.unit))fail(422,`Η κάρτα «${card.name}» έχει μονάδα ${card.unit} και δεν παίρνει περιεχόμενο.`);
    await tx.$executeRaw`DELETE FROM "PreparationRecipeLine" WHERE "companyId"=${companyId} AND "productId"=${material.id} AND "ingredientProductId"=${card.id} AND "automatic"=FALSE`;
    await tx.$executeRaw`INSERT INTO "PreparationRecipeLine" ("id","companyId","productId","ingredientProductId","quantity","unit","automatic") VALUES (${crypto.randomUUID()},${companyId},${material.id},${card.id},${c.quantity},${c.unit},FALSE)`;
  }
  const contents=(await readSetup(tx,{companyId,storeId})).contents;
  // Ένα γενικό υλικό με δύο κάρτες στο ίδιο κατάστημα δεν αφαιρεί από καμία. Επιτρέπεται μόνο στο γάλα, όπου η κάρτα μπαίνει στη συνταγή.
  for(const c of contents.filter(x=>!x.selfContent&&!/^MWS-PREP-MILK$/.test(x.materialSku||"")))if(contents.filter(x=>x.materialProductId===c.materialProductId&&x.unit===c.unit).length>1)fail(422,`Το υλικό «${c.material}» έχει πάνω από μία κάρτα αγοράς στο κατάστημα.`);
  const drinks=new Map(before.drinks.map(d=>[d.id,d]));
  if(new Set(body.recipes.map(r=>r.productId)).size!==body.recipes.length)fail(422,"Το ίδιο ρόφημα δόθηκε δύο φορές.");
  for(const recipe of body.recipes){
    const drink=drinks.get(recipe.productId);
    if(!drink)fail(422,`Το «${product(recipe.productId).name}» δεν είναι ενεργό ρόφημα παρασκευής στο κατάστημα.`);
    if(drink.otherStores)fail(409,`Το «${drink.name}» πωλείται και σε άλλο κατάστημα με την ίδια συνταγή.`);
    if(new Set(recipe.lines.map(l=>l.ingredientProductId)).size!==recipe.lines.length)fail(422,`Το ίδιο υλικό μπαίνει δύο φορές στο «${drink.name}».`);
    for(const line of recipe.lines){
      const item=product(line.ingredientProductId),general=/^(MWS|DB)-PREP-/.test(String(item.sku||""));
      if(item.id===drink.id||!item.active||(!general&&!item.here))fail(422,`Το υλικό «${item.name}» δεν είναι ενεργό στο κατάστημα.`);
      const measured=UNIT_OF[item.unit];
      const fits=measured?line.unit===measured[0]:["GR","ML"].includes(item.unit)?line.unit===item.unit:line.unit==="PCS"||contents.some(c=>c.stockProductId===item.id&&c.unit===line.unit);
      if(!fits)fail(422,`Η δόση του «${item.name}» στο «${drink.name}» είναι σε ${line.unit}, αλλά η κάρτα δεν μετατρέπεται σε αυτή τη μονάδα.`);
    }
    await tx.$executeRaw`DELETE FROM "PreparationRecipeLine" WHERE "companyId"=${companyId} AND "productId"=${drink.id} AND "automatic"=TRUE`;
    for(const line of recipe.lines)await tx.$executeRaw`INSERT INTO "PreparationRecipeLine" ("id","companyId","productId","ingredientProductId","quantity","unit","automatic") VALUES (${crypto.randomUUID()},${companyId},${drink.id},${line.ingredientProductId},${line.quantity},${line.unit},TRUE)`;
    await tx.$executeRaw`UPDATE "PreparationProductSettings" SET "recipeProfileVersion"=${OWN_RECIPE_VERSION},"updatedAt"=NOW() WHERE "companyId"=${companyId} AND "productId"=${drink.id}`;
  }
  if(new Set(body.modifiers.map(m=>m.modifierId)).size!==body.modifiers.length)fail(422,"Η ίδια επιλογή δόθηκε δύο φορές.");
  const modifiers=[];
  for(const m of body.modifiers){
    const choice=(await tx.$queryRaw`SELECT m."id",m."description",g."description" AS "group" FROM "ManagementModifier" m JOIN "ManagementModifierGroup" g ON g."id"=m."groupId" AND g."companyId"=m."companyId" WHERE m."id"=${m.modifierId} AND m."companyId"=${companyId} AND m."active"=TRUE`)[0]||fail(422,"Δεν βρέθηκε η επιλογή.");
    const item=product(m.ingredientProductId),general=/^(MWS|DB)-PREP-/.test(String(item.sku||"")),measured=UNIT_OF[item.unit];
    if(!item.active||(!general&&!item.here))fail(422,`Το υλικό «${item.name}» δεν είναι ενεργό στο κατάστημα.`);
    const fits=measured?m.unit===measured[0]:["GR","ML"].includes(item.unit)?m.unit===item.unit:m.unit==="PCS"||contents.some(c=>c.stockProductId===item.id&&c.unit===m.unit);
    if(!fits)fail(422,`Η δόση του «${item.name}» στην επιλογή «${choice.description}» είναι σε ${m.unit}, αλλά η κάρτα δεν μετατρέπεται σε αυτή τη μονάδα.`);
    const old=await tx.$queryRaw`SELECT i."name" AS "ingredient",c."quantity"::float8 AS "quantity",c."unit" FROM "PreparationModifierConsumption" c JOIN "Product" i ON i."id"=c."ingredientProductId" WHERE c."companyId"=${companyId} AND c."modifierId"=${choice.id} ORDER BY i."name"`;
    await tx.$executeRaw`DELETE FROM "PreparationModifierConsumption" WHERE "companyId"=${companyId} AND "modifierId"=${choice.id}`;
    if(m.quantity)await tx.$executeRaw`INSERT INTO "PreparationModifierConsumption" ("id","companyId","modifierId","ingredientProductId","quantity","unit","multiplierMode") VALUES (${crypto.randomUUID()},${companyId},${choice.id},${item.id},${m.quantity},${m.unit},'FIXED')`;
    modifiers.push({modifierId:choice.id,name:`${choice.group} · ${choice.description}`,before:old,after:m.quantity?[{ingredient:item.name,quantity:m.quantity,unit:m.unit}]:[]});
  }
  const after=await readSetup(tx,{companyId,storeId}),changed=new Set(body.recipes.map(r=>r.productId));
  const result={version:after.version,contents:after.contents,modifiers,changes:after.drinks.filter(d=>changed.has(d.id)).map(d=>({productId:d.id,name:d.name,before:drinks.get(d.id).lines,after:d.lines}))};
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${companyId},${storeId},${user.id},${user.id},'PREPARATION_SETUP_UPDATED',${JSON.stringify({actorName:user.fullName||user.email||"BackOffice",contentsBefore:before.contents,contents:body.contents,recipes:result.changes,modifiers})}::jsonb)`;
  return result;
}

const PREVIEW=Symbol("preview");
export function createPreparationStoreSetupRouter({db=prisma}={}){
  const router=Router();
  const scope=async req=>{
    if(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role))fail(403,"Μόνο η διαχείριση βλέπει και αλλάζει συνταγές.");
    const store=(await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${req.params.storeId} AND "companyId"=${req.user.companyId} AND "active"=TRUE`)[0]||fail(404,"Δεν βρέθηκε το κατάστημα.");
    return {companyId:req.user.companyId,storeId:store.id,user:req.user};
  };
  const send=(res,next,error)=>error?.name==="ZodError"?res.status(400).json({error:"Μη έγκυρη ρύθμιση συνταγών."}):error?.status?res.status(error.status).json({error:error.message}):next(error);
  router.get("/stores/:storeId/setup",async(req,res,next)=>{try{res.json(await readSetup(db,await scope(req)))}catch(error){send(res,next,error)}});
  // Κόστος από συνταγή: κάθε είδος του καταστήματος με συνταγή, τι κοστίζει κάθε υλικό του και τι λείπει.
  router.get("/stores/:storeId/costs",async(req,res,next)=>{try{
    const bound=await scope(req),result=await readRecipeCosts(db,bound);
    const here=new Set((await db.$queryRaw`SELECT "productId" FROM "StoreProduct" WHERE "storeId"=${bound.storeId} AND "active"=TRUE AND "productId"=ANY(${result.items.map(i=>i.productId)}::text[])`).map(x=>x.productId));
    res.json({...result,items:result.items.filter(i=>here.has(i.productId))});
  }catch(error){send(res,next,error)}});
  router.post("/stores/:storeId/setup",async(req,res,next)=>{try{
    const bound=await scope(req),body=setupSchema.parse(req.body||{});let preview;
    try{
      res.json({ok:true,...await db.$transaction(async tx=>{const result=await apply(tx,{...bound,body});if(body.preview){preview=result;throw PREVIEW}return result},{timeout:30000})});
    }catch(error){if(error!==PREVIEW)throw error;res.json({ok:true,preview:true,...preview})}
  }catch(error){send(res,next,error)}});
  return router;
}
export default createPreparationStoreSetupRouter();
