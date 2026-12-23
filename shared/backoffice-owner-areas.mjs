// Complete owner screens that the owner may hand to a BackOffice operator for
// the whole company. Each area admits only the exact native requests of its own
// screen; every other owner request stays denied for staff.
const id='[^/]+';
const route=(methods,path)=>({methods,pattern:new RegExp(`^${path}$`)});
const crud=base=>[route(['GET','POST'],base),route(['PATCH','DELETE'],`${base}/${id}`)];
const s='/api/supplier-control',m='/api/management',c='/api/customer-control',p='/api/owner-products',o='/api/price-catalog/promotions',w='/api/wholesale',l='/api/logistics',n='/api/commerce/internet-product-search';
const wholesaleReads=[route(['GET'],`${w}/(?:customers|price-lists)`)];
const areas=[
  {key:'owner-area.customers',module:'CORE',label:'Πλήρης διαχείριση πελατών',description:'Νέος πελάτης, στοιχεία, διευθύνσεις, εισπράξεις, διόρθωση υπολοίπου, κάρτα χειριστή και απενεργοποίηση, όπως ο ιδιοκτήτης.',routes:[
    route(['GET'],`${c}/(?:report|receipts|turnover|fiscal-status)`),route(['POST'],c),route(['PATCH','DELETE'],`${c}/${id}`),route(['PATCH'],`${c}/receipts/${id}`),
    route(['GET'],`${c}/${id}/(?:detail|ledger)`),route(['POST'],`${c}/${id}/(?:addresses|receipts|balance-adjustments)`),route(['DELETE'],`${c}/${id}/addresses/${id}`),
    route(['GET','PUT'],`${c}/${id}/operator-card`),route(['GET'],`${c}/stores/${id}/operator-card-options`)]},
  {key:'owner-area.suppliers',storeGrant:true,module:'INVENTORY',label:'Πλήρης διαχείριση προμηθευτών',description:'Νέος προμηθευτής, στοιχεία, διευθύνσεις, υπόλοιπα, κινήσεις, πρόχειρο τιμολόγιο αξίας και απενεργοποίηση, όπως ο ιδιοκτήτης.',routes:[
    route(['GET'],`${s}/report`),route(['PATCH','DELETE'],`${s}/${id}`),route(['GET'],`${s}/${id}/(?:detail|invoices|payments|purchases|sales|ledger)`),
    route(['POST'],`${s}/${id}/(?:addresses|units|balance-adjustments|value-only-invoice)`),route(['DELETE'],`${s}/${id}/(?:addresses|units)/${id}`),route(['POST'],'/api/commerce/suppliers')]},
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
  {key:'owner-area.promotions',module:'INVENTORY',label:'Πλήρης διαχείριση προσφορών',description:'Νέες προσφορές, ενεργοποίηση και διακοπή, εισαγωγή Excel ή barcode και αρχείο efood, σε όλα τα καταστήματα.',routes:[
    route(['GET'],`${o}/scoped`),route(['POST'],`${o}/scoped/(?:bulk|barcode)`),route(['PATCH'],`${o}/${id}/scoped`),route(['GET'],`${p}/(?:catalog|promotions/efood-xlsx)`),route(['POST'],`${p}/promotions/import-excel`)]},
  {key:'owner-area.product-catalog',module:'INVENTORY',label:'Κεντρικός κατάλογος, τιμές και εκπτώσεις κοινού',description:'Ενεργοποιεί είδη από τον κεντρικό κατάλογο, αλλάζει καρτέλα και τιμές ανά κατάστημα και ορίζει εκπτώσεις ανά κοινό, σε όλη την εταιρεία.',routes:[
    route(['GET'],`${p}/(?:master|catalog|audience-discount-audit)`),route(['POST'],`${p}/activate`),route(['PUT'],`${p}/bulk-audience-discount`),
    route(['GET'],`${p}/${id}/barcode-owner`),route(['POST'],`${p}/${id}/barcode-transfer`),route(['PATCH'],`${p}/${id}/(?:card|prices)`)]},
  {key:'owner-area.wholesale-customers',module:'WHOLESALE_B2B',label:'Πλήρης διαχείριση πελατών χονδρικής',description:'Νέος πελάτης χονδρικής με πιστωτικό όριο και ανάθεση τιμοκαταλόγου.',routes:[...wholesaleReads,route(['POST'],`${w}/customers`),route(['PUT'],`${w}/customers/${id}/price-list`)]},
  {key:'owner-area.wholesale-prices',module:'WHOLESALE_B2B',label:'Πλήρης διαχείριση τιμοκαταλόγων χονδρικής',description:'Νέοι τιμοκατάλογοι, τιμές, κλίμακες ποσότητας και βάση ΦΠΑ.',routes:[...wholesaleReads,route(['POST'],`${w}/price-lists`),
    route(['GET','PUT'],`${w}/price-lists/${id}/products`),route(['PUT'],`${w}/price-lists/${id}/products/${id}/price-basis`),route(['GET'],'/api/price-catalog/products')]},
  {key:'owner-area.wholesale-orders',module:'WHOLESALE_B2B',label:'Παραγγελίες χονδρικής',description:'Υπολογίζει και καταχωρίζει παραγγελίες χονδρικής και βλέπει όσες υπάρχουν, σε όλα τα καταστήματα.',routes:[...wholesaleReads,route(['GET'],`${w}/products`),route(['POST'],`${w}/quotes`),route(['GET','POST'],`${w}/orders`),route(['GET'],`${w}/orders/${id}`)]},
  {key:'owner-area.wholesale-portal',module:'WHOLESALE_B2B',label:'Πλήρης διαχείριση site πελατών χονδρικής',description:'Ρυθμίσεις site, λογαριασμοί πελατών με τον κωδικό τους και δημοσίευση ειδών.',routes:[...wholesaleReads,
    route(['GET','PUT'],`${w}/portal/site`),route(['GET','POST'],`${w}/portal/accounts`),route(['PATCH'],`${w}/portal/accounts/${id}`),route(['GET'],`${w}/portal/products`),route(['PUT'],`${w}/portal/products/${id}`)]},
  {key:'owner-area.wholesale-sellers',storeGrant:true,module:'WHOLESALE_B2B',label:'Πωλητές χονδρικής και αναθέσεις',description:'Ορίζει ποιοι χρήστες είναι πωλητές και ποιους πελάτες εξυπηρετεί ο καθένας.',routes:[...wholesaleReads,
    route(['GET'],`${w}/seller-admin/users`),route(['PUT'],`${w}/seller-admin/users/${id}/membership`),route(['GET','PUT'],`${w}/seller-admin/users/${id}/assignments`)]},
  {key:'owner-area.parameters',storeGrant:true,module:'CORE',label:'Αλλαγή παραμέτρων εταιρείας',description:'Αλλάζει όλες τις παραμέτρους. Οι αποθηκευμένοι κωδικοί δεν εμφανίζονται, μπορεί όμως να τους αντικαταστήσει.',routes:[
    route(['GET'],`${m}/parameters`),route(['PATCH'],`${m}/parameters/(?:business|banks|edelivery|pos|backoffice|shifts|customers|email|other|purchases)`)]},
  {key:'owner-area.dispatch-notes',storeGrant:true,module:'INVENTORY',label:'Δελτία διακίνησης',description:'Δημιουργεί, οριστικοποιεί, εκδίδει και ακυρώνει δελτία διακίνησης.',routes:[
    route(['GET'],`${l}/(?:provider-readiness|provider-outbox|dispatch-notes)`),route(['POST'],`${l}/dispatch-notes`),route(['GET'],`${l}/dispatch-notes/${id}`),route(['GET'],`${l}/provider-outbox/${id}/attempts`),
    route(['GET','POST'],`${l}/dispatch-notes/${id}/exchange`),route(['POST'],`${l}/dispatch-notes/${id}/(?:issue-with-stock|mydata-preview|finalize-local|cancel-local)`),route(['POST'],`${l}/provider-outbox/${id}/validate-sandbox`),route(['GET'],'/api/commerce/(?:products|suppliers)')]},
  {key:'owner-area.internet-search',storeGrant:true,role:'OWNER',module:'ADVANCED_ONLINE_PRODUCT_SEARCH',label:'Αναζήτηση προϊόντων στο Internet',description:'Αναζητά τιμές στο Internet, προτείνει και εγκρίνει νέες τιμές. Οι αναζητήσεις χρεώνονται όπως του ιδιοκτήτη.',routes:[
    route(['GET'],`${n}/(?:market-search|products|history|price-proposals|options|search)`),route(['POST'],`${n}/price-proposals`),route(['POST'],`${n}/price-proposals/${id}/decision`)]},
];
const catalogue=new Map(areas.map(area=>[area.key,area]));
export const ownerAreaHeader='x-backoffice-owner-area';
export const ownerAreaActions=Object.freeze(areas.map(({key,module,label,description})=>Object.freeze({key,module,label,description})));
export const ownerAreaModule=key=>catalogue.get(key)?.module||null;
// Areas the separate company-rights protocol already advertises. That protocol is
// pinned and not installed, so newer areas are granted through store rights only.
export const companyProtocolAreaActions=Object.freeze(ownerAreaActions.filter(({key})=>!catalogue.get(key).storeGrant));
export const ownerAreaRole=key=>catalogue.get(key)?.role||'MANAGER';
export const isOwnerArea=key=>catalogue.has(key);
export function ownerAreaAllows(key,method,path){
  return Boolean(catalogue.get(key)?.routes.some(row=>row.methods.includes(method)&&row.pattern.test(path)));
}
