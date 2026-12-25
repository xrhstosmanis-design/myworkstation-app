import StoreEmail from "./store/StoreEmail.jsx";
import {allowedFinancialModes} from '../../../shared/financial-consumption.mjs';
import {Boxes, ChartNoAxesCombined, ChevronDown, ClipboardList, Headset, ReceiptText, ShoppingCart, UsersRound} from "lucide-react";
import CompanyAuthorityReadiness,{companyAuthoritySupported} from './backoffice/CompanyAuthorityReadiness.jsx';
import StoreFinalPassiveReadView from './backoffice/StoreFinalPassiveReadView.jsx';
import {finalPassiveStoreActions} from '../../../shared/backoffice-staff-final-passive.mjs';
import ScreenRecorderWindowLauncher from './commerce/ScreenRecorderWindowLauncher.jsx';
import StoreReportsReadView from './backoffice/StoreReportsReadView.jsx';
import {storeReportKinds} from './backoffice/reportReadScope.js';
import StaffInventoryDuplicates from './backoffice/StaffInventoryDuplicates.jsx';
import StoreSalesExtraReadView from './backoffice/StoreSalesExtraReadView.jsx';
import StoreWorkforceReadView from './backoffice/StoreWorkforceReadView.jsx';
import CompanyDirectoryView from './backoffice/CompanyDirectoryView.jsx';
import StoreSupplierCreatePanel from './backoffice/StoreSupplierCreatePanel.jsx';
import {staffCompanyCapabilities,staffCompanyPermissionSections,validStaffCompanyCapabilities} from '../../../shared/backoffice-staff-company.mjs';
const MonthlyInventoryCapturePanel=React.lazy(()=>import('./commerce/MonthlyInventoryCapturePanel.jsx'));
const StoreChatPanel=React.lazy(()=>import('./store/StoreChatPanel.jsx'));
const PosOnlineRadioPlayer=React.lazy(()=>import('./store/PosOnlineRadioPlayer.jsx'));
const OwnerExpenseRecoveryPanel=React.lazy(()=>import('./cloud/OwnerExpenseRecoveryPanel.jsx'));
const OwnerPendingApprovals=React.lazy(()=>import('./cloud/OwnerPendingApprovals.jsx'));
const WholesaleB2BPanel=React.lazy(()=>import('./commerce/WholesaleB2BPanel.jsx'));
const BackofficeVideoAuditPanel=React.lazy(()=>import('./commerce/BackofficeVideoAuditPanel.jsx'));
const ProductionPrinterStatusPanel=React.lazy(()=>import('./store/ProductionPrinterStatusPanel.jsx'));
const PosInternalTransfer=React.lazy(()=>import('./store/PosInternalTransfer.jsx'));
const AiReaderPanel=React.lazy(()=>import('./commerce/AiReaderPanel.jsx'));
const OnlineOrdersBackofficePanel=React.lazy(()=>import('./commerce/OnlineOrdersBackofficePanel.jsx'));
const TableServiceBackofficePanel=React.lazy(()=>import('./commerce/TableServiceBackofficePanel.jsx'));
const StoreBakingModal=React.lazy(()=>import('./store/StoreBakingModal.jsx'));
const MonthlyInvoiceAuditPanel=React.lazy(()=>import('./commerce/MonthlyInvoiceAuditPanel.jsx'));
const PendingCenterPanel=React.lazy(()=>import('./commerce/PendingCenterPanel.jsx'));
const AdvancedPromotionAnalytics=React.lazy(()=>import('./commerce/AdvancedPromotionAnalytics.jsx'));
const OwnerCentralReports=React.lazy(()=>import("./cloud/OwnerCentralReports.jsx"));
const CentralPromotionsLauncher=React.lazy(()=>import("./commerce/CentralPromotionsPanel.jsx"));
const StaffPromotionsPanel=React.lazy(()=>import('./commerce/StaffPromotionsPanel.jsx'));
import React,{useCallback,useEffect,useRef,useState} from 'react';
const OrderSuggestionsPanel=React.lazy(()=>import('./commerce/OrderSuggestionsPanel.jsx'));
const InvoiceInboxPanel=React.lazy(()=>import('./commerce/InvoiceInboxPanel.jsx'));
const StoreSupplierReturnModal=React.lazy(()=>import('./store/StoreSupplierReturnModal.jsx'));
const StaffInvoicePurchases=React.lazy(()=>import('./commerce/StaffInvoicePurchases.jsx'));
const PosSaleActionsPanel=React.lazy(()=>import('./commerce/PosSaleActionsPanel.jsx'));
const StoreShiftClosePanel=React.lazy(()=>import('./store/StoreShiftClosePanel.jsx'));
const StaffReadDelegation=React.lazy(()=>import('./backoffice/StaffReadDelegation.jsx'));
const StaffOperatorPermissions=React.lazy(()=>import('./backoffice/StaffOperatorPermissions.jsx'));
const StaffKioskPaymentsImport=React.lazy(()=>import('./backoffice/StaffKioskPaymentsImport.jsx'));
const TicketLedgerPanel=React.lazy(()=>import('./commerce/TicketLedgerPanel.jsx'));
const StaffShiftReport=React.lazy(()=>import('./cloud/StaffShiftReport.jsx'));
const SupplierPriceComparisonPanel=React.lazy(()=>import('./commerce/SupplierPriceComparisonPanel.jsx'));
const LowValueProductsPanel=React.lazy(()=>import('./commerce/LowValueProductsPanel.jsx'));
const AdvancedSalesAnalytics=React.lazy(()=>import('./commerce/AdvancedSalesAnalytics.jsx'));
const StoreHandoverPanel=React.lazy(()=>import('./store/StoreHandoverPanel.jsx'));
const WorkforceV2EmployeesPanel=React.lazy(()=>import('./platform/WorkforceV2EmployeesPanel.jsx'));
const WorkforceV2ScheduleTab=React.lazy(()=>import('./platform/WorkforceV2ScheduleTab.jsx'));
const WorkforceV2AttendanceTab=React.lazy(()=>import('./platform/WorkforceV2AttendanceTab.jsx'));
const WorkforceV2PayrollTab=React.lazy(()=>import('./platform/WorkforceV2PayrollTab.jsx'));
const InventoryV2Center=React.lazy(()=>import('./inventory/InventoryV2Center.jsx'));
const CashPosPaperReport=React.lazy(()=>import('./cloud/CashPosPaperReport.jsx'));
const CashControlPanel=React.lazy(()=>import('./cloud/CashControlPanel.jsx'));
const StoreFinancialReports=React.lazy(()=>import('./cloud/StoreFinancialReports.jsx'));
const ConnectorObserverPanel=React.lazy(()=>import('./commerce/ConnectorObserverPanel.jsx'));
const EasExitHistory=React.lazy(()=>import('./store/EasExitAlerts.jsx'));
const EasExitAlerts=React.lazy(()=>import('./store/EasExitAlerts.jsx').then(module=>({default:module.EasExitAlerts})));
const CompanyOwnerArea=React.lazy(()=>import('./backoffice/CompanyOwnerArea.jsx'));
const CommerceOwnerAreas=React.lazy(()=>import('./backoffice/CompanyOwnerArea.jsx').then(module=>({default:module.CommerceOwnerAreas})));
const PriceCheckerDevices=React.lazy(()=>import('./cloud/PriceCheckerDevices.jsx'));
const BarcodeRadioManagement=React.lazy(()=>import('./cloud/BarcodeRadioManagement.jsx'));
const StoreCloudPage=React.lazy(()=>import('./cloud/StoreCloudPage.jsx'));
const InventoryArchivePanel=React.lazy(()=>import('./commerce/InventoryArchivePanel.jsx'));
const InventoryNewProductCard=React.lazy(()=>import('./commerce/InventoryNewProductCard.jsx'));
import {greeceDateInput} from '../../../shared/greece-time.mjs';
import {targetStocktakeForSavedProduct,shouldRefreshStocktakeAfterAttach} from '../../../shared/inventory-stocktake-product-origin.mjs';
import StaffCommerceWindow,{StaffCommerceHome} from './backoffice/StaffCommerceWindow.jsx';
import {isOwnerArea,ownerAreaActions} from '../../../shared/backoffice-owner-areas.mjs';
import {ownerToolApi} from './backoffice/owner-tool-api.js';
import {ownerToolHeader} from '../../../shared/backoffice-owner-tools.mjs';
import BackofficeStores from './backoffice/BackofficeStores.jsx';
import BackofficeShell from './backoffice/BackofficeShell.jsx';
import {StoreFrontTitlebar,StoreFrontHero,StoreFrontPrimaryNav} from './backoffice/StoreFront.jsx';
import {BriefcaseBusiness,Building2,LayoutDashboard,LogOut,MessageCircle,Users,WalletCards} from 'lucide-react';
import {staffStoreMenu} from "./backoffice/staff-store-menu.mjs";
import {staffProfiles} from '../../../shared/backoffice-staff.mjs';
import './backoffice-staff.css';
const storeMenuIcons = {
  cash: ChartNoAxesCombined, stock: Boxes, invoices: ReceiptText,
  orders: ShoppingCart, people: UsersRound, support: Headset, reports: ClipboardList,
  company: Building2,
};
export default function BackofficeStaffWorkspace({api,user,onLogout}){
  const [recoveryStoreId,setRecoveryStoreId]=useState('');
  const [recoveryNotice,setRecoveryNotice]=useState('');
  const [page,setPage]=useState('stores');
  const [identity,setIdentity]=useState(null),[storeId,setStoreId]=useState(''),[view,setView]=useState(''),[data,setData]=useState(null),[detail,setDetail]=useState(null),[from,setFrom]=useState(()=>greeceDateInput(new Date())),[to,setTo]=useState(()=>greeceDateInput(new Date())),[error,setError]=useState(''),[busy,setBusy]=useState(false),[pending,setPending]=useState(null);
  useEffect(()=>{setRecoveryStoreId('');setRecoveryNotice('')},[storeId,view]);
  const [terminalPos,setTerminalPos]=useState(''),[terminals,setTerminals]=useState([]),[invoicePage,setInvoicePage]=useState('archive'),[closeOpen,setCloseOpen]=useState(false);
  const moduleWriting=useRef(false);
  const sequence=useRef(0),scope=useRef(''),sending=useRef(false),selectedStocktakeId=useRef(null);scope.current=JSON.stringify([storeId,view,from,to,terminalPos]);
  const [newProduct,setNewProduct]=useState(false),[inventoryNewOrigin,setInventoryNewOrigin]=useState(null),[productBusy,setProductBusy]=useState(false),[catalogVersion,setCatalogVersion]=useState(0);
  const [stocktakeOperation,setStocktakeOperation]=useState(null),[stocktakeMessage,setStocktakeMessage]=useState('');
  const [inventoryPages,setInventoryPages]=useState([]);
  const [detailPages,setDetailPages]=useState([]);
  const selected=identity?.stores.find(s=>s.id===storeId),capabilities=selected?.capabilities||[];
  const identitySource=useRef(null);
  const companySupported=identitySource.current?.api===api&&identitySource.current?.user===user&&companyAuthoritySupported(identity?.companyAuthority);
  const companyCapabilities=companySupported&&Number.isInteger(identity.revision)&&identity.revision>0&&validStaffCompanyCapabilities(identity.companyCapabilities)?identity.companyCapabilities.filter(key=>staffCompanyCapabilities.includes(key)):[];
  const companyActions=staffCompanyPermissionSections.flatMap(section=>section.actions).filter(action=>!action.contextOnly&&companyCapabilities.includes(action.key));
  const [companyNavSearch,setCompanyNavSearch]=useState('');const visibleCompanyActions=companyActions.filter(action=>action.label.toLocaleLowerCase('el-GR').includes(companyNavSearch.trim().toLocaleLowerCase('el-GR')));
  const [commerce,setCommerce]=useState({open:false,minimized:false}),[commerceLocked,setCommerceLocked]=useState(false);
  useEffect(()=>{let live=true;setIdentity(null);api('/api/backoffice-staff/me').then(d=>{if(live){identitySource.current={api,user};setIdentity(d)}}).catch(e=>{if(live)setError(e.message)});return()=>{live=false;sequence.current++}},[api,user]);
  useEffect(()=>{sequence.current++;selectedStocktakeId.current=null;setData(null);setDetail(null);setInventoryPages([]);setError('');setBusy(false);setNewProduct(false);setInventoryNewOrigin(null);setStocktakeMessage('');if(view==='inventory'&&storeId&&capabilities.includes('inventory.read'))void load()},[storeId,view,from,to]);
  const canOpenSupplierComparison=capabilities.includes('supplier-price-comparison.read')&&
    identitySource.current?.api===api&&identitySource.current?.user===user;
  const canSeeCashPhotos=capabilities.includes('cash.read')&&(selected?.profile==='MANAGER'||capabilities.includes('cash.photos'));
  const financialModes=allowedFinancialModes(capabilities);
  const canOpenFinancialReports=financialModes.length>0&&
    identitySource.current?.api===api&&identitySource.current?.user===user;
  const scoped=useCallback(async(path,options={})=>{
    const own=scope.current;
    const writing=String(options.method||'GET').toUpperCase()!=='GET';
    if(writing&&moduleWriting.current)throw Error('Περίμενε να ολοκληρωθεί η καταχώριση.');
    if(writing){moduleWriting.current=true;setProductBusy(true);}
    try{const result=await api(path,{...options,headers:{...(terminalPos?{'x-mws-terminal-pos':terminalPos}:{}),...options.headers,'x-backoffice-store-id':storeId}});
    if(own!==scope.current)throw Error('Άλλαξε η προβολή. Άνοιξε ξανά τη λειτουργία στο επιλεγμένο κατάστημα.');
    return result;}finally{if(writing){moduleWriting.current=false;setProductBusy(false);}}
  },[api,storeId,terminalPos]);
  useEffect(()=>{let live=true;setTerminals([]);setTerminalPos('');setCloseOpen(false);if(!storeId||!capabilities.some(c=>c==='sales.read'||c==='shifts.close'))return;api(`/api/backoffice-staff/${capabilities.includes('sales.read')?'sales':'shifts'}/stores/${encodeURIComponent(storeId)}/terminals`,{headers:{'x-backoffice-store-id':storeId}}).then(result=>{if(live&&result.storeId===storeId)setTerminals(result.terminals||[])}).catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[api,storeId,identity]);
  // The granted owner tool of this store, or null when the owner has not chosen it.
  const toolApi=key=>storeId&&capabilities.includes(key)?ownerToolApi(scoped,key):null;
  const load=async(pages=[])=>{
    if(!storeId||!view||sending.current)return;selectedStocktakeId.current=null;setInventoryNewOrigin(null);const n=++sequence.current,own=scope.current;setBusy(true);setError('');setData(null);setDetail(null);
    const after=pages.at(-1),query=after?`?after=${encodeURIComponent(after)}`:'';
    try{const result=await scoped(`/api/backoffice-staff/inventory/stores/${encodeURIComponent(storeId)}/stocktakes${query}`);if(n!==sequence.current||own!==scope.current)return;if(result.storeId!==storeId)throw Error('Δεν επιβεβαιώθηκε το κατάστημα.');setInventoryPages(pages);setData(result)}catch(e){if(n===sequence.current&&own===scope.current){setInventoryPages([]);setError(e.message)}}finally{if(n===sequence.current&&own===scope.current)setBusy(false)}
  };
  const open=async (stocktakeId,pages=[])=>{
    selectedStocktakeId.current=stocktakeId;setInventoryNewOrigin(null);const n=++sequence.current,own=scope.current;setBusy(true);setError('');setDetail(null);
    const query=new URLSearchParams({paged:'1'});
    if(pages.length)query.set('after',pages.at(-1));
    try{
      const result=await scoped(`/api/backoffice-staff/inventory/stores/${encodeURIComponent(storeId)}/stocktakes/${encodeURIComponent(stocktakeId)}?${query}`);
      if(n!==sequence.current||own!==scope.current)return;
      if(result.storeId!==storeId||result.id!==stocktakeId||!Array.isArray(result.lines))throw Error('Δεν επιβεβαιώθηκε η απογραφή.');
      setDetailPages(pages);setDetail(result);return result;
    }catch(e){if(n===sequence.current&&own===scope.current)setError(e.message)}
    finally{if(n===sequence.current&&own===scope.current)setBusy(false)}
  };
  const lookupInventoryLine=async (stocktakeId, code)=>{
    const own=scope.current,n=sequence.current;
    const query=new URLSearchParams({paged:'1',code});
    const result=await scoped(`/api/backoffice-staff/inventory/stores/${encodeURIComponent(storeId)}/stocktakes/${encodeURIComponent(stocktakeId)}?${query}`);
    if(own!==scope.current||n!==sequence.current||selectedStocktakeId.current!==stocktakeId)return null;
    if(result.storeId!==storeId||result.id!==stocktakeId||!Array.isArray(result.lines))throw Error('Δεν επιβεβαιώθηκε η αναζήτηση.');
    return result.lines;
  };

  const attachCreatedInventoryProduct=async(result,origin)=>{
    const own=origin?.scope;
    if(own!==scope.current||origin?.storeId!==storeId)return;
    const stocktakeId=targetStocktakeForSavedProduct(origin,{storeId,scope:scope.current,savedStoreId:result?.storeId,selectedStocktakeId:selectedStocktakeId.current});
    if(!result?.id||!stocktakeId||sending.current){
      setStocktakeMessage('Το είδος δημιουργήθηκε, αλλά δεν επιβεβαιώθηκε σύνδεση με την αρχική απογραφή. Έλεγξε τη γραμμή πριν επαναλάβεις.');
      return;
    }
    sending.current=true;setBusy(true);setStocktakeMessage('Το νέο είδος αποθηκεύτηκε. Ελέγχεται η ασφαλής σύνδεση στην αρχική απογραφή…');
    try{
      const attached=await scoped(`/api/inventory-v2/stocktakes/${encodeURIComponent(stocktakeId)}/lines`,{method:'POST',body:JSON.stringify({productId:result.id})});
      if(own!==scope.current)return;
      if(attached?.ok!==true||!attached.lineId)throw Error('Δεν επιβεβαιώθηκε η γραμμή απογραφής.');
      if(shouldRefreshStocktakeAfterAttach(stocktakeId,selectedStocktakeId.current))await open(stocktakeId);
      if(own===scope.current)setStocktakeMessage(attached.existing?'Το είδος υπάρχει ήδη στην αρχική απογραφή· δεν προστέθηκε δεύτερη γραμμή.':'Το νέο είδος συνδέθηκε με την αρχική απογραφή χωρίς καταμετρημένη ποσότητα.');
    }catch(e){
      if(own===scope.current)setStocktakeMessage('Το είδος δημιουργήθηκε, αλλά η σύνδεση με την αρχική απογραφή δεν επιβεβαιώθηκε: '+(e.message||'άγνωστο σφάλμα')+'. Έλεγξε την απογραφή πριν επαναλάβεις.');
    }finally{sending.current=false;if(own===scope.current)setBusy(false)}
  };
  const mutateStocktake=async request=>{
    if(sending.current)return;sending.current=true;setBusy(true);setError('');setStocktakeMessage('');setStocktakeOperation(request);
    const own=scope.current;
    try{
      const extra=['CLEAR','BULK_ZERO','DELETE'].includes(request.kind);
      const base=`/api/inventory-v2/stocktakes/${encodeURIComponent(request.stocktakeId)}`;
      const path=extra?(request.kind==='DELETE'?base:request.kind==='CLEAR'?`${base}/count/${encodeURIComponent(request.lineId)}`:`${base}/count/bulk-zero`):request.kind==='CREATE'?'/api/inventory-v2/stocktakes':`/api/inventory-v2/stocktakes/${encodeURIComponent(request.stocktakeId)}/finalize`;
      const result=await scoped(path,{method:['CLEAR','DELETE'].includes(request.kind)?'DELETE':'POST',body:JSON.stringify(request.body)});
      if(own!==scope.current)return;
      if((request.kind==='CREATE'&&typeof result?.id!=='string')||(request.kind==='FINALIZE'&&result?.ok!==true))throw Error('Δεν επιβεβαιώθηκε η ενέργεια.');
      if(extra&&(result?.ok!==true||result.stocktakeId!==request.stocktakeId||(request.kind==='DELETE'?result.deleted!==true:result.updated!==(request.kind==='CLEAR'?1:request.body.lines.length))))throw Error('Δεν επιβεβαιώθηκε η ενέργεια.');
      setStocktakeOperation(null);sending.current=false;
      if(request.kind==='CREATE'){setStocktakeMessage(result.status==='FINALIZED'?'Η ίδια απογραφή έχει ήδη δημιουργηθεί και οριστικοποιηθεί.':'Η απογραφή δημιουργήθηκε.');await load()}
      else if(extra){setStocktakeMessage('Η ενέργεια επιβεβαιώθηκε.');if(request.kind==='DELETE')await load();else await open(request.stocktakeId)}
      else{setStocktakeMessage('Η απογραφή οριστικοποιήθηκε.');await open(request.stocktakeId)}
      return true;
    }catch(e){if(own===scope.current){
      if(['CLEAR','BULK_ZERO','DELETE'].includes(request.kind)&&[400,403,404,409].includes(e.status)){
        setStocktakeOperation(null);sending.current=false;await load();
        if(own===scope.current)setError(e.message||'Η ενέργεια απορρίφθηκε.');
      }else setError((e.message||'Δεν επιβεβαιώθηκε η ενέργεια.')+' Χρησιμοποίησε την επαλήθευση πριν από νέα ενέργεια.');
    }}finally{sending.current=false;if(own===scope.current)setBusy(false)}
  };
  const verifyFinalization=async()=>{
    if(sending.current||stocktakeOperation?.kind!=='FINALIZE')return;
    sending.current=true;const own=scope.current;
    try{const result=await open(stocktakeOperation.stocktakeId);if(own!==scope.current||!result)return;setStocktakeOperation(null);setStocktakeMessage(result.status==='FINALIZED'?'Η απογραφή εμφανίζεται οριστικοποιημένη.':'Η απογραφή παραμένει ανοιχτή. Έλεγξε τις μετρήσεις πριν την οριστικοποίηση.')}finally{sending.current=false}
  };
  const count=async request=>{
    if(sending.current)return;sending.current=true;setBusy(true);setError('');setPending(request);
    const own=scope.current,n=++sequence.current;
    try{
      const result=await scoped(`/api/inventory-v2/stocktakes/${encodeURIComponent(request.stocktakeId)}/count`,{method:'POST',body:JSON.stringify(request.body)});
      if(n!==sequence.current||own!==scope.current)return;
      if(result.ok!==true&&result.replayed!==true)throw Error('Δεν επιβεβαιώθηκε η καταμέτρηση.');
      setPending(null);sending.current=false;await open(request.stocktakeId);return true;
    }catch(e){if(n===sequence.current&&own===scope.current)setError((e.message||'Δεν επιβεβαιώθηκε η καταμέτρηση.')+' Χρησιμοποίησε «Επαλήθευση ίδιας καταχώρισης» πριν νέα μέτρηση.')}finally{sending.current=false;if(own===scope.current)setBusy(false)}
  };
  const createInventoryForm=capabilities.includes('inventory.create')&&<form className="op-form" onSubmit={e=>{e.preventDefault();const name=String(new FormData(e.currentTarget).get('name')||'').trim();if(!name||name.length>180)return setError('Γράψε όνομα απογραφής έως 180 χαρακτήρες.');mutateStocktake({kind:'CREATE',body:{storeId,name,scopeType:'FULL',clientEventId:crypto.randomUUID()}})}}><label>Όνομα νέας απογραφής<input name="name" required maxLength={180} disabled={busy||Boolean(pending||stocktakeOperation)}/></label><button disabled={busy||Boolean(pending||stocktakeOperation)}>Νέα απογραφή</button></form>;
  const finalizeInventoryForm=<>{detail?.status==='FINALIZED'&&<p role="status">Οριστικοποιημένη απογραφή — οι μετρήσεις δεν αλλάζουν.</p>}{detail?.status==='DRAFT'&&capabilities.includes('inventory.finalize')&&<form className="op-form inv2-finalization" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),reason=String(f.get('reason')||'').trim();if(f.get('confirm')!=='on'||reason.length<3||reason.length>300)return setError('Συμπλήρωσε αιτιολογία και επιβεβαίωσε την ενημέρωση αποθέματος.');mutateStocktake({kind:'FINALIZE',stocktakeId:detail.id,body:{reason}})}}><h3>Οριστικοποίηση απογραφής</h3><p>Η οριστικοποίηση ενημερώνει τα αποθέματα με βάση τις ελεγμένες μετρήσεις.</p><label>Αιτιολογία<input name="reason" required minLength={3} maxLength={300} disabled={busy||Boolean(pending||stocktakeOperation)}/></label><label className="staff-check"><input name="confirm" type="checkbox" required disabled={busy||Boolean(pending||stocktakeOperation)}/>Έλεγξα τις μετρήσεις και επιβεβαιώνω την ενημέρωση αποθέματος.</label><button disabled={busy||Boolean(pending||stocktakeOperation)}>Οριστικοποίηση και ενημέρωση αποθέματος</button></form>}</>;
  const [openStoreGroup,setOpenStoreGroup]=useState(null);
  useEffect(()=>setOpenStoreGroup(null),[storeId,user,api]);
  const storeMenu=staffStoreMenu(capabilities);
  const expandedGroup=openStoreGroup ?? storeMenu.find(group=>group.items.some(item=>item.view===view))?.key;
  const locked=busy||productBusy||commerceLocked||Boolean(pending||stocktakeOperation);
  // The owner's one commerce window: the same three sections, only with what was granted.
  const areaGranted=prefix=>ownerAreaActions.some(({key})=>key.startsWith(prefix)&&capabilities.includes(key));
  const productAreas=areaGranted('owner-area.promotions')||areaGranted('owner-area.product-catalog'),wholesaleAreas=areaGranted('owner-area.wholesale-');
  const commerceItems=storeMenu.flatMap(group=>group.items).filter(item=>!['sales','payments','close','chat'].includes(item.view));
  const commerceTabs=!selected?[]:[
    (productAreas||capabilities.includes('products.read'))&&{key:'products',label:'Προϊόντα, Τιμές, Προσφορές & Απογραφή',view:productAreas?'commerce-products':'products'},
    (wholesaleAreas||capabilities.includes('wholesale.read'))&&{key:'wholesale',label:'Χονδρική B2B',view:wholesaleAreas?'commerce-wholesale':'wholesale'},
    commerceItems.length>0&&{key:'legacy',label:'Λοιπές εμπορικές λειτουργίες',view:''},
  ].filter(Boolean);
  const commerceTab=commerceTabs.find(tab=>tab.view&&tab.view===view)?.key||'legacy';
  const showCommerce=key=>{const tab=commerceTabs.find(row=>row.key===key)||commerceTabs[0];if(!tab)return;sequence.current++;setData(null);setDetail(null);setCommerce({open:true,minimized:false});setView(tab.view)};
  const openCommerce=commerceTabs.length?()=>showCommerce(commerceTabs[0].key):undefined;
  const closeCommerce=()=>{setCommerce({open:false,minimized:false});setView(landing(selected))};
  const verified=identitySource.current?.api===api&&identitySource.current?.user===user;
  const [areaNotice,setAreaNotice]=useState('');
  // The owner lands on shifts, then payments. An operator lands on the first of
  // the two that the owner has granted; otherwise the function list opens.
  const landing=store=>store?.capabilities.includes('sales.read')?'sales':store?.capabilities.includes('payments.read')?'payments':'';
  const showStore=(id,nextView)=>{sequence.current++;setData(null);setDetail(null);setAreaNotice('');setCommerce({open:false,minimized:false});setStoreId(id);setView(nextView??landing(identity?.stores.find(s=>s.id===id)));setPage('stores')};
  const leaveStore=nextPage=>{sequence.current++;setCommerce({open:false,minimized:false});setAreaNotice('');setStoreId('');setView('');setPage(nextPage)};
  const areaView=(store,area)=>staffStoreMenu(store.capabilities).find(group=>group.key===area)?.items[0]?.view;
  const chatView=store=>store.capabilities.includes('chat.read')?'chat':undefined;
  const peopleView=store=>areaView(store,'people');
  const openArea=(find,label)=>{
    const rows=(identity?.stores||[]).filter(find),target=selected&&find(selected)?selected:rows.length===1?rows[0]:null;
    if(target)return showStore(target.id,find(target));
    leaveStore('stores');setAreaNotice(`Επίλεξε κατάστημα για ${label}.`);
  };
  const people=storeMenu.find(group=>group.key==='people')?.items.some(item=>item.view===view);
  const navItem=(active,onClick,Icon,label)=><button type="button" className={active?'active':''} aria-current={active?'page':undefined} disabled={locked} onClick={onClick}><Icon/>{label}</button>;
  const storesActive=page==='stores'&&!people&&view!=='chat';
  const primary=view==='sales'?'shifts':view==='payments'?'payments':'';
  const showTools=!landing(selected)||Boolean(view)&&!primary;
  const openInvoices=()=>{setInvoicePage('archive');setView('invoices')};
  return <BackofficeShell className="staff-backoffice owner-backoffice" companyName={identity?.companyName||user.company?.name||'MyWorkStation'} title={page==='dashboard'?'Αρχική':page==='company'?(companyActions.find(action=>action.key===view)?.label||'Εταιρικές λειτουργίες'):'Καταστήματα'} subtitle={`Καλώς ήρθες, ${identity?.fullName||user.fullName}`} navigation={<nav aria-label="Πλοήγηση προσωπικού BackOffice">
    {navItem(page==='dashboard',()=>leaveStore('dashboard'),LayoutDashboard,'Αρχική')}
    {verified&&identity?.stores.some(peopleView)&&navItem(page==='stores'&&Boolean(people),()=>openArea(peopleView,'το προσωπικό και το πρόγραμμα'),Users,'Προσωπικό & Πρόγραμμα')}
    {navItem(storesActive,()=>leaveStore('stores'),Building2,'Καταστήματα')}
    {verified&&identity?.stores.some(chatView)&&navItem(page==='stores'&&view==='chat',()=>openArea(chatView,'το Chat'),MessageCircle,'Chat')}
    {companyActions.length>0&&<details className="staff-company-nav" open={page==='company'||undefined}><summary>Εταιρικές λειτουργίες</summary>
      <label className="staff-company-nav-search">Αναζήτηση<input type="search" aria-label="Αναζήτηση εταιρικών προβολών" value={companyNavSearch} onChange={e=>setCompanyNavSearch(e.target.value)}/></label>
      {visibleCompanyActions.map(action=><button key={action.key} type="button" className={page==='company'&&view===action.key?'active':''} disabled={locked} onClick={()=>{sequence.current++;setStoreId('');setData(null);setDetail(null);setView(action.key);setPage('company')}}><span className="staff-visually-hidden">Εταιρεία: </span>{action.label}</button>)}
    </details>}
  </nav>} footer={<>{!selected&&<ScreenRecorderWindowLauncher/>}<button className="logout" disabled={locked} onClick={onLogout}><LogOut/>Έξοδος</button></>}>
    {identitySource.current?.api===api&&identitySource.current?.user===user&&identity?.companyAuthority&&<CompanyAuthorityReadiness authority={identity.companyAuthority}/>}
    {page==="dashboard"&&identity?.stores.some(store=>store.capabilities.includes("central-reports.read"))&&
      <React.Suspense fallback={<p role="status">Φόρτωση αναφορών…</p>}><OwnerCentralReports api={api}/></React.Suspense>}
    {page==="dashboard"&&identity?.stores.some(store=>store.capabilities.includes("promotions.publish"))&&<React.Suspense fallback={<p role="status">Φόρτωση προσφορών…</p>}>
      <CentralPromotionsLauncher api={api}/>
    </React.Suspense>}
    {page!=='company'&&!selected&&identity&&<BackofficeStores rows={identity.stores} disabled={busy||productBusy||Boolean(pending||stocktakeOperation)} onOpen={store=>showStore(store.id)}/>}
    {page==='stores'&&!selected&&areaNotice&&<p role="status">{areaNotice}</p>}
    {page==='company'&&companyCapabilities.includes(view)&&<CompanyDirectoryView key={view} api={api} companyId={identity.companyId} stores={identity.stores} onClose={()=>leaveStore('dashboard')} staffActorId={identity.userId||user.id} capability={view} companyCapabilities={companyCapabilities} authorityKey={JSON.stringify([identity.userId||user.id,identity.companyId,identity.revision,companyCapabilities])}/>}
    <section hidden={page!=='stores'} className="cloud-page store-operations-front staff-store-front">
      {selected&&<StoreFrontTitlebar locked={locked} onBack={()=>leaveStore('stores')}>
        {canOpenFinancialReports&&<button type="button" className="cloud-refresh" aria-expanded={view==='financial-reports'} disabled={locked}
          onClick={()=>setView(view==='financial-reports'?'':'financial-reports')}>Οικονομικές αναφορές</button>}
        {commerceItems.length>0&&<button type="button" className="cloud-refresh" aria-expanded={commerce.open&&commerceTab==='legacy'} disabled={locked}
          onClick={()=>showCommerce('legacy')}><BriefcaseBusiness/>Λοιπές εμπορικές λειτουργίες</button>}
        {openCommerce&&<button type="button" className="cloud-refresh" disabled={locked} onClick={openCommerce}><BriefcaseBusiness/>Εμπορική λειτουργία</button>}
        {capabilities.includes('invoices.read')&&<button type="button" className="cloud-refresh" aria-expanded={view==='invoices'} disabled={locked} onClick={openInvoices}>Θυρίδα τιμολογίων καταστήματος</button>}
        {capabilities.includes('store-email.read')&&<StoreEmail key={storeId} api={scoped} storeId={storeId} storeName={selected.name} disabled={locked} canArchive={capabilities.includes('invoices.upload-original')}/>}
        {canOpenSupplierComparison&&<button type="button" className="cloud-refresh" aria-expanded={view==='supplier-comparison'} disabled={locked}
          onClick={()=>setView(view==='supplier-comparison'?'':'supplier-comparison')}>Σύγκριση προμηθευτών</button>}
        {canSeeCashPhotos&&<button type="button" className="cloud-refresh" aria-expanded={view==='cash-photos'}
          onClick={()=>setView(view==='cash-photos'?'':'cash-photos')}>Φωτογραφίες χειρογράφων</button>}
        {capabilities.includes('price-checker.manage')&&<button type="button" className="cloud-refresh" aria-expanded={view==='price-checker'} disabled={locked}
          onClick={()=>setView(view==='price-checker'?'':'price-checker')}>Price Checker</button>}
        {capabilities.includes('barcode-radio.manage')&&<button type="button" className="cloud-refresh" aria-expanded={view==='barcode-radio'} disabled={locked}
          onClick={()=>setView(view==='barcode-radio'?'':'barcode-radio')}>Barcode & Online Ράδιο</button>}
        <ScreenRecorderWindowLauncher/>
      </StoreFrontTitlebar>}
      {selected&&<StoreFrontHero name={selected.name}/>}
      <div className="staff-store-switch" hidden={identity?.stores.length===1}><label>Κατάστημα<select aria-label="Κατάστημα" value={storeId} disabled={locked} onChange={e=>showStore(e.target.value)}><option value="">Επίλεξε κατάστημα</option>{identity?.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div>
      {identity&&!identity.stores.length&&<p>Δεν υπάρχει ενεργή ανάθεση καταστήματος. Επικοινώνησε με τον ιδιοκτήτη.</p>}
      {selected&&verified&&<StoreFrontPrimaryNav current={primary} locked={locked} onChoose={key=>setView(key==='payments'?'payments':'sales')} items={[
        capabilities.includes('sales.read')&&{key:'shifts',label:'Βάρδιες & ταμεία',Icon:WalletCards},
        capabilities.includes('payments.read')&&{key:'payments',label:'Πληρωμές Ιδιοκτήτη / Διαχειριστή',Icon:BriefcaseBusiness},
      ].filter(Boolean)}/>}
      {selected&&verified&&storeMenu.length>0&&<section className="owner-store-tools" hidden={!showTools} aria-label="Λοιπές λειτουργίες">
        <nav className="staff-store-menu" aria-label="Λειτουργίες BackOffice">
          <div className="staff-menu-groups">
            {storeMenu.map(group=>{const Icon=storeMenuIcons[group.key];return <button key={group.key} type="button"
              aria-expanded={expandedGroup===group.key} aria-controls="staff-store-menu-options"
              onClick={()=>setOpenStoreGroup(expandedGroup===group.key?"":group.key)}>
              <Icon size={18} aria-hidden="true"/>
              <span>{group.label}</span>
              <ChevronDown size={15} aria-hidden="true" className="staff-menu-chevron"/>
            </button>})}
          </div>
          <div id="staff-store-menu-options">
            {storeMenu.map(group=><div key={group.key} className="staff-store-nav"
              aria-label={group.label} hidden={expandedGroup!==group.key}>
              {group.items.map(item=><button type="button" key={item.key}
                disabled={productBusy||Boolean(pending||stocktakeOperation)}
                aria-current={view===item.view?"page":undefined}
                className={view===item.view?"active":""} onClick={()=>setView(item.view)}>
                {item.label}
              </button>)}
            </div>)}
          </div>
        </nav>
      </section>}
    </section>
    <section className={`backoffice-module-workspace staff-module-presentation${commerce.open&&selected?` commerce-overlay${commerce.minimized?' window-minimized':''}`:''}`}>
      <div className={`staff-commerce-frame${commerce.open&&selected?` commerce-shell ${commerce.minimized?'window-minimized':'window-maximized'}`:''}`}>
      {commerce.open&&selected&&<StaffCommerceWindow tabs={commerceTabs} active={commerceTab} onTab={showCommerce}
        locked={locked} minimized={commerce.minimized} onMinimize={()=>setCommerce({open:true,minimized:true})} onRestore={()=>setCommerce({open:true,minimized:false})} onClose={closeCommerce}/>}
      <div className="staff-commerce-content">
      {commerce.open&&selected&&commerceTab==='legacy'&&<StaffCommerceHome storeName={selected.name} items={commerceItems} view={view} onView={setView} onBack={()=>showCommerce('legacy')} locked={locked}/>}
      {view==='connector'&&selected&&toolApi('connector.manage')&&<React.Suspense fallback={<p role="status">Φόρτωση…</p>}><ConnectorObserverPanel key={storeId} api={toolApi('connector.manage')} storeId={storeId}/></React.Suspense>}
      {view==='eas'&&selected&&toolApi('eas.manage')&&<React.Suspense fallback={<p role="status">Φόρτωση…</p>}><EasExitAlerts key={'alerts:'+storeId} api={toolApi('eas.manage')} storeId={storeId}/><EasExitHistory key={storeId} api={toolApi('eas.manage')} storeId={storeId}/></React.Suspense>}
      {isOwnerArea(view)&&selected&&verified&&capabilities.includes(view)&&<React.Suspense fallback={<p role="status">Φόρτωση…</p>}>
        <p className="staff-company-note">Οι αλλαγές εδώ ισχύουν σε όλα τα καταστήματα της εταιρείας.</p>
        <CompanyOwnerArea key={`${view}:${storeId}`} api={api} storeId={storeId} companyId={identity.companyId} capability={view} stores={[selected]} onClose={()=>setView('')}/></React.Suspense>}
      {['products','wholesale'].map(mode=>view===`commerce-${mode}`&&selected&&verified&&<React.Suspense key={mode} fallback={<p role="status">Φόρτωση…</p>}>
        <CommerceOwnerAreas key={`${mode}:${storeId}`} api={api} mode={mode} granted={capabilities} store={selected} onLock={setCommerceLocked}/></React.Suspense>)}
      {page==='stores'&&view==='supplier-create'&&selected&&identitySource.current?.api===api&&identitySource.current?.user===user&&
        <StoreSupplierCreatePanel api={scoped} companyId={identity.companyId} store={selected} authorityKey={identity.revision}/>}
      {selected&&identitySource.current?.api===api&&identitySource.current?.user===user&&finalPassiveStoreActions.some(action=>action.key===view)&&capabilities.includes(view)&&<StoreFinalPassiveReadView key={JSON.stringify([identity.userId||user.id,identity.companyId,identity.revision,storeId,view,capabilities])} api={scoped} companyId={identity.companyId} storeId={storeId} storeName={selected.name} capability={view} capabilities={capabilities} authorityKey={JSON.stringify([identity.userId||user.id,identity.companyId,identity.revision,storeId,capabilities])} onOpenSource={source=>{const target={INVOICE:['invoices.read','invoices'],PAYMENT:['approvals.read','approvals'],STOCK:['products.read','products']}[source];if(target&&capabilities.includes(target[0]))setView(target[1])}}/>}

      {selected&&identitySource.current?.api===api&&identitySource.current?.user===user&&storeReportKinds.some(kind=>view==='store-reports-'+kind+'.read')&&capabilities.includes(view)&&<StoreReportsReadView key={JSON.stringify([identity.userId||user.id,identity.companyId,identity.revision,storeId,view,capabilities])} api={scoped} companyId={identity.companyId} store={selected} capability={view} authorityKey={JSON.stringify([identity.userId||user.id,identity.companyId,identity.revision,storeId,capabilities])}/>}

      {view==='monthly-inventory'&&selected&&capabilities.includes('monthly-inventory.read')&&<React.Suspense fallback={<p role="status">Φόρτωση κατάστασης μηνιαίας παρατήρησης…</p>}><MonthlyInventoryCapturePanel key={storeId} api={scoped} companyId={identity.companyId} storeId={storeId} storeName={selected.name} readOnly/></React.Suspense>}
      {view==='chat'&&selected&&capabilities.includes('chat.read')&&<React.Suspense fallback={<p role="status">Φόρτωση Chat…</p>}><StoreChatPanel key={storeId} api={toolApi('chat.participate')||scoped} companyId={identity.companyId} store={{...selected,companyId:identity.companyId}} staff requestHeaders={{'x-backoffice-store-id':storeId,[ownerToolHeader]:'chat.participate'}} readOnly={!toolApi('chat.participate')} onClose={()=>setView('')}/></React.Suspense>}
      {view==='radio'&&selected&&capabilities.includes('radio.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ραδιοφώνου…</p>}><PosOnlineRadioPlayer key={storeId} api={scoped} companyId={identity.companyId} store={selected} readOnly={!capabilities.includes("radio.control")} delegatedControl={capabilities.includes("radio.control")} onClose={()=>setView('')}/></React.Suspense>}
      {view==='approvals'&&selected&&capabilities.includes('approvals.supplier-recovery')&&<React.Suspense fallback={<p role="status">Φόρτωση…</p>}>
        <button type="button" onClick={()=>{setRecoveryNotice('');setRecoveryStoreId(storeId)}}>Σύνδεση εξόδου ως έναντι προμηθευτή</button>
        {recoveryNotice&&<p role="status">{recoveryNotice}</p>}
        {recoveryStoreId===storeId&&<OwnerExpenseRecoveryPanel key={storeId} api={scoped} store={selected} onClose={()=>setRecoveryStoreId('')} setMessage={setRecoveryNotice}/>}
      </React.Suspense>}
      {view==='approvals'&&selected&&capabilities.includes('approvals.read')&&<React.Suspense fallback={<p role="status">Φόρτωση επιβεβαιώσεων…</p>}><OwnerPendingApprovals key={storeId} api={scoped} companyId={identity.companyId} store={selected} readOnly decideApi={toolApi("approvals.decide")} canConfirmExpense={capabilities.includes("approvals.expense-confirm")}/></React.Suspense>}
      {view==='wholesale'&&selected&&capabilities.includes('wholesale.read')&&<React.Suspense fallback={<p role="status">Φόρτωση χονδρικής…</p>}><WholesaleB2BPanel key={storeId} api={scoped} companyId={identity.companyId} stores={[selected]} activeStoreId={storeId} readOnly/></React.Suspense>}
      {view==='video'&&selected&&capabilities.includes('video.read')&&<React.Suspense fallback={<p role="status">Φόρτωση καμερών…</p>}><BackofficeVideoAuditPanel key={storeId} api={toolApi('video.manage')||scoped} companyId={identity.companyId} storeId={storeId} readOnly={!toolApi('video.manage')} packages={false}/></React.Suspense>}
      {view==='printers'&&selected&&capabilities.includes('printers.read')&&<React.Suspense fallback={<p role="status">Φόρτωση εκτυπώσεων…</p>}><ProductionPrinterStatusPanel key={storeId} api={scoped} companyId={identity.companyId} store={selected} onClose={()=>setView('')}/></React.Suspense>}
      {view==='stock-transfers'&&selected&&capabilities.includes('stock-transfers.read')&&<React.Suspense fallback={<p role="status">Φόρτωση διακινήσεων…</p>}><PosInternalTransfer key={storeId} api={scoped} companyId={identity.companyId} storeId={storeId} readOnly onClose={()=>setView('')}/></React.Suspense>}
      {view==='invoice-ai'&&selected&&capabilities.includes('invoice-ai.read')&&<React.Suspense fallback={<p role="status">Φόρτωση αναγνώσεων…</p>}><AiReaderPanel key={storeId} api={scoped} companyId={identity.companyId} storeId={storeId} readOnly/></React.Suspense>}
      {view==='online-orders'&&selected&&capabilities.includes('online-orders.read')&&<React.Suspense fallback={<p role="status">Φόρτωση Online Παραγγελιών…</p>}><OnlineOrdersBackofficePanel key={storeId} api={scoped} companyId={identity.companyId} stores={[selected]} activeStoreId={storeId} readOnly/></React.Suspense>}
      {view==='table-service'&&selected&&capabilities.includes('table-service.read')&&<React.Suspense fallback={<p role="status">Φόρτωση τραπεζιών…</p>}><TableServiceBackofficePanel key={storeId} api={toolApi('table-service.manage')||scoped} companyId={identity.companyId} stores={[selected]} activeStoreId={storeId} readOnly={!toolApi('table-service.manage')}/></React.Suspense>}
      {view==='baking'&&selected&&capabilities.includes('baking.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ψησιμάτων…</p>}><StoreBakingModal key={storeId} api={scoped} companyId={identity.companyId} store={selected} readOnly canCreate={capabilities.includes("baking.create")} onClose={()=>setView('')}/></React.Suspense>}
      {view==='monthly-invoice-audit'&&selected&&capabilities.includes('monthly-invoice-audit.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ελέγχου τιμολογίων…</p>}><MonthlyInvoiceAuditPanel key={storeId} api={scoped} companyId={identity.companyId} storeId={storeId} storeName={selected.name} delegated/></React.Suspense>}
      {view==='pending'&&selected&&capabilities.includes('pending.read')&&<React.Suspense fallback={<p role="status">Φόρτωση εκκρεμοτήτων…</p>}><PendingCenterPanel key={storeId} api={scoped} stores={[selected]} scopeStoreId={storeId} companyId={identity.companyId} readOnly/></React.Suspense>}
      {view==='promotion-analytics'&&selected&&capabilities.includes('promotions.advanced.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ανάλυσης…</p>}><AdvancedPromotionAnalytics key={storeId} api={scoped} storeId={storeId} storeName={selected.name}/></React.Suspense>}
      {view==='promotions'&&selected&&capabilities.includes('promotions.read')&&<React.Suspense fallback={<p role="status">Φόρτωση προσφορών…</p>}><StaffPromotionsPanel key={storeId} api={scoped} companyId={identity.companyId} store={selected}/></React.Suspense>}
      {['workforce-roles.read','workforce-rules.read','shift-templates.read','workforce-audit.read'].includes(view)&&selected&&identity?.companyId&&capabilities.includes(view)&&<StoreWorkforceReadView key={`${identity.companyId}:${storeId}:${view}`} api={scoped} companyId={identity.companyId} storeId={storeId} storeName={selected.name} capability={view} canManage={['workforce-rules.read','shift-templates.read'].includes(view)&&capabilities.includes(view.replace('.read','.manage'))} mutationBusy={productBusy} canReadEmployees={capabilities.includes('employees.read')} canReadRoles={capabilities.includes('workforce-roles.read')}/>}
      {['unsold-products.read','sales-journal.read'].includes(view)&&selected&&identity?.companyId&&capabilities.includes(view)&&<StoreSalesExtraReadView key={`${identity.companyId}:${storeId}:${view}`} api={scoped} companyId={identity.companyId} storeId={storeId} storeName={selected.name} capability={view}/>}
      {view==='payroll'&&selected&&identity?.companyId&&capabilities.includes('payroll.read')&&<React.Suspense fallback={<p role="status">Φόρτωση μισθοδοσίας…</p>}><WorkforceV2PayrollTab key={`${identity.companyId}:${storeId}`} company={{id:identity.companyId}} store={selected} request={scoped} readOnly canManage={capabilities.includes("payroll.manage")} canSetRates={capabilities.includes("payroll.rates")} canPay={capabilities.includes("payroll.pay")} canPayCash={capabilities.includes("payments.cash")} canClose={capabilities.includes("payroll.close")}/></React.Suspense>}
      {view==='inventory-duplicates'&&selected&&capabilities.includes('inventory.duplicates.read')&&<StaffInventoryDuplicates key={storeId} api={scoped} storeId={storeId} storeName={selected.name}/>}
      {view==='stock'&&selected&&identity?.companyId&&capabilities.includes('stock.read')&&capabilities.includes('products.read')&&<React.Suspense fallback={<p role="status">Φόρτωση κινήσεων αποθήκης…</p>}><InventoryArchivePanel key={storeId} api={scoped} companyId={identity.companyId} storeId={storeId} stores={[selected]} readOnly staffPriceEdit={capabilities.includes("products.price-edit")} staffPrint={capabilities.includes("products.print")} stockMovementRead onClose={()=>setView('')}/></React.Suspense>}
      {view==='schedule'&&selected&&identity?.companyId&&capabilities.includes('schedule.read')&&<React.Suspense fallback={<p role="status">Φόρτωση προγράμματος…</p>}><WorkforceV2ScheduleTab key={`${identity.companyId}:${storeId}:schedule`} company={{id:identity.companyId}} store={selected} request={scoped} readOnly canCreateSchedule={capabilities.includes("schedule.create")} canExportSchedule={capabilities.includes("schedule.export")} canPrintSchedule={capabilities.includes("schedule.print")} canEditSchedule={capabilities.includes("schedule.edit")} canPreviewSchedule={capabilities.includes("schedule.preview")} canApproveSchedule={capabilities.includes("schedule.approve")} canPublishSchedule={capabilities.includes("schedule.publish")} canApproveScheduleException={capabilities.includes("schedule.approve-exception")}/></React.Suspense>}
      {view==='leaves'&&selected&&identity?.companyId&&capabilities.includes('leaves.read')&&<React.Suspense fallback={<p role="status">Φόρτωση αδειών και ρεπό…</p>}><WorkforceV2ScheduleTab key={`${identity.companyId}:${storeId}:leaves`} company={{id:identity.companyId}} store={selected} request={scoped} readOnly readOnlySection="LEAVE" canCreateLeave={capabilities.includes("leaves.create")} canApproveLeave={capabilities.includes("leaves.approve")} canRejectLeave={capabilities.includes("leaves.reject")} canCancelLeave={capabilities.includes("leaves.cancel")}/></React.Suspense>}
      {view==='attendance'&&selected&&identity?.companyId&&capabilities.includes('attendance.read')&&<React.Suspense fallback={<p role="status">Φόρτωση παρουσιών…</p>}><WorkforceV2AttendanceTab key={`${identity.companyId}:${storeId}`} company={{id:identity.companyId}} store={selected} request={scoped} readOnly canExport={capabilities.includes("attendance.export")} canPrint={capabilities.includes("attendance.print")} canClock={capabilities.includes("attendance.clock")} canCorrect={capabilities.includes("attendance.correct")} canApproveReview={capabilities.includes("attendance.approve-review")} canApproveOvertime={capabilities.includes("attendance.approve-overtime")}/></React.Suspense>}
      {view==='employees'&&selected&&identity?.companyId&&capabilities.includes('employees.read')&&<React.Suspense fallback={<p role="status">Φόρτωση προσωπικού…</p>}><WorkforceV2EmployeesPanel key={`${identity.companyId}:${storeId}`} company={{id:identity.companyId}} store={selected} request={scoped} readOnly canCreate={capabilities.includes('employees.create')} canPrint={capabilities.includes('employees.cards.print')} canEditDetails={capabilities.includes("employees.edit")}/></React.Suspense>}
      {view==='supplier-returns'&&selected&&capabilities.includes('supplier-returns.manage')&&<React.Suspense fallback={<p role="status">Φόρτωση επιστροφών προμηθευτή…</p>}><StoreSupplierReturnModal key={JSON.stringify([identity.companyId,identity.userId,storeId])} api={scoped} store={selected} actorId={identity.userId||user?.id} allowed={capabilities.includes('supplier-returns.manage')} staffMode items={[]} onClose={()=>setView('')}/></React.Suspense>}
      {view==='handover'&&selected&&capabilities.includes('handover.read')&&<React.Suspense fallback={<p role="status">Φόρτωση παραδόσεων βάρδιας…</p>}><StoreHandoverPanel key={storeId} api={scoped} store={selected} readOnly canCreate={capabilities.includes("handover.create")} canAcknowledge={capabilities.includes("handover.acknowledge")}/></React.Suspense>}
      {page!=='company'&&view==='financial-reports'&&canOpenFinancialReports&&
        <React.Suspense fallback={<p role="status">Φόρτωση αναφορών…</p>}>
          <StoreFinancialReports key={storeId} api={scoped} store={selected} allowedModes={financialModes}/>
        </React.Suspense>}
      {view==='analytics'&&selected&&capabilities.includes('analytics.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ανάλυσης πωλήσεων…</p>}><AdvancedSalesAnalytics key={storeId} api={scoped} stores={[selected]} initialStoreId={storeId}/></React.Suspense>}
      {view==='order-suggestions'&&selected&&capabilities.includes('order-suggestions.read')&&<React.Suspense fallback={<p role="status">Φόρτωση προτάσεων παραγγελίας…</p>}><OrderSuggestionsPanel key={storeId} api={scoped} storeId={storeId}/></React.Suspense>}
      {view==='low-value-products'&&selected&&capabilities.includes('low-value-products.read')&&<React.Suspense fallback={<p role="status">Φόρτωση προϊόντων χαμηλής απόδοσης…</p>}><LowValueProductsPanel key={storeId} api={scoped} storeId={storeId}/></React.Suspense>}
      {view==='supplier-comparison'&&canOpenSupplierComparison&&<React.Suspense fallback={<p role="status">Φόρτωση σύγκρισης προμηθευτών…</p>}><SupplierPriceComparisonPanel key={storeId} api={scoped} storeId={storeId}/></React.Suspense>}
      {view==='price-checker'&&selected&&capabilities.includes('price-checker.manage')&&<React.Suspense fallback={<p role="status">Φόρτωση Price Checker…</p>}><PriceCheckerDevices key={storeId} api={ownerToolApi(scoped,'price-checker.manage')} store={selected} onClose={()=>setView('')}/></React.Suspense>}
      {view==='barcode-radio'&&selected&&capabilities.includes('barcode-radio.manage')&&<React.Suspense fallback={<p role="status">Φόρτωση…</p>}><BarcodeRadioManagement key={storeId} api={ownerToolApi(scoped,'barcode-radio.manage')} store={selected}/></React.Suspense>}
      {view==='invoices'&&selected&&capabilities.includes('invoices.read')&&<React.Suspense fallback={<p role="status">Φόρτωση τιμολογίων…</p>}><div className="staff-actions"><button type="button" disabled={productBusy} onClick={()=>setInvoicePage('archive')}>Θυρίδα και πρωτότυπα</button><button type="button" disabled={productBusy} onClick={()=>setInvoicePage('purchases')}>Αγορές και πρόχειρα τιμολογίων</button></div>{invoicePage==='archive'?<InvoiceInboxPanel key={storeId} api={scoped} stores={[selected]} readOnly canUploadOriginal={capabilities.includes('invoices.upload-original')} canFetchOriginal={capabilities.includes('invoices.fetch-original')} canSyncMyData={capabilities.includes('invoices.sync-mydata')} canDeletePhoto={capabilities.includes('invoices.delete-draft')}/>:<StaffInvoicePurchases key={storeId} api={scoped} store={selected} capabilities={capabilities} companyCapabilities={companyCapabilities}/>}</React.Suspense>}
      {view==='delegated-reads'&&selected&&capabilities.includes('staff-grants.manage-reads')&&
        <React.Suspense fallback={<p role="status">Φόρτωση παραχωρήσεων…</p>}>
          <StaffReadDelegation key={JSON.stringify([identity.companyId,identity.userId,storeId])} api={scoped} storeId={storeId} userId={identity.userId}/>
        </React.Suspense>}
      {view==='operator-permissions'&&selected&&capabilities.includes('operator-profiles.manage-permissions')&&<React.Suspense fallback={<p role="status">Φόρτωση δικαιωμάτων χειριστών…</p>}><StaffOperatorPermissions key={JSON.stringify([identity.companyId,identity.userId,storeId])} api={scoped} companyId={identity.companyId} storeId={storeId} canManagePosAccess={capabilities.includes('operator-profiles.manage-pos-access')} canProvision={capabilities.includes('operator-profiles.create-employee')} canResetPin={capabilities.includes('operator-profiles.reset-pin')} canCopyPermissions={capabilities.includes('operator-profiles.copy-permissions')}/></React.Suspense>}
      {view==='shift-report'&&selected&&capabilities.includes('shifts.read')&&<React.Suspense fallback={<p role="status">Φόρτωση αναφοράς βαρδιών…</p>}><StaffShiftReport key={storeId} api={scoped} storeId={storeId} canExport={capabilities.includes("shifts.export")} canPrint={capabilities.includes("shifts.print")} canForceClose={capabilities.includes("shifts.force-close")} canEnterClosingCount={capabilities.includes("shifts.closing-count")}/></React.Suspense>}
      {view==='close'&&selected&&terminalPos&&capabilities.includes('shifts.close')&&<React.Suspense fallback={<p>Φόρτωση…</p>}><StoreShiftClosePanel key={`close-only:${storeId}:${terminalPos}`} api={scoped} store={selected} backoffice closeOnly/></React.Suspense>}
      {['sales','payments','close'].includes(view)&&selected&&(capabilities.includes('sales.read')||view==='close'&&capabilities.includes('shifts.close'))&&<label className="staff-till">Ταμείο<select aria-label="Ταμείο" value={terminalPos} disabled={productBusy} onChange={e=>{setCloseOpen(false);setTerminalPos(e.target.value)}}><option value="">{view==='sales'?'Όλα τα ταμεία':'Επίλεξε ταμείο'}</option>{terminals.map(terminal=><option key={terminal} value={terminal}>{terminal}</option>)}</select></label>}
      {view==='sales'&&selected&&capabilities.includes('sales.read')&&<React.Suspense fallback={<p role="status">Φόρτωση πωλήσεων…</p>}><StoreCloudPage embedded key={`${storeId}:${terminalPos}`} api={scoped} store={selected} capabilities={capabilities} primaryView="shifts" onPrimaryChange={value=>setView(value==='payments'?'payments':'sales')} navigationLocked={busy||productBusy||Boolean(pending||stocktakeOperation)} onBack={()=>{setStoreId('');setView('')}} onOpenCommerce={openCommerce}/>{terminalPos&&capabilities.includes('sales.cancel')&&<PosSaleActionsPanel key={`cancel:${storeId}:${terminalPos}`} api={scoped} storeId={storeId} delegatedCapabilities={capabilities}/>}{terminalPos&&capabilities.includes('shifts.close')&&<><button type="button" disabled={productBusy} onClick={()=>setCloseOpen(value=>!value)}>{closeOpen?'Κλείσιμο φόρμας':'Κλείσιμο βάρδιας με καταμέτρηση'}</button>{closeOpen&&<StoreShiftClosePanel key={`close:${storeId}:${terminalPos}`} api={scoped} store={selected} backoffice/>}</>}</React.Suspense>}
      {view==='kiosk-import'&&selected&&capabilities.includes('payments.import-kiosk')&&<React.Suspense fallback={<p role="status">Φόρτωση εισαγωγής πληρωμών…</p>}><StaffKioskPaymentsImport key={storeId} api={scoped} storeId={storeId}/></React.Suspense>}
      {view==='payments'&&selected&&capabilities.includes('payments.read')&&<React.Suspense fallback={<p role="status">Φόρτωση πληρωμών…</p>}><TicketLedgerPanel key={`tickets:${storeId}`} api={scoped} storeId={storeId} storeName={selected.name}/><StoreCloudPage embedded key={`payments:${storeId}:${terminalPos}`} api={scoped} store={selected} capabilities={terminalPos?capabilities:capabilities.filter(capability=>capability!=='payments.cash')} primaryView="payments" onOpenCommerce={openCommerce} onPrimaryChange={value=>setView(value==='payments'?'payments':'sales')} navigationLocked={busy||productBusy||Boolean(pending||stocktakeOperation)} onBack={()=>{setStoreId('');setView('')}}/></React.Suspense>}
      {view==='products'&&selected&&capabilities.includes('products.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ειδών…</p>}>{capabilities.includes('products.create')&&<button className="staff-module-primary" type="button" disabled={productBusy} onClick={()=>setNewProduct(true)}>Νέο είδος · Πλήρης καρτέλα</button>}<InventoryArchivePanel key={`${storeId}:${catalogVersion}`} api={scoped} storeId={storeId} stores={[selected]} readOnly staffPrint={capabilities.includes("products.print")} stockMovementRead={capabilities.includes("stock.read")} companyId={identity.companyId} staffCardEdit={capabilities.includes("products.edit")} staffRights={capabilities} staffTransferStores={identity.stores.filter(row=>row.capabilities.includes("products.stock-transfer"))} onClose={()=>setView('')}/>{newProduct&&<InventoryNewProductCard key={storeId} api={scoped} storeId={storeId} localBarcodeLookup barcodePath={`/api/owner-products/new-card/stores/${encodeURIComponent(storeId)}/barcode/`} allowOpeningStock={capabilities.includes('products.opening-stock')} onBusyChange={setProductBusy} onClose={()=>setNewProduct(false)} onSaved={()=>{setNewProduct(false);setCatalogVersion(v=>v+1)}}/>}</React.Suspense>}
      {view==='inventory'&&selected&&capabilities.includes('inventory.read')&&<React.Suspense fallback={<p role="status">Φόρτωση απογραφής…</p>}><InventoryV2Center key={storeId} api={scoped} stores={[selected]} delegated={{storeId,storeName:selected.name,stocktakes:data?.stocktakes||[],listLoaded:data!==null,pagination:data?{page:inventoryPages.length+1,hasPrevious:inventoryPages.length>0,hasNext:Boolean(data.nextCursor),onPrevious:()=>load(inventoryPages.slice(0,-1)),onNext:()=>data.nextCursor&&load([...inventoryPages,data.nextCursor])}:null,current:detail,detailPagination:detail?{
        page:detailPages.length+1,
        hasPrevious:detailPages.length>0,
        hasNext:Boolean(detail.nextCursor),
        onPrevious:()=>open(detail.id,detailPages.slice(0,-1)),
        onNext:()=>detail.nextCursor&&open(detail.id,[...detailPages,detail.nextCursor])
      }:null,onLookup:lookupInventoryLine,toolApi:{import:toolApi('inventory.import'),free:toolApi('inventory.free')},canCreate:capabilities.includes('inventory.create'),canCount:capabilities.includes('inventory.count'),canCreateProduct:capabilities.includes('products.create')&&capabilities.includes('inventory.count'),onCreateProduct:barcode=>{const trimmed=String(barcode||'').trim();if(trimmed&&detail?.id&&detail.status==='DRAFT'&&selectedStocktakeId.current===detail.id&&!busy&&!productBusy&&!moduleWriting.current&&!sending.current&&!pending&&!stocktakeOperation&&inventoryNewOrigin===null&&capabilities.includes('products.create')&&capabilities.includes('inventory.count')){setInventoryNewOrigin(Object.freeze({barcode:trimmed,stocktakeId:detail.id,storeId,scope:scope.current}))}},canFinalize:capabilities.includes('inventory.finalize'),canSeeExpected:capabilities.includes('inventory.expected.read'),canExport:capabilities.includes('inventory.export'),canValuation:capabilities.includes('inventory.valuation'),canClear:capabilities.includes('inventory.clear'),canBulkZero:capabilities.includes('inventory.bulk-zero'),canDelete:capabilities.includes('inventory.delete'),onClear:request=>mutateStocktake({...request,kind:'CLEAR'}),onBulkZero:request=>mutateStocktake({...request,kind:'BULK_ZERO'}),onDelete:stocktakeId=>mutateStocktake({kind:'DELETE',stocktakeId,body:{clientEventId:crypto.randomUUID(),confirmed:true}}),locked:busy||productBusy||inventoryNewOrigin!==null||Boolean(pending||stocktakeOperation),onLoad:load,onOpen:open,onNew:()=>{selectedStocktakeId.current=null;setInventoryNewOrigin(null);setDetail(null);setError('')},onCount:count,setError,createForm:createInventoryForm,finalizationForm:finalizeInventoryForm}}/></React.Suspense>}
      {view==='inventory'&&selected&&inventoryNewOrigin&&detail?.status==='DRAFT'&&detail.id===inventoryNewOrigin.stocktakeId&&inventoryNewOrigin.storeId===storeId&&inventoryNewOrigin.scope===scope.current&&capabilities.includes('products.create')&&capabilities.includes('inventory.count')&&<React.Suspense fallback={<p role="status">Φόρτωση καρτέλας νέου είδους…</p>}><InventoryNewProductCard key={storeId+':'+inventoryNewOrigin.stocktakeId+':'+inventoryNewOrigin.barcode} api={scoped} storeId={storeId} initialBarcode={inventoryNewOrigin.barcode} localBarcodeLookup barcodePath={`/api/owner-products/new-card/stores/${encodeURIComponent(storeId)}/barcode/`} allowOpeningStock={false} onBusyChange={setProductBusy} onClose={()=>setInventoryNewOrigin(null)} onSaved={result=>{const origin=inventoryNewOrigin;setInventoryNewOrigin(null);setCatalogVersion(v=>v+1);void attachCreatedInventoryProduct(result,origin)}}/></React.Suspense>}
      {view==='cash-photos'&&canSeeCashPhotos&&
        <React.Suspense fallback={<p role="status">Φόρτωση φωτογραφιών…</p>}>
          <CashPosPaperReport key={storeId} api={scoped} storeId={storeId} staff standalone/>
        </React.Suspense>}
      {view==='cash'&&selected&&capabilities.includes('cash.read')&&<React.Suspense fallback={<p role="status">Φόρτωση ελέγχου ταμείων…</p>}><CashControlPanel key={storeId} api={scoped} store={selected} readOnly canReview={capabilities.includes('cash.review')} from={from} to={to} onFrom={setFrom} onTo={setTo}/></React.Suspense>}{busy&&<p role="status">Φόρτωση…</p>}{error&&<p role="alert">{error}</p>}{stocktakeMessage&&<p role="status">{stocktakeMessage}</p>}
      {['CLEAR','BULK_ZERO','DELETE'].includes(stocktakeOperation?.kind)&&<button type="button" disabled={busy} onClick={()=>mutateStocktake(stocktakeOperation)}>Επαλήθευση ίδιας ενέργειας</button>}
      {stocktakeOperation?.kind==='CREATE'&&<button type="button" disabled={busy} onClick={()=>mutateStocktake(stocktakeOperation)}>Επαλήθευση ίδιας δημιουργίας</button>}
      {stocktakeOperation?.kind==='FINALIZE'&&<button type="button" disabled={busy} onClick={verifyFinalization}>Έλεγχος αποτελέσματος οριστικοποίησης</button>}
      {pending&&<button type="button" disabled={busy} onClick={()=>count(pending)}>Επαλήθευση ίδιας καταχώρισης</button>}
    </div></div></section></BackofficeShell>;
}
