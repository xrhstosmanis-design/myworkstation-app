import React from 'react';
import {supplierContactPath,supplierManualCreateCapability} from '../../../../shared/backoffice-staff-company.mjs';
import SupplierCreateForm from './SupplierCreateForm.jsx';

export default function CompanySupplierManualCreate({api,companyId,companyCapabilities,authorityKey}){
 if(!companyId||!companyCapabilities?.includes(supplierManualCreateCapability))return <p role="alert">Δεν επιβεβαιώθηκε το δικαίωμα δημιουργίας προμηθευτή.</p>;
 return <SupplierCreateForm key={JSON.stringify([companyId,authorityKey])} companyId={companyId}
  title="Χειροκίνητη δημιουργία προμηθευτή" description="Η νέα καρτέλα θα είναι διαθέσιμη σε όλη την εταιρεία."
  saveSupplier={(body,signal)=>api(supplierContactPath,{method:'POST',headers:{'x-backoffice-company-id':companyId},signal,body:JSON.stringify(body)})}/>;
}
