// 26/12/2026 (Παίδων, ισχύει για κάθε κατάστημα): νέο κατάστημα με εκατοντάδες πρόχειρα χωρίς είδος, ενώ οι ίδιοι κωδικοί
// των ίδιων προμηθευτών είναι ήδη αντιστοιχισμένοι σε άλλα καταστήματα. ΜΟΝΟ ΑΝΑΓΝΩΣΗ: προτείνει κάρτα του καταστήματος όταν
// συμφωνούν ΑΦΜ προμηθευτή, κωδικός και κανονικό barcode. Η εγγραφή γίνεται από το υπάρχον /supplier-item-mappings/set.
// Διαβάζει άλλες εταιρείες, άρα μόνο Super Admin, και δεν επιστρέφει ποιο κατάστημα, κόστος ή τιμές.
import {prisma} from "../prisma.js";
import {normalizeSupplierItemCode} from "./supplier-item-mapping-set.js";
import {sizeMismatch,unrelatedCard} from "../../../shared/invoice-card-mismatch.mjs";

// Ο Super Admin μέσα σε κατάστημα έχει token υποστήριξης με role OWNER και isSuperAdmin/platformRole (υπογεγραμμένα στον server).
const superAdmin=user=>user?.role==="SUPER_ADMIN"||user?.platformRole==="SUPER_ADMIN"||user?.isSuperAdmin===true;
const allowed=req=>superAdmin(req.user)&&req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR";
const ID=/^[A-Za-z0-9_-]{1,180}$/,DAY=/^\d{4}-\d{2}-\d{2}$/;

// Μία πρόταση ανά προμηθευτή+κωδικό. Διαφορετικές κάρτες ή τεμάχια από διαφορετικά καταστήματα = χρειάζεται άνθρωπο.
export function classifySuggestions(codes,rows){
  const byKey=new Map();
  for(const row of rows){const key=`${row.supplierId}|${row.code}`;if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(row)}
  const suggestions=[],review=[],missing=[];
  for(const code of codes){
    const base={supplierId:code.supplierId,supplierName:code.supplierName,supplierItemCode:code.code,description:code.description,lines:Number(code.lines)};
    const found=byKey.get(`${code.supplierId}|${code.code}`)||[];
    if(!found.length){missing.push(base);continue}
    const cards=[...new Map(found.map(row=>[row.productId,row.productName]))].map(([productId,product])=>({productId,product}));
    const units=[...new Set(found.map(row=>Number(row.unitsPerPackage)).filter(value=>value>0))];
    const row={...base,...(cards.length===1?cards[0]:{cards}),...(units.length===1?{unitsPerPackage:units[0]}:{})};
    const why=cards.length>1?"DIFFERENT_CARDS":units.length>1?"DIFFERENT_UNITS":sizeMismatch(code.description,cards[0].product)?"SIZE_MISMATCH":unrelatedCard(code.description,cards[0].product)?"UNRELATED_NAME":null;
    if(why)review.push({...row,why,...(units.length>1?{units}:{})});else suggestions.push(row);
  }
  return {suggestions,review,missing};
}

export function createSupplierItemMappingSuggestHandler({db=prisma}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.status(403).json({error:"Μόνο για τον Super Admin."});
    const storeId=String(req.query.storeId||""),from=String(req.query.from||"2000-01-01"),companyId=req.user.companyId;
    if(!ID.test(storeId)||!DAY.test(from)||Number.isNaN(Date.parse(from)))return res.status(400).json({error:"Μη έγκυρο κατάστημα ή ημερομηνία."});
    const [store]=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId} LIMIT 1`;
    if(!store)return res.sendStatus(404);
    const lines=await db.$queryRaw`
      SELECT o."supplierId",s."name" AS "supplierName",REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g') AS "vat",
        l."supplierCode" AS "raw",MIN(l."description") AS "description",COUNT(*)::int AS "lines"
      FROM "PurchaseOrder" o JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId" AND s."active"
      JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
      LEFT JOIN "MyDataInboundDocument" m ON m."companyId"=o."companyId" AND m."storeId"=o."storeId" AND m."rawPayload"->>'mydataDraftOrderId'=o."id"
      WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW'
        AND COALESCE(m."issueDate"::timestamp,o."createdAt"::timestamp)>=${from}::text::timestamp
        AND l."productId" IS NULL AND l."quantity">0 AND NULLIF(TRIM(l."supplierCode"),'') IS NOT NULL
      GROUP BY 1,2,3,4 ORDER BY 2,4 LIMIT 5000`;
    const codes=new Map();
    for(const line of lines){
      const code=normalizeSupplierItemCode(line.raw),key=`${line.supplierId}|${code}`,old=codes.get(key);
      if(old)old.lines+=Number(line.lines);else codes.set(key,{...line,code,lines:Number(line.lines)});
    }
    const known=codes.size?await db.$queryRaw`SELECT "supplierId","supplierItemCode" AS "code" FROM "SupplierProductMapping"
      WHERE "companyId"=${companyId} AND "supplierId"=ANY(${[...new Set([...codes.values()].map(c=>c.supplierId))]}::text[])`:[];
    for(const row of known)codes.delete(`${row.supplierId}|${normalizeSupplierItemCode(row.code)}`);
    const wanted=[...codes.values()],lookup=wanted.filter(c=>c.vat.length===9);
    // Κανονικό barcode μόνο: εσωτερικοί κωδικοί (λιγότερα από 8 ψηφία, ή ζυγιστικά/εσωτερικά 13ψήφια με αρχή 2) διαφέρουν ανά κατάστημα.
    const rows=lookup.length?await db.$queryRaw`
      WITH w AS (SELECT * FROM UNNEST(${lookup.map(c=>c.supplierId)}::text[],${lookup.map(c=>c.vat)}::text[],${lookup.map(c=>c.code)}::text[]) AS w("supplierId","vat","code")),
      src AS (SELECT DISTINCT w."supplierId",w."code",m."productId",m."unitsPerPackage" FROM w
        JOIN "Supplier" s ON REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=w."vat" AND s."companyId"<>${companyId}
        JOIN "SupplierProductMapping" m ON m."companyId"=s."companyId" AND m."supplierId"=s."id" AND m."supplierItemCode"=w."code" AND m."confirmedAt" IS NOT NULL)
      SELECT DISTINCT src."supplierId",src."code",src."unitsPerPackage"::float8 AS "unitsPerPackage",p."id" AS "productId",p."name" AS "productName"
      FROM src JOIN "ProductBarcode" b1 ON b1."productId"=src."productId" AND b1."barcode" ~ '^([0-9]{8}|[0-9]{12}|[013-9][0-9]{12}|[0-9]{14})$'
      JOIN "ProductBarcode" b2 ON b2."barcode"=b1."barcode"
      JOIN "Product" p ON p."id"=b2."productId" AND p."companyId"=${companyId} AND p."active"
      JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"
      LIMIT 20000`:[];
    res.set?.("Cache-Control","private, no-store");
    res.json({ok:true,storeId,from,codes:wanted.length,...classifySuggestions(wanted,rows)});
  }catch(error){next(error)}};
}
