// 26/12/2026 (ΜΑΝΤΖΙΛΑΣ, Διαδόχου): τα «Τιμολόγια» άθροιζαν το ίδιο τιμολόγιο ως πρόχειρο POS και ως καταχωρισμένη αγορά,
// μαζί με ακυρωμένα, αρχειοθετημένα και τα πιστωτικά ως θετικά (22.133,94 € αντί για 11.6 χιλ.).
// Σύνολο = μόνο εγκεκριμένα παραστατικά, με τα πιστωτικά αφαιρετικά· όσα πρόχειρα δεν καταχωρήθηκαν φαίνονται χωριστά.
const n=value=>Number(value||0);
export const signedAmount=(documentType,value)=>documentType==="CREDIT_NOTE"?-Math.abs(n(value)):n(value);
export function supplierInvoiceTotals(items){
  const total={count:0,net:0,vat:0,gross:0,approvedCount:0,pendingCount:0,pendingGross:0};
  for(const row of items){
    total.count++;
    if(row.status==="APPROVED"){
      total.approvedCount++;
      total.net+=signedAmount(row.documentType,row.totalNet);
      total.vat+=signedAmount(row.documentType,row.totalVat);
      total.gross+=signedAmount(row.documentType,row.totalGross);
    }else if((row.status==="DRAFT"||row.status==="REOPENED")&&!row.postedCopy){
      total.pendingCount++;
      total.pendingGross+=signedAmount(row.documentType,row.totalGross);
    }
  }
  return total;
}
