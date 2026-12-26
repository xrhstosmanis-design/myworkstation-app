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

export async function splitCardBarcodes(db,productId,rows){
  const stored=await db.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${productId}`;
  return splitBarcodeRows(rows,stored.map(row=>row.barcode));
}

// For screens that save one barcode at a time.
export function assertSingleBarcode(value,stored){
  if(value==null||value===stored||barcodeValues(value).length<2)return;
  throw Object.assign(new Error('Γράψε ένα barcode κάθε φορά, χωρίς κόμμα.'),{status:400});
}
