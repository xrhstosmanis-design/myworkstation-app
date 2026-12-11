import React,{useCallback,useEffect,useRef,useState} from "react";
import {Boxes,Globe2,Maximize2,Minimize2,Settings2,ShoppingBag,Utensils,X} from "lucide-react";
import {createBackofficeSessionBoundary,readBackofficeContext} from "../../utils/backofficeSessionBoundary.mjs";
import CommerceHub from "./CommerceHub.jsx";
import KioskStyleProductCenterWithStock from "./KioskStyleProductCenterWithStock.jsx";
import InventoryArchivePanel from "./InventoryArchivePanel.jsx";
import ManagementParametersPanel from "./ManagementParametersPanel.jsx";
import SmartProductEntryBridge from "./SmartProductEntryBridge.jsx";
import OnlineOrdersBackofficePanel from "./OnlineOrdersBackofficePanel.jsx";
import TableServiceBackofficePanel from "./TableServiceBackofficePanel.jsx";
import InternetProductSearchPanel from "./InternetProductSearchPanel.jsx";
import WholesaleSuiteWorkspace,{readWholesaleIdentity,wholesaleIdentityKey,wholesaleAccessEnabled} from "./WholesaleSuiteWorkspace.jsx";
import "./wholesale-b2b.css";
import "./inventory-archive-delivery.css";

async function request(path,options={}){
  const token=localStorage.getItem("token");
  const response=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}) ,...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(data.error||`Σφάλμα ${response.status}`);error.status=response.status;error.code=data.code;error.details=data.details;throw error;}
  return data;
}
const readStored=key=>{try{return JSON.parse(localStorage.getItem(key)||"null")}catch{return null}};
const parameterRoles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);

const enhanceChildWindows=()=>{
  document.querySelectorAll(".commerce-overlay .kiosk-modal,.commerce-overlay .capital-modal").forEach(win=>{
    if(win.dataset.mwWindow==="1")return;
    win.dataset.mwWindow="1";
    win.classList.add("mw-managed-window","mw-maximized");
    const title=win.querySelector(".kiosk-modal-title,.capital-title");
    if(!title)return;
    const controls=document.createElement("div");
    controls.className="mw-window-controls";
    const min=document.createElement("button");min.type="button";min.className="mw-window-button";min.title="Ελαχιστοποίηση";min.textContent="—";
    const max=document.createElement("button");max.type="button";max.className="mw-window-button";max.title="Πλήρης οθόνη / επαναφορά";max.textContent="□";
    min.onclick=e=>{e.stopPropagation();win.classList.toggle("mw-minimized");if(win.classList.contains("mw-minimized"))win.classList.remove("mw-maximized")};
    max.onclick=e=>{e.stopPropagation();win.classList.remove("mw-minimized");win.classList.toggle("mw-maximized")};
    controls.append(min,max);title.appendChild(controls);
    title.ondblclick=()=>{win.classList.remove("mw-minimized");win.classList.toggle("mw-maximized")};
  });
};

