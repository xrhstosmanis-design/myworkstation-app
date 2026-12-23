import {companyProtocolAreaActions,ownerAreaAllows,ownerAreaHeader} from './backoffice-owner-areas.mjs';
export {ownerAreaAllows,ownerAreaHeader};
import {finalPassiveCompanyActions,finalPassiveCompanyRequest} from './backoffice-staff-final-passive.mjs';
export {finalPassiveCompanyActions,finalPassiveCompanyRequest};
import {companyProductCenterActions,companyProductCenterRequest} from './backoffice-staff-company-product-center.mjs';
export {companyProductCenterActions,companyProductCenterRequest};
import {observerLogisticsActions,observerLogisticsRequest} from './backoffice-staff-company-observer-logistics.mjs';
export {observerLogisticsActions,observerLogisticsRequest};
import {companyWholesaleActions,companyWholesaleRequest} from './backoffice-staff-company-wholesale.mjs';
export {companyWholesaleActions,companyWholesaleRequest};
import {companyPartyControlActions,companyPartyControlRequest} from './backoffice-staff-company-party-control.mjs';
export {companyPartyControlActions,companyPartyControlRequest};
import {companyOwnerReportActions,companyOwnerReportRequest} from './backoffice-staff-company-owner-reports.mjs';
export {companyOwnerReportActions,companyOwnerReportRequest};
import {companyConfigurationActions,companyConfigurationRequest} from './backoffice-staff-company-configuration.mjs';
export {companyConfigurationActions,companyConfigurationRequest};
// Company authority is independent of STORE membership and profile presets.
// These keys become selectable only after the installed protocol is verified.
export const staffCompanyProtocol='MWS_BACKOFFICE_COMPANY_V1';
export const supplierManualCreateCapability='supplier-manual.create';
export const supplierFiscalCapability='supplier-fiscal.edit';
export const supplierTransferCapability='supplier-products.transfer';
export const supplierTaxIdCapability='supplier-tax-id.correct';
export const supplierContactCapability='supplier-contact.edit';
export const supplierContactPath='/api/backoffice-staff/company/party-control/suppliers';
export const supplierAddressCapability='supplier-addresses.manage';
export const supplierUnitCapability='supplier-units.manage';
export const supplierBalanceAdjustCapability='supplier-balance.adjust';
export const supplierDeactivateCapability='supplier-status.deactivate';
export const supplierReactivateCapability='supplier-status.reactivate';
export const invoiceProductCardCapability='invoice-product-card.edit';
export const invoiceProductBarcodesCapability='invoice-product-barcodes.edit';
function supplierRouteId(value){
 let id;try{id=decodeURIComponent(value)}catch{return null}
 return id&&id.trim()===id&&id.length<=160&&!['.','..'].includes(id)&&!/[\x00-\x1f\x7f/\\?#]/.test(id)?id:null;
}
export function staffSupplierManagementRoute(method,path){
 const transfer=/^\/api\/supplier-control\/([^/]+)\/(transfer-candidates|transfer)$/.exec(path);
 if(transfer&&((method==='GET'&&transfer[2]==='transfer-candidates')||(method==='POST'&&transfer[2]==='transfer'))){
  const supplierId=supplierRouteId(transfer[1]);
  return supplierId?{supplierId,capability:supplierTransferCapability}:null;
 }


 if(method==='POST'&&path===supplierContactPath)return {capability:supplierManualCreateCapability};
 if(typeof path!=='string'||!path.startsWith(supplierContactPath+'/'))return null;
 const tail=path.slice(supplierContactPath.length).split('/');
 const [,rawSupplierId,resource,rawItemId]=tail;
 const supplierId=supplierRouteId(rawSupplierId??'');
 if(!supplierId)return null;
 if(resource==='tax-id'&&method==='PATCH'&&tail.length===3)return {supplierId,capability:supplierTaxIdCapability};
 if(resource==='contact'&&method==='PATCH'&&tail.length===3)return {supplierId,capability:supplierContactCapability};
 if(resource==='fiscal'&&method==='PATCH'&&tail.length===3)return {supplierId,capability:supplierFiscalCapability};
 if(resource==='balance-adjustments'&&method==='POST'&&tail.length===3)return {supplierId,capability:supplierBalanceAdjustCapability};
 if(resource==='deactivate'&&method==='POST'&&tail.length===3)return {supplierId,capability:supplierDeactivateCapability};
 if(resource==='reactivate'&&method==='POST'&&tail.length===3)return {supplierId,capability:supplierReactivateCapability};
 const capability=resource==='addresses'?supplierAddressCapability:resource==='units'?supplierUnitCapability:null;
 if(!capability)return null;
 if(method==='POST'&&tail.length===3)return {supplierId,resource,capability};
 const itemId=rawItemId&&supplierRouteId(rawItemId);
 if(method==='DELETE'&&tail.length===4&&itemId)return {supplierId,resource,capability,itemId};
 return null;
}
export function staffSupplierContactId(method,path){
 const route=staffSupplierManagementRoute(method,path);
 return route?.capability===supplierContactCapability?route.supplierId:null;
}
export const companyCategoryManageCapability='categories.manage';
export const companyCategoryReactivateCapability='categories.reactivate';
export const companyVatManageCapability='vat-departments.manage';
export const companyVatActivateCapability='vat-departments.activate-draft';
export const staffDisplayNameCapability='staff-display-name.edit';
export const staffAccountStatusCapability='staff-account-status.manage';
export const wholesalePriceListDraftCapability='wholesale-price-lists.create-draft';
export const wholesalePriceListDraftPath='/api/backoffice-staff/company/wholesale-config/price-list-drafts';
export const isWholesalePriceListDraftRequest=(method,path)=>method==='POST'&&path===wholesalePriceListDraftPath;
export const promotionDraftCapability='promotions.create-draft';
export const promotionDraftPath='/api/backoffice-staff/company/promotion-drafts';
export const isPromotionDraftRequest=(method,path)=>method==='POST'&&path===promotionDraftPath;
export const productRenameCapability='product-card.rename';
export const productRenamePath='/api/backoffice-staff/company/product-renames';
export const isProductRenameRequest=(method,path)=>method==='POST'&&path===productRenamePath;
export const wholesalePriceListRenameCapability='wholesale-price-lists.rename';
export const wholesalePriceListRenamePath='/api/backoffice-staff/company/wholesale-config/price-list-renames';
export const isWholesalePriceListRenameRequest=(method,path)=>method==='POST'&&path===wholesalePriceListRenamePath;
export const promotionActivateCapability='promotions.activate-draft';
export const promotionActivatePath='/api/backoffice-staff/company/promotion-draft-activation';
export const isPromotionActivationRequest=(method,path)=>['GET','POST'].includes(method)&&path===promotionActivatePath;
export const wholesaleTierPriceCapability='wholesale-price-lists.edit-tier-price';
export const wholesaleTierPricePath='/api/backoffice-staff/company/wholesale-config/tier-prices';
export const isWholesaleTierPriceRequest=(method,path)=>method==='POST'&&path===wholesaleTierPricePath;
export const productDescriptionCapability='product-card.edit-description';
export const productDescriptionPath='/api/backoffice-staff/company/product-descriptions';
export const isProductDescriptionRequest=(method,path)=>method==='POST'&&path===productDescriptionPath;
export const staffCompanyCapabilities=Object.freeze([productDescriptionCapability,wholesaleTierPriceCapability,promotionActivateCapability,wholesalePriceListRenameCapability,productRenameCapability,promotionDraftCapability,wholesalePriceListDraftCapability,'stores.read','suppliers.read','customers.read','expense-categories.read','customer-categories.read','professions.read','shipping-methods.read','categories.read',companyCategoryManageCapability,companyCategoryReactivateCapability,staffDisplayNameCapability,staffAccountStatusCapability,'vat-departments.read',companyVatManageCapability,companyVatActivateCapability,'product-companies.read','banks.read','company-products.read','purchases.read','recipes.read','supplier-details.read','workforce-role-registry.read','reports-price-changes.read','reports-departments.read','reports-documents.read','reports-delivery.read','reports-deactivations.read','reports-logins.read','reports-sale-deletions.read','reports-pos-sale-actions.read','reports-destructions.read','reports-movements.read','reports-stocktakes.read','reports-stock-snapshot.read','reports-item-snapshot.read','reports-stock-analysis.read','reports-sales-analysis.read','reports-payroll-expenses.read','reports-supplier-invoices.read','reports-supplier-payments.read','reports-supplier-purchases.read','reports-customer-turnover.read',...companyConfigurationActions.map(action=>action.key),...companyOwnerReportActions.map(action=>action.key),...companyPartyControlActions.map(action=>action.key),...companyWholesaleActions.map(action=>action.key),...observerLogisticsActions.map(action=>action.key),...companyProductCenterActions.map(action=>action.key),...finalPassiveCompanyActions.map(action=>action.key),supplierContactCapability,supplierAddressCapability,supplierUnitCapability,supplierBalanceAdjustCapability,supplierDeactivateCapability,supplierReactivateCapability,supplierManualCreateCapability,supplierFiscalCapability,supplierTransferCapability,supplierTaxIdCapability,invoiceProductCardCapability,invoiceProductBarcodesCapability,...companyProtocolAreaActions.map(action=>action.key)]);
export const staffCompanyModules=Object.freeze({[productDescriptionCapability]:"INVENTORY",[wholesaleTierPriceCapability]:"WHOLESALE_B2B",[promotionActivateCapability]:"INVENTORY",[wholesalePriceListRenameCapability]:"WHOLESALE_B2B",[productRenameCapability]:"INVENTORY",[promotionDraftCapability]:"INVENTORY",[wholesalePriceListDraftCapability]:'WHOLESALE_B2B',[staffDisplayNameCapability]:null,[staffAccountStatusCapability]:null,[companyCategoryManageCapability]:'INVENTORY',[companyCategoryReactivateCapability]:'INVENTORY',[companyVatManageCapability]:'INVENTORY',[companyVatActivateCapability]:'INVENTORY',[invoiceProductCardCapability]:'INVENTORY',[invoiceProductBarcodesCapability]:'INVENTORY',[supplierTaxIdCapability]:'INVENTORY',[supplierFiscalCapability]:'INVENTORY',[supplierManualCreateCapability]:'INVENTORY',[supplierBalanceAdjustCapability]:'INVENTORY',[supplierDeactivateCapability]:'INVENTORY',[supplierReactivateCapability]:'INVENTORY',[supplierAddressCapability]:'INVENTORY',[supplierUnitCapability]:'INVENTORY',[supplierContactCapability]:'INVENTORY','stores.read':'INVENTORY','suppliers.read':'INVENTORY','customers.read':'POS','expense-categories.read':'CASH_CONTROL','customer-categories.read':'CORE','professions.read':'CORE','shipping-methods.read':'CORE','categories.read':'INVENTORY','vat-departments.read':'INVENTORY','product-companies.read':'INVENTORY','banks.read':'CORE','company-products.read':'INVENTORY','purchases.read':'INVENTORY','recipes.read':'INVENTORY','supplier-details.read':'INVENTORY','workforce-role-registry.read':'PERSONNEL_BASIC','reports-price-changes.read':'INVENTORY','reports-departments.read':'INVENTORY','reports-documents.read':'INVENTORY','reports-delivery.read':'INVENTORY','reports-deactivations.read':null,'reports-logins.read':'INVENTORY','reports-sale-deletions.read':null,'reports-pos-sale-actions.read':null,'reports-destructions.read':null,'reports-movements.read':'INVENTORY','reports-stocktakes.read':'INVENTORY','reports-stock-snapshot.read':'INVENTORY','reports-item-snapshot.read':'INVENTORY','reports-stock-analysis.read':'INVENTORY','reports-sales-analysis.read':'INVENTORY','reports-payroll-expenses.read':'INVENTORY','reports-supplier-invoices.read':'INVENTORY','reports-supplier-payments.read':'INVENTORY','reports-supplier-purchases.read':'INVENTORY','reports-customer-turnover.read':'CORE',...Object.fromEntries(companyConfigurationActions.map(action=>[action.key,action.module])),...Object.fromEntries(companyOwnerReportActions.map(action=>[action.key,action.module])),...Object.fromEntries(companyPartyControlActions.map(action=>[action.key,action.module])),...Object.fromEntries(companyWholesaleActions.map(action=>[action.key,action.module])),...Object.fromEntries(observerLogisticsActions.map(action=>[action.key,action.module])),...Object.fromEntries(companyProductCenterActions.map(action=>[action.key,action.module])),...Object.fromEntries(finalPassiveCompanyActions.map(action=>[action.key,action.module])),...Object.fromEntries(companyProtocolAreaActions.map(action=>[action.key,action.module]))});
export const staffCompanyPermissionSections=Object.freeze([{key:'company',label:'Εταιρικές προβολές',actions:Object.freeze([
  ...companyProtocolAreaActions.map(({module,...action})=>action),
  {key:'stores.read',label:'Προβολή καταστημάτων εταιρείας',description:'Βλέπει τον κατάλογο καταστημάτων της εταιρείας, χωρίς ρυθμίσεις ή είσοδο στη διαχείρισή τους.'},
  {key:'suppliers.read',label:'Προβολή προμηθευτών εταιρείας',description:'Βλέπει στοιχεία επικοινωνίας και ΑΦΜ προμηθευτών της εταιρείας, χωρίς πληρωμές ή αλλαγές.'},
  {key:'expense-categories.read',label:'Προβολή εταιρικών κατηγοριών εξόδων',description:'Βλέπει τις κατηγορίες εξόδων και το πλήθος χρήσεών τους στην εταιρεία, χωρίς αλλαγές ή πληρωμές.'},
  {key:'customer-categories.read',label:'Προβολή εταιρικών κατηγοριών πελατών',description:'Βλέπει τις κατηγορίες πελατών και τις καταχωρισμένες επιλογές τους, χωρίς αλλαγές.'},
  {key:'professions.read',label:'Προβολή εταιρικών επαγγελμάτων',description:'Βλέπει επαγγέλματα και το πλήθος πελατών ανά επάγγελμα στην εταιρεία, χωρίς αλλαγές.'},
  {key:'shipping-methods.read',label:'Προβολή εταιρικών τρόπων αποστολής',description:'Βλέπει τους ενεργούς τρόπους αποστολής της εταιρείας, χωρίς αλλαγές ή στοιχεία τραπεζών/POS.'},
  {key:'categories.read',label:'Προβολή εταιρικών κατηγοριών προϊόντων',description:'Βλέπει κατηγορίες, υποκατηγορίες και πλήθη προϊόντων της εταιρείας, χωρίς ταξινόμηση ή αλλαγές.'},
  {key:companyCategoryManageCapability,contextOnly:true,label:'Δημιουργία και μετονομασία κατηγοριών',description:'Δημιουργεί και μετονομάζει κοινές κατηγορίες και υποκατηγορίες ειδών της εταιρείας.',requires:['categories.read']},
  {key:companyCategoryReactivateCapability,contextOnly:true,label:'Επανενεργοποίηση αχρησιμοποίητης κατηγορίας',description:'Επανενεργοποιεί αχρησιμοποίητες εταιρικές κατηγορίες και υποκατηγορίες με ενεργή γονική κατηγορία.',requires:['categories.read']},
  {key:'vat-departments.read',label:'Προβολή εταιρικών τμημάτων ΦΠΑ',description:'Βλέπει τμήματα ΦΠΑ, καταχωρισμένους συντελεστές και απαλλαγές, χωρίς αλλαγές.'},
  {key:companyVatManageCapability,contextOnly:true,label:'Δημιουργία και μετονομασία τμήματος ΦΠΑ',description:'Δημιουργεί ανενεργό τμήμα ΦΠΑ και μετονομάζει τμήματα της εταιρείας.',requires:['vat-departments.read']},
  {key:companyVatActivateCapability,contextOnly:true,label:'Ρύθμιση συντελεστή και ενεργοποίηση νέου τμήματος ΦΠΑ',description:'Ορίζει θετικό συντελεστή και ενεργοποιεί ανενεργό, αχρησιμοποίητο τμήμα ΦΠΑ χωρίς φορολογική αντιστοίχιση.',requires:['vat-departments.read']},
  {key:'product-companies.read',label:'Προβολή εταιρειών προϊόντων',description:'Βλέπει τις εταιρείες προϊόντων και τα πλήθη τους στην εταιρεία, χωρίς αντιστοιχίσεις ή αλλαγές.'},
  {key:'banks.read',label:'Προβολή εταιρικού καταλόγου τραπεζών',description:'Βλέπει τις ενεργές εγγραφές τραπεζών και τους λογιστικούς κωδικούς τους, χωρίς λογαριασμούς ή κινήσεις.'},
  {key:'company-products.read',label:'Προβολή εταιρικών προϊόντων και τιμών κόστους',description:'Βλέπει έως 500 εταιρικά προϊόντα ή αποτελέσματα αναζήτησης, με τιμές πώλησης και κόστους, χωρίς αλλαγές.'},
  {key:'purchases.read',label:'Προβολή πρόσφατων εταιρικών αγορών',description:'Βλέπει μεταδεδομένα έως 300 πρόσφατων αγορών της εταιρείας, χωρίς αρχεία ή εγκρίσεις.'},
  {key:'recipes.read',label:'Προβολή εταιρικών συνταγών και κόστους',description:'Βλέπει συνταγές και διαθέσιμο κόστος εταιρικών συστατικών, χωρίς αλλαγές ή παρασκευή.'},
  {key:'supplier-details.read',requires:['suppliers.read'],label:'Προβολή εταιρικής καρτέλας προμηθευτή',description:'Βλέπει στοιχεία προμηθευτή, έως 200 αγορές και πληρωμές και εκτιμώμενο υπόλοιπο του παραθύρου, χωρίς αλλαγές.'},
  {key:'workforce-role-registry.read',label:'Προβολή πλήρους εταιρικού καταλόγου ρόλων προσωπικού',description:'Βλέπει όλους τους ρόλους προσωπικού και τα συνολικά εταιρικά πλήθη, εφόσον υπάρχει ενεργό κατάστημα με BASIC προσωπικό.'},
  {key:'reports-price-changes.read',label:'Προβολή εταιρικής αναφοράς μεταβολών τιμών',description:'Βλέπει έως 5.000 εταιρικές μεταβολές τιμών, περιλαμβανομένων γενικών μεταβολών χωρίς κατάστημα.'},
  {key:'reports-departments.read',label:'Προβολή εταιρικής διοικητικής αναφοράς τμημάτων',description:'Βλέπει ποσότητες και αξίες ολοκληρωμένων εταιρικών πωλήσεων ανά κατηγορία και ΦΠΑ· δεν αποτελεί φορολογικό Ζ.'},
  {key:'reports-documents.read',label:'Προβολή εταιρικής αναφοράς παραστατικών',description:'Βλέπει έως 5.000 αγορές και 5.000 πωλήσεις με οικονομικά μεταδεδομένα και στοιχεία συναλλασσομένων, χωρίς αρχεία ή φορολογική διαβίβαση.'},
  {key:'reports-delivery.read',label:'Προβολή εταιρικής αναφοράς δελτίων delivery',description:'Βλέπει έως 5.000 δελτία και τις γραμμές τους με στοιχεία παραλήπτη και διαθέσιμες αξίες, χωρίς αποστολή ή διαβίβαση.'},
  {key:'reports-deactivations.read',label:'Εταιρική αναφορά απενεργοποιήσεων προϊόντων',description:'Προβολή εταιρικού ιστορικού στο επιλεγμένο χρονικό παράθυρο, χωρίς αλλαγές ή ενέργειες.'},
  {key:'reports-logins.read',label:'Εταιρική αναφορά συνδέσεων χρηστών (email/IP)',description:'Βλέπει ονόματα, email, ρόλους, συσκευές και διευθύνσεις IP των συνδέσεων της εταιρείας.'},
  {key:'reports-sale-deletions.read',label:'Εταιρική αναφορά διαγραφών καλαθιού',description:'Προβολή εταιρικού ιστορικού στο επιλεγμένο χρονικό παράθυρο, χωρίς αλλαγές ή ενέργειες.'},
  {key:'reports-pos-sale-actions.read',label:'Εταιρική αναφορά ενεργειών πωλήσεων POS',description:'Προβολή εταιρικού ιστορικού στο επιλεγμένο χρονικό παράθυρο, χωρίς αλλαγές ή ενέργειες.'},
  {key:'reports-destructions.read',label:'Εταιρική αναφορά καταστροφών POS και κόστους',description:'Προβολή εταιρικού ιστορικού στο επιλεγμένο χρονικό παράθυρο, χωρίς αλλαγές ή ενέργειες.'},
  {key:'reports-movements.read',label:'Εταιρική αναφορά κινήσεων αποθέματος και κόστους',description:'Προβολή εταιρικού ιστορικού στο επιλεγμένο χρονικό παράθυρο, χωρίς αλλαγές ή ενέργειες.'},
  {key:'reports-stocktakes.read',requires:['stores.read'],label:'Εταιρική αναφορά απογραφών και διαφορών',description:'Βλέπει αναφορά και διαθέσιμες αξίες της εταιρείας, με ρητή πρόσβαση στον κατάλογο καταστημάτων, χωρίς αλλαγές.'},
  {key:'reports-stock-snapshot.read',requires:['stores.read'],label:'Εταιρική αναφορά στιγμιοτύπου αποθήκης και κόστους',description:'Βλέπει αναφορά και διαθέσιμες αξίες της εταιρείας, με ρητή πρόσβαση στον κατάλογο καταστημάτων, χωρίς αλλαγές.'},
  {key:'reports-item-snapshot.read',requires:['stores.read'],label:'Εταιρική αναφορά στιγμιοτύπου είδους και κόστους',description:'Βλέπει αναφορά και διαθέσιμες αξίες της εταιρείας, με ρητή πρόσβαση στον κατάλογο καταστημάτων, χωρίς αλλαγές.'},
  {key:'reports-stock-analysis.read',requires:['stores.read'],label:'Εταιρική αναφορά ανάλυσης αποθήκης και κόστους',description:'Βλέπει αναφορά και διαθέσιμες αξίες της εταιρείας, με ρητή πρόσβαση στον κατάλογο καταστημάτων, χωρίς αλλαγές.'},
  {key:'reports-sales-analysis.read',requires:['stores.read'],label:'Εταιρική αναφορά ανάλυσης πωλήσεων και κέρδους',description:'Βλέπει αναφορά και διαθέσιμες αξίες της εταιρείας, με ρητή πρόσβαση στον κατάλογο καταστημάτων, χωρίς αλλαγές.'},
  {key:'reports-payroll-expenses.read',requires:['stores.read', 'reports-sales-analysis.read'],label:'Εταιρική αναφορά καταγεγραμμένων πληρωμών προσωπικού',description:'Βλέπει ονόματα υπαλλήλων, συνδεδεμένες πληρωμές και ποσά καταγεγραμμένων εξόδων. Δεν αποδεικνύει εξόφληση ή δεδουλευμένα.'},
  {key:'reports-supplier-invoices.read',requires:['suppliers.read'],label:'Εταιρική αναφορά παραστατικών προμηθευτών',description:'Βλέπει οικονομικά ποσά και στοιχεία συναλλασσομένων στο επιλεγμένο διάστημα, χωρίς αρχεία, εξαγωγή ή αλλαγές.'},
  {key:'reports-supplier-payments.read',requires:['suppliers.read'],label:'Εταιρική αναφορά πληρωμών προμηθευτών',description:'Βλέπει οικονομικά ποσά και στοιχεία συναλλασσομένων στο επιλεγμένο διάστημα, χωρίς αρχεία, εξαγωγή ή αλλαγές.'},
  {key:'reports-supplier-purchases.read',requires:['suppliers.read'],label:'Εταιρική αναφορά αγορών ανά προμηθευτή',description:'Βλέπει οικονομικά ποσά και στοιχεία συναλλασσομένων στο επιλεγμένο διάστημα, χωρίς αρχεία, εξαγωγή ή αλλαγές.'},
  {key:'reports-customer-turnover.read',requires:['customers.read'],label:'Εταιρική αναφορά τζίρου και επιστροφών πελατών',description:'Βλέπει οικονομικά ποσά και στοιχεία συναλλασσομένων στο επιλεγμένο διάστημα, χωρίς αρχεία, εξαγωγή ή αλλαγές.'},
  ...companyConfigurationActions.map(({module,...action})=>action),
  ...companyOwnerReportActions.map(({module,...action})=>action),
  ...companyPartyControlActions.map(({module,...action})=>action),
  {key:supplierTransferCapability,requires:['supplier-control-report.read'],label:'Μεταφορά ειδών και κωδικών προμηθευτή',description:'Μεταφέρει επιλεγμένα είδη ή κωδικούς μεταξύ προμηθευτών της ίδιας εταιρείας.'},
  {key:supplierManualCreateCapability,label:'Χειροκίνητη δημιουργία προμηθευτή',description:'Δημιουργεί νέα κοινή καρτέλα προμηθευτή για όλη την εταιρεία.'},
  {key:supplierFiscalCapability,requires:['supplier-card.read'],label:'Φορολογικές και λογιστικές ρυθμίσεις προμηθευτή',description:'Αλλάζει ΔΟΥ, ΜΥΦ, λογιστικούς κωδικούς, κατηγορία και προτιμήσεις ΦΠΑ/πληρωμής στην κοινή καρτέλα της εταιρείας. Το ΑΦΜ εμφανίζεται για αναφορά.'},
  {key:supplierTaxIdCapability,requires:['supplier-card.read'],label:'Διόρθωση ΑΦΜ καρτέλας προμηθευτή',description:'Ελέγχει το ΑΦΜ και το αλλάζει στην κοινή καρτέλα με αιτιολογία και επιβεβαίωση. Καρτέλα με συνδεδεμένες αγορές ή πληρωμές απαιτεί ειδικό έλεγχο.'},
  {key:supplierContactCapability,requires:['supplier-card.read'],label:'Επεξεργασία βασικών στοιχείων προμηθευτή',description:'Αλλάζει επωνυμία, τηλέφωνα και email στην κοινή καρτέλα προμηθευτή της εταιρείας.'},
  {key:supplierBalanceAdjustCapability,requires:['supplier-card.read','supplier-balances.read'],label:'Διόρθωση υπολοίπου προμηθευτή',description:'Καταχωρίζει αιτιολογημένη προσαρμογή υπολοίπου στην εταιρεία.'},
  {key:supplierDeactivateCapability,requires:['supplier-card.read'],label:'Απενεργοποίηση προμηθευτή',description:'Απενεργοποιεί την κοινή καρτέλα προμηθευτή της εταιρείας και διατηρεί το ιστορικό.'},
  {key:supplierReactivateCapability,requires:['supplier-card.read'],label:'Επανενεργοποίηση προμηθευτή',description:'Ενεργοποιεί ξανά υπάρχουσα ανενεργή καρτέλα προμηθευτή της εταιρείας.'},
  {key:invoiceProductCardCapability,contextOnly:true,label:'Διόρθωση εταιρικής καρτέλας είδους από τιμολόγιο',description:'Αλλάζει την ονομασία και τη βασική λιανική της εταιρικής καρτέλας από συνδεδεμένη γραμμή τιμολογίου.'},
  {key:invoiceProductBarcodesCapability,contextOnly:true,label:'Διαχείριση εταιρικών barcodes είδους από τιμολόγιο',description:'Προσθέτει, διορθώνει ή αφαιρεί barcodes στο είδος που είναι συνδεδεμένο με τη γραμμή τιμολογίου.'},
  {key:supplierAddressCapability,requires:['supplier-card.read'],label:'Διαχείριση διευθύνσεων προμηθευτή',description:'Προσθέτει και αφαιρεί διευθύνσεις στην κοινή καρτέλα ενεργού προμηθευτή της εταιρείας.'},
  {key:supplierUnitCapability,requires:['supplier-card.read'],label:'Διαχείριση μονάδων προμηθευτή',description:'Προσθέτει και αφαιρεί επιχειρηματικές μονάδες στην κοινή καρτέλα ενεργού προμηθευτή της εταιρείας.'},
  {key:productDescriptionCapability,contextOnly:true,label:"Επεξεργασία περιγραφής κοινού προϊόντος",description:"Αλλάζει ή καθαρίζει την περιγραφή της εταιρικής καρτέλας.",requires:["product-card.read"]},
  {key:productRenameCapability,contextOnly:true,label:"Μετονομασία κοινού προϊόντος",description:"Αλλάζει την ονομασία στην κοινή καρτέλα προϊόντος της εταιρείας.",requires:["product-card.read"]},
  {key:promotionActivateCapability,contextOnly:true,label:"Ενεργοποίηση πρόχειρης προσφοράς",description:"Ενεργοποιεί καταχωρισμένη ποσοστιαία πρόχειρη προσφορά μετά από έλεγχο επικαλύψεων.",requires:["product-center.read"]},
  {key:promotionDraftCapability,contextOnly:true,label:"Δημιουργία πρόχειρης προσφοράς",description:"Καταχωρίζει ανενεργή ποσοστιαία προσφορά για ένα προϊόν και ένα κατάστημα.",requires:["product-center.read","stores.read"]},
  {key:wholesaleTierPriceCapability,contextOnly:true,label:"Αλλαγή τιμής κλίμακας χονδρικής",description:"Αλλάζει την τιμή και τη βάση ΦΠΑ υπάρχουσας κλίμακας ενεργού τιμοκαταλόγου.",requires:["wholesale-price-lists.read"]},
  {key:wholesalePriceListRenameCapability,contextOnly:true,label:"Μετονομασία τιμοκαταλόγου χονδρικής",description:"Αλλάζει την ονομασία υπάρχοντος τιμοκαταλόγου στην εταιρεία.",requires:["wholesale-price-lists.read"]},
  {key:wholesalePriceListDraftCapability,contextOnly:true,label:"Δημιουργία πρόχειρου τιμοκαταλόγου χονδρικής",description:"Δημιουργεί ανενεργό τιμοκατάλογο στην εταιρεία.",requires:["wholesale-price-lists.read"]},
  ...companyWholesaleActions.map(({module,...action})=>action),
  ...observerLogisticsActions.map(({module,...action})=>action),
  ...companyProductCenterActions.map(({module,...action})=>action),
  ...finalPassiveCompanyActions.map(({module,...action})=>action),
  {key:staffAccountStatusCapability,contextOnly:true,requires:['staff-policy.read'],label:'Ενεργοποίηση και απενεργοποίηση χειριστών',description:'Αλλάζει την κατάσταση άλλων προσωπικών λογαριασμών της ίδιας εταιρείας και τερματίζει τις ενεργές συνεδρίες τους.'},
  {key:staffDisplayNameCapability,contextOnly:true,requires:['staff-policy.read'],label:'Διόρθωση εμφανιζόμενου ονοματεπωνύμου χειριστή',description:'Αλλάζει μόνο το εμφανιζόμενο ονοματεπώνυμο άλλου υπάρχοντος χειριστή της ίδιας εταιρείας.'},
  {key:'customers.read',label:'Προβολή πελατών, υπολοίπων και πιστωτικών ορίων εταιρείας',description:'Βλέπει στοιχεία επικοινωνίας, έκπτωση, οικονομικό υπόλοιπο και πιστωτικό όριο πελατών όλης της εταιρείας, χωρίς κινήσεις ή αλλαγές.'}
])}]);
export function validStaffCompanyCapabilities(value){
  return Array.isArray(value)&&value.length<=staffCompanyCapabilities.length&&new Set(value).size===value.length&&value.every(key=>staffCompanyCapabilities.includes(key))&&staffCompanyPermissionSections.flatMap(section=>section.actions).every(action=>!value.includes(action.key)||(action.requires||[]).every(key=>value.includes(key)));
}
export function staffCompanyCapabilityDependencies(key){
 const actions=staffCompanyPermissionSections.flatMap(section=>section.actions),found=new Set(),pending=[key];
 while(pending.length){const current=pending.pop();for(const dependency of actions.find(action=>action.key===current)?.requires||[])if(!found.has(dependency)){found.add(dependency);pending.push(dependency)}}
 return [...found];
}
export function changeStaffCompanyCapability(capabilities,key,enabled){
 if(!staffCompanyCapabilities.includes(key))return [...capabilities];
 const next=new Set(capabilities);enabled?next.add(key):next.delete(key);
 const actions=staffCompanyPermissionSections.flatMap(section=>section.actions);
 let changed=true;
 while(changed){changed=false;for(const action of actions){
  if(!next.has(action.key))continue;
  for(const dependency of action.requires||[])if(!next.has(dependency)){
   enabled?next.add(dependency):next.delete(action.key);changed=true;
  }
 }}
 return [...next];
}
export function staffCompanySupplierId(path){
 const match=/^\/api\/commerce\/suppliers\/([^/]+)\/detail$/.exec(path);if(!match)return null;
 let value;try{value=decodeURIComponent(match[1])}catch{return null}
 return value&&value.length<=160&&value.trim()===value&&!/[\/\\\u0000-\u001f\u007f]/.test(value)?value:null;
}
export function staffCompanyDeliveryNoteId(path){
 const match=/^\/api\/reports\/delivery\/([^/]+)\/lines$/.exec(path);if(!match)return null;
 let value;try{value=decodeURIComponent(match[1])}catch{return null}
 return value&&value.length<=160&&value.trim()===value&&!/[\/\\\u0000-\u001f\u007f]/.test(value)?value:null;
}
export function staffCompanyReportProductId(path,family){
 if(typeof path!=='string'||/[?#]/.test(path))return null;
 const pattern=family==='stock-analysis'?/^\/api\/reports\/stock-analysis\/([^/]+)\/movements$/:family==='sales-analysis'?/^\/api\/reports\/sales-analysis\/([^/]+)$/:null;
 const match=pattern?.exec(path);if(!match)return null;let value;try{value=decodeURIComponent(match[1])}catch{return null}
 return value&&value.length<=160&&value.trim()===value&&!/[\/\\\u0000-\u001f\u007f]/.test(value)?value:null;
}
export const companyCategoryManagePrefix='/api/backoffice-staff/company/taxonomy';
export function companyCategoryManageRoute(method,path){
  if(typeof path!=='string'||/[?#]/.test(path)||!path.startsWith(companyCategoryManagePrefix+'/'))return null;
  const [kind,rawId,...extra]=path.slice(companyCategoryManagePrefix.length+1).split('/');
  if(extra.length||!['categories','subcategories'].includes(kind))return null;
  if(method==='POST'&&rawId===undefined)return {kind};
  if(method!=='PATCH'||!rawId)return null;
  const id=supplierRouteId(rawId);
  return id?{kind,id}:null;
}
export const companyVatManagePath=companyCategoryManagePrefix+'/vat-departments';
export function companyVatManageRoute(method,path){
  if(typeof path!=='string'||/[?#]/.test(path))return null;
  if(method==='POST'&&path===companyVatManagePath)return {};
  if(method!=='PATCH'||!path.startsWith(companyVatManagePath+'/'))return null;
  const id=supplierRouteId(path.slice(companyVatManagePath.length+1));
  return id?{id}:null;
}
export const staffDisplayNamePrefix='/api/backoffice-staff/company/staff-display-names';
export function staffDisplayNameTarget(method,path){
  if(method!=='PATCH'||typeof path!=='string'||/[?#]/.test(path)||!path.startsWith(staffDisplayNamePrefix+'/'))return null;
  return supplierRouteId(path.slice(staffDisplayNamePrefix.length+1));
}
export const staffAccountStatusPrefix='/api/backoffice-staff/company/staff-account-status';
export function staffAccountStatusTarget(method,path){
  if(method!=='PATCH'||typeof path!=='string'||/[?#]/.test(path)||!path.startsWith(staffAccountStatusPrefix+'/'))return null;
  return supplierRouteId(path.slice(staffAccountStatusPrefix.length+1));
}
export function companyVatActivateRoute(method,path){
  if(method!=='POST'||typeof path!=='string'||/[?#]/.test(path)||!path.startsWith(companyVatManagePath+'/')||!path.endsWith('/activate-draft'))return null;
  const id=supplierRouteId(path.slice(companyVatManagePath.length+1,-'/activate-draft'.length));
  return id?{id}:null;
}
export function companyCategoryReactivateRoute(method,path){
  if(method!=='POST'||typeof path!=='string'||/[?#]/.test(path)||!path.startsWith(companyCategoryManagePrefix+'/'))return null;
  const [kind,rawId,action,...extra]=path.slice(companyCategoryManagePrefix.length+1).split('/');
  if(extra.length||action!=='reactivate'||!['categories','subcategories'].includes(kind))return null;
  const id=supplierRouteId(rawId);
  return id?{kind,id}:null;
}
export const companyDelegatedReadsPath='/api/backoffice-staff/company/delegated-reads';
export const isCompanyDelegatedReadsRequest=(method,path)=>['GET','PATCH'].includes(method)&&path===companyDelegatedReadsPath;
export function staffCompanyRequestCapability(method,path){
  if(isCompanyDelegatedReadsRequest(method,path))return 'staff-policy.read';
  if(isProductDescriptionRequest(method,path))return productDescriptionCapability;
  if(isProductRenameRequest(method,path))return productRenameCapability;
  if(isPromotionActivationRequest(method,path))return promotionActivateCapability;
  if(isPromotionDraftRequest(method,path))return promotionDraftCapability;
  if(isWholesaleTierPriceRequest(method,path))return wholesaleTierPriceCapability;
  if(isWholesalePriceListRenameRequest(method,path))return wholesalePriceListRenameCapability;
  if(isWholesalePriceListDraftRequest(method,path))return wholesalePriceListDraftCapability;
  if(companyCategoryReactivateRoute(method,path))return companyCategoryReactivateCapability;
  if(companyVatManageRoute(method,path))return companyVatManageCapability;
  if(staffAccountStatusTarget(method,path))return staffAccountStatusCapability;
  if(companyVatManageRoute(method,path))return companyVatManageCapability;
  if(companyVatActivateRoute(method,path))return companyVatActivateCapability;
  if(staffDisplayNameTarget(method,path))return staffDisplayNameCapability;
  if(companyCategoryManageRoute(method,path))return companyCategoryManageCapability;
  const supplierWrite=staffSupplierManagementRoute(method,path);
  if(supplierWrite)return supplierWrite.capability;
  if(method!=='GET')return null;
  if(path==='/api/owner-products/stores')return 'stores.read';
  if(path==='/api/commerce/suppliers')return 'suppliers.read';
  if(path==='/api/commerce/customers')return 'customers.read';
  if(path==='/api/management/expense-categories')return 'expense-categories.read';
  if(path==='/api/management/customer-categories')return 'customer-categories.read';
  if(path==='/api/management/professions')return 'professions.read';
  if(path==='/api/management/business-units/shipping-methods')return 'shipping-methods.read';
  if(path==='/api/management/categories')return 'categories.read';
  if(path==='/api/management/vat-departments')return 'vat-departments.read';
  if(path==='/api/management/product-companies')return 'product-companies.read';
  if(path==='/api/management/business-units/banks')return 'banks.read';
  if(path==='/api/commerce/products')return 'company-products.read';
  if(path==='/api/commerce/purchases')return 'purchases.read';
  if(path==='/api/commerce/recipes')return 'recipes.read';
  if(staffCompanySupplierId(path)!==null)return 'supplier-details.read';
  if(path==='/api/backoffice-staff/company/workforce-roles')return 'workforce-role-registry.read';
  if(path==='/api/reports/price-changes')return 'reports-price-changes.read';
  if(path==='/api/reports/departments')return 'reports-departments.read';
  if(path==='/api/reports/documents')return 'reports-documents.read';
  if(path==='/api/reports/delivery'||staffCompanyDeliveryNoteId(path)!==null)return 'reports-delivery.read';
  if(path==='/api/reports/deactivations')return 'reports-deactivations.read';
  if(path==='/api/reports/logins')return 'reports-logins.read';
  if(path==='/api/reports/sale-deletions')return 'reports-sale-deletions.read';
  if(path==='/api/reports/pos-sale-actions')return 'reports-pos-sale-actions.read';
  if(path==='/api/reports/destructions')return 'reports-destructions.read';
  if(path==='/api/reports/movements')return 'reports-movements.read';
  if(path==='/api/reports/stocktakes')return 'reports-stocktakes.read';
  if(path==='/api/reports/stock-snapshot')return 'reports-stock-snapshot.read';
  if(path==='/api/reports/item-snapshot')return 'reports-item-snapshot.read';
  if(path==='/api/reports/stock-analysis')return 'reports-stock-analysis.read';
  if(path==='/api/reports/sales-analysis')return 'reports-sales-analysis.read';
  if(path==='/api/reports/recorded-payroll-expenses')return 'reports-payroll-expenses.read';
  if(staffCompanyReportProductId(path,'stock-analysis')!==null)return 'reports-stock-analysis.read';
  if(staffCompanyReportProductId(path,'sales-analysis')!==null)return 'reports-sales-analysis.read';
  if(path==='/api/supplier-control/reports/invoices')return 'reports-supplier-invoices.read';
  if(path==='/api/supplier-control/reports/payments')return 'reports-supplier-payments.read';
  if(path==='/api/supplier-control/reports/purchases')return 'reports-supplier-purchases.read';
  if(path==='/api/customer-control/turnover')return 'reports-customer-turnover.read';
  return companyConfigurationRequest(method,path)?.capability??companyOwnerReportRequest(method,path)?.capability??companyPartyControlRequest(method,path)?.capability??companyWholesaleRequest(method,path)?.capability??observerLogisticsRequest(method,path)?.capability??companyProductCenterRequest(method,path)?.capability??finalPassiveCompanyRequest(method,path)?.capability??null;
}
