// One ProductBarcode row holds one barcode. Old programs exported several codes of a card in one cell
// («5201,5202»). The till reads such a value, but exact searches (invoices, duplicate checks, labels) do not.
const CODE=/^\d{4,40}$/;

// Codes of a comma-joined value; whatever is not a code (words, «0,70») stays together in `rest`.
export function splitBarcode(value){
  const text=String(value??'').trim();
  if(!text.includes(','))return {codes:CODE.test(text)?[text]:[],rest:CODE.test(text)?'':text};
  const parts=text.split(',').map(part=>part.trim()),codes=[...new Set(parts.filter(part=>CODE.test(part)))];
  return codes.length?{codes,rest:parts.filter(part=>part&&!CODE.test(part)).join(',')}:{codes:[],rest:text};
}

export function barcodeValues(value){
  const {codes,rest}=splitBarcode(value);
  return rest?[...codes,rest]:codes;
}

// Card rows: a joined value becomes one row per code with the same pack, price and name.
// `stored` holds values already saved on this card: an unresolved old one must not block other edits.
export function splitBarcodeRows(rows,stored=[]){
  const kept=new Set(stored),plain=new Set(rows.map(row=>row.barcode)),out=[];
  for(const row of rows){
    const values=kept.has(row.barcode)?[row.barcode]:barcodeValues(row.barcode);
    if(values.length===1&&values[0]===row.barcode){out.push(row);continue}
    for(const barcode of values){if(plain.has(barcode))continue;plain.add(barcode);out.push({...row,barcode})}
  }
  return out;
}

// It stays joined only while one of its codes is really on another card of the company.
export async function splitCardBarcodes(db,productId,rows){
  const stored=await db.$queryRaw`SELECT b."barcode" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE b."productId"=${productId} AND b."barcode" LIKE '%,%'
    AND EXISTS(SELECT 1 FROM "ProductBarcode" o JOIN "Product" q ON q."id"=o."productId" WHERE q."companyId"=p."companyId" AND q."id"<>p."id"
      AND string_to_array(REPLACE(o."barcode",' ',''),',') && ARRAY(SELECT code FROM unnest(string_to_array(REPLACE(b."barcode",' ',''),',')) code WHERE code ~ '^[0-9]{4,40}$'))`;
  return splitBarcodeRows(rows,stored.map(row=>row.barcode));
}

// Replaces one stored row of a card with one row per given value. Shelf-label prices follow, so nothing looks new to print.
export async function replaceStoredBarcode(tx,companyId,row,values){
  const own=new Set((await tx.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${row.productId}`).map(item=>item.barcode));
  const fresh=[...new Set(values)].filter(value=>!own.has(value));
  for(const [index,value] of fresh.slice(1).entries())await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier","salePrice","name","createdAt","updatedAt")
    SELECT gen_random_uuid()::text,"productId",${value},"unitMultiplier","salePrice","name","createdAt"+${index+1}::int*INTERVAL '1 millisecond',NOW() FROM "ProductBarcode" WHERE "id"=${row.id}`;
  if(fresh.length)await tx.$executeRaw`UPDATE "ProductBarcode" SET "barcode"=${fresh[0]},"updatedAt"=NOW() WHERE "id"=${row.id}`;
  else await tx.$executeRaw`DELETE FROM "ProductBarcode" WHERE "id"=${row.id}`;
  await tx.$executeRaw`UPDATE "StoreOperatorAudit" a SET "details"=jsonb_set(a."details",'{prices}',
      (SELECT jsonb_object_agg(value,a."details"->'prices'->${row.barcode}::text) FROM unnest(${values}::text[]) value)||(a."details"->'prices'))
    WHERE a."companyId"=${companyId} AND a."eventType"='SHELF_LABEL_BASELINE' AND jsonb_exists(a."details"->'prices',${row.barcode}::text)`;
}

// After a merge the card may hold both «A» and «A,B»: clean every joined row that no other card shares.
export async function cleanCardBarcodes(tx,companyId,productId){
  const rows=await tx.$queryRaw`SELECT "id","productId","barcode" FROM "ProductBarcode" WHERE "productId"=${productId} AND "barcode" LIKE '%,%' ORDER BY "id"`;
  let cleaned=0;
  for(const row of rows){
    const {codes}=splitBarcode(row.barcode);if(!codes.length)continue;
    const shared=await tx.$queryRaw`SELECT o."id" FROM "ProductBarcode" o JOIN "Product" q ON q."id"=o."productId" WHERE q."companyId"=${companyId} AND q."id"<>${productId}
      AND string_to_array(REPLACE(o."barcode",' ',''),',') && ${codes}::text[] LIMIT 1`;
    if(shared.length)continue;
    await replaceStoredBarcode(tx,companyId,row,barcodeValues(row.barcode));cleaned++;
  }
  return cleaned;
}

// For screens that save one barcode at a time.
export function assertSingleBarcode(value,stored){
  if(value==null||value===stored||barcodeValues(value).length<2)return;
  throw Object.assign(new Error('Γράψε ένα barcode κάθε φορά, χωρίς κόμμα.'),{status:400});
}
