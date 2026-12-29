// Μαζική διάταξη κατηγοριών/υποκατηγοριών (εντολή ιδιοκτήτη 28/12/2026), μόνο Super Admin.
// Δημιουργεί όσες λείπουν και μετακινεί κάρτες. Αγγίζει ΜΟΝΟ κατηγορία/υποκατηγορία: όχι τιμές, ΦΠΑ, απόθεμα, barcode.
import crypto from "node:crypto";

const refuse=(status,message)=>Object.assign(new Error(message),{status});
const clean=v=>String(v??"").trim().replace(/\s+/g," ");
const key=v=>clean(v).normalize("NFD").replace(/\p{M}/gu,"").toLocaleUpperCase("el-GR");

export function normalizeCategoryGroups(raw){
  if(!Array.isArray(raw)||!raw.length||raw.length>400)throw refuse(400,"Δώσε 1 έως 400 υποκατηγορίες.");
  const groups=new Map(),owner=new Map();let count=0;
  for(const g of raw){
    const category=clean(g?.category),subcategory=clean(g?.subcategory),ids=g?.productIds??[];
    if(!category||category.length>160||!subcategory||subcategory.length>180||!Array.isArray(ids))throw refuse(400,"Κάθε ομάδα θέλει κατηγορία και υποκατηγορία.");
    const k=key(category)+"\u0000"+key(subcategory);
    if(!groups.has(k))groups.set(k,{category,subcategory,productIds:[]});
    for(const id of ids){
      if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,180}$/.test(id))throw refuse(400,"Μη έγκυρος κωδικός είδους.");
      if(owner.has(id)){if(owner.get(id)!==k)throw refuse(400,`Το είδος ${id} υπάρχει σε δύο υποκατηγορίες.`);continue}
      owner.set(id,k);groups.get(k).productIds.push(id);count++;
    }
  }
  if(count>2000)throw refuse(400,"Έως 2.000 είδη ανά φορά.");
  return [...groups.values()];
}

// Σύντομος κωδικός: τα πρώτα 7–16 ψηφία του id, για μεγάλα καταστήματα. Πρέπει να ταιριάζει σε ένα μόνο είδος του καταστήματος.
const SHORT=/^[0-9a-f]{7,16}$/;
async function expandShortIds(tx,groups,{companyId,storeId}){
  const short=groups.flatMap(g=>g.productIds).filter(id=>SHORT.test(id));
  if(!short.length)return groups;
  const rows=await tx.$queryRaw`SELECT w."short",p."id" FROM unnest(${short}::text[]) AS w("short")
    JOIN "Product" p ON left(p."id",7)=left(w."short",7) AND left(p."id",length(w."short"))=w."short" AND p."companyId"=${companyId}
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}`;
  const full=new Map();
  for(const r of rows){if(full.has(r.short)&&full.get(r.short)!==r.id)throw refuse(400,`Ο σύντομος κωδικός ${r.short} ταιριάζει σε περισσότερα είδη.`);full.set(r.short,r.id)}
  return normalizeCategoryGroups(groups.map(g=>({...g,productIds:g.productIds.map(id=>full.get(id)||id)})));
}

