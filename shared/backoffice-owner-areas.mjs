// Complete owner screens that the owner may hand to a BackOffice operator for
// the whole company. Each area admits only the exact native requests of its own
// screen; every other owner request stays denied for staff.
const id='[^/]+';
const route=(methods,path)=>({methods,pattern:new RegExp(`^${path}$`)});
const crud=base=>[route(['GET','POST'],base),route(['PATCH','DELETE'],`${base}/${id}`)];
const m='/api/management',c='/api/customer-control';
const areas=[
  {key:'owner-area.customers',module:'CORE',label:'Πλήρης διαχείριση πελατών',description:'Νέος πελάτης, στοιχεία, διευθύνσεις, εισπράξεις, διόρθωση υπολοίπου, κάρτα χειριστή και απενεργοποίηση, όπως ο ιδιοκτήτης.',routes:[
    route(['GET'],`${c}/(?:report|receipts|turnover|fiscal-status)`),route(['POST'],c),route(['PATCH','DELETE'],`${c}/${id}`),route(['PATCH'],`${c}/receipts/${id}`),
    route(['GET'],`${c}/${id}/(?:detail|ledger)`),route(['POST'],`${c}/${id}/(?:addresses|receipts|balance-adjustments)`),route(['DELETE'],`${c}/${id}/addresses/${id}`),
    route(['GET','PUT'],`${c}/${id}/operator-card`),route(['GET'],`${c}/stores/${id}/operator-card-options`)]},
  {key:'owner-area.expense-categories',module:'CASH_CONTROL',label:'Πλήρης διαχείριση κατηγοριών εξόδων',description:'Δημιουργεί, αλλάζει και απενεργοποιεί κατηγορίες εξόδων.',routes:crud(`${m}/expense-categories`)},
  {key:'owner-area.customer-categories',module:'CORE',label:'Πλήρης διαχείριση κατηγοριών πελατών',description:'Δημιουργεί, αλλάζει και απενεργοποιεί κατηγορίες πελατών.',routes:crud(`${m}/customer-categories`)},
  {key:'owner-area.professions',module:'CORE',label:'Πλήρης διαχείριση επαγγελμάτων',description:'Δημιουργεί, αλλάζει, συγχρονίζει και απενεργοποιεί επαγγέλματα πελατών.',routes:[route(['POST'],`${m}/professions/synchronize`),...crud(`${m}/professions`)]},
  {key:'owner-area.banks',module:'CORE',label:'Πλήρης διαχείριση τραπεζών',description:'Δημιουργεί, αλλάζει και απενεργοποιεί τράπεζες. Δεν κάνει τραπεζικές πληρωμές.',routes:crud(`${m}/business-units/banks`)},
  {key:'owner-area.shipping-methods',module:'CORE',label:'Πλήρης διαχείριση τρόπων αποστολής',description:'Δημιουργεί, αλλάζει και απενεργοποιεί τρόπους αποστολής.',routes:crud(`${m}/business-units/shipping-methods`)},
  {key:'owner-area.pos-terminals',module:'CORE',label:'Πλήρης διαχείριση τερματικών',description:'Δημιουργεί, αλλάζει και απενεργοποιεί καταχωρισμένα τερματικά πληρωμών.',routes:[...crud(`${m}/business-units/pos-terminals`),route(['GET'],`${m}/business-units/banks`)]},
  {key:'owner-area.categories',module:'INVENTORY',label:'Πλήρης διαχείριση κατηγοριών ειδών',description:'Κατηγορίες και υποκατηγορίες, μεταφορά, απενεργοποίηση και μαζική μετακίνηση ειδών.',routes:[
    ...crud(`${m}/categories`),route(['POST'],`${m}/subcategories`),route(['PATCH','DELETE'],`${m}/subcategories/${id}`),route(['PATCH'],`${m}/subcategories/${id}/transfer`),route(['GET'],`${m}/products`),route(['PATCH'],`${m}/products/bulk-move`)]},
  {key:'owner-area.vat-departments',module:'INVENTORY',label:'Πλήρης διαχείριση τμημάτων ΦΠΑ',description:'Τμήματα, συντελεστές, απενεργοποίηση και μαζική ανάθεση ειδών. Επηρεάζει τον ΦΠΑ σε όλα τα καταστήματα.',routes:[
    ...crud(`${m}/vat-departments`),route(['GET'],`${m}/vat-departments/${id}/products`),route(['PATCH'],`${m}/vat-departments/products/bulk-assign`)]},
  {key:'owner-area.product-companies',module:'INVENTORY',label:'Πλήρης διαχείριση εταιρειών ειδών',description:'Εταιρείες και μάρκες ειδών, απενεργοποίηση και μαζική ανάθεση ειδών.',routes:[
    ...crud(`${m}/product-companies`),route(['GET'],`${m}/product-companies/${id}/products`),route(['PATCH'],`${m}/product-companies/products/bulk-assign`)]},
  {key:'owner-area.modifiers',module:'INVENTORY',label:'Πλήρης διαχείριση επιλογών ειδών (Modifiers)',description:'Ομάδες και επιλογές ειδών, τιμές και απενεργοποίηση.',routes:[
    route(['GET','POST'],`${m}/modifiers/groups`),route(['PATCH','DELETE'],`${m}/modifiers/groups/${id}`),route(['GET','POST'],`${m}/modifiers/groups/${id}/modifiers`),
    route(['PATCH','DELETE'],`${m}/modifiers/modifiers/${id}`),route(['PUT'],`${m}/modifiers/modifiers/${id}/inventory-price`),route(['GET'],`${m}/modifiers/inventory-products`)]},
];
const catalogue=new Map(areas.map(area=>[area.key,area]));
export const ownerAreaHeader='x-backoffice-owner-area';
export const ownerAreaActions=Object.freeze(areas.map(({key,module,label,description})=>Object.freeze({key,module,label,description})));
export const isOwnerArea=key=>catalogue.has(key);
export function ownerAreaAllows(key,method,path){
  return Boolean(catalogue.get(key)?.routes.some(row=>row.methods.includes(method)&&row.pattern.test(path)));
}
