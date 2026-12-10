import {Router} from "express";
import {z} from "zod";
import {Prisma} from "@prisma/client";
import {prisma} from "../prisma.js";
import {companyModuleState} from "../middleware/module-access.js";
import {businessPictureCalendarRange} from "../business-picture-dates.js";
import {salesProductSearch} from "../lib/sales-product-search.js";
import {readOwnerPaymentReport} from "./owner-payments.js";

import {requireStaffGrant} from "../services/backoffice-staff-access.js";
import {centralReportsCapability} from "../../../shared/backoffice-staff.mjs";

const router=Router();
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filters=z.object({from:date,to:date,kind:z.enum(["turnover","expenses","products"]),q:z.string().max(160).optional(),detail:z.literal("products").optional(),storeId:z.string().min(1).max(128).optional()}).strict();

router.get("/",async(req,res,next)=>{
  try{
    const user=req.user;
    const staff=user.staffAccess===true;
    if((!staff&&user.role!=="OWNER")||user.supportContext||user.isSuperAdmin||(!staff&&user.tokenType!=="BACKOFFICE_USER"))
      return res.status(403).json({error:"Η αναφορά είναι διαθέσιμη στον ιδιοκτήτη."});
    const {from,to,kind,q,detail,storeId}=filters.parse(req.query);
    if((detail&&kind!=="products")||(storeId&&!detail))
      return res.status(400).json({error:"Μη έγκυρη επιλογή ανάλυσης."});
    const {from:start,to:end}=businessPictureCalendarRange(from,to);
    if(end-start>367*86400000)
      return res.status(400).json({error:"Επίλεξε έγκυρο διάστημα έως ένα έτος."});
    const search=salesProductSearch(q);
    const checkStore=async storeId=>{
      try{
        const {grant}=await requireStaffGrant(prisma,user,storeId,centralReportsCapability,{
          additionalModules:[kind==="expenses"?"CASH_CONTROL":"INVENTORY"]
        });
        return grant.profile==="MANAGER";
      }catch(error){
        if(error.status===403||error.status===404)return false;
        throw error;
      }
    };
    const companies=staff?await prisma.company.findMany({where:{id:user.companyId,active:true},select:{id:true,name:true}}):await prisma.$queryRaw`
      SELECT c.id,c.name FROM "Company" c JOIN "User" u ON u.id=${user.id} AND u.role='OWNER'
      WHERE c.active AND (c.id=u."companyId" OR EXISTS(SELECT 1 FROM "OwnerCompanyAccess" a WHERE a."ownerId"=u.id AND a."companyId"=c.id))
      ORDER BY c.name,c.id`;
    const rows=[],excluded=[];
    for(const company of companies){
      const state=await companyModuleState(company.id);
      if(!staff&&(!state?.licenseAllowed||!state.activeModules.includes(kind==="expenses"?"CASH_CONTROL":"INVENTORY"))){
        excluded.push(company.name);continue;
      }
      const stores=await prisma.store.findMany({where:{companyId:company.id,active:true,...(storeId?{id:storeId}:{})},select:{id:true,name:true},orderBy:{name:"asc"}});
      const allowed=[];
      for(const store of stores)if(!staff||await checkStore(store.id))allowed.push(store);
      if(!allowed.length)continue;
      const storeIds=allowed.map(store=>store.id);
      let values;
      if(kind==="expenses"){
        const report=await readOwnerPaymentReport(company.id,{from,to},{strictTenant:true});
        if(!report.sourceStatus.ledger){excluded.push(company.name);continue}
        values=report.byStore.map(row=>({storeId:row.storeId,amount:row.expenses}));
      }else if(kind==="turnover"){
        values=await prisma.$queryRaw`SELECT "storeId",SUM("total") AS amount FROM "Sale"
          WHERE "companyId"=${company.id} AND "storeId"=ANY(${storeIds}::text[]) AND status='COMPLETED' AND "occurredAt" BETWEEN ${start} AND ${end} GROUP BY "storeId"`;
      }else{
        values=await prisma.$queryRaw`
          SELECT s."storeId",SUM(l.quantity) AS quantity,SUM(l."lineTotal") AS amount
          ${detail?Prisma.sql`,p.id AS "productId",p.sku,
            COALESCE(p.name,l.description) AS name,
            (SELECT b.barcode FROM "ProductBarcode" b WHERE b."productId"=p.id
              AND b."unitMultiplier"=1 ORDER BY b."createdAt",b.id LIMIT 1) AS barcode`:Prisma.empty}
          FROM "Sale" s JOIN "SaleLine" l ON l."saleId"=s.id
          LEFT JOIN "Product" p ON p.id=l."productId" AND p."companyId"=s."companyId"
          WHERE s."companyId"=${company.id} AND s."storeId"=ANY(${storeIds}::text[]) AND s.status='COMPLETED' AND s."occurredAt" BETWEEN ${start} AND ${end}
            AND (${!search.text} OR TRANSLATE(LOWER(l.description),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like}
              OR TRANSLATE(LOWER(p.name),'άέήίόύώϊΐϋΰς','αεηιουωιιυυσ') LIKE ${search.like}
              OR LOWER(p.sku) LIKE ${search.like}
              OR EXISTS(SELECT 1 FROM "ProductBarcode" b WHERE b."productId"=p.id AND b.barcode LIKE ${search.like}))
          GROUP BY s."storeId"
            ${detail?Prisma.sql`,p.id,p.sku,p.name,COALESCE(p.name,l.description)`:Prisma.empty}`;
      }
      const byStore=new Map();
      for(const value of values){
        if(!byStore.has(value.storeId))byStore.set(value.storeId,[]);
        byStore.get(value.storeId).push(value);
      }
      for(const store of allowed){
        if(staff&&!await checkStore(store.id))continue;
        const valuesForStore=byStore.get(store.id)??[];
        const row={id:store.id,store:store.name,company:company.name,
          amount:valuesForStore.reduce((sum,value)=>sum+Number(value.amount??0),0),
          quantity:valuesForStore.reduce((sum,value)=>sum+Number(value.quantity??0),0)};
        if(detail)row.products=valuesForStore.map(({productId,sku,name,barcode,quantity,amount})=>({
          productId,sku,name,barcode,quantity:Number(quantity),amount:Number(amount)
        }));
        rows.push(row);
      }
    }
    if(staff&&!rows.length)return res.status(403).json({error:"Δεν υπάρχει ενεργό δικαίωμα αναφορών για αυτή την κατηγορία."});
    const total={amount:rows.reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100,quantity:rows.reduce((sum,row)=>sum+row.quantity,0)};
    res.set("Cache-Control","private, no-store").json({rows,total,excluded});
  }catch(error){next(error)}
});
export default router;
