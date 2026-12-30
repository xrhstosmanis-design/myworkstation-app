// 30/12/2026: πρόχειρα (πιστωτικά, και λογαριασμοί/προμήθειες που γίνονται έξοδα) του myDATA που έχουν στην επικεφαλίδα μόνο το σύνολο (καθαρή 0, ΦΠΑ 0) παίρνουν καθαρή αξία και ΦΠΑ
// από το ίδιο παραστατικό του myDATA. Μόνο ανάγνωση, και μόνο όταν το σύνολο είναι ίδιο και βγαίνει καθαρή + ΦΠΑ = σύνολο.
const cents=v=>Math.round(Number(v||0)*100);
export async function creditHeaderAmounts(db,{companyId,storeId,orderId,doc}){
  const header={totalNet:Number(doc.totalNet||0),totalVat:Number(doc.totalVat||0),totalGross:Number(doc.totalGross||0)};
  if(cents(header.totalNet)||cents(header.totalVat)||cents(header.totalGross)<=0)return header;
  const rows=await db.$queryRaw`SELECT "totalNet","totalVat","totalGross" FROM "MyDataInboundDocument"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "rawPayload"->>'mydataDraftOrderId'=${orderId} LIMIT 2`;
  if(rows.length!==1)return header;
  const net=Math.abs(cents(rows[0].totalNet)),vat=Math.abs(cents(rows[0].totalVat)),gross=Math.abs(cents(rows[0].totalGross));
  if(gross!==cents(header.totalGross)||Math.abs(net+vat-gross)>1)return header;
  return {totalNet:net/100,totalVat:vat/100,totalGross:header.totalGross,source:"MYDATA"};
}