// preview:true διαβάζει μόνο. Αλλιώς όλα σε μία συναλλαγή: ή γίνονται όλα ή τίποτα.
export async function applyCategoryLayout(prisma,{companyId,storeId,groups:raw,preview=true,actorId=null,actorName=null}){
  const audit=preview?null:await import("../kiosk-report-audit.js");
  const given=normalizeCategoryGroups(raw);
  if(!preview)await audit.ensureKioskReportAuditSchema();
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('lock_timeout','5s',true),set_config('statement_timeout','30s',true)`;
    if(!preview)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":category-layout"}))`;
    const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId}`;
    if(!store)throw refuse(404,"Δεν βρέθηκε το κατάστημα.");
    const groups=await expandShortIds(tx,given,{companyId,storeId}),ids=groups.flatMap(g=>g.productIds);
    const cats=await tx.$queryRaw`SELECT "id","name","active" FROM "ProductCategory" WHERE "companyId"=${companyId} ORDER BY "active" DESC,"createdAt","id"`;
    const subs=await tx.$queryRaw`SELECT "id","categoryId","name","active" FROM "ProductSubcategory" WHERE "companyId"=${companyId} ORDER BY "active" DESC,"createdAt","id"`;
    const catBy=new Map(),subBy=new Map(),catName=new Map(cats.map(c=>[c.id,c.name])),subName=new Map(subs.map(s=>[s.id,s.name]));
    for(const c of cats)if(!catBy.has(key(c.name)))catBy.set(key(c.name),c);
    for(const s of subs){const k=s.categoryId+"\u0000"+key(s.name);if(!subBy.has(k))subBy.set(k,s)}
    const newCategories=[],newSubcategories=[],reactivated=[],want=new Map();
    for(const g of groups){
      let c=catBy.get(key(g.category));
      if(!c){c={id:crypto.randomUUID(),name:g.category,active:true};catBy.set(key(g.category),c);newCategories.push(g.category);
        if(!preview)await tx.$executeRaw`INSERT INTO "ProductCategory" ("id","companyId","name","active") VALUES (${c.id},${companyId},${c.name},true)`}
      else if(!c.active){c.active=true;reactivated.push(c.name);if(!preview)await tx.$executeRaw`UPDATE "ProductCategory" SET "active"=true,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${c.id}`}
      const k=c.id+"\u0000"+key(g.subcategory);let s=subBy.get(k);
      if(!s){s={id:crypto.randomUUID(),categoryId:c.id,name:g.subcategory,active:true};subBy.set(k,s);newSubcategories.push(`${c.name} › ${s.name}`);
        if(!preview)await tx.$executeRaw`INSERT INTO "ProductSubcategory" ("id","companyId","categoryId","name","active") VALUES (${s.id},${companyId},${c.id},${s.name},true)`}
      else if(!s.active){s.active=true;reactivated.push(`${c.name} › ${s.name}`);if(!preview)await tx.$executeRaw`UPDATE "ProductSubcategory" SET "active"=true,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${s.id}`}
      for(const id of g.productIds)want.set(id,{categoryId:c.id,subcategoryId:s.id,label:`${c.name} › ${s.name}`});
    }
    const read=()=>tx.$queryRaw`SELECT p."id",p."categoryId",p."subcategoryId",sp."categoryIdOverride",sp."subcategoryIdOverride"
      FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
      WHERE p."companyId"=${companyId} AND p."id"=ANY(${ids}::text[]) ORDER BY p."id"`;
    if(!preview&&ids.length)await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "companyId"=${companyId} AND "id"=ANY(${ids}::text[]) ORDER BY "id" FOR NO KEY UPDATE`;
    const rows=ids.length?await read():[],found=new Set(rows.map(r=>r.id)),missing=ids.filter(id=>!found.has(id));
    const moves=rows.filter(r=>{const w=want.get(r.id);return r.categoryId!==w.categoryId||r.subcategoryId!==w.subcategoryId||r.categoryIdOverride||r.subcategoryIdOverride});
    const summary=new Map();
    for(const r of moves){const from=`${catName.get(r.categoryIdOverride||r.categoryId)||"(κενό)"} › ${subName.get(r.subcategoryIdOverride||r.subcategoryId)||"(κενό)"}`,k=`${from} → ${want.get(r.id).label}`;summary.set(k,(summary.get(k)||0)+1)}
    const moveIds=moves.map(r=>r.id);
    const [others]=moveIds.length?await tx.$queryRaw`SELECT COUNT(DISTINCT sp."productId")::int AS n FROM "StoreProduct" sp WHERE sp."productId"=ANY(${moveIds}::text[]) AND sp."storeId"<>${storeId} AND sp."active"=true`:[{n:0}];
    // Κανόνας «αυτόματο συνοδευτικό» (π.χ. ΚΑΡΤΕΣ → ΠΑΡΟΧΗ): δεν ακολουθεί μόνος του τα είδη σε άλλη κατηγορία.
    const oldCats=[...new Set(moves.filter(r=>r.categoryId&&r.categoryId!==want.get(r.id).categoryId).map(r=>r.categoryId))],hasRules=(await tx.$queryRaw`SELECT to_regclass('"StoreCategoryCompanion"')::text AS name`)[0]?.name;
    const rules=hasRules&&oldCats.length?await tx.$queryRaw`SELECT "categoryId" FROM "StoreCategoryCompanion" WHERE "companyId"=${companyId} AND "categoryId"=ANY(${oldCats}::text[])`:[];
    const companionCategories=[...new Set(rules.map(r=>catName.get(r.categoryId)))];
    const result={newCategories,newSubcategories,reactivated,moved:moves.length,unchanged:rows.length-moves.length,missing,alsoInOtherStores:Number(others?.n||0),companionCategories,
      moves:[...summary].sort((a,b)=>b[1]-a[1]).map(([move,count])=>({move,count}))};
    if(preview)return {ok:true,preview:true,...result};
    if(companionCategories.length)throw refuse(409,`Υπάρχει αυτόματο συνοδευτικό στην κατηγορία ${companionCategories.join(", ")}. Μετέφερε πρώτα τον κανόνα.`);
    if(moveIds.length){
      const c=moveIds.map(id=>want.get(id).categoryId),s=moveIds.map(id=>want.get(id).subcategoryId);
      const changed=await tx.$executeRaw`UPDATE "Product" p SET "categoryId"=w."categoryId","subcategoryId"=w."subcategoryId","updatedAt"=CURRENT_TIMESTAMP
        FROM unnest(${moveIds}::text[],${c}::text[],${s}::text[]) AS w("id","categoryId","subcategoryId") WHERE p."id"=w."id" AND p."companyId"=${companyId}`;
      if(Number(changed)!==moveIds.length)throw refuse(409,"Κάποια είδη άλλαξαν στο μεταξύ. Δεν έγινε καμία αλλαγή.");
      await tx.$executeRaw`UPDATE "StoreProduct" SET "categoryIdOverride"=NULL,"subcategoryIdOverride"=NULL,"updatedAt"=CURRENT_TIMESTAMP
        WHERE "storeId"=${storeId} AND "productId"=ANY(${moveIds}::text[]) AND ("categoryIdOverride" IS NOT NULL OR "subcategoryIdOverride" IS NOT NULL)`;
    }
    await audit.insertKioskAuditEvent({companyId,storeId,eventType:"PRODUCT_CATEGORY_LAYOUT",sourceType:"CATEGORY_LAYOUT",actorId,actorName,quantity:moves.length,
      reason:`Μαζική διάταξη κατηγοριών: ${moves.length} είδη, ${newSubcategories.length} νέες υποκατηγορίες`,details:{newCategories,newSubcategories,reactivated,moves:result.moves}},tx);
    return {ok:true,preview:false,...result};
  },{timeout:60000,maxWait:10000});
}