export default function CommerceLauncher(){
  const supportParams=new URLSearchParams(window.location.search);
  const supportStoreFromUrl=(supportParams.get("supportStore")||"").trim();
  const supportStoreScoped=supportParams.has("supportStore");
  const [supportStoreId,setSupportStoreId]=useState(supportStoreFromUrl);
  const entryStoreRef=useRef(supportStoreFromUrl);
  const openRequestRef=useRef(0);
  const [retailRequest,setRetailRequest]=useState(()=>request);
  const wholesaleLockRef=useRef(false);
  const [wholesaleSubmissionLocked,setWholesaleSubmissionLocked]=useState(false);
  const lockWholesaleSubmission=useCallback(locked=>{wholesaleLockRef.current=Boolean(locked);setWholesaleSubmissionLocked(Boolean(locked))},[]);
  const [entryLoading,setEntryLoading]=useState(false);
  const [entryError,setEntryError]=useState("");
  const [invoiceOrder,setInvoiceOrder]=useState(null);
  const [warehouseOrders,setWarehouseOrders]=useState(null);
  const [warehouseOrdersError,setWarehouseOrdersError]=useState("");
  const finishWarehouseOrders=useCallback(opened=>{
    setWarehouseOrders(null);
    setWarehouseOrdersError(opened?"":"Οι Παραγγελίες & Αγορές δεν είναι διαθέσιμες για αυτό το κατάστημα.");
  },[]);
  const [visible,setVisible]=useState(false);
  const visibleRef=useRef(false),workspaceElementRef=useRef(null);
  const [mode,setMode]=useState("products");
  const [legacyView,setLegacyView]=useState("operations");
  const [inventoryStoreId,setInventoryStoreId]=useState("");
  const [inventoryInitialProduct,setInventoryInitialProduct]=useState(null);
  const [authenticated,setAuthenticated]=useState(()=>Boolean(localStorage.getItem("token")&&localStorage.getItem("user")&&readStored("user")?.staffAccess!==true));
  const [stores,setStores]=useState([]);
  const [activeModules,setActiveModules]=useState([]);
  const [wholesaleIdentity,setWholesaleIdentity]=useState(readWholesaleIdentity);
  const wholesaleIdentityRef=useRef(wholesaleIdentity),wholesaleAccessRef=useRef(null),wholesaleAccessRequest=useRef(0);
  const [wholesaleAccess,setWholesaleAccess]=useState(null);
  const getWholesaleAccess=useCallback(()=>wholesaleAccessRef.current,[]);
  const refreshWholesaleAccess=useCallback(async()=>{
    const serial=++wholesaleAccessRequest.current,identity=readWholesaleIdentity(),key=wholesaleIdentityKey(identity);
    wholesaleIdentityRef.current=identity;setWholesaleIdentity(identity);
    const deny=()=>{wholesaleAccessRef.current=null;setWholesaleAccess(null);if(!wholesaleLockRef.current)setMode(current=>current==="wholesale"?"products":current)};
    if(!key){deny();return}
    try{
      const access=await request("/api/wholesale/capabilities");
      if(serial!==wholesaleAccessRequest.current)return;
      if(key!==wholesaleIdentityKey(readWholesaleIdentity())||!wholesaleAccessEnabled(access,identity)){deny();return}
      wholesaleAccessRef.current=access;setWholesaleAccess(access);
    }catch{if(serial===wholesaleAccessRequest.current)deny()}
  },[]);
  const [minimized,setMinimized]=useState(false);
  const [maximized,setMaximized]=useState(true);
  const [parametersOpen,setParametersOpen]=useState(false);
  const [internetSearchOpen,setInternetSearchOpen]=useState(false);
  const canManageParameters=parameterRoles.has(readStored("user")?.role);
  useEffect(()=>{
    const timer=setInterval(()=>{
      setAuthenticated(Boolean(localStorage.getItem("token")&&localStorage.getItem("user")&&readStored("user")?.staffAccess!==true));
      const next=readWholesaleIdentity(),previous=wholesaleIdentityRef.current;
      if(wholesaleIdentityKey(next)!==wholesaleIdentityKey(previous)||next.role!==previous.role){
        wholesaleIdentityRef.current=next;setWholesaleIdentity(next);wholesaleAccessRef.current=null;setWholesaleAccess(null);wholesaleAccessRequest.current++;
        if(!wholesaleLockRef.current)setMode(current=>current==="wholesale"?"products":current);
        if(visibleRef.current)refreshWholesaleAccess();
      }
    },700);
    return()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(!visible)return;
    enhanceChildWindows();
    const observer=new MutationObserver(()=>enhanceChildWindows());
    observer.observe(document.body,{childList:true,subtree:true});
    return()=>observer.disconnect();
  },[visible]);
  useEffect(()=>{visibleRef.current=visible},[visible]);
  useEffect(()=>{
    if(!visible)return;
    const refresh=()=>refreshWholesaleAccess(),visibleRefresh=()=>{if(document.visibilityState!=="hidden")refresh()};
    window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",visibleRefresh);
    const timer=setInterval(refresh,30000);
    return()=>{clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",visibleRefresh)};
  },[visible,refreshWholesaleAccess]);
  useEffect(()=>{
    if(!wholesaleAccess?.expiresAt)return;
    const check=()=>{if(!wholesaleAccessEnabled(wholesaleAccess,readWholesaleIdentity())){
      wholesaleAccessRef.current=null;setWholesaleAccess(null);if(!wholesaleLockRef.current)setMode(current=>current==="wholesale"?"products":current);
    }else refreshWholesaleAccess()};
    const timer=setTimeout(check,Math.max(0,Math.min(2147483647,Date.parse(wholesaleAccess.expiresAt)-Date.now())));
    return()=>clearTimeout(timer);
  },[wholesaleAccess,refreshWholesaleAccess]);
  const open=async(target)=>{
    if(readStored("user")?.staffAccess===true)return;
    if(wholesaleLockRef.current)return;
    const operations=target?.view==="operations";
    const hasRequestedStore=Object.hasOwn(target||{},"storeId");
    const requestedStoreId=hasRequestedStore?(typeof target.storeId==="string"?target.storeId.trim():""):supportStoreFromUrl;
    const scoped=operations||hasRequestedStore||supportStoreScoped;
    const explicitStoreChange=hasRequestedStore&&requestedStoreId!==entryStoreRef.current;
    // Some shell controls dispatch the opening event more than once.  Never
    // reset the active tab for the same store; an explicit new store replaces it.
    if(visibleRef.current&&!operations&&!explicitStoreChange)return;
    // Set it synchronously as events can be emitted twice before React commits
    // the visible state. A second open must not reset the workspace.
    if(!window.dispatchEvent(new window.CustomEvent("mws:commerce-entry-request",{cancelable:true})))return;
    visibleRef.current=true;refreshWholesaleAccess();
    const requestId=++openRequestRef.current;
    // Tie the request used by this workspace to the session that opened it.
    // Other tabs can change the token stored for this origin.
    const workspaceRequest=createBackofficeSessionBoundary({
      readContext:()=>readBackofficeContext(localStorage),
      request,
      isCurrent:()=>visibleRef.current&&openRequestRef.current===requestId,
      onInvalidated:()=>setEntryError("Η σύνδεση του BackOffice άλλαξε. Κλείσε το παράθυρο και άνοιξέ το ξανά από το κατάστημα."),
    }).request;
    setRetailRequest(()=>workspaceRequest);
    setMode(operations?"legacy":"products");setLegacyView("operations");setVisible(true);setMinimized(false);setMaximized(true);setParametersOpen(false);
    entryStoreRef.current=requestedStoreId;
    setSupportStoreId(requestedStoreId);setEntryLoading(scoped);setEntryError("");setInvoiceOrder(null);setWarehouseOrders(null);setWarehouseOrdersError("");
    if(scoped){setStores([]);setInventoryStoreId("");setInventoryInitialProduct(null);setActiveModules([]);setInternetSearchOpen(false)}
    try{
      const [list,license]=await Promise.all([workspaceRequest("/api/stores"),workspaceRequest("/api/license/current")]);
      if(requestId!==openRequestRef.current||!visibleRef.current)return;
      const scopedStores=scoped?list.filter(store=>store.id===requestedStoreId&&store.active!==false):list;
      if(scoped&&(!requestedStoreId||!scopedStores.length))throw new Error("Το επιλεγμένο κατάστημα δεν είναι διαθέσιμο. Κλείσε και άνοιξε ξανά τις λειτουργίες από το κατάστημά σου.");
      const order=operations&&target?.invoiceOrder;
      if(order?.orderId&&order.storeId===requestedStoreId){
        if(!license.activeModules?.includes("DOCUMENTS"))throw new Error("Η θυρίδα τιμολογίων δεν είναι διαθέσιμη στην τρέχουσα άδεια.");
        setInvoiceOrder(order);
      }
      setStores(scopedStores);setInventoryStoreId(scoped?requestedStoreId:scopedStores[0]?.id||"");setActiveModules(license.activeModules||[]);
    }catch(error){
      if(requestId!==openRequestRef.current||!visibleRef.current)return;
      setStores([]);setInventoryStoreId("");setActiveModules([]);
      if(scoped)setEntryError(error.message||"Δεν άνοιξαν οι λειτουργίες του καταστήματος.");
    }finally{if(requestId===openRequestRef.current&&visibleRef.current)setEntryLoading(false)}
  };
  useEffect(()=>{
    const handleOpen=event=>open(event.detail);
    const reserveWorkspace=event=>{if(visibleRef.current||workspaceElementRef.current)event.preventDefault()};
    window.addEventListener("mws:commerce-open",handleOpen);
    window.addEventListener("mws:store-invoice-entry-request",reserveWorkspace);
    return()=>{window.removeEventListener("mws:commerce-open",handleOpen);window.removeEventListener("mws:store-invoice-entry-request",reserveWorkspace)};
  },[]);
  const toggleMax=()=>{setMinimized(false);setMaximized(v=>!v)};
  const openWarehouseOrders=(row,storeId,orderId)=>{
    if(!stores.some(store=>store.id===storeId))return;
    setWarehouseOrdersError("");
    setWarehouseOrders({storeId,orderId});
    setSupportStoreId(storeId);
    setLegacyView("operations");setMode("legacy");
  };
  useEffect(()=>{
    const workspace=workspaceElementRef.current;
    if(!workspace||mode!=="legacy"||minimized)return;
    const openCard=event=>{
      const {productId,storeId}=event.detail||{};
      if(!productId||!storeId||!stores.some(store=>store.id===storeId)||wholesaleLockRef.current)return;
      event.preventDefault();
      setInventoryInitialProduct({productId});
      setInventoryStoreId(storeId);
      setMode("inventory");
    };
    workspace.addEventListener("mws:price-catalog-full-card",openCard);
    return ()=>workspace.removeEventListener("mws:price-catalog-full-card",openCard);
  },[visible,minimized,mode,stores]);
  const returnToBackoffice=()=>{
    visibleRef.current=false;
    setParametersOpen(false);
    setVisible(false);
  };
  const interceptCommerceNavigation=event=>{
    if(mode!=="legacy"||legacyView!=="operations"||wholesaleLockRef.current)return;
    const button=event.target.closest?.(".commerce-hub .commerce-module-strip button");
    if(button?.hasAttribute("data-operator-management-launch")){
      const storeId=button.closest(".commerce-hub")?.dataset.reportStoreId;
      if(storeId&&!window.dispatchEvent(new CustomEvent("mws:open-workforce",{
        cancelable:true,detail:{storeId}
      })))returnToBackoffice();
      return;
    }
    if(!button||!String(button.textContent||"").includes("Αποθήκη")||button.disabled)return;
    event.preventDefault();event.stopPropagation();
    const selector=document.querySelector(".commerce-hub > .panel label select");
    setInventoryStoreId(selector?.value||stores[0]?.id||"");setMode("inventory");
  };
  // Keep an unresolved request mounted if authentication expires mid-flight.
  // Its original key/body must survive login recovery within this page.
  if(!authenticated&&!wholesaleSubmissionLocked)return null;
  return <>
    {visible&&<div ref={workspaceElementRef} className={`commerce-overlay ${minimized?"window-minimized":""}`}><section onClickCapture={interceptCommerceNavigation} className={`commerce-shell ${maximized?"window-maximized":""} ${minimized?"window-minimized":""}`}>
      <div className="commerce-window-bar" onDoubleClick={toggleMax}><strong>MyWorkStation Κεντρική Διαχείριση</strong><div className="commerce-window-controls"><button title="Ελαχιστοποίηση" disabled={wholesaleSubmissionLocked} onClick={()=>{if(wholesaleLockRef.current)return;setMinimized(true);setMaximized(false);setParametersOpen(false)}}><Minimize2/></button><button title="Πλήρης οθόνη / επαναφορά" onClick={toggleMax}><Maximize2/></button><button title="Κλείσιμο" disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current)returnToBackoffice()}}><X/></button></div></div>
      {!minimized&&<>
      {entryLoading?<p role="status">Φόρτωση λειτουργιών καταστήματος…</p>:entryError?<p role="alert">{entryError}</p>:<>
      <div className="commerce-mode-switch">
        <button className={mode==="products"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current)setMode("products")}}><Boxes/>Προϊόντα, Τιμές, Προσφορές & Απογραφή</button>
        {wholesaleAccessEnabled(wholesaleAccess,wholesaleIdentity)&&<button className={mode==="wholesale"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current&&wholesaleAccessEnabled(wholesaleAccessRef.current,readWholesaleIdentity()))setMode("wholesale")}}>Χονδρική B2B</button>}
        <button className={mode==="legacy"||mode==="inventory"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(wholesaleLockRef.current)return;setMode("legacy");setLegacyView("operations")}}>Λοιπές εμπορικές λειτουργίες</button>
        {activeModules.includes("ADVANCED_ONLINE_PRODUCT_SEARCH")&&<button onClick={()=>setInternetSearchOpen(true)}><Globe2/>Αναζήτηση προϊόντων στο Internet</button>}
      </div>
      {mode==="wholesale"?<WholesaleSuiteWorkspace api={request} stores={stores} activeStoreId={supportStoreId} identity={wholesaleIdentity} access={wholesaleAccess} getAccess={getWholesaleAccess} onRefreshAccess={refreshWholesaleAccess} onSubmissionLockChange={lockWholesaleSubmission}/>:mode==="products"?<KioskStyleProductCenterWithStock promotionAnalyticsStore={activeModules.includes("OFFERS_ADVANCED") ? stores.find(store=>store.id===supportStoreId) : undefined} api={retailRequest} stores={stores} activeStoreId={supportStoreId} onOpenFullProduct={product=>{setInventoryInitialProduct(product);setInventoryStoreId(product.storeId||supportStoreId||stores[0]?.id||"");setMode("inventory")}}/>:mode==="inventory"?<InventoryArchivePanel api={retailRequest} onOrders={openWarehouseOrders} stores={stores} storeId={inventoryStoreId||stores[0]?.id||""} initialProduct={inventoryInitialProduct} onInitialProductHandled={()=>setInventoryInitialProduct(null)} onClose={()=>{setInventoryInitialProduct(null);setMode("products")}}/>:<>
        <div className="commerce-mode-switch">
          <button className={legacyView==="operations"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current)setLegacyView("operations")}}>Εμπορικές λειτουργίες</button>
          <button className={legacyView==="online"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current)setLegacyView("online")}}><ShoppingBag/>Online Παραγγελίες</button>
          {activeModules.includes("TABLE_SERVICE")&&<button className={legacyView==="tables"?"active":""} disabled={wholesaleSubmissionLocked} onClick={()=>{if(!wholesaleLockRef.current)setLegacyView("tables")}}><Utensils/>Τραπέζια / Σερβιτόροι</button>}
        </div>
        {warehouseOrdersError&&<p role="alert">{warehouseOrdersError}</p>}
        {legacyView==="online"?<OnlineOrdersBackofficePanel api={retailRequest} stores={stores} activeStoreId={supportStoreId}/>:legacyView==="tables"&&activeModules.includes("TABLE_SERVICE")?<TableServiceBackofficePanel api={retailRequest} stores={stores} activeStoreId={supportStoreId}/>:<CommerceHub key={supportStoreId} canConfigureMyDataBranch={readStored("user")?.role==="OWNER"&&!readStored("supportContext")} api={retailRequest} stores={stores} activeStoreId={supportStoreId} initialInvoiceOrder={invoiceOrder} warehouseOrders={warehouseOrders} onWarehouseOrdersHandled={finishWarehouseOrders} onInitialInvoiceOrderHandled={()=>setInvoiceOrder(null)}/>}
      </>}
      <SmartProductEntryBridge api={retailRequest} stores={stores}/>
      {canManageParameters&&<button className="commerce-parameters-gear" title="Παράμετροι" aria-label="Παράμετροι" onClick={()=>setParametersOpen(true)}><Settings2/></button>}
      {parametersOpen&&canManageParameters&&<ManagementParametersPanel api={retailRequest} onClose={()=>setParametersOpen(false)}/>} 
      {internetSearchOpen&&<InternetProductSearchPanel api={retailRequest} stores={stores} onClose={()=>setInternetSearchOpen(false)}/>}
      </>}
      </>}
    </section></div>}
  </>;
}
