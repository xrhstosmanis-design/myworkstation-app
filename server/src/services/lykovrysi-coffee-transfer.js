import crypto from 'node:crypto';

// Explicitly authorized one-store setup. Never runs at startup.
export const SOURCE_STORE = 'cmv25lf3h000ueegf0kkii3pb';
export const TARGET_STORE = 'cmx7kprhr0012szftv1dgiblv';
const EVENT = 'LYKOVRYSI_DAILY_COFFEE_TRANSFER_V1';
const key = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const fail = message => { throw Object.assign(new Error(message), {status:409}); };
const pick = (row, fields) => Object.fromEntries(fields.split(' ').filter(k => row[k] !== undefined).map(k => [k,row[k]]));
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const idFor = (kind,id) => `lyk-coffee-${crypto.createHash('sha256').update(`${kind}:${TARGET_STORE}:${id}`).digest('hex').slice(0,32)}`;
const tables = new Set(['Product','ProductBarcode','StoreProduct','ProductCategory','ProductSubcategory','ManagementModifierGroup','ManagementModifier','PreparationProductSettings','PreparationRecipeLine','PreparationProductModifierGroup','PreparationModifierConsumption','ProductSetItem','StoreOperatorAudit']);
async function insert(db, table, row) {
  if (!tables.has(table)) throw new Error('Unsupported transfer table');
  const fields = Object.keys(row);
  if (fields.some(k => !/^[A-Za-z][A-Za-z0-9]*$/.test(k))) throw new Error('Invalid column');
  const names = fields.map(k => `"${k}"`).join(',');
  await db.$executeRawUnsafe(`INSERT INTO "${table}" (${names}) SELECT ${names} FROM json_populate_record(NULL::"${table}",$1::json)`,JSON.stringify(row));
}
async function rows(db, table, companyId) {
  if (!tables.has(table) && !['ManagementVatDepartment','StorePosLayout'].includes(table)) throw new Error('Unsupported source');
  return db.$queryRawUnsafe(`SELECT row_to_json(t) AS row FROM "${table}" t WHERE "companyId"=$1 ORDER BY row_to_json(t)::text`,companyId).then(r=>r.map(x=>x.row));
}
export function buildCoffeeGraph(data) {
  const byId = new Map(data.products.map(p=>[p.id,p]));
  const categories = new Map(data.categories.map(c=>[c.id,c]));
  const roots = data.products.filter(p=>p.active && data.storeProducts.some(s=>s.productId===p.id && s.active) && /ΡΟΦΗΜΑΤΑ (ΖΕΣΤΑ|ΚΡΥΑ) ΠΑΡΑΓΩΓΗΣ/.test(key(categories.get(p.categoryId)?.name)));
  if (!roots.length || roots.length > 200) fail('Δεν βρέθηκε ο αναμενόμενος κατάλογος ροφημάτων Daily Bite.');
  const included = new Set(roots.map(p=>p.id));
  const groupIds = new Set(data.links.filter(r=>included.has(r.productId)).map(r=>r.groupId));
  const modifiers = data.modifiers.filter(r=>groupIds.has(r.groupId) && r.active);
  const modifierIds = new Set(modifiers.map(r=>r.id));
  const consumption = data.consumption.filter(r=>modifierIds.has(r.modifierId));
  for (const r of consumption) included.add(r.ingredientProductId);
  // Include all recursive recipe/SET dependencies; never source stock or history.
  for (let pass=0; pass<201; pass++) {
    const before=included.size;
    for (const r of data.recipes) if(included.has(r.productId)) included.add(r.ingredientProductId);
    for (const r of data.sets) if(included.has(r.productId)) included.add(r.relatedProductId);
    if(included.size===before) break;
    if(pass===200) fail('Πολύ μεγάλη αλυσίδα συνταγής.');
  }
  if(included.size>500) fail('Ο κατάλογος παρασκευής υπερβαίνει τα 500 είδη.');
  const products=[...included].map(id=>byId.get(id));
  if(products.some(p=>!p?.active)) fail('Υπάρχει ανενεργό ή ξένο υλικό σε συνταγή.');
  const groups=data.groups.filter(g=>groupIds.has(g.id));
  if(groups.length!==groupIds.size || groups.some(g=>!g.active) || modifiers.some(m=>!m.active)) fail('Υπάρχουν μη ενεργές επιλογές παρασκευής.');
  const recipes=data.recipes.filter(r=>included.has(r.productId));
  const sets=data.sets.filter(r=>included.has(r.productId));
  if([...recipes,...consumption].some(r=>!['PCS','GR','ML'].includes(r.unit)||!(Number(r.quantity)>0))) fail('Μη έγκυρη ποσότητα ή μονάδα συνταγής.');
  return {roots,products,groups,modifiers,consumption,recipes,sets,links:data.links.filter(r=>included.has(r.productId)),settings:data.settings.filter(r=>included.has(r.productId)),barcodes:data.barcodes.filter(r=>included.has(r.productId))};
}
export function checkTargetConflicts(graph,targetProducts,targetBarcodes) {
  const barcodeValues=new Set(graph.barcodes.map(b=>b.barcode));
  const clashes=targetProducts.filter(t=>graph.products.some(p=>(p.sku && p.sku===t.sku)||key(p.name)===key(t.name)));
  if(clashes.length || targetBarcodes.some(b=>barcodeValues.has(b.barcode))) fail(`Υπάρχουν ήδη αντίστοιχα είδη ή barcode στη Λυκόβρυση. Χρειάζεται αντιστοίχιση πριν την εισαγωγή: ${clashes.slice(0,5).map(p=>p.name).join(', ')}`);
}
function vatMap(graph,source,target) {
  const result=new Map();
  for(const p of graph.products) {
    const sourceVat=source.find(v=>v.id===p.vatDepartmentId);
    const rate=Number(p.vatRate);
    let candidates=target.filter(v=>v.active && Number(v.vatRate)===rate);
    const exact=candidates.filter(v=>key(v.description)===key(sourceVat?.description));
    if(exact.length===1) candidates=exact;
    else if(candidates.length>1) {
      const fee=/ΠΕΡΙΒ/.test(key(sourceVat?.description));
      candidates=candidates.filter(v=>/ΠΕΡΙΒ/.test(key(v.description))===fee);
    }
    if(candidates.length!==1) fail(`Χρειάζεται επιβεβαίωση τμήματος ΦΠΑ για ${p.name}.`);
    result.set(p.id,candidates[0].id);
  }
  return result;
}
export function coffeeLayout(source,target,graph,companyId,normalize) {
  const mapId=id=>graph.roots.some(p=>p.id===id)?idFor('product',id):null;
  const sourceLayout=normalize(source || {});
  const categories=[];
  // Build bounded buttons from the same warehouse beverage categories. Includes
  // every drink even if the source POS had not assigned it to a button yet.
  for(const categoryId of new Set(graph.roots.map(p=>p.categoryId))) {
    const products=graph.roots.filter(p=>p.categoryId===categoryId);
    for(let i=0;i<products.length;i+=40) categories.push({id:`coffee-${categories.length}`,label:(products[0].categoryName || 'ΡΟΦΗΜΑΤΑ')+(i?` ${i/40+1}`:''),categoryName:products[0].categoryName || 'ΡΟΦΗΜΑΤΑ',productCodes:products.slice(i,i+40).map(p=>mapId(p.id)),children:[],color:'#087a52',visible:true});
  }
  if(target) {
    const old=normalize(target);
    if(old.catalogCompanyId!==companyId) fail('Η υπάρχουσα διάταξη POS χρειάζεται ξεχωριστή αντιστοίχιση καταλόγου.');
    const merged=old.categories.map(c=>({...c}));
    for(const category of categories) {
      const slot=merged.findIndex(c=>!c.productCodes.length && !(c.children||[]).some(x=>x.productCodes.length) && /^ΚΑΤΗΓΟΡΙΑ \d+$/.test(c.label));
      if(slot>=0) merged[slot]=category; else merged.push(category);
    }
    if(merged.length>20) fail('Δεν υπάρχουν αρκετές ελεύθερες κατηγορίες POS.');
    return {...normalize({...old,categories:merged}),...(target.audienceSettings?{audienceSettings:target.audienceSettings}:{})};
  }
  return normalize({...sourceLayout,title:'ΛΥΚΟΒΡΥΣΗ POS',catalogCompanyId:companyId,quickKeys:[],categories});
}
async function snapshot(db,normalize) {
  const stores=await db.$queryRaw`SELECT s."id",s."companyId",s."name",c."name" AS "companyName" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" WHERE s."id" IN (${SOURCE_STORE},${TARGET_STORE}) AND s."active" AND c."active"`;
  const source=stores.find(s=>s.id===SOURCE_STORE), target=stores.find(s=>s.id===TARGET_STORE);
  if(!source || !target || !key(source.companyName).includes('DAILY BITE') || !key(target.name).includes('ΛΥΚΟΒΡΥΣ')) fail('Η ταυτότητα των δύο καταστημάτων δεν συμφωνεί.');
  const done=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=${target.companyId} AND "storeId"=${TARGET_STORE} AND "eventType"=${EVENT} LIMIT 1`;
  if(done.length) return {done:done[0].details};
  const data={};
  for(const [name,table] of Object.entries({products:'Product',categories:'ProductCategory',subcategories:'ProductSubcategory',settings:'PreparationProductSettings',recipes:'PreparationRecipeLine',sets:'ProductSetItem',links:'PreparationProductModifierGroup',groups:'ManagementModifierGroup',modifiers:'ManagementModifier',consumption:'PreparationModifierConsumption',vat:'ManagementVatDepartment'})) data[name]=await rows(db,table,source.companyId);
  data.storeProducts=await db.$queryRaw`SELECT "productId","salePrice","active" FROM "StoreProduct" WHERE "storeId"=${SOURCE_STORE} ORDER BY "productId"`;
  data.barcodes=await db.$queryRaw`SELECT b.* FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE p."companyId"=${source.companyId} ORDER BY b."id"`;
  const targetProducts=await rows(db,'Product',target.companyId);
  const targetBarcodes=await db.$queryRaw`SELECT b."barcode" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE p."companyId"=${target.companyId} ORDER BY b."barcode"`;
  const targetVat=await rows(db,'ManagementVatDepartment',target.companyId);
  const targetGroups=await rows(db,'ManagementModifierGroup',target.companyId);
  const layouts=await db.$queryRaw`SELECT "storeId","layoutJson","version" FROM "StorePosLayout" WHERE "storeId" IN (${SOURCE_STORE},${TARGET_STORE}) ORDER BY "storeId"`;
  const graph=buildCoffeeGraph(data);
  for(const p of graph.roots) p.categoryName=data.categories.find(c=>c.id===p.categoryId)?.name;
  checkTargetConflicts(graph,targetProducts,targetBarcodes);
  if(targetGroups.some(t=>graph.groups.some(g=>key(g.description)===key(t.description)))) fail('Υπάρχουν ήδη ομάδες επιλογών καφέ στη Λυκόβρυση. Χρειάζεται αντιστοίχιση.');
  const vats=vatMap(graph,data.vat,targetVat);
  const layout=coffeeLayout(layouts.find(x=>x.storeId===SOURCE_STORE)?.layoutJson,layouts.find(x=>x.storeId===TARGET_STORE)?.layoutJson,graph,target.companyId,normalize);
  const hash=digest({graph,data,source,target,targetProducts,targetBarcodes,targetVat,targetGroups,layouts});
  return {source,target,data,graph,vats,layout,hash};
}
const summary=s=>s.done?{alreadyApplied:true,...s.done}:{source:s.source.name,target:s.target.name,hash:s.hash,drinks:s.graph.roots.length,ingredients:s.graph.products.length-s.graph.roots.length,recipeLines:s.graph.recipes.length,modifierChoices:s.graph.modifiers.length,modifierConsumption:s.graph.consumption.length,setLines:s.graph.sets.length,drinksWithoutRecipe:s.graph.roots.filter(p=>!s.graph.recipes.some(r=>r.productId===p.id)).map(p=>p.name),products:s.graph.products.map(p=>({name:p.name,sku:p.sku,unit:p.unit,salePrice:s.data.storeProducts.find(x=>x.productId===p.id)?.salePrice ?? p.salePrice}))};
export async function previewCoffeeTransfer(db,normalize) { return summary(await snapshot(db,normalize)); }
export async function applyCoffeeTransfer(db,normalize,{hash,actorId}) {
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${TARGET_STORE} FOR UPDATE`;
    const s=await snapshot(tx,normalize);
    if(s.done) return {ok:true,alreadyApplied:true,...s.done};
    if(s.hash!==hash) fail('Ο κατάλογος άλλαξε. Άνοιξε νέα προεπισκόπηση.');
    const {graph:g,target,data}=s,companyId=target.companyId;
    const categories=await rows(tx,'ProductCategory',companyId),subcategories=await rows(tx,'ProductSubcategory',companyId);
    const catMap=new Map(),subMap=new Map();
    for(const sourceId of new Set(g.products.map(p=>p.categoryId).filter(Boolean))) {
      const c=data.categories.find(c=>c.id===sourceId);if(!c?.active) fail('Μη ενεργή κατηγορία πηγής.');
      const found=categories.filter(t=>key(t.name)===key(c.name));
      if(found.length>1 || found.some(t=>!t.active)) fail('Σύγκρουση κατηγορίας.');
      const id=found[0]?.id || idFor('category',sourceId);catMap.set(sourceId,id);
      if(!found.length) await insert(tx,'ProductCategory',{...pick(c,'name sortOrder'),id,companyId,active:true});
    }
    for(const sourceId of new Set(g.products.map(p=>p.subcategoryId).filter(Boolean))) {
      const c=data.subcategories.find(c=>c.id===sourceId),categoryId=catMap.get(c?.categoryId);
      if(!c?.active || !categoryId) fail('Μη έγκυρη υποκατηγορία πηγής.');
      const found=subcategories.filter(t=>t.categoryId===categoryId && key(t.name)===key(c.name));
      if(found.length>1 || found.some(t=>!t.active)) fail('Σύγκρουση υποκατηγορίας.');
      const id=found[0]?.id || idFor('subcategory',sourceId);subMap.set(sourceId,id);
      if(!found.length) await insert(tx,'ProductSubcategory',{...pick(c,'name property classification points pluGroup'),id,companyId,categoryId,active:true});
    }
    for(const p of g.products) {
      const id=idFor('product',p.id);
      await insert(tx,'Product',{...pick(p,'sku name description unit vatRate vatVerified salePrice costPrice trackStock staffPrice deliveryPrice capacity allowDiscount allowPosPriceChange freeSalePrice negativeStockWarning isSet isRecipe discountA discountB discountC'),id,companyId,categoryId:catMap.get(p.categoryId)||null,subcategoryId:subMap.get(p.subcategoryId)||null,vatDepartmentId:s.vats.get(p.id),active:true});
      await insert(tx,'StoreProduct',{id:crypto.randomUUID(),storeId:TARGET_STORE,productId:id,salePrice:data.storeProducts.find(x=>x.productId===p.id)?.salePrice ?? p.salePrice,currentStock:0,active:true});
    }
    for(const b of g.barcodes) await insert(tx,'ProductBarcode',{...pick(b,'barcode unitMultiplier salePrice name'),id:crypto.randomUUID(),productId:idFor('product',b.productId)});
    for(const r of g.groups) await insert(tx,'ManagementModifierGroup',{...pick(r,'description active'),id:idFor('group',r.id),companyId});
    for(const r of g.modifiers) await insert(tx,'ManagementModifier',{...pick(r,'sequence description price costNet active'),id:idFor('modifier',r.id),companyId,groupId:idFor('group',r.groupId)});
    for(const r of g.settings) await insert(tx,'PreparationProductSettings',{...pick(r,'preparationEnabled environmentalFee productionStation autoPrint recipeProfileVersion'),companyId,productId:idFor('product',r.productId)});
    for(const r of g.links) await insert(tx,'PreparationProductModifierGroup',{...pick(r,'required minSelections maxSelections sequence'),id:crypto.randomUUID(),companyId,productId:idFor('product',r.productId),groupId:idFor('group',r.groupId)});
    for(const r of g.recipes) await insert(tx,'PreparationRecipeLine',{...pick(r,'quantity unit automatic'),id:crypto.randomUUID(),companyId,productId:idFor('product',r.productId),ingredientProductId:idFor('product',r.ingredientProductId),updatedBy:actorId,updatedByName:'Super Admin'});
    for(const r of g.consumption) await insert(tx,'PreparationModifierConsumption',{...pick(r,'quantity unit multiplierMode'),id:crypto.randomUUID(),companyId,modifierId:idFor('modifier',r.modifierId),ingredientProductId:idFor('product',r.ingredientProductId)});
    for(const r of g.sets) await insert(tx,'ProductSetItem',{...pick(r,'quantity salePrice'),id:crypto.randomUUID(),companyId,productId:idFor('product',r.productId),relatedProductId:idFor('product',r.relatedProductId),updatedBy:actorId,updatedByName:'Super Admin'});
    await tx.$executeRaw`INSERT INTO "StorePosLayout" ("storeId","companyId","layoutJson","version","publishedBy","publishedAt") VALUES (${TARGET_STORE},${companyId},${JSON.stringify(s.layout)}::jsonb,1,${actorId},NOW()) ON CONFLICT ("storeId") DO UPDATE SET "layoutJson"=EXCLUDED."layoutJson","version"="StorePosLayout"."version"+1,"publishedBy"=EXCLUDED."publishedBy","publishedAt"=NOW()`;
    const receipt={...summary(s),products:s.graph.products.length,completedAt:new Date().toISOString()};
    await insert(tx,'StoreOperatorAudit',{id:crypto.randomUUID(),companyId,storeId:TARGET_STORE,actorId,eventType:EVENT,details:receipt});
    return {ok:true,...receipt};
  },{isolationLevel:'Serializable',timeout:60000,maxWait:10000});
}
