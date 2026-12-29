export {isExciseChargeLine} from '../../../shared/excise-line.mjs';

export const EXCISE_LINE_MESSAGE = 'Η γραμμή είναι Ειδικός Φόρος Κατανάλωσης, όχι είδος. Πάτησε «Μοίρασε τον ΕΦΚ» στη γραμμή, για να μπει το ποσό στα είδη που αφορά.';

export function exciseLineError() {
  return Object.assign(new Error(EXCISE_LINE_MESSAGE), {status: 400, code: 'EXCISE_LINE_NOT_PRODUCT'});
}
