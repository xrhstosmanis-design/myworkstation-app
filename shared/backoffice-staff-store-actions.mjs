// Explicit store actions only. Unknown methods/paths remain denied.
export const storeSupplierCreateCapability='store-suppliers.create';
export const storeWritePermissionSections=Object.freeze([
 {key:'supplier-create',label:'Προμηθευτές',actions:[{key:storeSupplierCreateCapability,label:'Νέος προμηθευτής',description:'Επιτρέπει νέα κοινή καρτέλα προμηθευτή στην εταιρεία από το επιλεγμένο κατάστημα. Η αναζήτηση ΑΦΜ έχει χωριστό δικαίωμα.'}]},
 {key:'supplier-return-actions',label:'Επιστροφές προμηθευτή',actions:[{key:'supplier-returns.manage',label:'Δ.Α. επιστροφής και αντικατάσταση',description:'Διαχειρίζεται επιστροφές και συνδέσεις αντικατάστασης μόνο στο επιλεγμένο κατάστημα.',requires:['invoices.read','products.read']}]},
 {key:'baking-actions',label:'Πράξεις ψησιμάτων',actions:[{key:'baking.create',label:'Καταχώριση ψησίματος',description:'Καταχωρίζει ψημένα τεμάχια μόνο στο επιλεγμένο κατάστημα.',requires:['baking.read']}]},
 {key:'handover-actions',label:'Πράξεις παράδοσης βάρδιας',actions:[
  {key:'handover.create',label:'Δημιουργία παράδοσης',description:'Στέλνει μήνυμα παράδοσης και προαιρετική εικόνα στο επιλεγμένο κατάστημα.',requires:['handover.read']},
  {key:'handover.acknowledge',label:'Επιβεβαίωση παραλαβής',description:'Επιβεβαιώνει ονομαστικά παράδοση του επιλεγμένου καταστήματος.',requires:['handover.read']}
 ]},
 {key:'radio-actions',label:'Χειρισμός ραδιοφώνου',actions:[{key:'radio.control',label:'Αναπαραγωγή και ένταση',description:'Αναπαράγει τους επιτρεπόμενους σταθμούς και αλλάζει ένταση στο επιλεγμένο κατάστημα.',requires:['radio.read']}]}
]);
export const storeWriteCapabilities=Object.freeze(storeWritePermissionSections.flatMap(section=>section.actions.map(action=>action.key)));
export const storeWriteModules=Object.freeze({[storeSupplierCreateCapability]:['INVENTORY'],'supplier-returns.manage':['STORE_MODE','INVENTORY'],'baking.create':['STORE_MODE'],'handover.create':['SHIFT_HANDOVER'],'handover.acknowledge':['SHIFT_HANDOVER'],'radio.control':['STORE_MODE','ONLINE_RADIO']});
export function storeWriteRequest(method,path,body={},query={}){
 if(typeof path!=='string'||/[?#]/.test(path))return null;
 const createSupplier=path.match(/^\/api\/backoffice-staff\/stores\/([^/]+)\/suppliers$/);
 if(method==='POST'&&createSupplier)return {capability:storeSupplierCreateCapability,storeId:createSupplier[1]};
 const supplier=path.match(/^\/api\/logistics\/store-pos\/(suppliers|supplier-return-drafts)(?:\/([^/]+)(?:\/(finalize|exchange|issue-with-stock))?)?$/);
 if(supplier){
  const [,kind,id,action]=supplier;
  const allowed=kind==='suppliers'?method==='GET'&&!id:method==='GET'&&(!action||action==='exchange')||method==='POST'&&(!id||['finalize','exchange','issue-with-stock'].includes(action));
  if(allowed)return {capability:'supplier-returns.manage',storeId:query.storeId??body.storeId};
 }
 const baking=path.match(/^\/api\/store-pos\/stores\/([^/]+)\/baking$/);
 if(method==='POST'&&baking)return {capability:'baking.create',storeId:baking[1]};
 if(method==='POST'&&path==='/api/commerce/handover')return {capability:'handover.create',storeId:body.storeId};
 const handover=path.match(/^\/api\/commerce\/handover\/([^/]+)\/ack$/);
 if(method==='POST'&&handover)return {capability:'handover.acknowledge',objectId:handover[1]};
 const radio=path.match(/^\/api\/store-pos\/stores\/([^/]+)\/online-radio(\/state)?$/);
 if(radio&&((method==='GET'&&!radio[2]&&query.staffControl==='1')||(method==='PUT'&&radio[2]==='/state')))return {capability:'radio.control',storeId:radio[1]};
 return null;
}
