// Νέα είδη από τα πρόχειρα τιμολόγια ενός άδειου ή νέου καταστήματος (εντολή ιδιοκτήτη 29/12/2026): προμηθευτές, είδη ΧΩΡΙΣ barcode,
// κωδικοί προμηθευτών και σύνδεση των γραμμών, σε μία κίνηση. Δεν αγγίζει απόθεμα, ποσά ή κατάσταση τιμολογίου.
import crypto from "node:crypto";
import {invoiceIssuerName} from "../mydata-xml.js";
import {itemCode,parseRules,planProducts,vatDepartmentFor} from "./products-from-drafts-plan.js";

const refuse=(status,message)=>Object.assign(new Error(message),{status});
const vatOf=v=>String(v||"").replace(/^(?:EL|GR)/i,"").replace(/\D/g,"");
// Οι πίνακες περνούν στη βάση ως κείμενο (κενό = NULL), για ίδιο τύπο σε κάθε στοιχείο.
const text=v=>v==null?"":String(v);
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");

async function buildPlan(tx,{companyId,storeId,content}){
  const rules=parseRules(content);
  const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId}`;
  if(!store)throw refuse(404,"Δεν βρέθηκε το κατάστημα.");
  // Μόνο πρόχειρα που έφτιαξε το myDATA: ο εκδότης και το ΑΦΜ του είναι τα επίσημα.
  const orders=await tx.$queryRaw`SELECT o."id",o."supplierId",o."invoiceNumber",m."id" AS "inboundId",m."issuerVat",m."invoiceType",m."issueDate"::text AS "issueDate"
    FROM "PurchaseOrder" o JOIN "MyDataInboundDocument" m ON m."companyId"=o."companyId" AND m."storeId"=o."storeId" AND m."rawPayload"->>'mydataDraftOrderId'=o."id"
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW' ORDER BY o."id"`;
  const orderBy=new Map();for(const o of orders)if(/^\d{9}$/.test(vatOf(o.issuerVat)))orderBy.set(o.id,{...o,vat:vatOf(o.issuerVat)});
  const vats=[...new Set([...orderBy.values()].map(o=>o.vat))].sort();

  const known=await tx.$queryRaw`SELECT "id","companyId","name","taxId","active" FROM "Supplier" WHERE "taxId"=ANY(${vats}::text[]) ORDER BY "createdAt","id"`;
  const own=new Map(known.filter(s=>s.companyId===companyId).map(s=>[s.taxId,s])),skipped=[],suppliers=new Map();
  const missing=vats.filter(v=>!own.has(v)),sample=new Map();
  for(const o of orderBy.values())if(missing.includes(o.vat)&&!sample.has(o.vat))sample.set(o.vat,o.inboundId);
  const xmls=sample.size?await tx.$queryRaw`SELECT "id","rawPayload"->>'xml' AS "xml" FROM "MyDataInboundDocument" WHERE "id"=ANY(${[...sample.values()]}::text[])`:[];
  const xmlBy=new Map(xmls.map(x=>[x.id,x.xml]));
  for(const vat of vats){
    const mine=own.get(vat);
    if(mine){if(mine.active)suppliers.set(vat,{id:mine.id,name:mine.name,isNew:false});else skipped.push(`${mine.name} (${vat}): ανενεργός προμηθευτής`);continue}
    const name=(known.find(s=>s.taxId===vat&&s.active)?.name||invoiceIssuerName(xmlBy.get(sample.get(vat)))||"").replace(/\s+/g," ").trim().slice(0,180);
    if(name)suppliers.set(vat,{id:null,name,isNew:true});else skipped.push(`ΑΦΜ ${vat}: το myDATA δεν γράφει επωνυμία`);
  }
  // Πρόχειρο που έχει ήδη άλλον προμηθευτή μένει όπως είναι.
  const usable=[...orderBy.values()].filter(o=>suppliers.has(o.vat)&&(!o.supplierId||o.supplierId===suppliers.get(o.vat).id));
  const assign=usable.filter(o=>!o.supplierId),goods=usable.filter(o=>/^1\./.test(o.invoiceType||"")).map(o=>o.id);
  const rows=goods.length?await tx.$queryRaw`SELECT "id","orderId","supplierCode","description","quantity"::float8 AS "quantity","netAmount"::float8 AS "netAmount","exciseTotal"::float8 AS "exciseTotal",
      "grossAmount"::float8 AS "grossAmount","vatRate"::float8 AS "vatRate","invoiceUnit","stockUnitsPerInvoiceUnit"::float8 AS "stockUnitsPerInvoiceUnit"
    FROM "PurchaseOrderLine" WHERE "orderId"=ANY(${goods}::text[]) AND "productId" IS NULL AND "resolutionStatus"<>'INFO' AND "ocrLineType"='PRODUCT' ORDER BY "id"`:[];
  // Κωδικός που έχει ήδη κάρτα εδώ δεν ξαναφτιάχνεται· τον πιάνουν οι αποθηκευμένες αντιστοιχίσεις.
  const existing=new Set((await tx.$queryRaw`SELECT s."taxId",m."supplierItemCode" FROM "SupplierProductMapping" m JOIN "Supplier" s ON s."id"=m."supplierId" WHERE m."companyId"=${companyId} AND s."taxId" IS NOT NULL`).map(m=>`${m.taxId}|${itemCode(m.supplierItemCode)}`));
  let alreadyMapped=0;
  const lines=rows.map(l=>({...l,vat:orderBy.get(l.orderId).vat,issueDate:orderBy.get(l.orderId).issueDate}))
    .filter(l=>{const hit=existing.has(`${l.vat}|${itemCode(l.supplierCode)}`);if(hit)alreadyMapped++;return !hit});

  // Τιμές και τεμάχια από τα άλλα καταστήματα: ίδιο ΑΦΜ και ίδιος κωδικός.
  const hintRows=await tx.$queryRaw`SELECT s."taxId",m."supplierItemCode",m."unitsPerPackage"::float8 AS "unitsPerPackage",p."id" AS "productId",p."vatRate"::float8 AS "vatRate",
      COALESCE((SELECT sp."salePrice" FROM "StoreProduct" sp WHERE sp."productId"=p."id" AND sp."active"=true AND sp."salePrice">0 ORDER BY sp."updatedAt" DESC,sp."id" LIMIT 1),p."salePrice")::float8 AS "salePrice"
    FROM "SupplierProductMapping" m JOIN "Supplier" s ON s."id"=m."supplierId" JOIN "Product" p ON p."id"=m."productId" AND p."active"=true
    WHERE m."companyId"<>${companyId} AND s."taxId"=ANY(${vats}::text[]) ORDER BY m."id"`;
  const bars=hintRows.length?await tx.$queryRaw`SELECT "productId","barcode" FROM "ProductBarcode" WHERE "productId"=ANY(${[...new Set(hintRows.map(h=>h.productId))]}::text[]) ORDER BY "barcode"`:[];
  const barBy=new Map();for(const b of bars){if(!barBy.has(b.productId))barBy.set(b.productId,[]);barBy.get(b.productId).push(b.barcode)}
  const hints=new Map();
  for(const h of hintRows){const k=`${h.taxId}|${itemCode(h.supplierItemCode)}`;if(!hints.has(k))hints.set(k,[]);hints.get(k).push({...h,barcodes:barBy.get(h.productId)||[]})}

  const taxonomy={categories:await tx.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "id"`,
    subcategories:await tx.$queryRaw`SELECT "id","name","categoryId" FROM "ProductSubcategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "id"`};
  const departments=await tx.$queryRaw`SELECT "id","description","vatRate"::float8 AS "vatRate" FROM "ManagementVatDepartment" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "id"`;
  const plan=planProducts({lines,hints,rules,taxonomy}),noVat=new Set();
  for(const c of plan.cards){c.vatDepartmentId=vatDepartmentFor(departments,c.vatRate,c.category)?.id||null;if(!c.vatDepartmentId)noVat.add(c.vatRate)}
  if(noVat.size)throw refuse(409,`Λείπει τμήμα ΦΠΑ στο κατάστημα για: ${[...noVat].join("%, ")}%`);

  const fingerprint=hash({assign:assign.map(o=>[o.id,o.vat]),suppliers:[...suppliers],expenses:plan.expenses.map(e=>e.lineId),
    cards:plan.cards.map(c=>[c.name,c.vatRate,c.categoryId,c.subcategoryId,c.vatDepartmentId,c.salePrice,c.costPrice,c.groups.map(g=>[g.vat,g.code,g.units,g.assign])])});
  const expense=new Map();for(const e of plan.expenses){if(!expense.has(e.orderId))expense.set(e.orderId,[]);expense.get(e.orderId).push(e.description)}
  const added=[...suppliers].filter(([v,s])=>s.isNew&&assign.some(o=>o.vat===v)),free=plan.cards.filter(c=>!c.salePrice),byCategory={};
  for(const c of plan.cards){const k=c.category||"ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ";byCategory[k]=(byCategory[k]||0)+1}
  const linked=plan.cards.reduce((n,c)=>n+c.groups.reduce((m,g)=>m+g.assign.length,0),0);
  const summary={drafts:orders.length,draftsGetSupplier:assign.length,newSuppliers:added.length,newSupplierNames:added.map(([v,s])=>`${s.name} (${v})`),
    products:plan.cards.length,withPrice:plan.cards.length-free.length,withoutPrice:free.length,withoutPriceSample:free.slice(0,20).map(c=>c.name),byCategory,
    supplierCodes:plan.cards.reduce((n,c)=>n+c.groups.filter(g=>g.code).length,0),linesLinked:linked,linesAlreadyMapped:alreadyMapped,linesUnreadable:lines.length-linked-plan.expenses.length,
    packagesWithoutUnits:plan.packWithoutUnits.length,packagesWithoutUnitsSample:[...new Set(plan.packWithoutUnits.map(p=>p.description))].slice(0,20),
    expenseDrafts:[...expense].map(([orderId,d])=>({orderId,supplier:suppliers.get(orderBy.get(orderId).vat).name,number:orderBy.get(orderId).invoiceNumber,date:orderBy.get(orderId).issueDate,items:d.slice(0,3)})),skippedSuppliers:skipped};
  return {summary,fingerprint,internal:{plan,assign,suppliers}};
}