// Κρύβει (active=false, δεν διαγράφει) κατηγορίες/υποκατηγορίες χωρίς κανένα ενεργό είδος σε κανένα κατάστημα της εταιρείας.
// Στην εκτέλεση δίνονται τα ids της προεπισκόπησης και κρύβονται μόνο όσα είναι ακόμα άδεια. Επανέρχονται με τη διάταξη κατηγοριών.
const system=v=>["ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ","ΧΩΡΙΣ ΥΠΟΚΑΤΗΓΟΡΙΑ"].includes(key(v));
export async function hideEmptyCategories(prisma,{companyId,storeId,ids=null,preview=true,actorId=null,actorName=null}){
  if(!preview&&(!Array.isArray(ids)||!ids.length))throw refuse(400,"Λείπει η προεπισκόπηση.");
  const audit=preview?null:await import("../kiosk-report-audit.js");
  if(!preview)await audit.ensureKioskReportAuditSchema();
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('lock_timeout','5s',true),set_config('statement_timeout','30s',true)`;
    if(!preview)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":category-layout"}))`;
    const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId}`;
    if(!store)throw refuse(404,"Δεν βρέθηκε το κατάστημα.");
    const used=await tx.$queryRaw`SELECT DISTINCT COALESCE(sp."categoryIdOverride",p."categoryId") AS c,COALESCE(sp."subcategoryIdOverride",p."subcategoryId") AS s
      FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."active"=true WHERE p."companyId"=${companyId} AND p."active"=true`;
    const inUse=new Set(used.flatMap(r=>[r.c,r.s]).filter(Boolean));
    if((await tx.$queryRaw`SELECT to_regclass('"StoreCategoryCompanion"')::text AS name`)[0]?.name)
      for(const r of await tx.$queryRaw`SELECT "categoryId" FROM "StoreCategoryCompanion" WHERE "companyId"=${companyId}`)inUse.add(r.categoryId);
    const cats=await tx.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name","id"`;
    const subs=await tx.$queryRaw`SELECT "id","categoryId","name" FROM "ProductSubcategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name","id"`;
    const allowed=preview?null:new Set(ids),pick=r=>!inUse.has(r.id)&&(!allowed||allowed.has(r.id));
    const hideCats=cats.filter(c=>!system(c.name)&&pick(c)),hidden=new Set(hideCats.map(c=>c.id)),catName=new Map(cats.map(c=>[c.id,c.name]));
    const hideSubs=subs.filter(s=>catName.has(s.categoryId)&&!hidden.has(s.categoryId)&&!system(s.name)&&pick(s));
    const result={categories:hideCats.map(c=>c.name),subcategories:hideSubs.map(s=>`${catName.get(s.categoryId)} › ${s.name}`),
      remainingCategories:cats.length-hideCats.length};
    if(preview)return {ok:true,preview:true,...result,ids:[...hideCats,...hideSubs].map(r=>r.id)};
    if(hideCats.length)await tx.$executeRaw`UPDATE "ProductCategory" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=${companyId} AND "id"=ANY(${hideCats.map(c=>c.id)}::text[])`;
    if(hideSubs.length)await tx.$executeRaw`UPDATE "ProductSubcategory" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=${companyId} AND "id"=ANY(${hideSubs.map(s=>s.id)}::text[])`;
    await audit.insertKioskAuditEvent({companyId,storeId,eventType:"PRODUCT_CATEGORY_LAYOUT",sourceType:"CATEGORY_HIDE_EMPTY",actorId,actorName,quantity:hideCats.length+hideSubs.length,
      reason:`Απόκρυψη άδειων κατηγοριών: ${hideCats.length} κατηγορίες, ${hideSubs.length} υποκατηγορίες`,details:result},tx);
    return {ok:true,preview:false,...result};
  },{timeout:60000,maxWait:10000});
}

