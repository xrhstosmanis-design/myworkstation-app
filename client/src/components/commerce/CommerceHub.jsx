import CashPosPaperReport from '../cloud/CashPosPaperReport.jsx';
import EasExitHistory from "../store/EasExitAlerts.jsx";
import NetlinkPaidRecoveryWorkspace from './NetlinkPaidRecoveryWorkspace.jsx';
import React,{useEffect,useMemo,useRef,useState} from "react";
import {BarChart3,Boxes,Camera,ChevronRight,ClipboardCheck,ClipboardList,Clock3,FileScan,Files,LockKeyhole,PackagePlus,RadioTower,RefreshCw,ShoppingCart,Truck} from "lucide-react";
import InvoiceInboxPanel from "./InvoiceInboxPanel.jsx";
import AiReaderPanel from "./AiReaderPanel.jsx";
import SupplierManagementPanel from "./SupplierManagementPanel.jsx";
import SupplierPriceComparisonPanel from "./SupplierPriceComparisonPanel.jsx";
import OrderSuggestionsPanel from "./OrderSuggestionsPanel.jsx";
import OperatorAnomaliesPanel from "./OperatorAnomaliesPanel.jsx";
import CardBankReconciliationPanel from "./CardBankReconciliationPanel.jsx";
import LowValueProductsPanel from "./LowValueProductsPanel.jsx";
import RecipeManagementPanel from "./RecipeManagementPanel.jsx";
import AdvancedSalesAnalytics from "./AdvancedSalesAnalytics.jsx";
import AdvancedPromotionAnalytics from "./AdvancedPromotionAnalytics.jsx";
import AttendanceManagementPanel from "./AttendanceManagementPanel.jsx";
import DispatchProviderPanel from "./DispatchProviderPanel.jsx";
import ConnectorObserverPanel from "./ConnectorObserverPanel.jsx";
import PendingCenterPanel from "./PendingCenterPanel.jsx";
import RfidTagAdmin from "./RfidTagAdmin.jsx";
import BackofficeVideoAuditPanel from "./BackofficeVideoAuditPanel.jsx";
import OwnerAssistantPanel from "../voice/OwnerAssistantPanel.jsx";
import MonthlyInvoiceAuditPanel from "./MonthlyInvoiceAuditPanel.jsx";
import MonthlyInventoryCapturePanel from "./MonthlyInventoryCapturePanel.jsx";
import "./commerce-hub.css";
import "./commerce-external-tabs.css";

const money=value=>`${Number(value||0).toFixed(2)} €`;
const number=value=>Number(value||0);

function readActive(){try{return JSON.parse(localStorage.getItem("activeModules")||"[]")}catch{return []}}

