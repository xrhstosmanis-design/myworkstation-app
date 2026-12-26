// The VAT printed on the invoice line against the VAT the POS uses for its card.
const rate=value=>value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?Number(value):null;
const amount=value=>Number(value)||0;
// This repair zeroes the VAT of every line because the prices already include it, so the 0% is not printed.
const zeroedByTotalRepair=order=>String(order?.description||'').includes('Αυτόματη συμφωνία OCR με σύνολο τιμολογίου');
export const vatPairKey=row=>`${row.productId}|${Number(row.invoiceVat)}|${Number(row.cardVat)}`;

export function invoiceCardVatWarnings({order,lines}){
 const seen=new Map();
 for(const line of lines||[]){
  if(!line?.productId||line.gift||amount(line.quantity)<=0||amount(line.netAmount)<=0)continue;
  const invoiceVat=rate(line.vatRate),cardVat=rate(line.marginVatRate);
  if(invoiceVat===null||cardVat===null||Math.abs(invoiceVat-cardVat)<0.005)continue;
  if(invoiceVat===0){
   // Deposits (empties, pallets) are 0% on paper and never sold: only cards with a retail price matter.
   if(amount(line.currentSalePrice)<=0||zeroedByTotalRepair(order))continue;
  }
  const row={lineId:line.id,productId:line.productId,name:line.description||line.productName||'',sku:line.sku??null,currentCard:line.productName||'',invoiceVat,cardVat};
  const key=vatPairKey(row);
  if(!seen.has(key))seen.set(key,row);
 }
 return [...seen.values()];
}
