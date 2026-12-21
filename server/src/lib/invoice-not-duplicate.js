// 21/12/2026 (λίστα ιδιοκτήτη §7): ρητή επιβεβαίωση «δεν είναι διπλό» για ΣΥΓΚΕΚΡΙΜΕΝΟ ζεύγος
// παραστατικών. Αποθηκεύεται στον ελεγμένο "StoreOperatorAudit" (καμία νέα σχέση) και
// οι έλεγχοι διπλοεγγραφής παραλείπουν μόνο αυτό το ζεύγος· όλοι οι άλλοι έλεγχοι μένουν.
export const NOT_DUPLICATE_EVENT='INVOICE_NOT_DUPLICATE_CONFIRMED';

// Κλειδιά: "DOC:<PurchaseDocument.id>" ή "MYDATA:<MyDataInboundDocument.id>". Το ζεύγος
// ισχύει και αντίστροφα για δύο πρόχειρα (το δεύτερο δεν μπλοκάρεται από το πρώτο).
export async function acknowledgedDuplicates(db,{companyId,storeId,sourceDocumentId}){
  if(!sourceDocumentId)return new Set();
  // Ο πίνακας δημιουργείται «νωχελικά»· χωρίς αυτόν δεν υπάρχει καμία επιβεβαίωση.
  const [table]=await db.$queryRaw`SELECT to_regclass('public."StoreOperatorAudit"')::text AS "name"`;
  if(!table?.name)return new Set();
  const rows=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${NOT_DUPLICATE_EVENT}
      AND ("details"->>'sourceDocumentId'=${sourceDocumentId} OR "details"->>'otherKey'=${'DOC:'+sourceDocumentId})
    LIMIT 200`;
  const keys=new Set();
  for(const {details} of rows){
    if(details?.sourceDocumentId===sourceDocumentId&&details.otherKey)keys.add(details.otherKey);
    else if(details?.otherKey==='DOC:'+sourceDocumentId&&details.sourceDocumentId)keys.add('DOC:'+details.sourceDocumentId);
  }
  return keys;
}
