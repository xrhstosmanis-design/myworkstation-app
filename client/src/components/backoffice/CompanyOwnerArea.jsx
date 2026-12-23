import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ownerAreaAllows,ownerAreaHeader} from '../../../../shared/backoffice-owner-areas.mjs';
import ManagementExpenseCategoriesPanel from '../commerce/ManagementExpenseCategoriesPanel.jsx';
import ManagementCustomerCategoriesPanel from '../commerce/ManagementCustomerCategoriesPanel.jsx';
import ManagementProfessionsPanel from '../commerce/ManagementProfessionsPanel.jsx';
import ManagementBusinessUnitsPanel from '../commerce/ManagementBusinessUnitsPanel.jsx';
import ManagementCategoriesPanel from '../commerce/ManagementCategoriesPanel.jsx';
import ManagementVatDepartmentsPanel from '../commerce/ManagementVatDepartmentsPanel.jsx';
import ManagementProductCompaniesPanel from '../commerce/ManagementProductCompaniesPanel.jsx';
import ManagementModifiersPanel from '../commerce/ManagementModifiersPanel.jsx';
import OwnerProductCenter from '../commerce/OwnerProductCenter.jsx';
import WholesaleB2BPanel from '../commerce/WholesaleB2BPanel.jsx';
import ManagementParametersPanel from '../commerce/ManagementParametersPanel.jsx';
import DispatchProviderPanel from '../commerce/DispatchProviderPanel.jsx';
import InternetProductSearchPanel from '../commerce/InternetProductSearchPanel.jsx';
import {mountCustomerControl} from '../commerce/installCustomerControlSuiteV2.js';
import {mountSupplierControl} from '../commerce/installSupplierControlSuite.js';

