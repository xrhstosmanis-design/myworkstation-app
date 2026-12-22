import CompanySupplierTaxIdEditor from './CompanySupplierTaxIdEditor.jsx';
import CompanySupplierTransfer from './CompanySupplierTransfer.jsx';
import CompanySupplierManualCreate from './CompanySupplierManualCreate.jsx';
import CompanySupplierAccountActions from './CompanySupplierAccountActions.jsx';
import CompanySupplierRelatedRecordsEditor from './CompanySupplierRelatedRecordsEditor.jsx';
import CompanySupplierContactEditor from './CompanySupplierContactEditor.jsx';
import {supplierAddressCapability,supplierBalanceAdjustCapability,supplierContactCapability,supplierDeactivateCapability,supplierFiscalCapability,supplierManualCreateCapability,supplierReactivateCapability,supplierTaxIdCapability,supplierTransferCapability,supplierUnitCapability} from '../../../../shared/backoffice-staff-company.mjs';
import CompanyFinalPassiveReadView from './CompanyFinalPassiveReadView.jsx';
import {finalPassiveCompanyActions} from '../../../../shared/backoffice-staff-final-passive.mjs';
import CompanyProductCenterReadView from './CompanyProductCenterReadView.jsx';
import {companyProductCenterActions} from '../../../../shared/backoffice-staff-company-product-center.mjs';
import CompanyObserverLogisticsReadView from './CompanyObserverLogisticsReadView.jsx';
import {observerLogisticsActions} from '../../../../shared/backoffice-staff-company-observer-logistics.mjs';
import CompanyWholesaleReadView from './CompanyWholesaleReadView.jsx';
import {companyWholesaleActions} from '../../../../shared/backoffice-staff-company-wholesale.mjs';
import CompanyPartyControlReadView from './CompanyPartyControlReadView.jsx';
import {companyPartyControlActions} from '../../../../shared/backoffice-staff-company-party-control.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {isOwnerArea} from '../../../../shared/backoffice-owner-areas.mjs';
import BackofficeStores from './BackofficeStores.jsx';
import CompanyAuditReportsReadView from './CompanyAuditReportsReadView.jsx';
import CompanyInventoryReportsReadView from './CompanyInventoryReportsReadView.jsx';
import CompanyPartyReportsReadView from './CompanyPartyReportsReadView.jsx';
import CompanyConfigurationReadView from './CompanyConfigurationReadView.jsx';
import CompanyOwnerOverviewReadView from './CompanyOwnerOverviewReadView.jsx';
import CompanyOwnerFinancialReadView from './CompanyOwnerFinancialReadView.jsx';
import CompanyOwnerAuditReadView from './CompanyOwnerAuditReadView.jsx';
import {companyConfigurationActions} from '../../../../shared/backoffice-staff-company-configuration.mjs';
import CompanyReportsReadView from './CompanyReportsReadView.jsx';
import CompanyRoleRegistryReadView from './CompanyRoleRegistryReadView.jsx';
import CompanyBusinessReadView from './CompanyBusinessReadView.jsx';
import CompanyCatalogReadView from './CompanyCatalogReadView.jsx';
import ManagementCompanyReadList from './ManagementCompanyReadList.jsx';
const CompanyOwnerArea=React.lazy(()=>import('./CompanyOwnerArea.jsx'));
const routes={'stores.read':'/api/owner-products/stores','suppliers.read':'/api/commerce/suppliers','customers.read':'/api/commerce/customers','expense-categories.read':'/api/management/expense-categories','customer-categories.read':'/api/management/customer-categories','professions.read':'/api/management/professions','shipping-methods.read':'/api/management/business-units/shipping-methods','banks.read':'/api/management/business-units/banks'};
const fields={'stores.read':['id','name','city','active'],'suppliers.read':['id','name','taxId','email','phone','city','active'],'customers.read':['id','name','phone','email','discountPercent','creditLimit','balance','active'],'expense-categories.read':['id','description','active','createdAt','updatedAt','usageCount'],'customer-categories.read':['id','description','selectable','allowCredit','saleAtCostOrWholesale','deferred','active','createdAt','updatedAt','usageCount'],'professions.read':['id','code','description','active','createdAt','updatedAt','customerCount'],'shipping-methods.read':['id','code','description','active','createdAt','updatedAt'],'banks.read':['id','internalCode','name','accountingAccount','auxiliaryName','active','createdAt','updatedAt']};
function validRow(row,capability){
 if(capability==='banks.read'&&(row?.active!==true||typeof row.internalCode!=='string'))return false;
 if(!['stores.read','suppliers.read','customers.read'].includes(capability)&&(!row||fields[capability].some(key=>!Object.hasOwn(row,key))))return false;
 if(!row||typeof row.id!=='string'||!row.id||typeof row[capability==='stores.read'||capability==='suppliers.read'||capability==='customers.read'||capability==='banks.read'?'name':'description']!=='string'||typeof row.active!=='boolean'||Object.keys(row).some(key=>!fields[capability].includes(key)))return false;
 return fields[capability].every(key=>{if(['id','name','description','active'].includes(key))return true;const value=row[key];if(value==null)return !(capability==='shipping-methods.read'&&key==='code')&&!['createdAt','updatedAt','usageCount','customerCount','selectable','allowCredit','saleAtCostOrWholesale','deferred'].includes(key);if(['selectable','allowCredit','saleAtCostOrWholesale','deferred'].includes(key))return typeof value==='boolean';if(['usageCount','customerCount'].includes(key))return Number.isSafeInteger(value)&&value>=0;if(['createdAt','updatedAt'].includes(key))return typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;if(['discountPercent','creditLimit','balance'].includes(key))return (typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value));return typeof value==='string'});
}
const money=value=>value==null?'—':Number(value).toLocaleString('el-GR',{style:'currency',currency:'EUR'});
export function CompanyContactSummary({row,customer=false,onOpenSupplier}){return <article className="store-card"><h3>{row.name}</h3><p>{row.phone||'—'} · {row.email||'—'}</p>{customer?<><p>Έκπτωση: {row.discountPercent==null?'—':`${row.discountPercent}%`}</p><p>Όριο πίστωσης: {money(row.creditLimit)}</p><p>Υπόλοιπο: {money(row.balance)}</p></>:<><p>ΑΦΜ: {row.taxId||'—'}</p><p>Πόλη: {row.city||'—'}</p></>}<p>{row.active?'Ενεργός':'Ανενεργός'}</p>{onOpenSupplier&&<button type="button" onClick={()=>onOpenSupplier(row.id)}>Προβολή οικονομικής καρτέλας</button>}</article>}
function CompanySimpleDirectoryView({api,companyId,capability,authorityKey,onOpenSupplier}){
 const [state,setState]=useState(null),[error,setError]=useState(''),[reload,setReload]=useState(0);const sequence=useRef(0);
 const own=JSON.stringify([companyId,capability,authorityKey]);const scope=useRef(own);scope.current=own;
 useEffect(()=>{const n=++sequence.current,controller=new AbortController();setState(null);setError('');const path=routes[capability];if(!path||!companyId)return;
 api(path,{signal:controller.signal,headers:{'x-backoffice-company-id':companyId}}).then(result=>{
  if(n!==sequence.current||scope.current!==own)return;
  if(!result||result.scope!=='COMPANY'||result.companyId!==companyId||Object.keys(result).sort().join(',')!=='companyId,items,scope'||!Array.isArray(result.items)||result.items.some(row=>!validRow(row,capability))||new Set(result.items.map(row=>row.id)).size!==result.items.length)throw Error('Δεν επιβεβαιώθηκε η εταιρική προβολή.');
  setState({own,api,items:result.items});
 }).catch(e=>{if(n===sequence.current&&scope.current===own){setState(null);setError(e.message||'Δεν επιβεβαιώθηκε η εταιρική προβολή.')}});
 return()=>{sequence.current++;controller.abort()};
 },[api,companyId,capability,authorityKey,reload]);
 const rows=state?.own===own&&state.api===api?state.items:null;
 return <section aria-label="Εταιρική προβολή"><button type="button" onClick={()=>{setState(null);setError('');setReload(x=>x+1)}}>Ανανέωση εταιρικής προβολής</button>{error&&<p role="alert">{error}</p>}{!rows&&!error&&<p role="status">Φόρτωση…</p>}{rows&&(capability==='stores.read'?<BackofficeStores rows={rows} readOnly/>:capability.endsWith('-categories.read')||capability==='professions.read'||capability==='shipping-methods.read'||capability==='banks.read'?<ManagementCompanyReadList capability={capability} items={rows}/>:<div className="store-grid">{rows.map(row=><CompanyContactSummary key={row.id} row={row} customer={capability==='customers.read'} onOpenSupplier={capability==='suppliers.read'?onOpenSupplier:undefined}/>)}</div>)}{rows?.length===0&&<p>Δεν υπάρχουν καταχωρίσεις.</p>}</section>;
}

