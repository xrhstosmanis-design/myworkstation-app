import React from 'react';
import SupplierCreateForm from './SupplierCreateForm.jsx';

// The workspace api attaches the selected store header to every request.
export default function StoreSupplierCreatePanel({api,companyId,store,authorityKey}){
 if(!companyId||!store?.id||!store.capabilities?.includes('store-suppliers.create'))return null;
 const storeId=store.id;
 const lookupAfm=store.capabilities.includes('invoices.supplier-lookup-official')?(taxId,signal)=>{
  const query=new URLSearchParams({taxId,storeId,official:'1'});
  return api('/api/commerce/vat-lookup?'+query,{signal});
 }:undefined;
 return <SupplierCreateForm key={JSON.stringify([companyId,storeId,authorityKey,Boolean(lookupAfm)])} companyId={companyId}
  title="Νέος προμηθευτής" description="Η νέα καρτέλα θα είναι διαθέσιμη σε όλη την εταιρεία."
  lookupAfm={lookupAfm} saveSupplier={(body,signal)=>api('/api/backoffice-staff/stores/'+encodeURIComponent(storeId)+'/suppliers',
   {method:'POST',signal,body:JSON.stringify(body)})}/>;
}