// Οριστική διαγραφή (εντολή ιδιοκτήτη 29/12/2026): ΜΟΝΟ ήδη κρυμμένες, χωρίς κανένα είδος (ούτε ανενεργό), εξαίρεση καταστήματος, συνοδευτικό ή απογραφή.
// Κατηγορία σβήνεται μόνο αν σβήνονται και όλες οι υποκατηγορίες της. Οι σβησμένες γράφονται με τα ids τους στο ιστορικό.
export async function deleteHiddenCategories(prisma,{companyId,storeId,ids=null,preview=true,actorId=null,actorName=null}){
  if(!preview&&(!Array.isArray(ids)||!ids.length))throw refuse(400,"Λείπει η προεπισκόπηση.");
  const audit=preview?null:await import("../kiosk-report-audit.js");
  if(!preview)await audit.ensureKioskReportAuditSchema();
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT set_config('lock_timeout','5s',true),set_config('statement_timeout','30s',true)`;
    if(!preview)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":category-layout"}))`;
    const [store]=await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId}`;
    if(!store)throw refuse(404,"Δεν βρέθηκε το κατάστημα.");
    // Το κλείδωμα εμποδίζει νέο είδος να μπει στην κατηγορία όσο γίνεται η διαγραφή.
    if(!preview){
      await tx.$queryRaw`SELECT "id" FROM "ProductCategory" WHERE "companyId"=${companyId} ORDER BY "id" FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "ProductSubcategory" WHERE "companyId"=${companyId} ORDER BY "id" FOR UPDATE`;
    }
    const cats=await tx.$queryRaw`SELECT "id","name","active" FROM "ProductCategory" WHERE "companyId"=${companyId} ORDER BY "name","id"`;
    const subs=await tx.$queryRaw`SELECT s."id",s."categoryId",s."name",s."active" FROM "ProductSubcategory" s WHERE s."companyId"=${companyId} OR s."categoryId" IN (SELECT "id" FROM "ProductCategory" WHERE "companyId"=${companyId}) ORDER BY s."name",s."id"`;
    const all=[...cats,...subs].map(r=>r.id);
    const inUse=new Set((await tx.$queryRaw`SELECT "categoryId" AS id FROM "Product" WHERE "categoryId"=ANY(${all}::text[]) UNION SELECT "subcategoryId" FROM "Product" WHERE "subcategoryId"=ANY(${all}::text[])
      UNION SELECT "categoryIdOverride" FROM "StoreProduct" WHERE "categoryIdOverride"=ANY(${all}::text[]) UNION SELECT "subcategoryIdOverride" FROM "StoreProduct" WHERE "subcategoryIdOverride"=ANY(${all}::text[])`).map(r=>r.id));
    const [has]=await tx.$queryRaw`SELECT to_regclass('"StoreCategoryCompanion"')::text AS companion,to_regclass('"Stocktake"')::text AS stocktake`;
    if(has.companion)for(const r of await tx.$queryRaw`SELECT "categoryId" FROM "StoreCategoryCompanion" WHERE "companyId"=${companyId}`)inUse.add(r.categoryId);
    if(has.stocktake)for(const r of await tx.$queryRaw`SELECT DISTINCT x."id" FROM "Stocktake" st,unnest(${all}::text[]) AS x("id") WHERE st."companyId"=${companyId} AND st."scopeType"='PARTIAL_CATEGORIES' AND strpos(st."scopeJson"::text,x."id")>0`)inUse.add(r.id);
    const allowed=preview?null:new Set(ids),catBy=new Map(cats.map(c=>[c.id,c]));
    const free=r=>!inUse.has(r.id)&&!system(r.name)&&(!allowed||allowed.has(r.id));
    const kids=new Map();for(const s of subs){if(!kids.has(s.categoryId))kids.set(s.categoryId,[]);kids.get(s.categoryId).push(s)}
    const hiddenCats=cats.filter(c=>!c.active&&!system(c.name)),delCats=hiddenCats.filter(c=>free(c)&&(kids.get(c.id)||[]).every(s=>!inUse.has(s.id)&&(!allowed||allowed.has(s.id))));
    const gone=new Set(delCats.map(c=>c.id));
    const hiddenSubs=subs.filter(s=>catBy.has(s.categoryId)&&(!s.active||!catBy.get(s.categoryId).active)&&!system(s.name)),delSubs=subs.filter(s=>gone.has(s.categoryId)||(hiddenSubs.includes(s)&&!s.active&&free(s)));
    const label=s=>`${catBy.get(s.categoryId).name} › ${s.name}`,subGone=new Set(delSubs.map(s=>s.id));
    const result={categories:delCats.map(c=>c.name),subcategories:delSubs.map(label),
      keptCategories:hiddenCats.filter(c=>!gone.has(c.id)).map(c=>c.name),keptSubcategories:hiddenSubs.filter(s=>!subGone.has(s.id)).map(label)};
    if(preview)return {ok:true,preview:true,...result,ids:[...delCats,...delSubs].map(r=>r.id)};
    // Οι έλεγχοι ξαναγίνονται μέσα στις ίδιες τις διαγραφές. Αν κάτι άλλαξε, δεν σβήνεται τίποτα.
    if(delSubs.length){const n=await tx.$executeRaw`DELETE FROM "ProductSubcategory" s WHERE s."id"=ANY(${delSubs.map(s=>s.id)}::text[]) AND NOT EXISTS (SELECT 1 FROM "Product" p WHERE p."subcategoryId"=s."id")`;
      if(Number(n)!==delSubs.length)throw refuse(409,"Κάποια υποκατηγορία άλλαξε στο μεταξύ. Δεν διαγράφηκε τίποτα.")}
    if(delCats.length){const n=await tx.$executeRaw`DELETE FROM "ProductCategory" c WHERE c."companyId"=${companyId} AND c."active"=false AND c."id"=ANY(${delCats.map(c=>c.id)}::text[]) AND NOT EXISTS (SELECT 1 FROM "Product" p WHERE p."categoryId"=c."id")`;
      if(Number(n)!==delCats.length)throw refuse(409,"Κάποια κατηγορία άλλαξε στο μεταξύ. Δεν διαγράφηκε τίποτα.")}
    await audit.insertKioskAuditEvent({companyId,storeId,eventType:"PRODUCT_CATEGORY_LAYOUT",sourceType:"CATEGORY_DELETE_HIDDEN",actorId,actorName,quantity:delCats.length+delSubs.length,
      reason:`Οριστική διαγραφή κρυμμένων κατηγοριών: ${delCats.length} κατηγορίες, ${delSubs.length} υποκατηγορίες`,
      details:{categories:delCats.map(({id,name})=>({id,name})),subcategories:delSubs.map(({id,categoryId,name})=>({id,categoryId,name}))}},tx);
    return {ok:true,preview:false,...result};
  },{timeout:60000,maxWait:10000});
}
