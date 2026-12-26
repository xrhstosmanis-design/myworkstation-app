// Owner store tools that the owner may hand to an operator, one by one and per
// store. The screen names its tool in a header, so a path that other rights also
// read is never widened. Only the exact requests below are admitted. An object
// route has no store in its path: auth must find that object in the chosen store.
const id='[^/]+',s='([^/]+)',t=`/api/transactions/stores/${s}/expense-documents`,k=`/api/store-pos/stores/${s}`,r='/api/management/preparation',c=`/api/price-checker/stores/${s}`,h=`/api/store-chat/stores/${s}`,o='([^/]+)';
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
  {key:'chat.participate',group:'chat',modules:['STORE_CHAT'],label:'Συμμετοχή και διαχείριση Chat',description:'Στέλνει μηνύματα, φωτογραφίες και αρχεία, απαντά, καρφιτσώνει, αναθέτει εκκρεμότητες και αλλάζει ρυθμίσεις Chat, με το όνομά του.',requires:['chat.read'],routes:[
    ['GET',`${h}/messages`],['POST',`${h}/messages`],['POST',`${h}/photo-sessions`],['GET',`${h}/photo-sessions/${id}`],['GET',`${h}/messages/search`],['POST',`${h}/(?:voice-messages|video-messages|messages/delivered)`],
    ['PATCH',`${h}/messages/${id}`],['GET',`${h}/messages/${id}/attachment`],['PUT',`${h}/messages/${id}/reaction`],['POST',`${h}/messages/${id}/(?:read|acknowledge|task|ai-reader)`],['PATCH',`${h}/messages/${id}/own-content`],['DELETE',`${h}/messages/${id}/own-content`],
    ['PATCH',`${h}/tasks/${id}`],['PUT',`${h}/settings`],['GET',`${h}/(?:mention-choices|push-key)`],['GET',`${h}/notification-preferences/${id}`],['PUT',`${h}/notification-preferences/${id}`],['POST',`${h}/push-subscription`]]},
  {key:'approvals.decide',group:'approvals',modules:['STORE_MODE','CASH_CONTROL'],label:'Απόφαση πληρωμών προμηθευτών και τράπεζας',description:'Επιβεβαιώνει ή σημειώνει απόκλιση, ακυρώνει εκκρεμή πληρωμή και ανεβάζει τραπεζικό αποδεικτικό, στη θέση του ιδιοκτήτη.',requires:['approvals.read'],routes:[
    ['POST',`/api/transactions/supplier-settlements/${o}/(?:review|cancel)`,{object:'SupplierPaymentSettlement'}],['POST',`/api/transactions/bank-ledger/${o}/(?:review|attachment)`,{object:'BankLedgerEntry'}]]},
  {key:'table-service.manage',group:'tables',modules:['STORE_MODE','TABLE_SERVICE'],label:'Διαχείριση τραπεζιών και σαλών',description:'Δημιουργεί σάλες και τραπέζια, αλλάζει την κάτοψη και σημειώνει έτοιμες παραγγελίες.',requires:['table-service.read'],routes:[
    ['GET',`${k}/table-service(?:/(?:history|preparation-queue))?`],['POST',`${k}/(?:table-service/areas|tables)`],['PATCH',`${k}/tables/${id}`],['PATCH',`${k}/table-service/preparation-queue/${id}/ready`]]},
  {key:'video.manage',group:'video',modules:['VIDEO_EVENTS'],label:'Ρύθμιση καμερών',description:'Αλλάζει κάμερες και ζώνες και εκδίδει κωδικό σύνδεσης καταγραφικού.',requires:['video.read'],routes:[['GET',`/api/video-admin/stores/${s}`],['PUT',`/api/video-admin/stores/${s}/cameras`],['POST',`/api/video-admin/stores/${s}/pairing-code`]]},
  {key:'connector.manage',group:'tools',modules:['CONNECTOR_RBS'],label:'Σύνδεση ταμειακής (RBS)',description:'Βλέπει την κατάσταση σύνδεσης και εκδίδει κωδικό για νέα συσκευή. Δεν εκδίδει αποδείξεις.',requires:[],routes:[
    ['GET','/api/connector-observer/(?:status|events)',{query:true}],['POST',`/api/cloud/v1/stores/${s}/pairing-code`]]},
  {key:'eas.manage',group:'tools',modules:['STORE_MODE'],label:'Συναγερμοί εξόδου',description:'Βλέπει τους συναγερμούς της αντικλεπτικής πύλης και καταγράφει το αποτέλεσμα του ελέγχου.',requires:[],routes:[['GET',`/api/eas/stores/${s}/(?:recent|history)`],['POST',`/api/eas/stores/${s}/alarms/${id}/resolve`]]},
  {key:'inventory.import',group:'inventory',modules:['INVENTORY'],label:'Εισαγωγή μετρήσεων από αρχείο',description:'Φορτώνει ποσότητες από αρχείο CSV σε ανοικτή απογραφή.',requires:['inventory.read','inventory.count'],routes:[['POST',`/api/inventory-v2/stocktakes/${o}/import-counts`,{object:'Stocktake'}]]},
  {key:'inventory.free',group:'inventory',modules:['INVENTORY'],label:'Συνέχεια ως ελεύθερη απογραφή',description:'Μετατρέπει ανοικτή απογραφή σε ελεύθερη: ενημερώνονται μόνο τα είδη που μετρήθηκαν.',requires:['inventory.read','inventory.count'],routes:[['POST',`/api/inventory-v2/stocktakes/${o}/free`,{object:'Stocktake'}]]},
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
    if(!route.object&&match[1]!==undefined&&match[1]!==storeId||route.query&&query.storeId!==storeId||route.body&&body.storeId!==storeId)return null;
    return {capability:key,storeField:null,write:method!=='GET'&&!route.preview,...(route.object?{object:{type:route.object,id:match[1]}}:{})};
  }
  return null;
}
