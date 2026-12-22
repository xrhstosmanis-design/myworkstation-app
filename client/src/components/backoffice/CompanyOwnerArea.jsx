import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ownerAreaHeader} from '../../../../shared/backoffice-owner-areas.mjs';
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
import {mountCustomerControl} from '../commerce/installCustomerControlSuiteV2.js';

function CustomersArea({api,stores}){
  const host=useRef(null);
  useEffect(()=>mountCustomerControl(host.current,{request:api}),[api]);
  const store=stores.length===1?stores[0]:null;
  return <div className="commerce-hub" data-report-store-id={store?.id||undefined} data-report-store-name={store?.name||undefined}><section className="customer-control-suite" ref={host}/></div>;
}
// Inventory-linked prices belong to a store: use the only one, or ask which.
function ModifiersArea({api,stores,onClose}){
  const [chosen,setChosen]=useState('');
  const storeId=stores.length===1?stores[0].id:stores.some(store=>store.id===chosen)?chosen:'';
  return <>{stores.length>1&&<label>Κατάστημα για τιμές αποθήκης <select value={storeId} onChange={event=>setChosen(event.target.value)}><option value="">Επιλογή καταστήματος</option>{stores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
    <ManagementModifiersPanel key={storeId} api={api} storeId={storeId} onClose={onClose}/></>;
}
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
  'owner-area.wholesale-customers':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} onlyTab="customers"/>,
  'owner-area.wholesale-prices':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} onlyTab="prices"/>,
  'owner-area.wholesale-orders':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} activeStoreId={stores.length===1?stores[0].id:''} onlyTab="orders"/>,
  'owner-area.wholesale-portal':({api,stores})=><WholesaleB2BPanel api={api} stores={stores} activeStoreId={stores.length===1?stores[0].id:''} onlyTab="portal"/>,
};
// The owner's own screen, with every request bound to the granted area.
export default function CompanyOwnerArea({api,companyId,capability,stores=[],onClose=()=>{}}){
  const scoped=useCallback((path,options={})=>api(path,{...options,headers:{...options.headers,'x-backoffice-company-id':companyId,[ownerAreaHeader]:capability}}),[api,companyId,capability]);
  if(capability==='owner-area.customers')return <CustomersArea api={scoped} stores={stores}/>;
  const Panel=panels[capability];
  return Panel?<div style={{maxWidth:'100%',overflowX:'auto'}}><Panel api={scoped} stores={stores} onClose={onClose}/></div>:null;
}
