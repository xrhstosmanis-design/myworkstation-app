// 23/12/2026 (Λυκόβρυση, ΝΙΟΜΑΣ ΤΔΑ_2_Α 31811): η γραμμή «Ειδικός Φόρος Κατανάλωσης» έγινε καρτέλα είδους.
// Μια τέτοια γραμμή είναι φόρος των άλλων ειδών του τιμολογίου: το ποσό της μοιράζεται στο «ΕΦΚ» των ειδών
// που αφορά και η γραμμή διαγράφεται. Ποτέ δεν γίνεται ή δεν αντιστοιχίζεται σε είδος.
const PHRASE = /ε[ιί]δικ[οόώ][ςυ]?\s+φ[οό]ρ[οου][ςυ]?\s+καταν[αά]λωσ/iu;
const SHORT = /^\s*(ε\.?\s?φ\.?\s?κ\.?|excise)(?=$|[\s:(.\-–])/iu;

export function isExciseChargeLine({description, supplierCode, itemCode} = {}) {
  const text = String(description || '').normalize('NFC');
  const code = String(supplierCode ?? itemCode ?? '').normalize('NFC').trim();
  return PHRASE.test(text) || SHORT.test(text) || /^(εφκ|efk)\d*$/iu.test(code);
}

export const EXCISE_LINE_MESSAGE = 'Η γραμμή είναι Ειδικός Φόρος Κατανάλωσης, όχι είδος. Μοίρασε το ποσό της στο «ΕΦΚ» των ειδών που αφορά και διέγραψε τη γραμμή.';

export function exciseLineError() {
  return Object.assign(new Error(EXCISE_LINE_MESSAGE), {status: 400, code: 'EXCISE_LINE_NOT_PRODUCT'});
}