export default function CommerceHub({api,stores=[],activeStoreId="",initialTab="modules",verifiedActiveModules,onOpenInvoiceOrder,initialInvoiceOrder,onInitialInvoiceOrderHandled,canConfigureMyDataBranch=false,warehouseOrders,onWarehouseOrdersHandled}){
  const commerceRoot=useRef(null);
  useEffect(()=>{
    if(!initialInvoiceOrder||!commerceRoot.current)return;
    const hub=commerceRoot.current;
    const open=()=>{
      if(!hub.isConnected||!hub.querySelector("[data-purchase-orders-launch]"))return false;
      hub.dispatchEvent(new CustomEvent("purchase-orders:open",{bubbles:true,detail:{...initialInvoiceOrder,navigationOnly:true}}));
      onInitialInvoiceOrderHandled?.();
      return true;
    };
    if(open())return;
    const observer=new MutationObserver(()=>{if(open())observer.disconnect()});
    observer.observe(hub,{childList:true,subtree:true});
    return()=>observer.disconnect();
  },[initialInvoiceOrder,onInitialInvoiceOrderHandled]);
  useEffect(()=>{
    if(!warehouseOrders||!commerceRoot.current)return;
    const hub=commerceRoot.current;
    const open=()=>{
      if(!hub.isConnected||hub.dataset.activeStoreId!==warehouseOrders.storeId)return false;
      const button=hub.querySelector("[data-purchase-orders-launch]");
      if(!button)return false;
      if(warehouseOrders.orderId){
        hub.dispatchEvent(new CustomEvent("purchase-orders:open",{bubbles:true,detail:{...warehouseOrders,navigationOnly:true}}));
      }else button.click();
      onWarehouseOrdersHandled?.(true);
      return true;
    };
    if(open())return;
    const observer=new MutationObserver(()=>{if(open())observer.disconnect()});
    observer.observe(hub,{childList:true,subtree:true});
    const timeout=setTimeout(()=>{observer.disconnect();onWarehouseOrdersHandled?.(false)},2500);
    return()=>{observer.disconnect();clearTimeout(timeout)};
  },[warehouseOrders,onWarehouseOrdersHandled]);
  const [cachedActiveModules,setActiveModules]=useState(readActive);
  // The selected-store entry owns fresh module checks. Events/catalog reads
  // must not replace that verified scope or remount an in-progress inbox.
  const activeModules=Array.isArray(verifiedActiveModules)?verifiedActiveModules:cachedActiveModules;
  const [catalog,setCatalog]=useState([]);
  const [lowValueAccessStoreId,setLowValueAccessStoreId]=useState("");
  const [tab,setTab]=useState(()=>initialTab==="documents"?"documents":"modules");
  const [storeId,setStoreId]=useState(stores[0]?.id||"");
  const [assistantStoreId,setAssistantStoreId]=useState(()=>stores.find(s=>s.id===activeStoreId)?.id||"");
  const [overview,setOverview]=useState(null);
  const [products,setProducts]=useState([]);
  const [inventory,setInventory]=useState([]);
  const [suppliers,setSuppliers]=useState([]);
  const [purchases,setPurchases]=useState([]);
  const [report,setReport]=useState(null);
  const [handover,setHandover]=useState([]);
  const [aiStatus,setAiStatus]=useState(null);
  const [aiFocusJobId,setAiFocusJobId]=useState("");
  const [pendingSourceStoreId,setPendingSourceStoreId]=useState("");
  const [cart,setCart]=useState([]);
  const [posLayout,setPosLayout]=useState({title:"OPERATOR POS",productColumns:6,showSku:true,theme:{headerColor:"#033d2f",accentColor:"#087a52",surfaceColor:"#ffffff"},quickKeys:[],categories:[],buttons:[{id:"cash",label:"ΜΕΤΡΗΤΑ",action:"CASH",color:"#078a4d",visible:true},{id:"card",label:"ΚΑΡΤΑ",action:"CARD",color:"#3979cc",visible:true}]});
  const [posCategory,setPosCategory]=useState("");
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [netlinkRecoveryAccess,setNetlinkRecoveryAccess]=useState({storeId:null,available:false});
  useEffect(()=>{let current=true;setNetlinkRecoveryAccess({storeId:null,available:false});if(storeId&&stores.some(s=>s.id===storeId))api(`/api/netlink/status?${new URLSearchParams({storeId})}`).then(()=>{if(current)setNetlinkRecoveryAccess({storeId,available:true})}).catch(()=>{});return()=>{current=false}},[api,storeId]);
  const active=new Set(activeModules);
  const lowValueCompanyAccess=active.has("LOW_VALUE_PRODUCTS");
  const promotionAnalyticsStore = active.has("OFFERS_ADVANCED") ? stores.find(store => store.id === storeId) : null;
  const canReadLowValue=Boolean(storeId)&&lowValueAccessStoreId===storeId;

  useEffect(()=>{const preferred=stores.find(store=>store.id===activeStoreId)?.id||stores[0]?.id||"";if(preferred&&storeId!==preferred)setStoreId(preferred)},[stores,activeStoreId]);
  useEffect(()=>{setAssistantStoreId(stores.find(s=>s.id===activeStoreId)?.id||"")},[stores,activeStoreId]);
  useEffect(()=>{
    const onModules=e=>setActiveModules(e.detail?.activeModules||readActive());
    window.addEventListener("myworkstation:modules-updated",onModules);
    return()=>window.removeEventListener("myworkstation:modules-updated",onModules);
  },[]);

  const loadCatalog=async()=>{
    try{const data=await api("/api/license/current");setCatalog(data.modules||[]);setActiveModules(data.activeModules||[])}catch{}
  };

  const loadInventory=async()=>{
    if(!active.has("INVENTORY")||!storeId)return;
    const [o,p,i,s,d]=await Promise.all([
      api("/api/commerce/overview"),api("/api/commerce/products"),api(`/api/commerce/inventory?storeId=${encodeURIComponent(storeId)}`),api("/api/commerce/suppliers"),api("/api/commerce/purchases")
    ]);
    setOverview(o);setProducts(p);setInventory(i.rows||[]);setSuppliers(s);setPurchases(d);
  };

  const loadPos=async()=>{
    if(!storeId||!active.has("POS"))return;
    const tasks=[api(`/api/commerce/pos-layout?storeId=${encodeURIComponent(storeId)}`)];
    if(active.has("INVENTORY"))tasks.push(api(`/api/commerce/inventory?storeId=${encodeURIComponent(storeId)}`));
    const [layout,i]=await Promise.all(tasks);setPosLayout(current=>({...current,...(layout.layoutJson||{}),theme:{...current.theme,...(layout.layoutJson?.theme||{})},quickKeys:layout.layoutJson?.quickKeys||[],categories:layout.layoutJson?.categories||[],buttons:layout.layoutJson?.buttons||current.buttons}));setPosCategory("");if(i)setInventory(i.rows||[]);
  };

  const loadAnalytics=async()=>{
    if(!storeId||!active.has("SALES_ANALYTICS"))return;
    setReport(await api(`/api/commerce/sales/report?storeId=${encodeURIComponent(storeId)}`));
  };

  const loadHandover=async()=>{
    if(!storeId||!active.has("SHIFT_HANDOVER"))return;
    setHandover(await api(`/api/commerce/handover?storeId=${encodeURIComponent(storeId)}`));
  };

  const loadAi=async()=>{if(active.has("AI_READER"))setAiStatus(await api("/api/commerce/ai-reader/status"))};

  useEffect(()=>{if(initialTab!=="documents")loadCatalog()},[initialTab]);
  useEffect(()=>{
    if(initialTab==="documents")return;
    let current=true;
    if(storeId){
      api(`/api/commerce/low-value-products/access?storeId=${encodeURIComponent(storeId)}`)
        .then(data=>{if(current)setLowValueAccessStoreId(data.storeId===storeId?storeId:"")})
        .catch(()=>{if(current)setLowValueAccessStoreId("")});
    }else setLowValueAccessStoreId("");
    return ()=>{current=false};
  },[storeId,lowValueCompanyAccess,initialTab]);
  useEffect(()=>{
    setError("");setMessage("");
    if(tab==="inventory")loadInventory().catch(e=>setError(e.message));
    if(tab==="pos")loadPos().catch(e=>setError(e.message));
    if(tab==="analytics")loadAnalytics().catch(e=>setError(e.message));
    if(tab==="handover")loadHandover().catch(e=>setError(e.message));
    if(tab==="ai")loadAi().catch(e=>setError(e.message));
  },[tab,storeId,activeModules.join("|")]);

  const [priceCheckerAccess,setPriceCheckerAccess]=useState(null);
  useEffect(()=>{
    let current=true;
    setPriceCheckerAccess(null);
    if(tab==="modules"&&storeId)api(`/api/price-checker/stores/${encodeURIComponent(storeId)}/devices`)
      .then(()=>{if(current)setPriceCheckerAccess({storeId,active:true})})
      .catch(()=>{if(current)setPriceCheckerAccess({storeId,active:false})});
    return()=>{current=false};
  },[api,storeId,catalog,tab]);
  const statusModules=useMemo(()=>catalog.filter(m=>["INVENTORY","SALES_ANALYTICS","SHIFT_HANDOVER","STORE_CHAT","PENDING_CENTER","AI_READER","DOCUMENTS","ATTENDANCE","CONNECTOR_RBS","REMOTE_SUPPORT","VIDEO_EVENTS"].includes(m.key)),[catalog]).concat(storeId?[{key:"PRICE_CHECKER",name:"Price Checker",description:"Έλεγχος τιμών με barcode",commercialReady:true,active:priceCheckerAccess?.storeId===storeId&&priceCheckerAccess.active}]:[]);
  const moduleVisuals={
    INVENTORY:{tone:"blue",icon:"▣",subtitle:"Αποθήκη, απογραφή και συνταγές"},SALES_ANALYTICS:{tone:"green",icon:"▥",subtitle:"Πωλήσεις, στοιχεία και αναλύσεις"},SHIFT_HANDOVER:{tone:"yellow",icon:"✓",subtitle:"Παράδοση και συνέχεια βάρδιας"},STORE_CHAT:{tone:"pink",icon:"●",subtitle:"Επικοινωνία ανά κατάστημα"},PENDING_CENTER:{tone:"purple",icon:"⌁",subtitle:"Εργασίες και εκκρεμότητες"},AI_READER:{tone:"purple",icon:"✦",subtitle:"Ανάγνωση παραστατικών με AI"},DOCUMENTS:{tone:"cyan",icon:"▤",subtitle:"Έγγραφα, τιμολόγια και αρχεία"},ATTENDANCE:{tone:"blue",icon:"◷",subtitle:"Παρουσίες και ώρες εργασίας"},CONNECTOR_RBS:{tone:"yellow",icon:"⌁",subtitle:"Σύνδεση ταμειακής και CapDriver"},REMOTE_SUPPORT:{tone:"pink",icon:"↗",subtitle:"Απομακρυσμένη τεχνική υποστήριξη"},VIDEO_EVENTS:{tone:"green",icon:"◉",subtitle:"Σύνδεση καμερών IP και βίντεο συμβάντων"}
  };

  const addProduct=async event=>{
    event.preventDefault();setError("");setMessage("");
    const f=new FormData(event.currentTarget);
    try{
      await api("/api/commerce/products",{method:"POST",body:JSON.stringify({name:f.get("name"),sku:f.get("sku")||null,barcodes:f.get("barcode")?[String(f.get("barcode"))]:[],salePrice:Number(f.get("salePrice")||0),costPrice:Number(f.get("costPrice")||0),vatRate:Number(f.get("vatRate")||24),storeId,openingStock:Number(f.get("openingStock")||0),trackStock:true})});
      event.currentTarget.reset();setMessage("Το προϊόν αποθηκεύτηκε.");await loadInventory();
    }catch(e){setError(e.message)}
  };

  const addSupplier=async event=>{
    event.preventDefault();setError("");
    const f=new FormData(event.currentTarget);
    try{await api("/api/commerce/suppliers",{method:"POST",body:JSON.stringify({name:f.get("name"),taxId:f.get("taxId")||null,phone:f.get("phone")||null})});event.currentTarget.reset();setMessage("Ο προμηθευτής αποθηκεύτηκε.");await loadInventory()}catch(e){setError(e.message)}
  };

  const adjustStock=async event=>{
    event.preventDefault();setError("");
    const f=new FormData(event.currentTarget);
    try{await api("/api/commerce/stock/movement",{method:"POST",body:JSON.stringify({storeId,productId:f.get("productId"),movementType:f.get("movementType"),quantity:Number(f.get("quantity")||0),note:f.get("note")||null})});event.currentTarget.reset();setMessage("Η κίνηση αποθήκης καταγράφηκε.");await loadInventory()}catch(e){setError(e.message)}
  };

  const addCart=product=>{
    const price=number(product.salePrice);
    setCart(current=>{const found=current.find(x=>x.id===product.id);return found?current.map(x=>x.id===product.id?{...x,qty:x.qty+1}:x):[...current,{id:product.id,name:product.name,qty:1,price,vatRate:number(product.vatRate||24)}]});
  };
  const cartTotal=cart.reduce((s,x)=>s+x.qty*x.price,0);
  const changeQty=(id,delta)=>setCart(current=>current.map(x=>x.id===id?{...x,qty:Math.max(0,x.qty+delta)}:x).filter(x=>x.qty>0));

  const completeSale=async method=>{
    if(!cart.length||!storeId)return;
    setError("");setMessage("");
    try{
      const result=await api("/api/commerce/sales",{method:"POST",body:JSON.stringify({storeId,lines:cart.map(x=>({productId:x.id,description:x.name,quantity:x.qty,unitPrice:x.price,vatRate:x.vatRate})),payments:[{method,amount:cartTotal}]})});
      setCart([]);setMessage(`Πώληση ${money(result.total)} καταγράφηκε ως ΜΗ ΦΟΡΟΛΟΓΙΚΗ.`);await loadPos();
    }catch(e){setError(e.message)}
  };
  const addQuickProduct=query=>{
    const needle=String(query||"").trim().toLocaleLowerCase("el-GR");
    const product=inventory.find(row=>[row.name,row.sku,row.categoryName].some(value=>String(value||"").toLocaleLowerCase("el-GR")===needle))||inventory.find(row=>String(row.name||"").toLocaleLowerCase("el-GR").includes(needle));
    if(!product)return setError(`Δεν βρέθηκε προϊόν για τη γρήγορη θέση «${query}».`);
    setError("");addCart(product);
  };
  const runPosAction=action=>{
    if(action==="CASH"||action==="CARD")return completeSale(action);
    if(action==="CLEAR_CART"){setCart([]);setMessage("Η τρέχουσα συναλλαγή καθαρίστηκε.");return}
    setMessage(`Η ενέργεια «${action}» επιλέχθηκε. Η φορολογική εκτέλεση παραμένει στον πιστοποιημένο Connector/ταμειακό σύστημα.`);
  };
  const visiblePosProducts=posCategory?inventory.filter(product=>String(product.categoryName||"").toLocaleLowerCase("el-GR")===posCategory.toLocaleLowerCase("el-GR")):inventory;

  const createHandover=async event=>{
    event.preventDefault();const f=new FormData(event.currentTarget);setError("");
    try{await api("/api/commerce/handover",{method:"POST",body:JSON.stringify({storeId,priority:f.get("priority"),message:f.get("message")})});event.currentTarget.reset();setMessage("Η εκκρεμότητα παραδόθηκε στην επόμενη βάρδια.");await loadHandover()}catch(e){setError(e.message)}
  };

  const acknowledge=async handoverId=>{try{await api(`/api/commerce/handover/${handoverId}/ack`,{method:"POST",body:"{}"});await loadHandover()}catch(e){setError(e.message)}};

  if(initialTab==="documents")return <div className="commerce-hub">{active.has("DOCUMENTS")&&<InvoiceInboxPanel canConfigureMyDataBranch={canConfigureMyDataBranch} api={api} stores={stores} onOpenOrder={onOpenInvoiceOrder}/>}</div>;

  return <div ref={commerceRoot} data-active-store-id={activeStoreId} className={`commerce-hub${tab==="orderSuggestions"?" order-suggestions-view":""}${tab==="lowValue"?" low-value-view":""}`} data-report-store-id={stores.find(store=>store.id===storeId)?.id||""} data-report-store-name={stores.find(store=>store.id===storeId)?.name||""}>
    <section className="panel">
      {tab==="orderSuggestions"&&<button type="button" className="order-suggestions-return" onClick={()=>setTab("modules")}>← Εμπορικές λειτουργίες</button>}
      {tab==="lowValue"&&<button type="button" className="low-value-return" onClick={()=>setTab("modules")}>← Εμπορικές λειτουργίες</button>}
      <div className="panel-head"><div><h2>Εμπορική λειτουργία</h2><p>POS, αποθήκη, παραστατικά, αναλύσεις και παράδοση βάρδιας πάνω στην ενιαία βάση MyWorkStation.</p></div><button onClick={event=>{if(!event.currentTarget.dispatchEvent(new CustomEvent("purchase-orders:refresh",{bubbles:true,cancelable:true})))return;loadCatalog();if(tab==="inventory")loadInventory();if(tab==="analytics")loadAnalytics();}}><RefreshCw/>Ανανέωση</button></div>
      <div className="commerce-module-strip">
        <button className={tab==="modules"?"active":""} onClick={()=>setTab("modules")}>Modules</button>
        <button type="button" className={tab==="ownerAssistant"?"active":""} onClick={()=>setTab("ownerAssistant")}>Βοηθός Ιδιοκτήτη</button>
        <button disabled={!active.has("INVENTORY")} className={`${tab==="inventory"?"active":""} ${!active.has("INVENTORY")?"locked":""}`} onClick={()=>setTab("inventory")}><Boxes/> Αποθήκη</button>
        <button disabled={!active.has("INVENTORY")} className={tab==="supplierComparison"?"active":""} onClick={()=>setTab("supplierComparison")}>Σύγκριση Προμηθευτών</button>
        <button disabled={!active.has("INVENTORY")} className={tab==="invoiceMonthAudit"?"active":""} onClick={()=>setTab("invoiceMonthAudit")}>Έλεγχος τιμολογίων μήνα</button>
        <button disabled={!active.has("INVENTORY")} className={tab==="monthlyInventoryCapture"?"active":""} onClick={()=>setTab("monthlyInventoryCapture")}>Εξουσιοδότηση μηνιαίας απογραφής</button>
        <button disabled={!active.has("ORDER_SUGGESTIONS")} className={tab==="orderSuggestions"?"active":""} onClick={()=>setTab("orderSuggestions")}>Προτάσεις Παραγγελίας</button>
        <button type="button" className={tab==="operatorAnomalies"?"active":""} onClick={()=>setTab("operatorAnomalies")}>Ασυνήθιστες κινήσεις χειριστών</button>
        <button type="button" className={tab==="cardBank"?"active":""} onClick={()=>setTab("cardBank")}>Κάρτες έναντι τράπεζας</button>
        <button disabled={!canReadLowValue} className={tab==="lowValue"?"active":""} onClick={()=>setTab("lowValue")}>Προϊόντα Χαμηλής Απόδοσης</button>
        
        <button disabled={!active.has("SALES_ANALYTICS")} className={`${tab==="analytics"?"active":""} ${!active.has("SALES_ANALYTICS")?"locked":""}`} onClick={()=>setTab("analytics")}><BarChart3/> Αναλυτική</button>
        {promotionAnalyticsStore && <button type="button" className={tab==="promotionAnalytics"?"active":""} onClick={()=>setTab("promotionAnalytics")}>Προηγμένες αναλύσεις προσφορών</button>}
        <button disabled={!active.has("SHIFT_HANDOVER")} className={`${tab==="handover"?"active":""} ${!active.has("SHIFT_HANDOVER")?"locked":""}`} onClick={()=>setTab("handover")}><ClipboardCheck/> Παράδοση</button>
        <button disabled={!active.has("PENDING_CENTER")} className={`${tab==="pending"?"active":""} ${!active.has("PENDING_CENTER")?"locked":""}`} onClick={()=>setTab("pending")}><ClipboardList/> Κέντρο Εκκρεμοτήτων</button>
        <button disabled={!active.has("DOCUMENTS")} className={`${tab==="documents"?"active":""} ${!active.has("DOCUMENTS")?"locked":""}`} onClick={()=>setTab("documents")}><Files/> Θυρίδα Τιμολογίων</button>
        <button disabled={!active.has("AI_READER")} className={`${tab==="ai"?"active":""} ${!active.has("AI_READER")?"locked":""}`} onClick={()=>setTab("ai")}><FileScan/> Ανάγνωση τιμολογίων</button>
        <button disabled={!active.has("ATTENDANCE")} className={`${tab==="attendance"?"active":""} ${!active.has("ATTENDANCE")?"locked":""}`} onClick={()=>setTab("attendance")}><Clock3/> Παρουσίες</button>
        <button disabled={!active.has("INVENTORY")} className={`${tab==="dispatch"?"active":""} ${!active.has("INVENTORY")?"locked":""}`} onClick={()=>setTab("dispatch")}><Truck/> Δελτία / Πάροχος</button>
        {netlinkRecoveryAccess.available&&netlinkRecoveryAccess.storeId===storeId&&<button className={tab==="netlinkPaid"?"active":""} onClick={()=>setTab("netlinkPaid")}>Πληρωμένες κάρτες Netlink</button>}
        <button disabled={!active.has("CONNECTOR_RBS")} className={`${tab==="observer"?"active":""} ${!active.has("CONNECTOR_RBS")?"locked":""}`} onClick={()=>setTab("observer")}><RadioTower/> RBS Observer</button>
        {activeStoreId&&<button type="button" className={tab==="easAlarms"?"active":""} onClick={()=>setTab("easAlarms")}>Συναγερμοί εξόδου</button>}
        <button disabled={!active.has("VIDEO_EVENTS")} className={`${tab==="video"?"active":""} ${!active.has("VIDEO_EVENTS")?"locked":""}`} onClick={()=>setTab("video")}><Camera/> Κάμερες / Video Audit</button>
        <button type="button" className={tab==="cashPhotos"?"active":""} onClick={()=>setTab("cashPhotos")}><Camera/> Φωτογραφίες χειρογράφων</button>
      </div>
      {tab==="monthlyInventoryCapture"?<p aria-label="Επιλεγμένο κατάστημα εξουσιοδότησης">Κατάστημα: <strong>{stores.find(store=>store.id===activeStoreId)?.name||stores.find(store=>store.id===activeStoreId)?.id||"Καμία έγκυρη επιλογή"}</strong></p>:<label>Κατάστημα <select value={tab==="ownerAssistant"?assistantStoreId:storeId} onChange={e=>{setStoreId(e.target.value);setAssistantStoreId(e.target.value)}}>{tab==="ownerAssistant"&&<option value="">Επίλεξε κατάστημα</option>}{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      {error&&<div className="commerce-error">{error}</div>}{message&&<div className="commerce-success">{message}</div>}
    </section>

    {tab==="modules"&&<section className="commerce-status-grid commerce-reference-modules">{statusModules.map(module=>{const visual=moduleVisuals[module.key]||{tone:"blue",icon:"◆",subtitle:module.description};return <article key={module.key} className={`commerce-status-card commerce-reference-card tone-${visual.tone} ${module.active?"active":""} ${!module.commercialReady?"locked":""}`}><span className="commerce-reference-icon" aria-hidden="true">{visual.icon}</span><div className="commerce-reference-copy"><b>{module.name}</b><p>{visual.subtitle||module.description}</p></div><span className="commerce-reference-arrow" aria-hidden="true"><ChevronRight/></span><em>{module.active?"ΕΝΕΡΓΟ":module.commercialReady?"ΔΙΑΘΕΣΙΜΟ":"ΚΛΕΙΔΩΜΕΝΟ"}</em>{!module.commercialReady&&<LockKeyhole className="commerce-reference-lock"/>}{module.key==="VIDEO_EVENTS"&&storeId&&active.has("VIDEO_EVENTS")&&<button type="button" onClick={()=>setTab("video")}>Άνοιγμα καμερών IP</button>}</article>})}</section>}

    {tab==="cashPhotos"&&(stores.some(store=>store.id===storeId)&&storeId
      ?<CashPosPaperReport key={storeId} api={api} storeId={storeId} standalone/>
      :<p>Επίλεξε κατάστημα για να δεις τις φωτογραφίες.</p>)}
    {tab==="netlinkPaid"&&netlinkRecoveryAccess.available&&netlinkRecoveryAccess.storeId===storeId&&stores.some(s=>s.id===storeId)&&<NetlinkPaidRecoveryWorkspace key={storeId} api={api} storeId={storeId} storeName={stores.find(s=>s.id===storeId)?.name} onClose={()=>setTab("modules")}/>}
    {tab==="ownerAssistant"&&<OwnerAssistantPanel key={assistantStoreId} api={api} storeId={stores.find(s=>s.id===assistantStoreId)?.id||""} storeName={stores.find(s=>s.id===assistantStoreId)?.name||""}/>}
    {tab==="easAlarms"&&stores.some(store=>store.id===activeStoreId)&&<EasExitHistory key={activeStoreId} api={api} storeId={activeStoreId}/>}
    {tab==="video"&&active.has("VIDEO_EVENTS")&&<BackofficeVideoAuditPanel api={api} storeId={storeId}/>}
    {tab==="supplierComparison"&&active.has("INVENTORY")&&<SupplierPriceComparisonPanel key={storeId} api={api} storeId={storeId} canViewInvoices/>}
    {tab==="orderSuggestions"&&active.has("ORDER_SUGGESTIONS")&&<OrderSuggestionsPanel key={storeId} api={api} storeId={storeId}/> }
    {tab==="operatorAnomalies"&&<OperatorAnomaliesPanel key={storeId} api={api} storeId={storeId}/>}
    {tab==="cardBank"&&<CardBankReconciliationPanel key={storeId} api={api} storeId={storeId}/>}
    {tab==="lowValue"&&canReadLowValue&&<LowValueProductsPanel key={storeId} api={api} storeId={storeId}/> }

    {tab==="inventory"&&<>
      {storeId&&<RfidTagAdmin key={storeId} api={api} storeId={storeId} products={inventory}/>}
      <div className="commerce-cards"><article className="commerce-card"><span>Προϊόντα</span><strong>{overview?.products||products.length}</strong></article><article className="commerce-card"><span>Προμηθευτές</span><strong>{overview?.suppliers||suppliers.length}</strong></article><article className="commerce-card"><span>Παραστατικά αγορών</span><strong>{overview?.purchases||purchases.length}</strong></article><article className="commerce-card"><span>Καταγεγραμμένες πωλήσεις</span><strong>{overview?.sales||0}</strong></article></div>
      <div className="commerce-grid"><section className="commerce-box"><h3>Απόθεμα καταστήματος</h3><div className="commerce-table"><div className="commerce-row head"><span>Προϊόν</span><span>SKU</span><span>Τιμή</span><span>Απόθεμα</span><span>Κόστος</span></div>{inventory.map(row=><div className="commerce-row" key={row.id}><span><b>{row.name}</b><small>{row.categoryName||"Χωρίς κατηγορία"}</small></span><span>{row.sku||"—"}</span><span>{money(row.salePrice)}</span><span>{number(row.currentStock)}</span><span>{money(row.costPrice)}</span></div>)}</div></section><aside className="commerce-box"><h3>Νέο προϊόν</h3><form className="commerce-form" onSubmit={addProduct}><input name="name" placeholder="Όνομα προϊόντος" required/><input name="sku" placeholder="Κωδικός / SKU"/><input name="barcode" placeholder="Barcode"/><input name="salePrice" type="number" step="0.01" min="0" placeholder="Τιμή πώλησης"/><input name="costPrice" type="number" step="0.01" min="0" placeholder="Κόστος"/><input name="vatRate" type="number" step="0.01" defaultValue="24"/><input name="openingStock" type="number" step="0.001" placeholder="Αρχικό απόθεμα"/><button><PackagePlus/>Αποθήκευση προϊόντος</button></form><h3>Νέος προμηθευτής</h3><form className="commerce-form" onSubmit={addSupplier}><input name="name" placeholder="Επωνυμία" required/><input name="taxId" placeholder="ΑΦΜ"/><input name="phone" placeholder="Τηλέφωνο"/><button>Αποθήκευση προμηθευτή</button></form><h3>Κίνηση αποθήκης</h3><form className="commerce-form" onSubmit={adjustStock}><select name="productId" required><option value="">Προϊόν</option>{inventory.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><select name="movementType"><option value="ADJUSTMENT">Διόρθωση +</option><option value="PURCHASE">Παραλαβή</option><option value="WASTE">Φύρα</option><option value="TRANSFER_IN">Μεταφορά εισόδου</option><option value="TRANSFER_OUT">Μεταφορά εξόδου</option></select><input name="quantity" type="number" step="0.001" required placeholder="Ποσότητα"/><input name="note" placeholder="Σημείωση"/><button>Καταχώριση κίνησης</button></form></aside></div>
      <SupplierManagementPanel api={api} suppliers={suppliers} onChanged={loadInventory}/>
      <SupplierPriceComparisonPanel key={storeId} api={api} storeId={storeId} canViewInvoices/>
      <RecipeManagementPanel api={api} products={products}/>
    </>}

    {tab==="pos"&&<><div className="commerce-notice"><b>ΜΗ ΦΟΡΟΛΟΓΙΚΗ ΛΕΙΤΟΥΡΓΙΑ PILOT.</b> Η φορολογική απόδειξη συνεχίζει να εκδίδεται μόνο από ταμειακό σύστημα/RBS μέχρι να ενεργοποιηθεί ο πιστοποιημένος Connector.</div>{!active.has("INVENTORY")&&<div className="commerce-error">Για τον κατάλογο POS ενεργοποίησε μαζί και το module Αποθήκη.</div>}<div className="store-operator-pos" style={{"--store-pos-head":posLayout.theme?.headerColor||"#033d2f","--store-pos-accent":posLayout.theme?.accentColor||"#087a52","--store-pos-surface":posLayout.theme?.surfaceColor||"#ffffff"}}>
      <header><div className="store-pos-logo">MW</div><div className="store-pos-brand"><small>MyWorkStation · STORE POS</small><b>{posLayout.title||"OPERATOR POS"}</b></div><input placeholder="Barcode ή αναζήτηση προϊόντος"/><button>Αναζήτηση</button><div className="store-pos-user"><b>Συνδεδεμένος χρήστης</b><small>Ταμείο ανοικτό</small></div></header>
      <aside className="store-pos-quick"><div><b>ΓΡΗΓΟΡΑ</b><small>{(posLayout.quickKeys||[]).filter(x=>x.visible).length} θέσεις</small></div>{(posLayout.quickKeys||[]).filter(x=>x.visible).slice(0,24).map((button,index)=><button key={button.id} style={{background:button.color}} onClick={()=>addQuickProduct(button.productQuery||button.label)}><i>{index+1}</i>{button.label}</button>)}</aside>
      <main className="store-pos-main"><div className="store-pos-table-head"><span>ΠΟΣ.</span><span>ΕΙΔΟΣ</span><span>STOCK</span><span>ΤΙΜΗ</span><span>ΣΥΝΟΛΟ</span></div><div className="store-pos-sale-lines">{cart.length?cart.map(line=><article key={line.id}><span>{line.qty}</span><b>{line.name}</b><span>—</span><span>{money(line.price)}</span><strong>{money(line.qty*line.price)}</strong></article>):<div className="store-pos-empty"><b>Νέα συναλλαγή</b><span>Πάτησε προϊόν ή σκάναρε barcode</span></div>}</div><div className="store-pos-category-title"><b>ΚΑΤΗΓΟΡΙΕΣ</b><button className={!posCategory?"active":""} onClick={()=>setPosCategory("")}>ΑΡΧΙΚΗ</button><span>{posCategory||"ΒΑΣΙΚΗ ΟΘΟΝΗ"}</span></div><div className="store-pos-categories" style={{gridTemplateColumns:`repeat(${posLayout.productColumns||6},minmax(0,1fr))`}}>{(posLayout.categories||[]).filter(x=>x.visible).map((button,index)=><button className={posCategory===button.categoryName?"active":""} key={button.id} style={{background:button.color}} onClick={()=>setPosCategory(button.categoryName||"")}><i>{index+1}</i>{button.label}</button>)}</div><div className="store-pos-products" style={{gridTemplateColumns:`repeat(${posLayout.productColumns||6},minmax(0,1fr))`}}>{visiblePosProducts.map(product=><button key={product.id} onClick={()=>addCart(product)}><b>{product.name}</b>{posLayout.showSku&&<small>{product.sku||product.categoryName||""}</small>}<strong>{money(product.salePrice)}</strong></button>)}</div></main>
      <aside className="store-pos-right"><label>ΠΕΛΑΤΗΣ — Πελάτης λιανικής</label><div className="store-pos-money"><span>ΕΛΑΒΑ<b>0,00 €</b></span><span>ΡΕΣΤΑ<b>0,00 €</b></span></div><div className="store-pos-keypad">{[7,8,9,4,5,6,1,2,3,0,",","⌫"].map(value=><button key={value}>{value}</button>)}</div><button className="store-pos-clear">ΚΑΘΑΡΙΣΜΟΣ ΠΟΣΟΥ</button><div className="store-pos-cart-tools"><button onClick={()=>cart[0]&&changeQty(cart[0].id,1)}>ΠΟΣ.</button><button>ΑΛΛΑΓΗ</button><button onClick={()=>setCart([])}>ΣΒΗΣΙΜΟ</button></div></aside>
      <footer>{(posLayout.buttons||[]).filter(button=>button.visible).map(button=><button style={{background:button.color,color:String(button.color).toLowerCase()==="#ffffff"?"#173f34":"#fff"}} key={button.id} disabled={(button.action==="CASH"||button.action==="CARD")&&!cart.length} onClick={()=>runPosAction(button.action)}>{button.label}</button>)}<div className="store-pos-total"><span>ΣΥΝΟΛΟ</span><b>{money(cartTotal)}</b></div></footer>
    </div></>}

    {tab==="promotionAnalytics" && promotionAnalyticsStore && <AdvancedPromotionAnalytics key={promotionAnalyticsStore.id} api={api} storeId={promotionAnalyticsStore.id} storeName={promotionAnalyticsStore.name}/>}
    {tab==="analytics"&&<AdvancedSalesAnalytics api={api} stores={stores} initialStoreId={storeId}/>}
    {tab==="invoiceMonthAudit"&&active.has("INVENTORY")&&<MonthlyInvoiceAuditPanel key={activeStoreId} api={api} storeId={stores.find(store=>store.id===activeStoreId)?.id||""} storeName={stores.find(store=>store.id===activeStoreId)?.name||""} onOpenInvoiceOrder={detail=>{if(!detail?.orderId||!activeStoreId||detail.storeId!==activeStoreId||!stores.some(store=>store.id===activeStoreId))return;const target={...detail,storeId:activeStoreId,navigationOnly:true,readOnly:true,monthlyAudit:true};if(onOpenInvoiceOrder){onOpenInvoiceOrder(target);return}commerceRoot.current?.dispatchEvent(new window.CustomEvent("purchase-orders:open",{bubbles:true,detail:target}))}}/>}
    {tab==="monthlyInventoryCapture"&&active.has("INVENTORY")&&<MonthlyInventoryCapturePanel api={api} storeId={stores.find(store=>store.id===activeStoreId)?.id||""} storeName={stores.find(store=>store.id===activeStoreId)?.name||""}/>}

    {tab==="handover"&&<div className="commerce-grid"><section className="commerce-box"><h3>Εκκρεμότητες βάρδιας</h3><div className="commerce-table">{handover.map(item=><article className={`handover-item ${item.priority}`} key={item.id}><b>{item.priority} · {item.status}</b><span>{item.message}</span><small>{item.fromName||"—"} → {item.toName||"Επόμενη βάρδια"}</small>{item.status==="OPEN"&&<button className="commerce-primary" onClick={()=>acknowledge(item.id)}>Επιβεβαίωση παραλαβής</button>}</article>)}</div></section><aside className="commerce-box"><h3>Νέα παράδοση</h3><form className="commerce-form" onSubmit={createHandover}><select name="priority"><option value="NORMAL">Κανονική</option><option value="LOW">Χαμηλή</option><option value="HIGH">Υψηλή</option><option value="SOS">SOS</option></select><textarea name="message" rows="6" placeholder="Τι πρέπει να γνωρίζει η επόμενη βάρδια;" required/><button>Παράδοση στην επόμενη βάρδια</button></form></aside></div>}

    {tab==="pending"&&<PendingCenterPanel key={stores.find(store=>store.id===storeId)?.id||""} scopeStoreId={stores.find(store=>store.id===storeId)?.id||""} api={api} stores={stores} modules={activeModules} onOpenSource={row=>{
      if(row.source==="PAYMENT"){
        let user=null;try{user=JSON.parse(localStorage.getItem("user")||"null")}catch{}
        const superAdmin=user?.role==="SUPER_ADMIN"||user?.platformRole==="SUPER_ADMIN"||user?.isSuperAdmin===true;
        window.location.assign(superAdmin?"/platform-admin":`/?${new URLSearchParams({supportPage:"stores",supportStore:row.storeId})}`);return
      }
      setStoreId(row.storeId);setPendingSourceStoreId(row.storeId);setTab(row.source==="INVOICE"?"documents":"inventory");
      setMessage(`Κατάστημα: ${row.storeName} · Αναγνωριστικό: ${row.sourceId}`);
    }}/>}

    {tab==="documents"&&<InvoiceInboxPanel key={pendingSourceStoreId} canConfigureMyDataBranch={canConfigureMyDataBranch} api={api} stores={pendingSourceStoreId?[...stores].sort((a,b)=>(a.id===pendingSourceStoreId?-1:b.id===pendingSourceStoreId?1:0)):stores} onOpenAi={jobId=>{setAiFocusJobId(jobId);setTab("ai")}}/>}

    {tab==="ai"&&aiStatus&&<AiReaderPanel api={api} storeId={storeId} status={aiStatus} onStatus={loadAi} focusJobId={aiFocusJobId}/>}

    {tab==="attendance"&&<AttendanceManagementPanel api={api} stores={stores} initialStoreId={storeId}/>}

    {tab==="dispatch"&&<DispatchProviderPanel api={api} stores={stores} initialStoreId={storeId}/>}

    {tab==="observer"&&<ConnectorObserverPanel api={api} storeId={storeId}/>}
  </div>;
}

