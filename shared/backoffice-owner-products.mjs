// Owner product and stock actions that the owner may hand to an operator, one
// by one and per store. The native owner routes answer exactly these requests.
const id='[^/]+',p='/api/owner-products',a='/api/inventory-archive';
const read=['products.read'],store='storeId';
const actions=[
  {key:'products.history',label:'Ιστορικό τιμών και αγορών είδους',description:'Βλέπει τις αλλαγές τιμής και τις αγορές με το κόστος κάθε είδους στο κατάστημα.',routes:[['GET',`${p}/${id}/(?:price-history|purchases)`,store]]},
  {key:'products.bulk-edit',label:'Ομαδική διόρθωση ειδών',description:'Αλλάζει μαζικά λιανική και κατάσταση στο κατάστημα. Κατηγορία, ΦΠΑ, SET και άδεια τιμής POS αλλάζουν στην κοινή καρτέλα της εταιρείας.',routes:[['PATCH',`${p}/bulk-card`,store]]},
  {key:'products.delivery',label:'Στοιχεία e-Delivery είδους',description:'Αλλάζει δημοσίευση και τιμές efood και Wolt στην κοινή καρτέλα της εταιρείας.',routes:[['GET',`${p}/${id}/delivery`],['PATCH',`${p}/${id}/delivery`]]},
  {key:'products.wholesale-price',label:'Τιμή χονδρικής ανά πελάτη',description:'Ορίζει την τιμή ενός είδους για συγκεκριμένο πελάτη. Ισχύει σε όλη την εταιρεία.',routes:[['GET','/api/price-catalog/(?:lookups|wholesale)'],['POST','/api/price-catalog/wholesale']]},
  {key:'products.merge',label:'Συγχώνευση ειδών',description:'Ενώνει 2 έως 4 είδη σε μία καρτέλα και αθροίζει το απόθεμά τους. Δεν αναιρείται.',routes:[['POST',`${p}/merge/preview`,store,true],['POST',`${p}/merge/confirm`,store]]},
  {key:'products.import',label:'Εισαγωγή ειδών από Excel',description:'Δημιουργεί και ενημερώνει μαζικά είδη από αρχείο και, αν το επιλέξει, το απόθεμα του καταστήματος.',routes:[['POST',`${a}/import-preview`,store,true],['POST',`${a}/import`,store]]},
  {key:'products.stock-package',label:'Συσκευασία αποθέματος είδους',description:'Συνδέει συσκευασία με το βασικό τεμάχιο στο κατάστημα, από την καρτέλα του είδους.',requires:['products.read','products.edit'],routes:[['GET',`${p}/${id}/stock-package`,store],['POST',`${p}/${id}/stock-package`,store]]},
  {key:'products.destroy',label:'Καταστροφή / φύρα είδους',description:'Αφαιρεί ποσότητα από το απόθεμα του καταστήματος με αιτιολογία.',routes:[['POST',`${p}/${id}/destruction`,store]]},
  {key:'products.supplier-return',label:'Πρόχειρο επιστροφής σε προμηθευτή',description:'Δημιουργεί πρόχειρο δελτίο επιστροφής. Το απόθεμα δεν αλλάζει πριν από την έκδοση μέσω myDATA.',routes:[['GET',`${p}/supplier-return/suppliers`,store],['POST',`${p}/${id}/supplier-return`,store]]},
  {key:'products.stock-transfer',label:'Μεταφορά αποθέματος σε άλλο κατάστημα',description:'Μεταφέρει ποσότητα σε κατάστημα όπου ο χειριστής έχει επίσης αυτό το δικαίωμα.',routes:[['POST',`${a}/stock-transfer`,'sourceStoreId']]},
  {key:'products.stock-reset',label:'Ομαδικός μηδενισμός αποθέματος',description:'Μηδενίζει το απόθεμα επιλεγμένων, αρνητικών ή όλων των ειδών του καταστήματος.',routes:[['POST',`${p}/bulk-stock-reset`,store]]},
].map(action=>({requires:read,...action,routes:action.routes.map(([method,path,storeField=null,preview=false])=>({method,pattern:new RegExp(`^${path}$`),storeField,preview}))}));
export const ownerProductActions=Object.freeze(actions.map(({key,label,description,requires})=>Object.freeze({key,label,description,requires:Object.freeze([...requires])})));
export const ownerProductCapabilities=Object.freeze(actions.map(action=>action.key));
export function ownerProductRequest(method,path){
  for(const action of actions)for(const route of action.routes)if(route.method===method&&route.pattern.test(path))
    return {capability:action.key,storeField:route.storeField,write:method!=='GET'&&!route.preview};
  return null;
}
