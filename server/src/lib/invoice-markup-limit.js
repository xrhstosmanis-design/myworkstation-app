// 30/12/2026: είδος που χρεώθηκε συμβολικά (0,01 €) με κανονική λιανική δίνει MarkUp πάνω από 10.000%
// και η φόρμα δεν το δεχόταν. Το όριο προστατεύει από λάθος κόστος ή συσκευασία, άρα μένει για κάθε
// πραγματικό κόστος και ανοίγει μόνο όταν το τελικό κόστος τεμαχίου με ΦΠΑ είναι έως 0,05 €.
export const MARKUP_LIMIT=10000;
export const TOKEN_PIECE_GROSS=0.05;
// NUMERIC(12,6) στη βάση.
export const MARKUP_STORAGE_MAX=999999;

export const storableMarkup=value=>Math.min(MARKUP_STORAGE_MAX,Number(value)||0);

export function assertInvoiceMarkup(markupPercent,pieceGross){
 if(!(Number(markupPercent)>MARKUP_LIMIT)||(pieceGross>0&&pieceGross<=TOKEN_PIECE_GROSS))return;
 throw Object.assign(new Error("Το MarkUp βγαίνει πάνω από 10.000%. Έλεγξε το κόστος ανά τεμάχιο, τα τεμάχια ανά κιβώτιο και τη λιανική τιμή."),{status:400,code:"INVOICE_MARKUP_LIMIT"});
}