const suites={'owner-area.customers':[mountCustomerControl,'customer-control-suite'],'owner-area.suppliers':[mountSupplierControl,'supplier-control-suite']};
function SuiteArea({api,stores,capability}){
  const host=useRef(null),[mount,className]=suites[capability];
  useEffect(()=>mount(host.current,{request:api}),[api,mount]);
  const store=stores.length===1?stores[0]:null;
  return <div className="commerce-hub" data-report-store-id={store?.id||undefined} data-report-store-name={store?.name||undefined}><section className={className} ref={host}/></div>;
}
// Inventory-linked prices belong to a store: use the only one, or ask which.
function ModifiersArea({api,stores,onClose}){
  const [chosen,setChosen]=useState('');
  const storeId=stores.length===1?stores[0].id:stores.some(store=>store.id===chosen)?chosen:'';
  return <>{stores.length>1&&<label>Κατάστημα για τιμές αποθήκης <select value={storeId} onChange={event=>setChosen(event.target.value)}><option value="">Επιλογή καταστήματος</option>{stores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
    <ManagementModifiersPanel key={storeId} api={api} storeId={storeId} onClose={onClose}/></>;
}
const wholesaleTabs={customers:['customers'],prices:['prices'],orders:['orders'],portal:['portal'],sellers:['sellers']};
const promotionTabs=['promotions','promotion-import'],catalogTabs=['master','prices'];
const panels={
  'owner-area.expense-categories':ManagementExpenseCategoriesPanel,
  'owner-area.customer-categories':ManagementCustomerCategoriesPanel,
  'owner-area.professions':ManagementProfessionsPanel,
  'owner-area.banks':props=><ManagementBusinessUnitsPanel {...props} mode="banks"/>,
  'owner-area.shipping-methods':props=><ManagementBusinessUnitsPanel {...props} mode="shipping"/>,
  'owner-area.pos-terminals':props=><ManagementBusinessUnitsPanel {...props} mode="terminals"/>,
  'owner-area.categories':ManagementCategoriesPanel,
  'owner-area.vat-departments':props=><ManagementVatDepartmentsPanel {...props} canEditProduct={false}/>,
  'owner-area.product-companies':ManagementProductCompaniesPanel,
  'owner-area.modifiers':ModifiersArea,
  'owner-area.promotions':({api,stores})=><OwnerProductCenter api={api} stores={stores} onlyTabs={promotionTabs}/>,
  'owner-area.product-catalog':({api,stores})=><OwnerProductCenter api={api} stores={stores} onlyTabs={catalogTabs}/>,
  'owner-area.wholesale-customers':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} onlyTabs={wholesaleTabs.customers}/>,
  'owner-area.wholesale-prices':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} onlyTabs={wholesaleTabs.prices}/>,
  'owner-area.wholesale-orders':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} activeStoreId={stores.length===1?stores[0].id:''} onlyTabs={wholesaleTabs.orders}/>,
  'owner-area.parameters':props=><ManagementParametersPanel {...props} staff/>,
  'owner-area.dispatch-notes':({api,stores})=><DispatchProviderPanel api={api} stores={stores} initialStoreId={stores.length===1?stores[0].id:''}/>,
  'owner-area.internet-search':InternetProductSearchPanel,
  'owner-area.wholesale-sellers':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} activeStoreId={stores.length===1?stores[0].id:''} onlyTabs={wholesaleTabs.sellers}/>,
  'owner-area.wholesale-portal':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} activeStoreId={stores.length===1?stores[0].id:''} onlyTabs={wholesaleTabs.portal}/>,
};
// The owner's own screen, with every request bound to the granted area.
// Chosen in a store's rights, each request names that store instead of the company.
const owner=(companyId,storeId)=>storeId?{'x-backoffice-store-id':storeId}:{'x-backoffice-company-id':companyId};
export default function CompanyOwnerArea({api,companyId,storeId='',capability,stores=[],onClose=()=>{}}){
  const scoped=useCallback((path,options={})=>api(path,{...options,headers:{...options.headers,...owner(companyId,storeId),[ownerAreaHeader]:capability}}),[api,companyId,storeId,capability]);
  if(suites[capability])return <SuiteArea key={capability} api={scoped} stores={stores} capability={capability}/>;
  const Panel=panels[capability];
  return Panel?<div style={{maxWidth:'100%',overflowX:'auto'}}><Panel api={scoped} stores={stores} onClose={onClose}/></div>:null;
}

const productAreas={'owner-area.promotions':promotionTabs,'owner-area.product-catalog':catalogTabs};
const wholesaleAreas={'owner-area.wholesale-customers':'customers','owner-area.wholesale-prices':'prices','owner-area.wholesale-orders':'orders','owner-area.wholesale-portal':'portal','owner-area.wholesale-sellers':'sellers'};
export const commerceAreas={products:Object.keys(productAreas),wholesale:Object.keys(wholesaleAreas)};
// The commerce window shows several granted owner areas as the owner's one
// screen. Each request names the one granted area that admits it.
export function CommerceOwnerAreas({api,mode,granted,store,onLock}){
  const areas=commerceAreas[mode].filter(key=>granted.includes(key)),key=areas.join(',');
  const scoped=useCallback((path,options={})=>{
    const allowed=key.split(','),method=String(options.method||'GET').toUpperCase(),plain=String(path).split('?')[0];
    const area=allowed.find(item=>ownerAreaAllows(item,method,plain))||allowed[0];
    return api(path,{...options,headers:{...options.headers,...owner('',store.id),[ownerAreaHeader]:area}});
  },[api,store.id,key]);
  const stores=useMemo(()=>[store],[store]);
  if(!areas.length)return null;
  return mode==='products'?<OwnerProductCenter api={scoped} stores={stores} onlyTabs={areas.flatMap(item=>productAreas[item])}/>
    :<WholesaleB2BPanel api={scoped} stores={stores} activeStoreId={store.id} onlyTabs={areas.map(item=>wholesaleAreas[item])} onSubmissionLockChange={onLock}/>;
}