export default function CompanyDirectoryView(props){
 const [supplier,setSupplier]=useState(null);const own=JSON.stringify([props.companyId,props.capability,props.authorityKey]);
 const detailsAllowed=Array.isArray(props.companyCapabilities)&&props.companyCapabilities.includes('supplier-details.read');
 const selected=detailsAllowed&&supplier?.own===own&&supplier.api===props.api?supplier.id:'';
 if(isOwnerArea(props.capability))return <React.Suspense fallback={<p role="status">Φόρτωση…</p>}><CompanyOwnerArea {...props}/></React.Suspense>;
 if(finalPassiveCompanyActions.some(action=>action.key===props.capability))return <CompanyFinalPassiveReadView {...props}/>;
 if(companyProductCenterActions.some(action=>action.key===props.capability))return <CompanyProductCenterReadView {...props}/>;
 if(observerLogisticsActions.some(action=>action.key===props.capability))return <CompanyObserverLogisticsReadView {...props}/>;
 if(companyWholesaleActions.some(action=>action.key===props.capability))return <CompanyWholesaleReadView {...props}/>;
 if([supplierAddressCapability,supplierUnitCapability].includes(props.capability))return <CompanySupplierRelatedRecordsEditor {...props}/>;
 if(props.capability===supplierTransferCapability)return <CompanySupplierTransfer {...props}/>;
 if(props.capability===supplierManualCreateCapability)return <CompanySupplierManualCreate {...props}/>;
 if(props.capability===supplierTaxIdCapability)return <CompanySupplierTaxIdEditor {...props}/>;
 if([supplierContactCapability,supplierFiscalCapability].includes(props.capability))return <CompanySupplierContactEditor {...props}/>;
 if([supplierBalanceAdjustCapability,supplierDeactivateCapability,supplierReactivateCapability].includes(props.capability))return <CompanySupplierAccountActions {...props}/>;
 if(companyPartyControlActions.some(action=>action.key===props.capability))return <CompanyPartyControlReadView {...props}/>;
 if(['dashboard.read','master-catalog.read','financial-store-options.read','financial-supplier-options.read'].includes(props.capability))return <CompanyOwnerOverviewReadView {...props}/>;
 if(['owner-shifts.read','owner-payments-report.read','business-picture.read'].includes(props.capability))return <CompanyOwnerFinancialReadView {...props}/>;
 if(props.capability==='audit-events.read')return <CompanyOwnerAuditReadView {...props}/>;
 if(companyConfigurationActions.some(action=>action.key===props.capability))return <CompanyConfigurationReadView {...props}/>;
 if(['reports-supplier-invoices.read','reports-supplier-payments.read','reports-supplier-purchases.read','reports-customer-turnover.read'].includes(props.capability))return <CompanyPartyReportsReadView {...props}/>;
 if(['reports-stocktakes.read','reports-stock-snapshot.read','reports-item-snapshot.read','reports-stock-analysis.read','reports-sales-analysis.read','reports-payroll-expenses.read'].includes(props.capability))return <CompanyInventoryReportsReadView {...props}/>;
 if(['reports-deactivations.read','reports-logins.read','reports-sale-deletions.read','reports-pos-sale-actions.read','reports-destructions.read','reports-movements.read'].includes(props.capability))return <CompanyAuditReportsReadView {...props}/>;
 if(['reports-price-changes.read','reports-departments.read','reports-documents.read','reports-delivery.read'].includes(props.capability))return <CompanyReportsReadView {...props}/>;
 if(props.capability==='workforce-role-registry.read')return <CompanyRoleRegistryReadView {...props}/>;
 if(['company-products.read','purchases.read','recipes.read','supplier-details.read'].includes(props.capability))return <CompanyBusinessReadView {...props}/>;
 if(['categories.read','vat-departments.read','product-companies.read'].includes(props.capability))return <CompanyCatalogReadView {...props}/>;
 return <><CompanySimpleDirectoryView {...props} onOpenSupplier={props.capability==='suppliers.read'&&detailsAllowed?id=>setSupplier({own,api:props.api,id}):undefined}/>{props.capability==='suppliers.read'&&selected&&<section aria-label="Οικονομική καρτέλα προμηθευτή"><button type="button" onClick={()=>setSupplier(null)}>Κλείσιμο οικονομικής καρτέλας</button><CompanyBusinessReadView key={selected} {...props} capability="supplier-details.read" initialSupplierId={selected}/></section>}</>;
}
