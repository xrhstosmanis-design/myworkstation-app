const finite=value=>value==null||value===''?null:Number.isFinite(Number(value))?Number(value):null;
export function productMargin({netCost,grossRetail,vatRate}){
 const cost=finite(netCost),gross=finite(grossRetail),vat=finite(vatRate);
 if(cost===null||cost<=0||gross===null||gross<=0||vat===null||vat<0||vat>100)return null;
 const net=gross/(1+vat/100),difference=net-cost;
 return {negative:difference < -1e-8,margin:100*difference/net,netCost:cost,netRetail:net,grossRetail:gross,vatRate:vat};
}
export function invoiceLineMargin(line,{documentType}={}){
 if(documentType==='CREDIT_NOTE'||line?.marginDocumentType==='CREDIT_NOTE'||!line?.productId||line.gift)return null;
 const quantity=finite(line.quantity),pack=line.invoiceUnit==='PACKAGE'?finite(line.stockUnitsPerInvoiceUnit):1;
 const net=finite(line.netAmount),excise=finite(line.exciseTotal??0);
 if(!(quantity>0)||!(pack>0)||net===null||net<0||excise===null||excise<0)return null;
 const proposed=finite(line.proposedSalePrice),retail=proposed>0?proposed:finite(line.currentSalePrice);
 const result=productMargin({netCost:(net+excise)/(quantity*pack),grossRetail:retail,vatRate:Object.hasOwn(line,'marginVatRate')?line.marginVatRate:line.productVatRate});
 return result?{...result,lineId:line.id,productId:line.productId,name:line.productName||line.description||line.productId,sku:line.sku||''}:null;
}
export const invoiceMarginWarnings=detail=>(detail?.lines||[]).map(line=>invoiceLineMargin(line,{documentType:detail?.order?.documentType})).filter(row=>row?.negative);
