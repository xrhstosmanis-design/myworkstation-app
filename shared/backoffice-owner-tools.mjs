// Owner store tools that the owner may hand to an operator, one by one and per
// store. The screen names its tool in a header, so a path that other rights also
// read is never widened. Only the exact requests below are admitted.
const id='[^/]+',s='([^/]+)',t=`/api/transactions/stores/${s}/expense-documents`,k=`/api/store-pos/stores/${s}`,r='/api/management/preparation',c=`/api/price-checker/stores/${s}`;
const read=['products.read'],pay=['payments.read'];
const tools=[
  {key:'products.preparation',group:'products',modules:['INVENTORY'],label:'Συνταγές και παρασκευές είδους',description:'Αλλάζει συνταγή, επιλογές και κατανάλωση υλικών. Ισχύουν στην κοινή καρτέλα της εταιρείας.',requires:read,routes:[
    ['GET',`${r}/catalog`],['GET',`${r}/products/${id}`],['PUT',`${r}/products/${id}/settings`],['POST',`${r}/products/${id}/(?:recipe|groups)`],['DELETE',`${r}/products/${id}/groups/${id}`],['PUT',`${r}/recipe/${id}`],['DELETE',`${r}/recipe/${id}`],
    ['GET',`${r}/modifiers/${id}/consumption`],['POST',`${r}/modifiers/${id}/consumption`],['DELETE',`${r}/modifiers/${id}/consumption/${id}`]]},
  {key:'payments.expense-document',group:'payments',modules:['CASH_CONTROL'],label:'Παραστατικό εξόδου',description:'Καταχωρίζει και εγκρίνει παραστατικό υπηρεσίας ή ΔΕΚΟ, για να συνδεθεί με πληρωμή εξόδου.',requires:['payments.read','payments.expense'],routes:[['GET',t],['POST',t],['POST',`${t}/${id}/approve`]]},
  {key:'payments.business-picture',group:'payments',modules:['CASH_CONTROL'],label:'Εικόνα επιχείρησης',description:'Βλέπει πωλήσεις, αγορές, έξοδα και κέρδος του καταστήματος.',requires:pay,routes:[['GET','/api/owner-payments/business-picture',{query:true}]]},
  {key:'payments.bank-file',group:'payments',modules:['CASH_CONTROL'],label:'Έλεγχος αρχείου τράπεζας',description:'Διαβάζει αρχείο τράπεζας και βλέπει προτάσεις προμηθευτή και τιμολογίου. Δεν καταχωρίζει πληρωμή.',requires:pay,routes:[['POST','/api/owner-payments/preview-bank',{body:true,preview:true}]]},
  {key:'payments.card-bank',group:'payments',modules:['CASH_CONTROL'],label:'Έλεγχος καρτών με την τράπεζα',description:'Συγκρίνει τις πωλήσεις με κάρτα με το αρχείο της τράπεζας. Δεν αλλάζει κινήσεις.',requires:pay,routes:[['POST','/api/commerce/card-bank/preview',{body:true,preview:true}]]},
  {key:'price-checker.manage',group:'tools',modules:['PRICE_CHECKER'],label:'Price Checker καταστήματος',description:'Συνδέει και αφαιρεί συσκευές και χρησιμοποιεί ελέγχους ραφιού, ψυγεία και αναφορές.',requires:[],routes:[
    ['GET',`${c}/(?:devices|daily-report)`],['POST',`${c}/(?:devices|quote)`],['DELETE',`${c}/devices/${id}`],...['GET','POST','PUT','PATCH','DELETE'].map(method=>[method,`${c}/(?:fridges|shelf-checks)(?:/${id}){0,4}`])]},
  {key:'barcode-radio.manage',group:'tools',modules:['STORE_MODE'],label:'Barcode και Online Ράδιο',description:'Ρυθμίζει τους σταθμούς, εγκρίνει νέες τιμές barcode και βλέπει πωλήσεις ανά barcode.',requires:[],routes:[
    ['GET',`${k}/(?:online-radio|barcode-price-requests|barcode-sales-report)`],['PUT',`${k}/online-radio/config`],['POST',`${k}/barcode-price-requests/${id}/review`]]},
].map(tool=>({...tool,routes:tool.routes.map(([method,path,scope={}])=>({method,pattern:new RegExp(`^${path}$`),...scope}))}));
const catalogue=new Map(tools.map(tool=>[tool.key,tool]));
export const ownerToolHeader='x-backoffice-owner-tool';
export const ownerToolCapabilities=Object.freeze(tools.map(tool=>tool.key));
export const ownerToolActions=group=>tools.filter(tool=>tool.group===group).map(({key,label,description,requires})=>Object.freeze({key,label,description,requires:Object.freeze([...requires])}));
export const ownerToolModules=key=>catalogue.get(key)?.modules||null;
// null when the tool does not own the request or the request names another store.
export function ownerToolRequest(key,method,path,storeId,{query={},body={}}={}){
  for(const route of catalogue.get(key)?.routes||[]){
    const match=route.method===method&&route.pattern.exec(path);
    if(!match)continue;
    if(match[1]!==undefined&&match[1]!==storeId||route.query&&query.storeId!==storeId||route.body&&body.storeId!==storeId)return null;
    return {capability:key,storeField:null,write:method!=='GET'&&!route.preview};
  }
  return null;
}
