const finite=value=>value==null||value===''?null:Number.isFinite(Number(value))?Number(value):null;
export function productMargin({netCost,grossRetail,vatRate}){
 const cost=finite(netCost),gross=finite(grossRetail),vat=finite(vatRate);
 if(cost===null||cost<=0||gross===null||gross<=0||vat===null||vat<0||vat>100)return null;
 const net=gross/(1+vat/100),difference=net-cost;
 return {negative:difference < -1e-8,margin:100*difference/net,netCost:cost,netRetail:net,grossRetail:gross,vatRate:vat};
}
// Pack size printed in an invoice/product description ("x24", "12ΤΜΧ", "1x6",
// "6P", "330ML x24", "3*190G"). Only a suggestion for a human to confirm.
const latin=text=>String(text||'').toUpperCase().replace(/[ΤΜΧΡΑΒΕΚΝΟΙΥΖΗ]/g,c=>({Τ:'T',Μ:'M',Χ:'X',Ρ:'P',Α:'A',Β:'B',Ε:'E',Κ:'K',Ν:'N',Ο:'O',Ι:'I',Υ:'Y',Ζ:'Z',Η:'H'}[c]));
const measure='(?:ML|LT|L|CL|GR|G|KG)';
export function invoicePackHint(text){
 const t=latin(text).replace(/,/g,'.');
 const rules=[
  new RegExp(`(\\d{1,3})\\s*[X*]\\s*\\d+(?:\\.\\d+)?\\s*${measure}\\b`),
  new RegExp(`\\d+(?:\\.\\d+)?\\s*${measure}\\s*[X*]\\s*(\\d{1,3})\\b`),
  /\b1\s*[X*]\s*(\d{1,3})\b/,
  /\b(\d{1,3})\s*[X*]\s*1\b/,
  /(?:^|[^\d.])(\d{1,3})\s*(?:TMX|TEM|PCS|TMX\.|TEM\.)(?![A-Z])/,
  /(?:^|[^\d.])(\d{1,2})\s*(?:P|PACK)\b/,
  /(?:^|\s)[X*]\s*(\d{1,3})\b/
 ];
 for(const rule of rules){const m=t.match(rule),n=m?Number(m[1]):0;if(Number.isInteger(n)&&n>=2&&n<=500)return n}
 return null;
}
const singleUnit=line=>line?.invoiceUnit!=='PACKAGE'||Number(line?.stockUnitsPerInvoiceUnit)===1;
const packHintFor=line=>singleUnit(line)?invoicePackHint(line.description)||invoicePackHint(line.productName):null;
export function invoiceLineMargin(line){
 if(!line?.productId||line.gift)return null;
 const quantity=finite(line.quantity),pack=line.invoiceUnit==='PACKAGE'?finite(line.stockUnitsPerInvoiceUnit):1;
 const net=finite(line.netAmount),excise=finite(line.exciseTotal??0);
 if(!(quantity>0)||!(pack>0)||net===null||net<0||excise===null||excise<0)return null;
 const proposed=finite(line.proposedSalePrice),retail=proposed>0?proposed:finite(line.currentSalePrice);
 const result=productMargin({netCost:(net+excise)/(quantity*pack),grossRetail:retail,vatRate:Object.hasOwn(line,'marginVatRate')?line.marginVatRate:line.productVatRate});
 if(!result)return null;
 const packHint=result.negative?packHintFor(line):null;
 return {...result,lineId:line.id,productId:line.productId,name:line.productName||line.description||line.productId,sku:line.sku||'',...(packHint?{packHint}:{})};
}
export const invoiceMarginWarnings=detail=>(detail?.lines||[]).map(invoiceLineMargin).filter(row=>row?.negative);

// A product with no retail yet cannot show a margin. Compare the piece cost
// with the last approved purchase instead: a carton posted as one piece shows
// up as a cost several times higher than before.
export const COST_JUMP_RATIO=2.5;
export function invoiceLineCostJump(line){
 if(!line?.productId||line.gift)return null;
 if(finite(line.proposedSalePrice)>0||finite(line.currentSalePrice)>0)return null;
 const quantity=finite(line.quantity),pack=line.invoiceUnit==='PACKAGE'?finite(line.stockUnitsPerInvoiceUnit):1;
 const net=finite(line.netAmount),excise=finite(line.exciseTotal??0),previous=finite(line.previousPieceCost);
 if(!(quantity>0)||!(pack>0)||net===null||net<=0||excise===null||excise<0||!(previous>0))return null;
 const netCost=(net+excise)/(quantity*pack),ratio=netCost/previous;
 if(ratio<COST_JUMP_RATIO)return null;
 const packHint=packHintFor(line);
 return {kind:'COST_JUMP',lineId:line.id,productId:line.productId,name:line.productName||line.description||line.productId,sku:line.sku||'',netCost,previousPieceCost:previous,ratio,...(packHint?{packHint}:{})};
}
export const invoiceCostJumpWarnings=detail=>(detail?.lines||[]).map(invoiceLineCostJump).filter(Boolean);

// No retail and no earlier purchase: nothing to compare with. A printed pack
// size on a single-piece line is still shown for a human to check.
export function invoiceLinePackHint(line){
 if(!line?.productId||line.gift||!singleUnit(line))return null;
 if(finite(line.proposedSalePrice)>0||finite(line.currentSalePrice)>0||finite(line.previousPieceCost)>0)return null;
 const packHint=packHintFor(line);
 return packHint?{kind:'PACK_HINT',lineId:line.id,productId:line.productId,name:line.productName||line.description||line.productId,sku:line.sku||'',packHint}:null;
}
export const invoicePackHintWarnings=detail=>(detail?.lines||[]).map(invoiceLinePackHint).filter(Boolean);
