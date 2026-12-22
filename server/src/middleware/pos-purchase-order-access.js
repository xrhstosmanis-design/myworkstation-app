import {prisma} from "../prisma.js";
import {requireStoreModule} from "./module-access.js";

export async function readPosOrdersProfile(db,user){
 if(user?.tokenType!=="STORE_OPERATOR"||!user.storeId||!user.companyId)return null;
 const [profile]=await db.$queryRaw`SELECT p."backofficeMenu",p."permissions",p."posAccess"
  FROM "StoreOperatorCredential" c JOIN "StoreOperatorProfile" p
   ON p."employeeId"=c."employeeId" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
  WHERE c."id"=${user.operatorId||user.id} AND c."companyId"=${user.companyId} AND c."storeId"=${String(user.storeId)}
   AND c."active"=TRUE LIMIT 1`;
 return profile&&profile.posAccess!==false&&profile.backofficeMenu?.orders===true?profile:null;
}

// Mounted before every purchase-order handler, including posting/reconciliation.
// A StoreOperator role alone never grants this workspace.
export function createPosPurchaseOrderAccess(db=prisma,entitlement=requireStoreModule("INVENTORY")){
 return async(req,res,next)=>{
  if(req.user?.tokenType!=="STORE_OPERATOR")return next();
  try{
   const user=req.user,storeId=String(user.storeId||""),companyId=user.companyId;
   const profile=await readPosOrdersProfile(db,user);
   if(!profile)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα «Παραγγελίες» από το BackOffice.",code:"POS_ORDERS_ACCESS_DENIED"});
   for(const requested of [req.query?.storeId,req.body?.storeId])if(requested&&String(requested)!==storeId)
    return res.status(403).json({error:"Η πρόσβαση ισχύει μόνο για το κατάστημά σου.",code:"POS_ORDERS_STORE_DENIED"});
   const invoiceShelfLabels=req.route?.path==="/api/purchase-orders/:orderId/detail"&&req.query?.shelfLabels==="true";
   const path=invoiceShelfLabels?"/"+encodeURIComponent(req.params.orderId)+"/detail":String(req.path||"/").replace(/\/$/,"")||"/";
   const method=req.method;
   const commerce=String(req.baseUrl||"").includes("/commerce/");
   const collection=!commerce&&((path==="/report"&&method==="GET")||(path==="/"&&method==="POST"));
   const match=path.match(/^\/([^/]+)(?:\/(.*))?$/);
   const myDataPrefill=req.route?.path==="/documents/mydata/orders/:orderId/prefill"&&method==="POST";
   const tail=match?.[2]||"",orderId=invoiceShelfLabels||myDataPrefill?req.params.orderId:match?.[1];
   const supplierCorrection=!commerce&&match&&((tail==="supplier-correction-preview"&&method==="GET")||(tail==="supplier-correction"&&method==="POST"));
   if(supplierCorrection&&profile.permissions?.correctInvoiceSupplier!==true)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα διόρθωσης προμηθευτή στο POS.",code:"POS_INVOICE_SUPPLIER_CORRECTION_DENIED"});
   const supplierAction=!commerce&&match&&((tail==="issuer-supplier-preview"&&method==="GET")||(tail==="issuer-supplier"&&method==="POST"));
   const orderAction=!commerce&&match&&((!tail&&method==="PATCH")||(tail==="detail"&&method==="GET")||(tail==="reconcile-ocr-total"&&method==="POST")||(["lines","assistant-line-transfer"].includes(tail)&&method==="POST")||(/^lines\/[^/]+$/.test(tail)&&["PATCH","DELETE"].includes(method)));
   const ocrAction=commerce&&match&&((["ocr-lines","catalog-matches"].includes(tail)&&method==="GET")||(/^ocr-lines\/[^/]+\/(?:search|options|catalog-matches|product-proposal)$/.test(tail)&&method==="GET")||(/^ocr-lines\/[^/]+\/(?:resolve-existing|create-product|confirm-product)$/.test(tail)&&method==="POST")||(/^invoice-assistant\/(?:source|preview)$/.test(tail)&&["GET","POST"].includes(method)));
   const archiveAction=!commerce&&match&&tail==="archive"&&method==="POST";
   const canArchivePurchaseInvoiceDraft=profile.permissions?.archivePurchaseInvoiceDraft===true;
   if(archiveAction&&!canArchivePurchaseInvoiceDraft)return res.status(403).json({error:"Δεν έχεις δικαίωμα αρχειοθέτησης πρόχειρου τιμολογίου στο POS.",code:"POS_INVOICE_ARCHIVE_DENIED"});
   const emailAction=!commerce&&match&&tail==="email"&&method==="POST";
   if(emailAction&&profile.permissions?.emailPurchaseOrder!==true)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα αποστολής παραγγελίας στο POS.",code:"POS_ORDER_EMAIL_DENIED"});
   if(!collection&&!orderAction&&!ocrAction&&!supplierAction&&!supplierCorrection&&!emailAction&&!archiveAction&&!myDataPrefill)return res.status(403).json({error:"Η ενέργεια δεν ανήκει στην καταχώριση τιμολογίου POS.",code:"POS_ORDERS_ACTION_DENIED"});
   const canCreateInvoiceSupplier=profile.permissions?.createInvoiceSupplier===true;
   if(supplierAction&&!canCreateInvoiceSupplier)return res.status(403).json({error:"Δεν έχεις δικαίωμα δημιουργίας προμηθευτή από πρόχειρο.",code:"POS_INVOICE_SUPPLIER_DENIED"});
   if((req.body?.addBarcode||(/\/confirm-product$/.test(tail)&&Boolean(req.body?.barcode))||(/\/create-product$/.test(tail)&&["PROVIDED","GENERATED"].includes(req.body?.barcodeMode)))&&profile.permissions?.addBarcode!==true)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα προσθήκης barcode.",code:"POS_ORDERS_BARCODE_DENIED"});
   const canPostInvoice=profile.permissions?.postPurchaseInvoice===true;
   if(invoiceShelfLabels&&!canPostInvoice)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα τελικής καταχώρισης τιμολογίου στο POS."});
   const canEditProductTaxonomy=profile.permissions?.editInvoiceProductTaxonomy===true;
   if(!commerce&&orderAction&&!tail&&method==="PATCH"&&req.body?.status==="INVOICED"&&!canPostInvoice)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα τελικής καταχώρισης τιμολογίου στο POS."});
   // FINAL may post a manual order directly, so retail changes need the posting right on every status.
   const retailSelections=req.body?.retailPriceSelections;
   if(!commerce&&orderAction&&!tail&&method==="PATCH"&&retailSelections!==undefined&&!(Array.isArray(retailSelections)&&!retailSelections.length)&&!canPostInvoice)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα αλλαγής λιανικής μέσα από τιμολόγιο στο POS.",code:"POS_INVOICE_RETAIL_DENIED"});
   const changesTaxonomy=!commerce&&orderAction&&/^lines\/[^/]+$/.test(tail)&&method==="PATCH"&&req.body?.productTaxonomy!==undefined
    ||commerce&&ocrAction&&/\/create-product$/.test(tail)&&["categoryId","subcategoryId","vatDepartmentId"].some(key=>Object.hasOwn(req.body||{},key));
   if(changesTaxonomy&&!canEditProductTaxonomy)
    return res.status(403).json({error:"Δεν έχεις δικαίωμα αλλαγής κατηγορίας, υποκατηγορίας ή τμήματος ΦΠΑ στο POS."});
   if(!collection){
    const rows=await db.$queryRaw`SELECT "id","storeId","reopenVersion" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1`;
    if(!rows[0])return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
    if(Number(rows[0].reopenVersion)>0&&tail!=="detail")
     return res.status(403).json({error:"Η επαναφερμένη αγορά διορθώνεται από εξουσιοδοτημένο χρήστη στο BackOffice.",code:"POS_ORDERS_REOPEN_DENIED"});
    const lineId=tail.match(/^(?:lines|ocr-lines)\/([^/]+)/)?.[1];
    if(lineId){const lines=await db.$queryRaw`SELECT "id" FROM "PurchaseOrderLine" WHERE "id"=${lineId} AND "orderId"=${orderId} LIMIT 1`;
     if(!lines[0])return res.status(404).json({error:"Δεν βρέθηκε η γραμμή παραγγελίας."});}
   }
   // Never let report default to company-wide or select another store.
   req.query.storeId=storeId;req.params.storeId=storeId;
   return entitlement(req,res,error=>{if(error)return next(error);req.posPurchaseOrderAccess={storeId,companyId,canEmailOrder:profile.permissions?.emailPurchaseOrder===true,canPostInvoice,canEditProductTaxonomy,canCreateInvoiceSupplier,canArchivePurchaseInvoiceDraft};next()});
  }catch(error){next(error)}
 };
}
export const posPurchaseOrderAccess=createPosPurchaseOrderAccess();