export async function productsFromDrafts(prisma,{companyId,storeId,content,fingerprint=null,preview=true,actorId=null,actorName=null}){
  if(!preview&&!fingerprint)throw refuse(400,"Λείπει η προεπισκόπηση.");
  const audit=preview?null:await import("../kiosk-report-audit.js");
  if(!preview)await audit.ensureKioskReportAuditSchema();
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('lock_timeout','10s',true),set_config('statement_timeout','120s',true)`;
    if(!preview){
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":product-sku"}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":supplier-item-mapping"}))`;
      await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='NEW' ORDER BY "id" FOR UPDATE`;
    }
    const built=await buildPlan(tx,{companyId,storeId,content}),{plan,assign,suppliers}=built.internal;
    if(preview)return {ok:true,preview:true,...built.summary,fingerprint:built.fingerprint};
    if(built.fingerprint!==fingerprint)throw refuse(409,"Τα πρόχειρα άλλαξαν μετά την προεπισκόπηση. Δεν έγινε τίποτα· χρειάζεται νέα προεπισκόπηση.");
    if(!plan.cards.length&&!assign.length)throw refuse(409,"Δεν υπάρχει τίποτα να γίνει.");

    const used=new Set([...assign.map(o=>o.vat),...plan.cards.flatMap(c=>c.groups.map(g=>g.vat))]),fresh=[...suppliers].filter(([v,s])=>s.isNew&&used.has(v));
    for(const [,s] of fresh)s.id=crypto.randomUUID();
    if(fresh.length)await tx.$executeRaw`INSERT INTO "Supplier" ("id","companyId","name","taxId") SELECT x.i,${companyId},x.n,x.v
      FROM unnest(${fresh.map(([,s])=>s.id)}::text[],${fresh.map(([,s])=>s.name)}::text[],${fresh.map(([v])=>v)}::text[]) AS x(i,n,v)`;
    if(assign.length){
      const ids=assign.map(o=>o.id),sup=assign.map(o=>suppliers.get(o.vat).id);
      await tx.$executeRaw`UPDATE "PurchaseOrder" o SET "supplierId"=x.s,"updatedAt"=NOW() FROM unnest(${ids}::text[],${sup}::text[]) AS x(i,s) WHERE o."id"=x.i AND o."companyId"=${companyId} AND o."supplierId" IS NULL`;
      await tx.$executeRaw`UPDATE "PurchaseDocument" d SET "supplierId"=x.s,"updatedAt"=CURRENT_TIMESTAMP FROM unnest(${ids}::text[],${sup}::text[]) AS x(i,s) JOIN "PurchaseOrder" o ON o."id"=x.i
        WHERE (d."purchaseOrderId"=o."id" OR d."id"=o."sourceDocumentId") AND d."companyId"=${companyId} AND d."status"='DRAFT' AND d."supplierId" IS NULL`;
    }
    const cards=plan.cards;
    if(cards.length){
      const [{next}]=await tx.$queryRaw`SELECT (COALESCE(MAX(CASE WHEN "sku" ~ '^[0-8]?[0-9]{1,6}$' THEN "sku"::bigint END),10000)+1)::float8 AS "next" FROM "Product" WHERE "companyId"=${companyId}`;
      cards.forEach((c,i)=>{c.id=crypto.randomUUID();c.sku=String(next+i)});
      const col=f=>cards.map(c=>text(f(c)));
      await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","sku","name","categoryId","subcategoryId","vatDepartmentId","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active")
        SELECT x.i,${companyId},x.k,x.n,NULLIF(x.c,''),NULLIF(x.u,''),x.d,'PIECE',x.v::numeric,true,x.p::numeric,x.t::numeric,true,true FROM unnest(${col(c=>c.id)}::text[],${col(c=>c.sku)}::text[],${col(c=>c.name)}::text[],${col(c=>c.categoryId)}::text[],${col(c=>c.subcategoryId)}::text[],
          ${col(c=>c.vatDepartmentId)}::text[],${col(c=>c.vatRate)}::text[],${col(c=>c.salePrice)}::text[],${col(c=>c.costPrice)}::text[]) AS x(i,k,n,c,u,d,v,p,t)`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active")
        SELECT x.s,${storeId},x.i,x.p::numeric,0,true FROM unnest(${col(()=>crypto.randomUUID())}::text[],${col(c=>c.id)}::text[],${col(c=>c.salePrice)}::text[]) AS x(s,i,p)`;
      const maps=new Map();
      for(const c of cards)for(const g of c.groups)if(g.code&&!maps.has(`${g.vat}|${g.code}`))maps.set(`${g.vat}|${g.code}`,{id:crypto.randomUUID(),supplier:suppliers.get(g.vat).id,code:g.code,product:c.id,name:c.name,units:g.units});
      const m=[...maps.values()];
      if(m.length)await tx.$executeRaw`INSERT INTO "SupplierProductMapping" ("id","companyId","supplierId","supplierItemCode","productId","lastDescription","unitsPerPackage","usageCount","confirmedByUserId")
        SELECT x.i,${companyId},x.s,x.c,x.p,x.n,NULLIF(x.u,'')::numeric,0,${actorId} FROM unnest(${m.map(r=>r.id)}::text[],${m.map(r=>r.supplier)}::text[],${m.map(r=>r.code)}::text[],${m.map(r=>r.product)}::text[],${m.map(r=>r.name)}::text[],${m.map(r=>text(r.units))}::text[]) AS x(i,s,c,p,n,u)`;
      const l=cards.flatMap(c=>c.groups.flatMap(g=>g.assign.map(a=>({...a,product:c.id}))));
      // Γραμμή «κιλών» με ακέραια ποσότητα (π.χ. 4 σακούλες πάγου) γίνεται κανονική γραμμή τεμαχίων, όπως όταν διαλέγεις είδος με το χέρι.
      const done=Number(await tx.$executeRaw`UPDATE "PurchaseOrderLine" t SET "productId"=x.p,"stockUnitsPerInvoiceUnit"=x.n::numeric,
          "invoiceUnit"=CASE WHEN t."printedMeasureUnit" IS NOT NULL AND t."quantity"=TRUNC(t."quantity") AND x.n::numeric<=1 THEN 'PIECE' ELSE x.u END,
          "printedMeasureUnit"=CASE WHEN t."quantity"=TRUNC(t."quantity") THEN NULL ELSE t."printedMeasureUnit" END,"resolutionStatus"='MATCHED',"updatedAt"=NOW()
        FROM unnest(${l.map(r=>r.id)}::text[],${l.map(r=>r.product)}::text[],${l.map(r=>r.unit)}::text[],${l.map(r=>text(r.units))}::text[]) AS x(i,p,u,n) WHERE t."id"=x.i AND t."productId" IS NULL`);
      if(done!==l.length)throw refuse(409,"Κάποια γραμμή άλλαξε στο μεταξύ. Δεν έγινε τίποτα.");
    }
    await audit.insertKioskAuditEvent({companyId,storeId,eventType:"PRODUCTS_FROM_DRAFTS",sourceType:"PURCHASE_DRAFTS",actorId,actorName,quantity:cards.length,
      reason:`Νέα είδη χωρίς barcode από πρόχειρα τιμολόγια: ${cards.length} είδη, ${fresh.length} προμηθευτές`,
      details:{fingerprint,productIds:cards.map(c=>c.id),supplierIds:fresh.map(([,s])=>s.id),orderIds:assign.map(o=>o.id),linesLinked:built.summary.linesLinked}},tx);
    return {ok:true,preview:false,...built.summary};
  },{timeout:170000,maxWait:10000});
}
