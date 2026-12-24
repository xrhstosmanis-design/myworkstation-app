import PosShelfLabelBatch from "../store/PosShelfLabelBatch.jsx";
import StockPackageEditor from './StockPackageEditor.jsx';
import ProductPreparationEditor from './ProductPreparationEditor.jsx';
import {ownerToolApi} from '../backoffice/owner-tool-api.js';
import {inventoryCsv,printInventoryRows,printInventoryArchivePage,inventoryHistoryColumns} from "./inventory-export.js";
import {greeceDateInput} from "../../../../shared/greece-time.mjs";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {ArrowRightLeft,Barcode,ChevronLeft,ChevronRight,ClipboardList,Edit3,FileSpreadsheet,PackagePlus,Printer,RefreshCw,Search,Truck,X} from "lucide-react";
import InventoryDuplicateGroup from './InventoryDuplicateGroup.jsx';
import InventoryBarcodeLookup from "./InventoryBarcodeLookup.jsx";
import InventoryNewProductCard from './InventoryNewProductCard.jsx';
import InventorySetProductPicker from "./InventorySetProductPicker.jsx";
import ProductDeliveryFields,{deliveryDefaults} from "./ProductDeliveryFields.jsx";
import {loadInventoryTransferDestinations} from "./inventory-transfer-destinations.js";
import "./inventory-archive.css";
import {registerInventoryMenuRow} from "./inventoryProductActionsV2.js";

const money=value=>value===null||value===undefined?"—":`${Number(value).toFixed(2)} €`;
const qty=value=>value===null||value===undefined?"—":Number(value).toLocaleString("el-GR",{maximumFractionDigits:3});
const pct=value=>value===null||value===undefined?"—":`${Number(value).toFixed(2)}%`;
const when=value=>value?new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false}):"—";
const mergeBlockerActions={
 PURCHASE_DRAFT:"Έλεγξε το πρόχειρο στις Αγορές και ολοκλήρωσε ή διόρθωσε την εκκρεμή καταχώριση.",
 PURCHASE_ORDER:"Έλεγξε την ανοικτή παραγγελία στις Αγορές πριν συνεχίσεις.",
 SUPPLIER_CODE:"Έλεγξε την αντιστοίχιση του προμηθευτή στις καρτέλες των ειδών."
};

function InventoryMergeBlockers({preview}){
 const skuById=new Map(preview.rows.map(row=>[row.id,row.sku]));
 const detailsByMessage=new Map((preview.blockerDetails||[]).map(detail=>[detail.message,detail]));
 return <div role="alert">
  <strong>Η συγχώνευση είναι σε αναμονή</strong>
  {preview.blockers.map(message=>{
   const detail=detailsByMessage.get(message);
   return <div key={message}>
    <p>{message}</p>
    {detail&&<>
     <ul>{detail.entries.map(entry=><li key={JSON.stringify([entry.id,entry.productId])}>
      {detail.kind==="SUPPLIER_CODE"?`${entry.supplier} · Κωδικός προμηθευτή ${entry.code}`:entry.number||`Αναφορά ${entry.id}`}
      {skuById.get(entry.productId)&&` · SKU ${skuById.get(entry.productId)}`}
     </li>)}</ul>
     {detail.hasMore&&<p>Υπάρχουν και άλλες σχετικές καταχωρίσεις.</p>}
     <p>{mergeBlockerActions[detail.kind]}</p>
    </>}
   </div>;
  })}
  <p>Μετά τον έλεγχο, άνοιξε ξανά την προεπισκόπηση.</p>
 </div>;
}

const vatFactor=vatRate=>1+Number(vatRate||0)/100;
const priceMetrics=(costValue,grossRetail,vatRate)=>{
  const cost=Number(costValue||0),sale=Number(grossRetail||0)/vatFactor(vatRate);
  return {margin:sale>0?((sale-cost)/sale)*100:0,markup:cost>0?((sale-cost)/cost)*100:0};
};
const retailFromMargin=(costValue,marginValue,vatRate)=>{
  const cost=Number(costValue||0),margin=Number(marginValue||0);
  return cost>0&&margin<100?cost/(1-margin/100)*vatFactor(vatRate):0;
};
const retailFromMarkup=(costValue,markupValue,vatRate)=>Number(costValue||0)*(1+Number(markupValue||0)/100)*vatFactor(vatRate);
const recalculateCardMetrics=(draft,purchaseCost)=>{
  const metrics=priceMetrics(purchaseCost??draft.costPrice,draft.salePrice,draft.vatRate);
  return {...draft,margin:metrics.margin.toFixed(2),markup:metrics.markup.toFixed(2)};
};
const normalizedName=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g," ");
const bulkBlank=()=>({allProducts:false,allowPosPriceChange:"KEEP",categoryId:"",subcategoryId:"KEEP",vatDepartmentId:"",priceMode:"KEEP",priceValue:"",active:"KEEP",setEnabled:false,setRelatedProductId:"",setQuantity:"1",setSalePrice:"",clearPreparationFee:false,setConfirmed:false});
const newCardBlank=()=>({name:"",sku:"",description:"",categoryId:"",subcategoryId:"",categoryName:"",subcategoryName:"",productCompanyId:"",productCompanyName:"",supplierName:"",unit:"PIECE",costPrice:"0",salePrice:"0",margin:"0",markup:"0",staffPrice:"",deliveryPrice:"",minOrderQuantity:"",capacity:"",vatRate:"24",vatDepartmentId:"",vatVerified:true,trackStock:true,active:true,allowDiscount:true,allowPosPriceChange:false,freeSalePrice:false,negativeStockWarning:false,isSet:false,isRecipe:false,discountA:"0",discountB:"0",discountC:"0",barcodes:[],supplierCodes:[]});

function Modal({title,children,onClose,wide=false,className=""}){return <div className="ia-modal-backdrop"><section className={`ia-modal ${wide?"wide":""} ${className}`} ><header><b>{title}</b><button onClick={onClose}><X/></button></header>{children}</section></div>}

export default function InventoryArchivePanel({api,storeId,stores=[],onClose,initialProduct=null,onInitialProductHandled,initialMerge=null,onInitialMergeHandled,readOnly=false,operatorCapabilities=null,onOrders=null,staffCardEdit=false,reportCardView=false,staffPriceEdit=false,staffPrint=false,stockMovementRead=false,companyId=null,staffRights=null,staffTransferStores=[]}){
  // Owner actions handed to this operator one by one; everything else stays read only.
  const staffCan=key=>readOnly&&Array.isArray(staffRights)&&staffRights.includes(key);
  const operatorMode=operatorCapabilities!==null;
  const [labelScope,setLabelScope]=useState(null);
  const labelsAllowed=Boolean(storeId&&!operatorMode&&(!readOnly||staffPrint));
  const labelPath=`/api/inventory-archive/shelf-labels?storeId=${encodeURIComponent(storeId)}`;
  useEffect(()=>{setLabelScope(null)},[storeId,companyId,api,labelsAllowed]);
  async function loadShelfLabel(barcode) {
    const result=await api(barcode?`${labelPath}&barcode=${encodeURIComponent(barcode)}`:labelPath);
    if(result?.storeId!==storeId)throw Error("Δεν επιβεβαιώθηκε το κατάστημα για τις ετικέτες.");
    return result;
  }
  const can=key=>!reportCardView&&(!operatorMode||operatorCapabilities[key]===true);
  const [operatorMenu,setOperatorMenu]=useState(null),[history,setHistory]=useState(null);
  const longPress=useRef(null);
  useEffect(()=>()=>clearTimeout(longPress.current),[]);
  const tableRef=useRef(null),bulkSavingRef=useRef(false);
  const [scrollX,setScrollX]=useState(0),[scrollMax,setScrollMax]=useState(0);
  useEffect(()=>{const el=tableRef.current;if(!el)return;const update=()=>{setScrollMax(Math.max(0,el.scrollWidth-el.clientWidth));setScrollX(el.scrollLeft)};update();const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(update):null;observer?.observe(el);window.addEventListener("resize",update);el.addEventListener("scroll",update);return()=>{observer?.disconnect();window.removeEventListener("resize",update);el.removeEventListener("scroll",update)}},[]);
  const moveHorizontal=value=>{if(tableRef.current){tableRef.current.scrollLeft=Number(value);setScrollX(Number(value))}};
  const [duplicates, setDuplicates] = useState(null);
  const duplicateRequest = useRef(0);
  useEffect(() => {
    duplicateRequest.current++;
    setDuplicates(null);
  }, [storeId]);

  async function checkDuplicates() {
    const request = ++duplicateRequest.current;
    setDuplicates({loading:true});
    try {
      const result = await api(`/api/inventory-archive/duplicates?storeId=${encodeURIComponent(storeId)}`);
      if (request === duplicateRequest.current) setDuplicates(result);
    } catch (error) {
      if (request === duplicateRequest.current) setDuplicates({error:error.message});
    }
  }

  const archiveGeneration=useRef(0);
  useEffect(()=>()=>{archiveGeneration.current++},[]);
  const openingProductRef=useRef("");
  const cardScopeRef=useRef(storeId);cardScopeRef.current=storeId;
  const [storePrice,setStorePrice]=useState(null);
  const storePriceBusy=useRef(false);
  function openStorePrice(){
    if(!staffPriceEdit||data.store?.id!==storeId||!selected?.storeActive)return;
    const expectedPrice=Number(selected.salePrice);
    setStorePrice({storeId,productId:selected.productId,name:selected.name,expectedPrice,value:String(expectedPrice),error:"",saving:false});
  }
  async function saveStorePrice(event){
    event.preventDefault();
    const draft=storePrice;
    if(!staffPriceEdit||!draft||draft.storeId!==storeId||storePriceBusy.current)return;
    const entered=draft.value.trim().replace(",",".");
    if(!/^\d+(?:\.\d{1,2})?$/.test(entered)||Number(entered)>9999999999){
      setStorePrice({...draft,error:"Βάλε τιμή με έως δύο δεκαδικά ψηφία."});
      return;
    }
    storePriceBusy.current=true;
    setStorePrice({...draft,saving:true,error:""});
    try{
      await api(`/api/owner-products/${encodeURIComponent(draft.productId)}/store-price`,{
        method:"PATCH",body:JSON.stringify({storeId:draft.storeId,expectedPrice:draft.expectedPrice,salePrice:Number(entered)})
      });
      if(cardScopeRef.current!==draft.storeId)return;
      setStorePrice(null);
      setSelected(null);
      await load();
      if(cardScopeRef.current===draft.storeId)setMessage("Η λιανική του καταστήματος αποθηκεύτηκε.");
    }catch(failure){
      if(cardScopeRef.current===draft.storeId)setStorePrice({...draft,saving:false,error:failure.message});
    }finally{storePriceBusy.current=false;}
  }

  const newCardGeneration=useRef(0);
  const savingCardRef=useRef(false);
  useEffect(()=>{newCardGeneration.current++;setModal(null);setEdit(null);setChecked([]);setExportIds(null);setSelected(null);setBulk(bulkBlank());setData({items:[],categories:[],subcategories:[],taxonomy:{categories:[],subcategories:[]},page:1,pages:1,total:0,totals:{}});setMerge(null);return()=>{newCardGeneration.current++}},[storeId]);
  const [data,setData]=useState({items:[],categories:[],subcategories:[],taxonomy:{categories:[],subcategories:[]},page:1,pages:1,total:0,totals:{}});
  const filtersRef=useRef(null);
  const [vatDepartment,setVatDepartment]=useState("");
  const [marginMin,setMarginMin]=useState(""),[marginMax,setMarginMax]=useState("");
  const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[subcategory,setSubcategory]=useState(""),[status,setStatus]=useState("ACTIVE"),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(100);
  const [loading,setLoading]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [checked,setChecked]=useState([]),[selected,setSelected]=useState(null),[modal,setModal]=useState(null);
  const [movementFrom,setMovementFrom]=useState(()=>greeceDateInput(new Date(Date.now()-30*86400000))),[movementTo,setMovementTo]=useState(()=>greeceDateInput(new Date()));
  const movementRequest=useRef(0),movementScope=useRef("");
  movementScope.current=JSON.stringify([storeId,companyId,selected?.productId,movementFrom,movementTo,stockMovementRead]);
  useEffect(()=>{movementRequest.current++;setHistory(null);return()=>{movementRequest.current++}},[storeId,companyId,selected?.productId,stockMovementRead]);
  useEffect(()=>{
    movementRequest.current++;
    setHistory(current=>current?.stockRead?{...current,rows:[],loading:false,currentStock:undefined}:current);
  },[movementFrom,movementTo]);
  const closeHistory=()=>{movementRequest.current++;setHistory(null)};
  const openStockMovements=async()=>{
    if(!stockMovementRead||!selected||!storeId||!companyId)return;
    const current=++movementRequest.current,own=movementScope.current,productId=selected.productId;
    setError("");
    setHistory({kind:'movements',title:`Κινήσεις είδους · ${selected.name}`,rows:[],stockRead:true,loading:true,scope:own});
    try{
      if(!movementFrom||!movementTo||movementFrom>movementTo)throw Error("Επίλεξε έγκυρο διάστημα κινήσεων.");
      const query=new URLSearchParams({storeId,from:movementFrom,to:movementTo});
      const result=await api(`/api/inventory-ledger/${encodeURIComponent(productId)}/movements?${query}`);
      if(current!==movementRequest.current||own!==movementScope.current)return;
      if(result?.companyId!==companyId||result.storeId!==storeId||result.product?.id!==productId||!Array.isArray(result.movements))throw Error("Δεν επιβεβαιώθηκε το κατάστημα και το είδος των κινήσεων.");
      setHistory({kind:'movements',title:`Κινήσεις είδους · ${selected.name}`,rows:result.movements,stockRead:true,loading:false,scope:own,currentStock:result.product.currentStock,reconciliationAccess:result.reconciliationAccess,reconciliation:result.reconciliation});
    }catch(failure){if(current===movementRequest.current&&own===movementScope.current){setHistory(null);setError(failure.message)}}
  };
  const [merge,setMerge]=useState(null);
  const mergeSavingRef=useRef(false);
  const [bulk,setBulk]=useState(bulkBlank);
  const [edit,setEdit]=useState(null),[editStock,setEditStock]=useState(""),[editTab,setEditTab]=useState("basic"),[productDetails,setProductDetails]=useState(null),[delivery,setDelivery]=useState(null);
  const [composition,setComposition]=useState(null),[setDraft,setSetDraft]=useState({relatedProductId:"",quantity:"1",salePrice:""}),[recipeDraft,setRecipeDraft]=useState({ingredientProductId:"",quantity:"1",unit:"PCS"});
  useEffect(()=>{setSetDraft({relatedProductId:"",quantity:"1",salePrice:""})},[storeId,edit?.product.id]);
  const [importFile,setImportFile]=useState(null),[importDataUrl,setImportDataUrl]=useState(""),[preview,setPreview]=useState(null),[applyStock,setApplyStock]=useState(false);
  const [transfer,setTransfer]=useState(null);
  const [transferStores,setTransferStores]=useState([]);
  const transferSourceRef=useRef(storeId);
  transferSourceRef.current=storeId;

  const store=useMemo(()=>stores.find(s=>s.id===storeId),[stores,storeId]);
  const [printSnapshot,setPrintSnapshot]=useState(null);
  const readyToPrint=staffPrint&&store&&printSnapshot?.api===api&&printSnapshot.storeId===storeId
    &&printSnapshot.companyId===companyId&&printSnapshot.items===data.items&&data.items.length>0;
  const printStaffPage=()=>{
    if(!readyToPrint||loading)return;
    if(!printInventoryArchivePage({storeName:store.name,page:data.page,rows:data.items})){
      setError("Δεν άνοιξε το παράθυρο εκτύπωσης.");
    }
  };
  const load=async(nextPage=page,filters={})=>{
    const generation=++archiveGeneration.current;
    setPrintSnapshot(null);
    if(!storeId)return;setLoading(true);setError("");setMessage("");
    if(stockMovementRead){movementRequest.current++;setHistory(null);setSelected(null);setData(current=>({...current,items:[],total:0,totals:{}}));}
    try{
      const params=new URLSearchParams({storeId,q:query,category,subcategory,status,vatDepartment,marginMin,marginMax,...filters,page:String(nextPage),pageSize:String(pageSize)});
      const result=await api(`/api/inventory-archive?${params.toString()}`);if(cardScopeRef.current!==storeId||generation!==archiveGeneration.current)return;if((stockMovementRead||staffPrint)&&result?.store?.id!==storeId)throw Error("Δεν επιβεβαιώθηκε το κατάστημα της αποθήκης.");if(result?.store?.id===storeId)setPrintSnapshot({api,companyId,storeId,items:result.items});setData(result);setPage(result.page);setChecked(ids=>ids.filter(id=>result.items.some(row=>row.productId===id)));setSelected(current=>current?result.items.find(r=>r.productId===current.productId)||null:null);
    }catch(e){if(cardScopeRef.current===storeId&&generation===archiveGeneration.current)setError(e.message)}finally{if(cardScopeRef.current===storeId&&generation===archiveGeneration.current)setLoading(false)}
  };
  useEffect(()=>{setPage(1);load(1)},[storeId,pageSize]);
  const search=event=>{event?.preventDefault();setPage(1);load(1)};
  const [exportIds,setExportIds]=useState(null),[exporting,setExporting]=useState(false);
  const [preparation,setPreparation]=useState(null);
  useEffect(()=>setPreparation(null),[storeId]);
  const staffSelects=["products.merge","products.bulk-edit","products.stock-reset"].some(staffCan);
  const selection=exportIds??checked;
  const setSelection=exportIds===null?setChecked:setExportIds;
  const allVisible=data.items.length>0&&data.items.every(row=>selection.includes(row.productId));
  const toggleAll=()=>setSelection(ids=>allVisible
    ?ids.filter(id=>!data.items.some(row=>row.productId===id))
    :[...new Set([...ids,...data.items.map(row=>row.productId)])]);
  const toggleOne=id=>{
    setSelection(ids=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);
    if(exportIds!==null)return;
    const row=data.items.find(item=>item.productId===id);
    setSelected(current=>current?.productId===id?null:(row||null));
  };
  const exportCatalog=async productIds=>{
    const generation=newCardGeneration.current;
    setExporting(true);
    setError("");
    try{
      const {xlsx}=await api("/api/inventory-archive/export-xlsx",{
        method:"POST",body:JSON.stringify({storeId,productIds})
      });
      if(cardScopeRef.current!==storeId||newCardGeneration.current!==generation)return;
      const bytes=Uint8Array.from(atob(xlsx),character=>character.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      const link=document.createElement("a");
      link.href=url;
      link.download=productIds?"apothiki-epilegmena.xlsx":"apothiki-ola.xlsx";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(failure){
      if(cardScopeRef.current===storeId&&newCardGeneration.current===generation)setError(failure.message);
    }finally{setExporting(false)}
  };

  const openNewCard=async()=>{
    if(!storeId)return setError("Επίλεξε κατάστημα.");
    const selectedStore=storeId,token=++newCardGeneration.current;
    setLoading(true);setError("");
    try{const options=await api(`/api/owner-products/new-card/options?storeId=${encodeURIComponent(selectedStore)}`);
      if(token!==newCardGeneration.current||cardScopeRef.current!==selectedStore)return;
      setEdit({isNew:true,requestId:crypto.randomUUID(),storeId:selectedStore,product:{id:"",stores:[],barcodes:[]},draft:newCardBlank()});setEditStock("0");setProductDetails({...options,purchases:[],supplierCodes:[],statistics:{}});setComposition(null);setEditTab("basic");setModal("edit");
    }catch(e){if(token===newCardGeneration.current)setError(e.message)}finally{if(token===newCardGeneration.current)setLoading(false)}
  };
  const applyOnlineProduct=product=>setEdit(current=>{
    if(!current?.isNew||current.storeId!==cardScopeRef.current)return current;
    const category=taxonomyCategories.find(x=>normalizedName(x.name)===normalizedName(product.categoryName));
    const subcategory=category?taxonomySubcategories.find(x=>x.categoryId===category.id&&normalizedName(x.name)===normalizedName(product.subcategoryName)):null;
    const brand=(productDetails?.brands||[]).find(x=>normalizedName(x.name)===normalizedName(product.brandName));
    return {...current,draft:{...current.draft,name:product.name||current.draft.name,...(category?{categoryId:category.id,categoryName:category.name,subcategoryId:subcategory?.id||"",subcategoryName:subcategory?.name||""}:{}),...(brand?{productCompanyId:brand.id,productCompanyName:brand.name}:{})}};
  });

  const startMerge = (items, fromDuplicates = false) => {
    if ((readOnly && !staffCan("products.merge")) || (operatorMode && !can("merge")) || loading || items.length < 2 || items.length > 4) return;
    setError("");
    setMerge({items, fromDuplicates, targetId:"", preview:null, reason:"", confirmed:false, requestId:crypto.randomUUID()});
    setModal("merge");
  };
  const openMerge = () => startMerge(data.items.filter(row => checked.includes(row.productId))
    .map(row => ({id:row.productId, sku:row.sku, name:row.name, salePrice:row.salePrice})));
  const previewMerge=async()=>{
    if(!merge?.targetId)return setError("Επίλεξε την καρτέλα που θα κρατηθεί.");
    const scope=storeId;setLoading(true);setError("");try{const result=await api("/api/owner-products/merge/preview",{method:"POST",body:JSON.stringify({storeId,productIds:merge.items.map(item=>item.id),targetId:merge.targetId})});if(cardScopeRef.current===scope)setMerge(x=>x?({...x,preview:result,confirmed:false}):x)}catch(e){if(cardScopeRef.current===scope)setError(e.message)}finally{if(cardScopeRef.current===scope)setLoading(false)}
  };
  const confirmMerge=async()=>{
    if(mergeSavingRef.current||!merge?.preview||!merge.confirmed||merge.reason.trim().length<3)return;
    const scope=storeId;mergeSavingRef.current=true;setLoading(true);setError("");
    try{const result=await api("/api/owner-products/merge/confirm",{method:"POST",body:JSON.stringify({storeId,productIds:merge.items.map(item=>item.id),targetId:merge.targetId,requestId:merge.requestId,previewHash:merge.preview.previewHash,confirm:true,reason:merge.reason.trim()})});if(cardScopeRef.current!==scope)return;setModal(null);setMerge(null);setChecked([]);if(merge.fromDuplicates)await checkDuplicates();await load();setMessage(`Συγχωνεύτηκαν ${result.merged} είδη στην επιλεγμένη καρτέλα. Ανανέωσε τους καταλόγους POS.`)}catch(e){if(cardScopeRef.current===scope)setError(e.message)}finally{mergeSavingRef.current=false;if(cardScopeRef.current===scope)setLoading(false)}
  };

  const openBulk=()=>{setBulk({...bulkBlank(),requestId:crypto.randomUUID()});setError("");setModal("bulk")};
  const resetArchiveStock=async(scope)=>{
    if((readOnly&&!staffCan("products.stock-reset"))||operatorMode||!can("edit")||!storeId||bulkSavingRef.current||loading)return;
    if(scope==="SELECTED"&&!checked.length)return;
    const selectedStore=storeId,storeName=store?.name||data.store?.name||"επιλεγμένο κατάστημα";
    const description=scope==="ALL"?"όλα τα είδη, ανεξάρτητα από φίλτρα":scope==="NEGATIVE"?"μόνο τα είδη με αρνητικό απόθεμα, σε όλες τις σελίδες":`${checked.length} επιλεγμένα είδη`;
    if(!window.confirm(`Να μηδενιστεί το απόθεμα για ${description} στο «${storeName}»;`))return;
    bulkSavingRef.current=true;setLoading(true);setError("");
    try{
      const result=await api("/api/owner-products/bulk-stock-reset",{method:"POST",body:JSON.stringify({scope,storeId:selectedStore,...(scope==="SELECTED"?{productIds:checked}:{})})});
      if(cardScopeRef.current!==selectedStore)return;
      setModal(null);await load();
      if(cardScopeRef.current===selectedStore)setMessage(`Μηδενίστηκε το απόθεμα σε ${result.changed} είδη στο «${storeName}».`);
    }catch(error){if(cardScopeRef.current===selectedStore)setError(error.message);}
    finally{bulkSavingRef.current=false;if(cardScopeRef.current===selectedStore)setLoading(false);}
  };
  const applyBulk=async()=>{
    if(bulkSavingRef.current)return;
    if(!bulk.allProducts&&!checked.length)return setError("Επίλεξε πρώτα είδη.");
    const selectedStore=storeId,payload={storeId,requestId:bulk.requestId,productIds:bulk.allProducts?[]:checked};
    if(bulk.allowPosPriceChange!=="KEEP")payload.allowPosPriceChange=bulk.allowPosPriceChange==="YES";
    if(bulk.allProducts){
      if(bulk.allowPosPriceChange==="KEEP")return setError("Επίλεξε Ναι ή Όχι για την αλλαγή τιμής στο POS.");
      payload.allProducts=true;
    }else{
    if(bulk.categoryId)payload.categoryId=bulk.categoryId;
    if(bulk.subcategoryId!=="KEEP")payload.subcategoryId=bulk.subcategoryId||null;
    if(bulk.vatDepartmentId){const vat=data.vatDepartments?.find(v=>v.id===bulk.vatDepartmentId);if(!vat)return setError("Επίλεξε ενεργό Τμήμα ΦΠΑ.");payload.vatDepartmentId=vat.id;payload.vatRate=Number(vat.vatRate)}
    if(bulk.priceMode!=="KEEP"){if(bulk.priceValue===""||!Number.isFinite(Number(bulk.priceValue))||Number(bulk.priceValue)<0)return setError("Συμπλήρωσε έγκυρη τιμή αλλαγής.");payload.priceMode=bulk.priceMode;payload.priceValue=Number(bulk.priceValue);payload.expectedPrices=Object.fromEntries(data.items.filter(r=>checked.includes(r.productId)).map(r=>[r.productId,Number(r.salePrice)]))}
    if(bulk.active!=="KEEP")payload.active=bulk.active==="YES";
    if(bulk.setEnabled){
      const quantity=Number(bulk.setQuantity),salePrice=Number(bulk.setSalePrice);
      if(!bulk.setRelatedProductId||bulk.setSalePrice===""||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(salePrice)||salePrice<0||!bulk.setConfirmed)return setError("Επίλεξε συνοδευτικό, έλεγξε ποσότητα/τιμή και επιβεβαίωσε τη σύνδεση SET.");
      payload.setItem={confirmed:true,relatedProductId:bulk.setRelatedProductId,quantity,salePrice,clearPreparationFee:bulk.clearPreparationFee};
    }
    }
    if(Object.keys(payload).length===3)return setError("Διάλεξε τουλάχιστον μία αλλαγή.");
    bulkSavingRef.current=true;setLoading(true);setError("");try{const r=await api("/api/owner-products/bulk-card",{method:"PATCH",body:JSON.stringify(payload)});if(cardScopeRef.current!==selectedStore)return;setModal(null);setBulk(bulkBlank());await load();setMessage(`Η ομαδική διόρθωση εφαρμόστηκε σε ${r.changed} είδη.`)}catch(e){if(cardScopeRef.current===selectedStore)setError(e.message)}finally{bulkSavingRef.current=false;if(cardScopeRef.current===selectedStore)setLoading(false)}
  };

  const openEdit=async (row,tab="basic")=>{
    if(readOnly&&!staffCardEdit&&!reportCardView)return;
    const selectedStore=storeId,token=++newCardGeneration.current;
    setSelected(row);setLoading(true);setError("");
    try{
      const list=await api(`/api/owner-products/catalog?productId=${encodeURIComponent(row.productId)}`);const product=(list||[]).find(x=>x.id===row.productId);if(!product)throw new Error("Δεν βρέθηκε η καρτέλα είδους.");
      const storeQuery=(!operatorMode&&!staffCardEdit&&selectedStore)?`?storeId=${encodeURIComponent(selectedStore)}`:"";
      const [details,archiveRow]=await Promise.all([
        api(`/api/owner-products/${row.productId}/details${storeQuery}`),
        "lastPurchasePrice" in row || !selectedStore
          ? row
          : api(`/api/inventory-archive?${new URLSearchParams({storeId:selectedStore,productId:row.productId,status:"ALL"})}`)
              .then(result=>result.items?.find(item=>item.productId===row.productId))
      ]);
      if(token!==newCardGeneration.current||cardScopeRef.current!==selectedStore)return;
      const purchaseSupplier=details.latestSupplier||(details.purchases||[]).find(x=>x.supplierId)||null;
      const supplierName=details.supplierCodes?.[0]?.supplierName||purchaseSupplier?.supplierName||product.supplierName||"";
      const existingSupplierCodes=(details.supplierCodes||[]).map(x=>({supplierId:x.supplierId,supplierCode:x.supplierCode||""}));
      const inferredSupplier=(details.suppliers||[]).find(x=>normalizedName(x.name)===normalizedName(supplierName));
      const supplierCodes=operatorMode&&!can("edit")?existingSupplierCodes:existingSupplierCodes.length?existingSupplierCodes:(purchaseSupplier?.supplierId?[{supplierId:purchaseSupplier.supplierId,supplierCode:""}]:(inferredSupplier?[{supplierId:inferredSupplier.id,supplierCode:""}]:[]));
      const local=product.stores?.find(s=>s.storeId===storeId),cost=Number(product.costPrice||0),sale=Number(local?.salePrice??product.salePrice??0),purchaseCost=archiveRow?.lastPurchasePrice||archiveRow?.averagePurchasePrice||null,metrics=priceMetrics(purchaseCost??cost,sale,product.vatRate);setEdit({product,purchaseCost,draft:{name:product.name||"",sku:product.sku||"",description:product.description||"",categoryId:product.categoryId||"",subcategoryId:product.subcategoryId||"",categoryName:product.categoryName||"",subcategoryName:product.subcategoryName||"",productCompanyName:product.productCompanyName||"",supplierName,unit:product.unit||"PIECE",costPrice:String(cost),salePrice:String(sale),margin:metrics.margin.toFixed(2),markup:metrics.markup.toFixed(2),staffPrice:product.staffPrice==null?"":String(Number(product.staffPrice)),deliveryPrice:product.deliveryPrice==null?"":String(Number(product.deliveryPrice)),minOrderQuantity:product.minOrderQuantity==null?"":String(Number(product.minOrderQuantity)),capacity:product.capacity==null?"":String(Number(product.capacity)),vatRate:String(Number(product.vatRate||0)),vatDepartmentId:product.vatDepartmentId||"",vatVerified:Boolean(product.vatVerified),trackStock:product.trackStock!==false,active:((operatorMode||staffCardEdit)?local?.active:product.active)!==false,allowDiscount:product.allowDiscount!==false,allowPosPriceChange:Boolean(product.allowPosPriceChange),freeSalePrice:Boolean(product.freeSalePrice),negativeStockWarning:Boolean(product.negativeStockWarning),isSet:Boolean(product.isSet),isRecipe:Boolean(product.isRecipe),discountA:String(Number(product.discountA||0)),discountB:String(Number(product.discountB||0)),discountC:String(Number(product.discountC||0)),barcodes:(product.barcodes||[]).map(x=>({barcode:x.barcode||"",unitMultiplier:String(Number(x.unitMultiplier||1)),salePrice:x.salePrice==null?"":String(Number(x.salePrice)),name:x.name||"",updatedAt:x.updatedAt})),supplierCodes}});setProductDetails(details);setEditTab(tab);setEditStock(String(Number(local?.currentStock??row.currentStock??0)));setModal("edit");
    }catch(e){setError(e.message)}finally{setLoading(false)}
  };
  useEffect(()=>{
    const productId=initialProduct?.productId;
    if(!productId||!storeId||openingProductRef.current===productId)return;
    openingProductRef.current=productId;
    openEdit(initialProduct,initialProduct.tab||"basic").finally(()=>onInitialProductHandled?.());
  },[initialProduct?.productId,storeId]);
  useEffect(()=>{
    if(!initialMerge||!storeId||loading||modal)return;
    if(can("merge"))startMerge(initialMerge);
    else setError("Δεν έχεις δικαίωμα συγχώνευσης ειδών από το BackOffice.");
    onInitialMergeHandled?.();
  },[initialMerge,storeId,loading,modal]);
  const editChange=(key,value)=>setEdit(x=>({...x,draft:{...x.draft,[key]:value}}));
  const removeSupplierCode=index=>setEdit(x=>{
    const supplierCodes=x.draft.supplierCodes.filter((_,i)=>i!==index);
    return {...x,draft:{...x.draft,supplierCodes,supplierName:supplierCodes.some(row=>row.supplierId)?x.draft.supplierName:""}};
  });
  const loadComposition=async(productId)=>{const result=await api(`/api/owner-products/${productId}/composition`);setComposition(result);return result};
  const compositionTab=async tab=>{setEditTab(tab);setError("");if(tab==="recipe")setRecipeDraft({ingredientProductId:"",quantity:"1",unit:"PCS"});if(edit.isNew)return;try{await loadComposition(edit.product.id)}catch(e){setError(e.message)}};
  const toggleComposition=(key,checked)=>{editChange(key,checked);if(checked)compositionTab(key==="isSet"?"set":"recipe")};
  const saveSetItem=async()=>{if(!setDraft.relatedProductId)return setError("Επίλεξε το είδος του SET.");setLoading(true);setError("");try{await api(`/api/owner-products/${edit.product.id}/set-items`,{method:"POST",body:JSON.stringify({relatedProductId:setDraft.relatedProductId,quantity:Number(setDraft.quantity||0),salePrice:setDraft.salePrice===""?null:Number(setDraft.salePrice)})});setSetDraft({relatedProductId:"",quantity:"1",salePrice:""});await loadComposition(edit.product.id)}catch(e){setError(e.message)}finally{setLoading(false)}};
  const deleteSetItem=async id=>{setLoading(true);setError("");try{await api(`/api/owner-products/${edit.product.id}/set-items/${id}`,{method:"DELETE"});await loadComposition(edit.product.id)}catch(e){setError(e.message)}finally{setLoading(false)}};
  const saveRecipeItem=async()=>{if(!recipeDraft.ingredientProductId)return setError("Επίλεξε υλικό συνταγής.");setLoading(true);setError("");try{await api(`/api/owner-products/${edit.product.id}/recipe-items`,{method:"POST",body:JSON.stringify({ingredientProductId:recipeDraft.ingredientProductId,quantity:Number(recipeDraft.quantity||0),unit:recipeDraft.unit})});setRecipeDraft({ingredientProductId:"",quantity:"1",unit:"PCS"});await loadComposition(edit.product.id)}catch(e){setError(e.message)}finally{setLoading(false)}};
  const deleteRecipeItem=async id=>{setLoading(true);setError("");try{await api(`/api/owner-products/${edit.product.id}/recipe-items/${id}`,{method:"DELETE"});await loadComposition(edit.product.id)}catch(e){setError(e.message)}finally{setLoading(false)}};
  const editPriceChange=(mode,value)=>setEdit(x=>{
    const draft={...x.draft,[mode]:value};
    const cost=x.purchaseCost??draft.costPrice;
    if(mode==="margin")draft.salePrice=retailFromMargin(cost,value,draft.vatRate).toFixed(2);
    if(mode==="markup")draft.salePrice=retailFromMarkup(cost,value,draft.vatRate).toFixed(2);
    const metrics=recalculateCardMetrics(draft,x.purchaseCost);
    if(mode==="margin"||mode==="markup")metrics[mode]=value;
    return {...x,draft:metrics};
  });
  const saveEdit=async()=>{
    if(reportCardView||!edit||savingCardRef.current)return;
    if(!edit.draft.vatDepartmentId||(productDetails?.vatDepartments||[]).every(v=>v.id!==edit.draft.vatDepartmentId))return setError("Επίλεξε ενεργό Τμήμα ΦΠΑ πριν την καταχώρηση.");
    setLoading(true);setError("");try{
      const base=Number(edit.draft.salePrice||0);const product=edit.product;const storesPayload=(product.stores||[]).map(s=>({storeId:s.storeId,active:s.storeId===storeId?edit.draft.active:s.active!==false,salePrice:s.storeId===storeId?base:Number(s.salePrice??product.salePrice??0),minStock:s.minStock===null||s.minStock===undefined?null:Number(s.minStock)}));
      if(!storesPayload.some(s=>s.storeId===storeId))storesPayload.push({storeId,active:edit.draft.active,salePrice:base,minStock:null});
      await api(`/api/owner-products/${product.id}/card`,{method:"PATCH",body:JSON.stringify({...edit.draft,expectedBarcodeIds:(product.barcodes||[]).map(row=>row.id),categoryId:edit.draft.categoryId||null,subcategoryId:edit.draft.subcategoryId||null,costPrice:Number(edit.draft.costPrice||0),salePrice:base,staffPrice:edit.draft.staffPrice===""?null:Number(edit.draft.staffPrice),deliveryPrice:edit.draft.deliveryPrice===""?null:Number(edit.draft.deliveryPrice),minOrderQuantity:edit.draft.minOrderQuantity===""?null:Number(edit.draft.minOrderQuantity),capacity:edit.draft.capacity===""?null:Number(edit.draft.capacity),discountA:Number(edit.draft.discountA||0),discountB:Number(edit.draft.discountB||0),discountC:Number(edit.draft.discountC||0),vatRate:Number(edit.draft.vatRate||0),barcodes:edit.draft.barcodes.filter(x=>x.barcode.trim()).map(x=>({barcode:x.barcode.trim(),unitMultiplier:Number(x.unitMultiplier||1),salePrice:x.salePrice===""?null:Number(x.salePrice),name:x.name||null})),supplierCodes:edit.draft.supplierCodes.filter(x=>x.supplierId).map(x=>({supplierId:x.supplierId,supplierCode:x.supplierCode.trim()})),stores:storesPayload})});
      const current=product.stores?.find(s=>s.storeId===storeId)?.currentStock??data.items.find(r=>r.productId===product.id)?.currentStock??0;if(!operatorMode&&Number(editStock)!==Number(current))await api(`/api/owner-products/${product.id}/stock-adjustment`,{method:"POST",body:JSON.stringify({storeId,mode:"SET",quantity:Number(editStock||0),logMovement:true})});
      window.dispatchEvent(new CustomEvent("mws:owner-products-refresh",{detail:{productId:product.id}}));
      setModal(null);setEdit(null);setMessage("Η καρτέλα είδους αποθηκεύτηκε.");await load();
    }catch(e){setError(e.message)}finally{setLoading(false)}
  };

  const openDelivery=async row=>{
    const scope=storeId,request=++newCardGeneration.current;
    const isCurrent=()=>cardScopeRef.current===scope&&newCardGeneration.current===request;
    setSelected(row);setLoading(true);setError("");
    try{
      const result=await api(`/api/owner-products/${row.productId}/delivery`);
      if(isCurrent()){setDelivery(deliveryDefaults(result));setModal("delivery")}
    }catch(e){if(isCurrent())setError(e.message)}
    finally{if(isCurrent())setLoading(false)}
  };
  const saveDelivery=async()=>{if(!selected||!delivery)return;setLoading(true);setError("");try{await api(`/api/owner-products/${selected.productId}/delivery`,{method:"PATCH",body:JSON.stringify({...delivery,modifierGroup:delivery.modifierGroup||null,efoodPrice:delivery.efoodPrice===""?null:Number(delivery.efoodPrice),woltPrice:delivery.woltPrice===""?null:Number(delivery.woltPrice)})});setModal(null);setDelivery(null);setMessage("Οι ρυθμίσεις e‑Delivery αποθηκεύτηκαν.");await load()}catch(e){setError(e.message)}finally{setLoading(false)}};

  const chooseImport=async file=>{setImportFile(file);setPreview(null);if(!file){setImportDataUrl("");return}try{const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Δεν διαβάστηκε το αρχείο."));reader.readAsDataURL(file)});setImportDataUrl(String(dataUrl))}catch(e){setError(e.message)}};
  const previewImport=async()=>{if(!importDataUrl)return setError("Επίλεξε αρχείο Excel/CSV.");setLoading(true);setError("");try{setPreview(await api("/api/inventory-archive/import-preview",{method:"POST",body:JSON.stringify({storeId,dataUrl:importDataUrl})}))}catch(e){setError(e.message)}finally{setLoading(false)}};
  const runImport=async()=>{if(!preview||preview.summary.invalid)return setError("Η εισαγωγή δεν μπορεί να συνεχίσει όσο υπάρχουν μη έγκυρες γραμμές.");setLoading(true);setError("");try{const r=await api("/api/inventory-archive/import",{method:"POST",body:JSON.stringify({storeId,dataUrl:importDataUrl,applyStock})});setModal(null);setPreview(null);setImportFile(null);setImportDataUrl("");setMessage(`Εισαγωγή ολοκληρώθηκε: ${r.created} νέα, ${r.updated} ενημερωμένα.`);await load(1)}catch(e){setError(e.message)}finally{setLoading(false)}};

  const openOrders=(row,orderId)=>{
    if(onOrders){onOrders(row,storeId,orderId);return}
    setError("Οι Παραγγελίες & Αγορές δεν είναι διαθέσιμες από αυτή την προβολή.");
  };
  const openTransfer=async()=>{
    if(loading)return;
    if(!selected)return setError("Επίλεξε πρώτα ένα είδος.");
    const sourceStoreId=storeId;setLoading(true);setError("");setTransferStores([]);
    try{
      const destinations=readOnly?staffTransferStores.filter(target=>target.id!==sourceStoreId):await loadInventoryTransferDestinations(api,sourceStoreId);
      if(transferSourceRef.current!==sourceStoreId)return;
      setTransferStores(destinations);setTransfer({destinationStoreId:"",quantity:"",reason:"Μεταφορά αποθέματος μεταξύ καταστημάτων",idempotencyKey:crypto.randomUUID()});setModal("transfer");
    }catch(e){if(transferSourceRef.current===sourceStoreId)setError(e.message)}finally{if(transferSourceRef.current===sourceStoreId)setLoading(false)}
  };
  const saveTransfer=async()=>{if(!selected||!transfer)return;const quantity=Number(transfer.quantity);if(!transfer.destinationStoreId||!(quantity>0)||transfer.reason.trim().length<3)return setError("Συμπλήρωσε κατάστημα προορισμού, ποσότητα και αιτιολογία.");if(quantity>Number(selected.unbakedStock??selected.currentStock??0))return setError(`Η ποσότητα ξεπερνά το διαθέσιμο stock (${qty(selected.unbakedStock??selected.currentStock)}).`);setLoading(true);setError("");try{const result=await api("/api/inventory-archive/stock-transfer",{method:"POST",body:JSON.stringify({sourceStoreId:storeId,destinationStoreId:transfer.destinationStoreId,productId:selected.productId,quantity,reason:transfer.reason.trim(),idempotencyKey:transfer.idempotencyKey})});setModal(null);setTransfer(null);setMessage(`${result.message} Νέο stock προέλευσης: ${qty(result.sourceStock)} · προορισμού: ${qty(result.destinationStock)}.`);await load()}catch(e){setError(e.message)}finally{setLoading(false)}};
  const pageTotals=data.totals||{};
  const taxonomyCategories=data.taxonomy?.categories||[],taxonomySubcategories=data.taxonomy?.subcategories||[];
  const editSubcategories=edit?taxonomySubcategories.filter(row=>row.categoryId===edit.draft.categoryId):[];

  return <div className="ia-shell" data-pos-inventory={operatorMode?"true":undefined} onContextMenu={operatorMode?event=>{const row=event.target.closest('.ia-row.data');if(!row)return;event.preventDefault();setOperatorMenu(data.items.find(item=>item.productId===row.dataset.productId)||null)}:undefined} onPointerDown={operatorMode?event=>{if(event.pointerType==='mouse')return;const row=event.target.closest('.ia-row.data');if(row)longPress.current=setTimeout(()=>setOperatorMenu(data.items.find(item=>item.productId===row.dataset.productId)||null),650)}:undefined} onPointerUp={()=>clearTimeout(longPress.current)} onPointerMove={()=>clearTimeout(longPress.current)} onPointerCancel={()=>clearTimeout(longPress.current)}>
    {operatorMenu&&<Modal title={operatorMenu.name} onClose={()=>setOperatorMenu(null)}><div className="ia-toolbar-actions"><button onClick={()=>{openEdit(operatorMenu);setOperatorMenu(null)}}>Καρτέλα είδους / τιμές / barcode</button>{['movements','purchases','price-history'].map((kind,index)=><button key={kind} onClick={async()=>{const row=operatorMenu;setOperatorMenu(null);setError("");try{const result=await api(`/api/owner-products/${row.productId}/${kind}?storeId=${encodeURIComponent(storeId)}`);setHistory({kind,title:['Κινήσεις είδους','Ιστορικό αγορών','Αλλαγές τιμών'][index],rows:Array.isArray(result)?result:result.movements||result.purchases||[]})}catch(failure){setError(failure.message)}}}>{['Κινήσεις είδους','Ιστορικό αγορών','Αλλαγές τιμών'][index]}</button>)}{can('print')&&<><button onClick={()=>printInventoryRows([operatorMenu])}>Ετικέτα barcode</button><button onClick={()=>printInventoryRows(data.items.filter(row=>checked.includes(row.productId)).length?data.items.filter(row=>checked.includes(row.productId)):[operatorMenu])}>Ετικέτες επιλεγμένων</button>{['A4','A5','A6'].map(size=><button key={size} onClick={()=>printInventoryRows([operatorMenu],{size,labels:false})}>Φυλλάδιο {size}</button>)}</>}<button onClick={()=>inventoryCsv('eidos.csv',[['sku','Κωδικός'],['barcode','Barcode'],['name','Περιγραφή'],['salePrice','Λιανική'],['currentStock','Απόθεμα']],[operatorMenu])}>Εξαγωγή είδους CSV</button><button onClick={()=>{openDelivery(operatorMenu);setOperatorMenu(null)}}>e‑Delivery</button></div></Modal>}
    {history&&<Modal wide title={history.title} onClose={closeHistory}>{history.stockRead&&<form className="ia-toolbar-actions" onSubmit={event=>{event.preventDefault();openStockMovements()}}><label>Από<input aria-label="Κινήσεις από" type="date" required value={movementFrom} onChange={event=>setMovementFrom(event.target.value)}/></label><label>Έως<input aria-label="Κινήσεις έως" type="date" required value={movementTo} onChange={event=>setMovementTo(event.target.value)}/></label><button disabled={history.loading}>Ανανέωση κινήσεων</button>{history.scope===movementScope.current&&history.currentStock!==undefined&&<span>Τρέχον απόθεμα {qty(history.currentStock)}</span>}</form>}{history.stockRead&&!history.loading&&history.scope===movementScope.current&&history.reconciliationAccess&&<div className="ia-alert"><b>{history.reconciliationAccess.allowed?(history.reconciliation?.status==='AGREEMENT'?'ΣΥΜΦΩΝΙΑ STOCK':'ΧΡΕΙΑΖΕΤΑΙ ΕΛΕΓΧΟΣ'):'ΕΛΕΓΧΟΣ ΣΥΜΦΩΝΙΑΣ STOCK'}</b>{history.reconciliationAccess.allowed?<><span> Καταγεγραμμένες κινήσεις {qty(history.reconciliation?.ledgerStock)}</span><span> · Διαφορά {qty(history.reconciliation?.difference)}</span><span> · Κινήσεις {history.reconciliation?.movementCount??0}</span><span> · Πιθανές διπλές {history.reconciliation?.duplicateCandidates?.length??0}</span></>:<p>Διαθέσιμο στο module «Έλεγχος Απωλειών».</p>}</div>}{!history.stockRead&&<button onClick={()=>inventoryCsv('istoriko.csv',inventoryHistoryColumns[history.kind],history.rows)}>Excel / CSV</button>}<div style={{overflow:'auto'}}>{history.loading?<p role="status">Φόρτωση κινήσεων…</p>:history.stockRead&&history.scope!==movementScope.current?<p>Επίλεξε Ανανέωση κινήσεων για το διάστημα.</p>:history.rows.length?<table><thead><tr>{inventoryHistoryColumns[history.kind].map(([key,label])=><th key={key}>{label}</th>)}</tr></thead><tbody>{history.rows.map((row,index)=><tr key={index}>{inventoryHistoryColumns[history.kind].map(([key])=><td key={key}>{key==='createdAt'||key==='invoicedAt'?when(row[key]||row.createdAt):String(row[key]??'—')}</td>)}</tr>)}</tbody></table>:<p>Δεν υπάρχουν εγγραφές.</p>}</div></Modal>}
    {labelsAllowed&&labelScope?.storeId===storeId&&labelScope.companyId===companyId&&labelScope.api===api&&
      <PosShelfLabelBatch key={storeId} api={api} storeId={storeId} lookupLabel={async barcode=>(await loadShelfLabel(barcode)).label}
        loadConfig={()=>loadShelfLabel()} onClose={()=>setLabelScope(null)}/>}
    <header className="ia-titlebar"><div><b>Αρχείο ειδών (Αποθήκη)</b><small>{store?.name||data.store?.name||"Κατάστημα"}</small></div><div className="ia-title-actions">
      <button type="button" onClick={()=>{
        filtersRef.current?.scrollIntoView({block:"start"});
        filtersRef.current?.querySelector("select")?.focus({preventScroll:true});
      }}>Φίλτρα</button>
      {labelsAllowed&&<button type="button" onClick={()=>setLabelScope({storeId,companyId,api})}>Ετικέτες προϊόντων</button>}
      <button onClick={()=>load()} disabled={loading}><RefreshCw/>Ανανέωση</button></div></header>
    <section className="ia-filters ia-filters-expanded" ref={filtersRef}><div className="ia-filter-title">{operatorMode ? "Φίλτρα αποθήκης" : "Κριτήρια αναζήτησης"}</div><label>Κατηγορία<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1);load(1,{category:e.target.value})}}><option value="">Όλες</option>{data.categories.map(x=><option key={x}>{x}</option>)}</select></label><label>Υποκατηγορία<select value={subcategory} onChange={e=>{setSubcategory(e.target.value);setPage(1);load(1,{subcategory:e.target.value})}}><option value="">Όλες</option>{data.subcategories.map(x=><option key={x}>{x}</option>)}</select></label><form className="ia-search-form" onSubmit={search}><Search/><label>Περιγραφή / SKU / Barcode<input value={query} onChange={e=>setQuery(e.target.value)}/></label><button>Αναζήτηση</button></form><label className="ia-status">Εμφάνιση<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);load(1,{status:e.target.value})}}><option value="ACTIVE">Μόνο ενεργά είδη</option><option value="ALL">Όλα τα είδη</option><option value="INACTIVE">Ανενεργά είδη</option></select></label>
      <label>Τμήμα ΦΠΑ<select value={vatDepartment} onChange={e=>{setVatDepartment(e.target.value);load(1,{vatDepartment:e.target.value})}}>
        <option value="">Όλα</option><option value="__NONE__">Χωρίς τμήμα ΦΠΑ</option>
        {(data.vatDepartments||[]).map(v=><option key={v.id} value={v.id}>{v.description}</option>)}
      </select></label>
      <form className="ia-margin-form" onSubmit={search}>
        <label>Margin % από<input type="number" step="any" value={marginMin} onChange={e=>setMarginMin(e.target.value)}/></label>
        <label>Margin % έως<input type="number" step="any" value={marginMax} onChange={e=>setMarginMax(e.target.value)}/></label>
        <button>Εφαρμογή Margin</button>
      </form>
    </section>
    {error&&<div className="ia-alert error" role="alert">{error}</div>}{message&&<div className="ia-alert success">{message}</div>}
    <section className="ia-grid-card"><div className="ia-grid-caption"><b>Αποτελέσματα αναζήτησης</b><div className="ia-grid-meta"><span>{data.total.toLocaleString("el-GR")} είδη</span><div className="ia-caption-pagination"><button disabled={page<=1||loading} onClick={()=>load(page-1)}><ChevronLeft/></button><b>Σελίδα {page} από {data.pages}</b><button disabled={page>=data.pages||loading} onClick={()=>load(page+1)}><ChevronRight/></button></div></div></div><div className="ia-table-wrap" ref={tableRef}><div className="ia-table">
      <div className="ia-row head"><span></span><span><input type="checkbox" disabled={readOnly&&exportIds===null&&!staffSelects} checked={allVisible} onChange={toggleAll}/></span><span>Εσωτ. κωδικός</span><span>BARCODE</span><span>Περιγραφή</span><span>Τμήμα ΦΠΑ</span><span>Margin</span><span>MARKUP</span><span>Λιανική</span><span>efood</span><span>Wolt</span><span>Αποθήκη</span><span>Συν. αξία λιανικής</span><span>Συν. κόστος</span><span>Τελ. αγορά</span><span>Μέση αγορά 6μ.</span><span>Ημ/νία αγοράς</span><span>Βασικός προμηθευτής</span><span>% ΦΠΑ</span><span>Κατηγορία</span><span>Υποκατηγορία</span><span>Εταιρεία</span><span>Alarm stock</span><span>Πωλήσεις 15ημ.</span><span>Τελ. πώληση</span><span>δημοσ. e‑delivery</span><span>δημοσ. stock</span><span>δημοσ. τιμών</span><span>Ενημέρωση</span><span>ΜΜ</span><span>ID</span></div>
      {data.items.map(row=><div className={`ia-row data ${selected?.productId===row.productId?"selected":""}`} key={row.productId} data-product-id={row.productId} ref={node=>{
        if(node&&!operatorMode&&storeId&&data.store?.id===storeId) registerInventoryMenuRow(node,{
          row,storeId,api,readOnly,staffCardEdit,staffRights,selected:selection.includes(row.productId),
          isCurrent:()=>cardScopeRef.current===storeId,
          onEdit:tab=>openEdit(row,tab),onDelivery:()=>openDelivery(row),onOrders:orderId=>openOrders(row,orderId),
          onRefresh:async message=>{await load();if(cardScopeRef.current===storeId)setMessage(message)}
        });
      }} onClick={()=>setSelected(row)}><span className="ia-edit"><button hidden={readOnly&&!staffCardEdit} disabled={(readOnly&&!staffCardEdit)||loading} title="Διόρθωση είδους" onClick={e=>{e.stopPropagation();openEdit(row)}}><Edit3/></button></span><span><input type="checkbox" disabled={readOnly&&exportIds===null&&!staffSelects} checked={selection.includes(row.productId)} onChange={()=>toggleOne(row.productId)} onClick={e=>e.stopPropagation()}/></span><span className="link">{row.sku||"—"}</span><span><Barcode/>{row.barcode||"—"}</span><span className="name"><b>{row.name}</b></span><span title={row.vatDepartmentName||"Δεν έχει οριστεί Τμήμα ΦΠΑ"}>{row.vatDepartmentName||"⚠ Δεν έχει οριστεί"}</span><span className={Number(row.margin)<0?"negative":"metric"}>{pct(row.margin)}</span><span className={Number(row.markup)<0?"negative":"metric"}>{pct(row.markup)}</span><span className="metric">{money(row.salePrice)}</span><span>{money(row.efoodPrice)}</span><span>{money(row.woltPrice)}</span><span className={row.bakedStock!=null?"metric ia-baking-stock":"metric"}>{row.bakedStock!=null?<><b>Σύνολο {qty(row.currentStock)}</b><small>Άψητα {qty(row.unbakedStock)}</small><small>Ψημένα {qty(row.bakedStock)}</small></>:qty(row.currentStock)}</span><span className="metric">{money(row.retailStockValue)}</span><span>{money(row.costStockValue)}</span><span>{money(row.lastPurchasePrice)}</span><span>{money(row.averagePurchasePrice)}</span><span>{when(row.lastPurchaseAt)}</span><span className="link">{row.supplierName||"—"}</span><span>{qty(row.vatRate)}%</span><span>{row.categoryName||"ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ"}</span><span>{row.subcategoryName||"ΧΩΡΙΣ ΥΠΟΚΑΤΗΓΟΡΙΑ"}</span><span>{row.brandName||"—"}</span><span>{qty(row.minStock)}</span><span className="metric">{qty(row.sales15Qty)}</span><span>{when(row.lastSaleAt)}</span><span><input type="checkbox" readOnly checked={Boolean(row.eDeliveryEnabled)}/></span><span><input type="checkbox" readOnly checked={Boolean(row.publishStock)}/></span><span><input type="checkbox" readOnly checked={Boolean(row.publishPrices)}/></span><span>{when(row.updatedAt)}</span><span>{row.unit||"—"}</span><span>{row.productId}</span></div>)}
      {!loading&&!data.items.length&&<div className="ia-empty">Δεν βρέθηκαν είδη με τα συγκεκριμένα κριτήρια.</div>}
    </div></div><footer className="ia-totals"><span>Σελίδα: {data.items.length} είδη</span><b>Stock {qty(pageTotals.stock)}</b><b>Λιανική {money(pageTotals.retailStockValue)}</b><b>Κόστος {money(pageTotals.costStockValue)}</b></footer></section>
    <footer className="ia-toolbar"><label className="ia-horizontal-control"><ChevronLeft/><span>Οριζόντια κύλιση</span><input aria-label="Οριζόντια κύλιση ειδών" type="range" min="0" max={scrollMax} value={scrollX} onChange={e=>moveHorizontal(e.target.value)}/><ChevronRight/></label><div className="ia-toolbar-actions"><button onClick={onClose}><X/>Κλείσιμο</button>
      {staffPriceEdit&&<button type="button" disabled={!selected?.storeActive||loading} onClick={openStorePrice}>Αλλαγή λιανικής καταστήματος</button>}
      {stockMovementRead&&<button type="button" disabled={!selected||loading} onClick={openStockMovements}>Κινήσεις είδους</button>}
      <button type="button" disabled={!storeId||!can("read")} onClick={checkDuplicates}>Έλεγχος διπλοεγγραφών</button>
      <button disabled={!storeId||loading||exporting} onClick={()=>exportCatalog()}><FileSpreadsheet/>Excel όλων των ειδών</button>
      {exportIds===null
        ?<button disabled={!storeId||loading||exporting} onClick={()=>setExportIds([...checked])}>Επιλογή ειδών για Excel</button>
        :<><button disabled={!exportIds.length||loading||exporting} onClick={()=>exportCatalog(exportIds)}>Excel επιλεγμένων ({exportIds.length})</button>
          <button onClick={()=>setExportIds(null)}>Τέλος επιλογής Excel</button></>}
      {readOnly&&staffPrint&&<button type="button" disabled={loading||!readyToPrint} onClick={printStaffPage}><Printer/>Εκτύπωση τρέχουσας σελίδας</button>}
      {(staffCan("products.bulk-edit")||staffCan("products.stock-reset"))&&<button type="button" disabled={loading} onClick={openBulk}><Edit3/>{staffCan("products.bulk-edit")?"Ομαδική διόρθωση":"Μηδενισμός αποθέματος"}</button>}
      {staffCan("products.merge")&&<button type="button" disabled={loading||checked.length<2||checked.length>4} onClick={openMerge}><ArrowRightLeft/>Συγχώνευση ειδών</button>}
      {staffCan("products.stock-transfer")&&<button type="button" disabled={loading||!selected||Number(selected.currentStock||0)<=0} onClick={openTransfer}><ArrowRightLeft/>Μεταφορά</button>}
      {staffCan("products.import")&&<button type="button" disabled={loading} onClick={()=>setModal("import")}><FileSpreadsheet/>Εισαγωγή από Excel</button>}
      {staffCan("products.preparation")&&<button type="button" disabled={!selected||loading} onClick={()=>setPreparation({id:selected.productId,name:selected.name,sku:selected.sku})}><ClipboardList/>Συνταγή / παρασκευή</button>}
      {staffCan("products.delivery")&&<button type="button" disabled={!selected||loading} onClick={()=>selected&&openDelivery(selected)}><Truck/>e‑Delivery</button>}
      {!readOnly&&<><button onClick={openNewCard} disabled={loading||!can("create")}><PackagePlus/>Νέο είδος</button><button disabled={loading||(!can("edit")&&!can("prices"))} onClick={openBulk}><Edit3/>Ομαδική διόρθωση</button><button disabled={(operatorMode&&!can("merge"))||loading||checked.length<2||checked.length>4} title="Τσέκαρε 2 έως 4 καρτέλες του ίδιου προϊόντος" onClick={openMerge}><ArrowRightLeft/>Συγχώνευση ειδών</button><button disabled={operatorMode||loading||!selected||Number(selected.currentStock||0)<=0} onClick={openTransfer}><ArrowRightLeft/>Μεταφορά</button><button disabled={operatorMode&&!onOrders} onClick={()=>openOrders()}><ClipboardList/>Παραγγελία</button><button disabled={!can("create")||!can("edit")||!can("prices")||!can("barcodes")} onClick={()=>setModal("import")}><FileSpreadsheet/>Εισαγωγή από Excel</button><button disabled={!can("print")} onClick={()=>window.print()}><Printer/>Εκτύπωση</button><button disabled={!selected} onClick={()=>selected&&openDelivery(selected)}><Truck/>e‑Delivery</button>{operatorMode&&<button disabled={!selected} onClick={()=>setOperatorMenu(selected)}>Ενέργειες είδους</button>}</>}</div><label className="ia-page-size">Γραμμές ανά σελίδα<select value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}><option>50</option><option>100</option><option>200</option></select></label></footer>



    {staffPriceEdit&&storePrice?.storeId===storeId&&<Modal title="Αλλαγή λιανικής καταστήματος" onClose={()=>{if(!storePriceBusy.current)setStorePrice(null)}}>
      <form className="ia-form-grid" onSubmit={saveStorePrice}>
        <p>{storePrice.name} · {data.store?.name||stores.find(store=>store.id===storeId)?.name}</p>
        <label>Νέα λιανική (€)<input required inputMode="decimal" value={storePrice.value} disabled={storePrice.saving} onChange={event=>setStorePrice({...storePrice,value:event.target.value})}/></label>
        {storePrice.error&&<p role="alert">{storePrice.error}</p>}
        <button type="submit" disabled={storePrice.saving}>Αποθήκευση τιμής</button>
      </form>
    </Modal>}
    {duplicates && modal!=="merge" && <Modal title="Έλεγχος διπλοεγγραφών" wide onClose={() => {
      duplicateRequest.current++;
      setDuplicates(null);
    }}>
      <div className="ia-merge-body">
        <p>Έλεγχος ενεργών ειδών στο επιλεγμένο κατάστημα. Η ίδια περιγραφή χρειάζεται επιβεβαίωση.</p>
        {duplicates.loading && <p role="status">Γίνεται έλεγχος…</p>}
        {duplicates.error && <p role="alert">{duplicates.error}</p>}
        {duplicates.groups?.length === 0 && <p>Δεν βρέθηκαν πιθανές διπλοεγγραφές.</p>}
        {duplicates.groups?.map(group => <InventoryDuplicateGroup key={`${group.kind}:${group.value}`}
          group={group} canMerge={(!readOnly || staffCan("products.merge")) && can("merge") && !loading}
          onMerge={items => startMerge(items, true)}/>)}
      </div>
    </Modal>}
    {modal==="merge"&&merge&&<Modal title={`Συγχώνευση ${merge.items.length} ειδών σε ένα`} onClose={()=>!loading&&setModal(null)} wide><div className="ia-merge-body">{error&&<div role="alert">{error}</div>}<p>Κράτησε μία καρτέλα με το όνομα, SKU, τιμή και κατηγορίες της. Τα barcode μεταφέρονται σε αυτήν και τα αποθέματα αθροίζονται. Οι παλιές καρτέλες απενεργοποιούνται, διατηρώντας το ιστορικό πωλήσεων και παραστατικών τους.</p><p>Η ανοιχτή βάρδια επιτρέπεται. Ελέγχονται οι εκκρεμότητες των επιλεγμένων ειδών. Μετά τη συγχώνευση, ανανέωσε τον κατάλογο στα POS· αν κάποιο παλιό καλάθι περιέχει συγχωνευμένο είδος, πρόσθεσέ το ξανά.</p><label>Είδος που θα κρατηθεί<select value={merge.targetId} disabled={loading} onChange={e=>setMerge(x=>({...x,targetId:e.target.value,preview:null,confirmed:false}))}><option value="">— Επίλεξε καρτέλα —</option>{merge.items.map(item=><option key={item.id} value={item.id}>{item.sku} · {item.name}{item.salePrice==null?"":` · ${money(item.salePrice)}`}</option>)}</select></label><button onClick={previewMerge} disabled={loading||!merge.targetId}>Προεπισκόπηση συγχώνευσης</button>
      {merge.preview&&<><table><thead><tr><th>Είδος</th><th>Ενέργεια</th><th>Λιανική</th><th>Απόθεμα</th></tr></thead><tbody>{merge.preview.rows.map(r=><tr key={r.id}><td>{r.sku} · {r.name}</td><td>{r.id===merge.targetId?"Διατήρηση":"Αρχειοθέτηση"}</td><td>{money(r.salePrice)}</td><td>{qty(r.currentStock)}</td></tr>)}</tbody></table><p><b>Τελικό απόθεμα: {qty(merge.preview.combinedStock)}</b></p><p>Barcode: {merge.preview.barcodes.map(b=>`${b.barcode}${b.salePrice==null?"":` (${money(b.salePrice)})`}`).join(", ")||"Δεν υπάρχουν"}</p>{merge.preview.blockers.length>0?<InventoryMergeBlockers preview={merge.preview}/>:<><label>Αιτιολογία<input value={merge.reason} onChange={e=>setMerge(x=>({...x,reason:e.target.value}))} maxLength="300"/></label><label className="check"><input type="checkbox" checked={merge.confirmed} onChange={e=>setMerge(x=>({...x,confirmed:e.target.checked}))}/>Έλεγξα ότι είναι το ίδιο προϊόν και επιβεβαιώνω την καρτέλα που κρατάω.</label></>}</>}
      </div><div className="ia-modal-actions"><button onClick={()=>setModal(null)} disabled={loading}>Επιστροφή</button><button className="primary" onClick={confirmMerge} disabled={loading||!merge.preview||merge.preview.blockers.length>0||!merge.confirmed||merge.reason.trim().length<3}>Επιβεβαίωση συγχώνευσης</button></div></Modal>}

    {modal==="bulk"&&<Modal title={`Ομαδική διόρθωση · ${bulk.allProducts?"Όλα τα είδη":`${checked.length} είδη`}`} onClose={()=>!loading&&setModal(null)}>{error&&<div className="ia-alert error" role="alert">{error}</div>}{(!readOnly||staffCan("products.stock-reset"))&&!operatorMode&&can("edit")&&<fieldset className="ia-stock-reset">
        <legend>Μηδενισμός αποθέματος · {store?.name||data.store?.name||"επιλεγμένο κατάστημα"}</legend>
        <p>Οι επιλογές «αρνητικά» και «όλα» εφαρμόζονται σε όλες τις σελίδες του καταστήματος.</p>
        <div className="ia-stock-reset-actions">
          <button type="button" disabled={loading||!storeId||!checked.length} onClick={()=>resetArchiveStock("SELECTED")}>Μηδενισμός επιλεγμένων ({checked.length})</button>
          <button type="button" disabled={loading||!storeId} onClick={()=>resetArchiveStock("NEGATIVE")}>Μηδενισμός μόνο αρνητικών</button>
          <button type="button" disabled={loading||!storeId} onClick={()=>resetArchiveStock("ALL")}>Μηδενισμός όλων στο κατάστημα</button>
        </div>
      </fieldset>}{(!readOnly||staffCan("products.bulk-edit"))&&<><p className="ia-bulk-note">Λιανική και κατάσταση: μόνο {store?.name||"επιλεγμένο κατάστημα"}. Κατηγορία, υποκατηγορία, Τμήμα ΦΠΑ και άδεια αλλαγής τιμής POS: κοινά στοιχεία της εταιρικής καρτέλας, ισχύουν όπου χρησιμοποιείται το ίδιο προϊόν.</p><div className="ia-form-grid"><label>Εφαρμογή άδειας POS<select value={bulk.allProducts?"ALL":"SELECTED"} onChange={e=>setBulk(x=>({...x,allProducts:e.target.value==="ALL"}))}><option value="SELECTED">Στα επιλεγμένα ({checked.length})</option><option value="ALL">Σε όλα τα είδη του καταστήματος</option></select></label><label>Αλλαγή τιμής στο POS<select value={bulk.allowPosPriceChange} disabled={!can("prices")} onChange={e=>setBulk(x=>({...x,allowPosPriceChange:e.target.value}))}><option value="KEEP">Χωρίς αλλαγή</option><option value="YES">Ναι</option><option value="NO">Όχι</option></select></label></div>{bulk.allProducts?<p className="ia-bulk-note">Θα αλλάξει μόνο η άδεια αλλαγής τιμής POS σε όλα τα είδη του επιλεγμένου καταστήματος, ενεργά και ανενεργά, σε όλες τις σελίδες και ανεξάρτητα από τα φίλτρα αναζήτησης. Οι τιμές και τα δικαιώματα χειριστών παραμένουν ίδια.</p>:<><div className="ia-form-grid">
      <label>Κατηγορία<select value={bulk.categoryId} disabled={!can("edit")} onChange={e=>setBulk(x=>({...x,categoryId:e.target.value,subcategoryId:"KEEP"}))}><option value="">Χωρίς αλλαγή</option>{taxonomyCategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Υποκατηγορία<select value={bulk.subcategoryId} disabled={!can("edit")} onChange={e=>setBulk(x=>({...x,subcategoryId:e.target.value}))}><option value="KEEP">{bulk.categoryId?"Χωρίς υποκατηγορία στη νέα κατηγορία":"Χωρίς αλλαγή"}</option><option value="">Καθαρισμός υποκατηγορίας</option>{taxonomySubcategories.filter(c=>c.categoryId===bulk.categoryId).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Τμήμα ΦΠΑ<select value={bulk.vatDepartmentId} disabled={!can("edit")} onChange={e=>setBulk(x=>({...x,vatDepartmentId:e.target.value}))}><option value="">Χωρίς αλλαγή</option>{(data.vatDepartments||[]).map(v=><option key={v.id} value={v.id}>{v.description} · {Number(v.vatRate)}% · ταμειακή {v.cashRegisterDepartment??"—"}</option>)}</select></label>
      <label>Αλλαγή λιανικής<select value={bulk.priceMode} disabled={!can("prices")} onChange={e=>setBulk(x=>({...x,priceMode:e.target.value}))}><option value="KEEP">Χωρίς αλλαγή</option><option value="SET">Νέα τιμή €</option><option value="INCREASE_PERCENT">Αύξηση %</option><option value="DECREASE_PERCENT">Μείωση %</option><option value="INCREASE_AMOUNT">Αύξηση €</option><option value="DECREASE_AMOUNT">Μείωση €</option></select></label>
      <label>{bulk.priceMode.includes("PERCENT")?"Ποσοστό %":"Ποσό €"}<input type="number" min="0" step="0.01" disabled={bulk.priceMode==="KEEP"||!can("prices")} value={bulk.priceValue} onChange={e=>setBulk(x=>({...x,priceValue:e.target.value}))}/></label>
      <label>Κατάσταση καταστήματος<select value={bulk.active} disabled={!can("edit")} onChange={e=>setBulk(x=>({...x,active:e.target.value}))}><option value="KEEP">Χωρίς αλλαγή</option><option value="YES">Ενεργά</option><option value="NO">Ανενεργά</option></select></label></div><div className="ia-bulk-set">
        <label className="check"><input type="checkbox" checked={bulk.setEnabled} disabled={!can("edit")||!can("prices")} onChange={e=>setBulk(x=>({...x,setEnabled:e.target.checked,setConfirmed:false}))}/>Προσθήκη συνοδευτικού SET στα επιλεγμένα είδη</label>
        {bulk.setEnabled&&<>
          <p>Η βασική τιμή κάθε είδους διατηρείται. Το συνοδευτικό προστίθεται σε ξεχωριστή γραμμή για κάθε τεμάχιο.</p>
          <InventorySetProductPicker api={api} storeId={storeId} parentId={checked[0]} value={bulk.setRelatedProductId} disabled={loading} onChange={value=>setBulk(x=>({...x,setRelatedProductId:value,setConfirmed:false}))}/>
          <div className="ia-form-grid"><label>Ποσότητα συνοδευτικού ανά είδος<input type="number" min="0.0001" max="100" step="0.0001" value={bulk.setQuantity} onChange={e=>setBulk(x=>({...x,setQuantity:e.target.value,setConfirmed:false}))}/></label><label>Τιμή συνοδευτικού (€)<input type="number" min="0" step="0.01" value={bulk.setSalePrice} onChange={e=>setBulk(x=>({...x,setSalePrice:e.target.value,setConfirmed:false}))}/></label></div>
          <label className="check"><input type="checkbox" checked={bulk.clearPreparationFee} onChange={e=>setBulk(x=>({...x,clearPreparationFee:e.target.checked,setConfirmed:false}))}/>Αφαίρεση ίδιας ενσωματωμένης εισφοράς παρασκευής, για αποφυγή διπλής χρέωσης</label>
          <details><summary>Έλεγχος επιλεγμένων ειδών ({checked.length})</summary><ul>{data.items.filter(row=>checked.includes(row.productId)).map(row=><li key={row.productId}>{row.name} · {row.sku} · {money(row.salePrice)}</li>)}</ul></details>
          <p>Επιπλέον χρέωση ανά κύριο είδος: {money(Number(bulk.setQuantity||0)*Number(bulk.setSalePrice||0))}. Η σύνδεση απορρίπτεται αν τα κύρια είδη χρησιμοποιούνται και σε άλλο κατάστημα.</p>
          <label className="check"><input type="checkbox" checked={bulk.setConfirmed} onChange={e=>setBulk(x=>({...x,setConfirmed:e.target.checked}))}/>Επιβεβαιώνω το συνοδευτικό, την ποσότητα, την τιμή και τα επιλεγμένα είδη</label>
        </>}
      </div></>}</>}<div className="ia-modal-actions"><button onClick={()=>setModal(null)} disabled={loading}>Επιστροφή</button>{(!readOnly||staffCan("products.bulk-edit"))&&<button className="primary" onClick={applyBulk} disabled={loading}>Καταχώρηση</button>}</div></Modal>}

    {modal==="edit"&&edit?.isNew&&<InventoryNewProductCard key={edit.requestId} api={api} storeId={edit.storeId} requestId={edit.requestId} initialOptions={productDetails} taxonomy={data.taxonomy} allowOpeningStock={!operatorMode} lookupAllowed={can("lookup")} onClose={()=>{newCardGeneration.current++;setModal(null);setEdit(null);setProductDetails(null)}} onSaved={async created=>{if(cardScopeRef.current!==created.storeId)return;setModal(null);setEdit(null);setProductDetails(null);await load(1);if(cardScopeRef.current===created.storeId)setMessage(`Το νέο είδος δημιουργήθηκε · SKU ${created.sku}.`)}}/>}
    {modal==="edit"&&edit&&!edit.isNew&&<Modal wide className={editTab==="set"?"set-editor":""} title={edit.isNew?"Νέο είδος · Πλήρης καρτέλα":`Καρτέλα είδους · ${edit.draft.name}`} onClose={()=>{if(savingCardRef.current)return;newCardGeneration.current++;setModal(null);setEdit(null);setChecked([]);setSelected(null);setBulk(bulkBlank());setData({items:[],categories:[],subcategories:[],taxonomy:{categories:[],subcategories:[]},page:1,pages:1,total:0,totals:{}});setProductDetails(null);setComposition(null)}}><div className="ia-card-tabs">{[["basic","Βασικά στοιχεία"],["barcodes","Barcodes"],["suppliers","Κωδικοί προμηθευτών"],["statistics","Στατιστικά"],["purchases","Αγορές"],...(!operatorCapabilities&&(!staffCardEdit||staffCan("products.stock-package"))?[["stock-package","Συσκευασία"]]:[]),...(edit.draft.isSet?[["set","SET"]]:[]),...(edit.draft.isRecipe?[["recipe","Συνταγή"]]:[])].map(([key,label])=><button key={key} className={editTab===key?"active":""} onClick={()=>key==="set"||key==="recipe"?compositionTab(key):setEditTab(key)}>{label}</button>)}</div>{error&&<div className="ia-alert error ia-modal-error" role="alert">{error}</div>}
      {editTab==="basic"&&<><div className="ia-form-grid edit">{edit.isNew&&<div className="wide"><label>Γραμμωτός κώδικας<input value={edit.draft.barcodes[0]?.barcode||""} onChange={e=>editChange("barcodes",[{...(edit.draft.barcodes[0]||{unitMultiplier:"1",salePrice:"",name:""}),barcode:e.target.value},...edit.draft.barcodes.slice(1)])}/></label><InventoryBarcodeLookup api={api} storeId={storeId} barcode={edit.draft.barcodes[0]?.barcode||""} onApply={applyOnlineProduct} onBarcode={code=>editChange("barcodes",[{...(edit.draft.barcodes[0]||{unitMultiplier:"1",salePrice:"",name:""}),barcode:code},...edit.draft.barcodes.slice(1)])}/></div>}<label>Περιγραφή<input value={edit.draft.name} disabled={!can("edit")} onChange={e=>editChange("name",e.target.value)}/></label><label>Κωδικός / SKU<input value={edit.draft.sku} disabled={!can("edit")} onChange={e=>editChange("sku",e.target.value)}/></label><label>Κατηγορία<select value={edit.draft.categoryId} disabled={!can("edit")} onChange={e=>{const row=taxonomyCategories.find(x=>x.id===e.target.value);setEdit(x=>({...x,draft:{...x.draft,categoryId:e.target.value,categoryName:row?.name||"",subcategoryId:"",subcategoryName:""}}))}}><option value="">Χωρίς κατηγορία</option>{taxonomyCategories.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Υποκατηγορία<select value={edit.draft.subcategoryId} disabled={!can("edit")||!edit.draft.categoryId} onChange={e=>{const row=editSubcategories.find(x=>x.id===e.target.value);setEdit(x=>({...x,draft:{...x.draft,subcategoryId:e.target.value,subcategoryName:row?.name||""}}))}}><option value="">Χωρίς υποκατηγορία</option>{editSubcategories.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Εταιρεία / Brand{edit.isNew?<select value={edit.draft.productCompanyId} onChange={e=>editChange("productCompanyId",e.target.value)}><option value="">Χωρίς εταιρεία</option>{(productDetails?.brands||[]).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>:<input value={edit.draft.productCompanyName} readOnly placeholder="Χωρίς εταιρεία"/>}</label><label>Τελευταίος προμηθευτής<input value={productDetails?.latestSupplier?.supplierName ?? edit.draft.supplierName} readOnly placeholder="Χωρίς προμηθευτή"/></label><label>Μονάδα<select value={edit.draft.unit} disabled={!can("edit")} onChange={e=>editChange("unit",e.target.value)}><option value="PIECE">ΤΕΜ</option><option value="KG">KG</option><option value="LITER">L</option><option value="PACKAGE">ΣΥΣΚ.</option></select></label><label>Περιεκτικότητα<input type="number" min="0" step="0.001" value={edit.draft.capacity} disabled={!can("edit")} onChange={e=>editChange("capacity",e.target.value)}/></label><label>Τιμή αγοράς<input type="number" min="0" step="0.0001" value={edit.draft.costPrice} disabled={!can("edit")} onChange={e=>editPriceChange("costPrice",e.target.value)}/></label><label>Λιανική καταστήματος<input type="number" min="0" step="0.01" value={edit.draft.salePrice} disabled={!can("prices")} onChange={e=>editPriceChange("salePrice",e.target.value)}/></label><label>Margin % χωρίς ΦΠΑ<input type="number" max="99.99" step="0.01" value={edit.draft.margin} disabled={!can("prices")} onChange={e=>editPriceChange("margin",e.target.value)}/></label><label>Markup % χωρίς ΦΠΑ<input type="number" step="0.01" value={edit.draft.markup} disabled={!can("prices")} onChange={e=>editPriceChange("markup",e.target.value)}/></label><label>Τιμή προσωπικού<input type="number" min="0" step="0.01" value={edit.draft.staffPrice} disabled={!can("prices")} onChange={e=>editChange("staffPrice",e.target.value)}/></label><label>Τιμή delivery<input type="number" min="0" step="0.01" value={edit.draft.deliveryPrice} disabled={!can("prices")} onChange={e=>editChange("deliveryPrice",e.target.value)}/></label><label>Τμήμα ΦΠΑ<select value={edit.draft.vatDepartmentId} disabled={!can("edit")} onChange={e=>{const vat=(productDetails?.vatDepartments||[]).find(v=>v.id===e.target.value);setEdit(x=>({...x,draft:recalculateCardMetrics({...x.draft,vatDepartmentId:vat?.id||"",...(vat?{vatRate:String(Number(vat.vatRate)),vatVerified:true}:{})},x.purchaseCost)}))}}><option value="">— Επίλεξε Τμήμα ΦΠΑ —</option>{edit.draft.vatDepartmentId&&!(productDetails?.vatDepartments||[]).some(v=>v.id===edit.draft.vatDepartmentId)&&<option value={edit.draft.vatDepartmentId} disabled>Μη διαθέσιμο τμήμα — επίλεξε ενεργό</option>}{(productDetails?.vatDepartments||[]).map(v=><option key={v.id} value={v.id}>{v.description} · {Number(v.vatRate)}% · ταμειακή {v.cashRegisterDepartment??"—"}</option>)}</select></label><label>% ΦΠΑ<input type="number" value={edit.draft.vatRate} readOnly/></label><label>{edit.isNew?"Αρχικό απόθεμα":"Stock καταστήματος"}<input type="number" step="0.001" value={editStock} disabled={operatorMode} onChange={e=>setEditStock(e.target.value)}/></label><label>Ελάχιστη παραγγελία<input type="number" min="0" step="0.001" value={edit.draft.minOrderQuantity} disabled={!can("edit")} onChange={e=>editChange("minOrderQuantity",e.target.value)}/></label><label>Έκπτωση Α %<input type="number" min="0" max="100" value={edit.draft.discountA} disabled={!can("prices")} onChange={e=>editChange("discountA",e.target.value)}/></label><label>Έκπτωση Β %<input type="number" min="0" max="100" value={edit.draft.discountB} disabled={!can("prices")} onChange={e=>editChange("discountB",e.target.value)}/></label><label>Έκπτωση Γ %<input type="number" min="0" max="100" value={edit.draft.discountC} disabled={!can("prices")} onChange={e=>editChange("discountC",e.target.value)}/></label><label className="wide">Περιγραφή / Σχόλιο<input value={edit.draft.description} disabled={!can("edit")} onChange={e=>editChange("description",e.target.value)}/></label></div><div className="ia-card-switches">{[["active","Ενεργό"],["trackStock","Παρακολούθηση stock"],["negativeStockWarning","Ειδοποίηση αρνητικού stock"],["allowDiscount","Επιτρέπεται έκπτωση"],["allowPosPriceChange","Αλλαγή τιμής στο POS"],["freeSalePrice","Ελεύθερη τιμή στο POS"],["isSet","SET"],["isRecipe","Συνταγή"]].map(([key,label])=><label className="check" key={key}><input type="checkbox" checked={Boolean(edit.draft[key])} disabled={!can(["allowDiscount","allowPosPriceChange","freeSalePrice"].includes(key)?"prices":"edit")} onChange={e=>key==="isSet"||key==="isRecipe"?toggleComposition(key,e.target.checked):editChange(key,e.target.checked)}/>{label}</label>)}</div></>}
      {edit.isNew&&(editTab==="set"||editTab==="recipe")&&<p className="ia-alert">Καταχώρησε πρώτα το νέο είδος και μετά πρόσθεσε τη σύνθεσή του από την καρτέλα.</p>}
      {editTab==="stock-package"&&!edit.isNew&&<StockPackageEditor key={`${storeId}:${edit.product.id}`} api={api} storeId={storeId} productId={edit.product.id} disabled={!can("edit")}/> }
      {editTab==="set"&&!edit.isNew&&<div className="ia-composition"><div className="ia-composition-form ia-set-composition-form"><InventorySetProductPicker key={`${storeId}:${edit.product.id}`} disabled={loading||!can("edit")||!can("prices")} api={api} storeId={storeId} parentId={edit.product.id} value={setDraft.relatedProductId} onChange={relatedProductId=>setSetDraft(x=>({...x,relatedProductId}))}/><label>Ποσότητα<input disabled={!can("edit")||!can("prices")} type="number" min="0.001" step="0.001" value={setDraft.quantity} onChange={e=>setSetDraft(x=>({...x,quantity:e.target.value}))}/></label><label>Τιμή πώλησης<input disabled={!can("edit")||!can("prices")} type="number" min="0" step="0.01" value={setDraft.salePrice} placeholder="Τιμή είδους" onChange={e=>setSetDraft(x=>({...x,salePrice:e.target.value}))}/></label><button disabled={loading||!can("edit")||!can("prices")} className="primary" onClick={saveSetItem}>+ Νέα συσχέτιση</button></div><div className="ia-card-table composition"><div className="head"><span>Είδος</span><span>Ποσότητα</span><span>Τιμή πώλησης</span><span>Ενημέρωση</span><span>Χειριστής</span><span></span></div>{(composition?.setItems||[]).map(row=><div key={row.id}><b>{row.relatedName}</b><span>{qty(row.quantity)}</span><span>{money(row.salePrice??row.defaultSalePrice)}</span><span>{when(row.updatedAt)}</span><span>{row.updatedByName||"—"}</span><button disabled={loading||!can("edit")||!can("prices")} onClick={()=>deleteSetItem(row.id)}>Διαγραφή</button></div>)}</div></div>}
      {editTab==="recipe"&&!edit.isNew&&<div className="ia-composition"><div className="ia-composition-form"><InventorySetProductPicker key={`${storeId}:${edit.product.id}:recipe`} api={api} storeId={storeId} parentId={edit.product.id} label="Υλικό συνταγής · Αναζήτηση" showSalePrice={false} disabled={loading||!can("edit")} value={recipeDraft.ingredientProductId} onChange={ingredientProductId=>setRecipeDraft(x=>({...x,ingredientProductId}))}/><label>Ποσότητα συμμετοχής<input disabled={!can("edit")} type="number" min="0.001" step="0.001" value={recipeDraft.quantity} onChange={e=>setRecipeDraft(x=>({...x,quantity:e.target.value}))}/></label><label>Μονάδα μέτρησης<select disabled={!can("edit")} value={recipeDraft.unit} onChange={e=>setRecipeDraft(x=>({...x,unit:e.target.value}))}><option value="PCS">ΤΕΜ</option><option value="GR">GR</option><option value="ML">ML</option></select></label><button disabled={loading||!can("edit")} className="primary" onClick={saveRecipeItem}>+ Νέα συσχέτιση</button></div><div className="ia-card-table composition"><div className="head"><span>Σχετιζόμενο είδος</span><span>Ποσότητα συμμετοχής</span><span>Μονάδα</span><span>Stock ενημέρωση</span><span>Χειριστής</span><span></span></div>{(composition?.recipeItems||[]).map(row=><div key={row.id}><b>{row.ingredientName}</b><span>{qty(row.quantity)}</span><span>{row.unit}</span><span>{when(row.updatedAt)}</span><span>{row.updatedByName||"—"}</span><button disabled={loading||!can("edit")} onClick={()=>deleteRecipeItem(row.id)}>Διαγραφή</button></div>)}</div></div>}
      {editTab==="barcodes"&&<div className="ia-card-table"><div className="head"><span>Barcode</span><span>Συσκευασία</span><span>Τιμή τεμαχίου</span><span>Ονομασία</span><span>Ενημέρωση</span><span></span></div>{edit.draft.barcodes.map((row,index)=><div key={index}><input disabled={!can("barcodes")} value={row.barcode} onChange={e=>editChange("barcodes",edit.draft.barcodes.map((x,i)=>i===index?{...x,barcode:e.target.value}:x))}/><input disabled={!can("barcodes")} type="number" min="0.001" step="0.001" value={row.unitMultiplier} onChange={e=>editChange("barcodes",edit.draft.barcodes.map((x,i)=>i===index?{...x,unitMultiplier:e.target.value}:x))}/><input disabled={!can("barcodes")||!can("prices")} type="number" min="0" step="0.01" value={row.salePrice} onChange={e=>editChange("barcodes",edit.draft.barcodes.map((x,i)=>i===index?{...x,salePrice:e.target.value}:x))}/><input disabled={!can("barcodes")} value={row.name} onChange={e=>editChange("barcodes",edit.draft.barcodes.map((x,i)=>i===index?{...x,name:e.target.value}:x))}/><span>{when(row.updatedAt)}</span><button disabled={loading||!can("barcodes")} onClick={()=>editChange("barcodes",edit.draft.barcodes.filter((_,i)=>i!==index))}>Διαγραφή</button></div>)}<button disabled={loading||!can("barcodes")} className="ia-add-row" onClick={()=>editChange("barcodes",[...edit.draft.barcodes,{barcode:"",unitMultiplier:"1",salePrice:"",name:""}])}>+ Νέο barcode</button></div>}
      {editTab==="suppliers"&&<div className="ia-card-table suppliers editable"><div className="head"><span>Προμηθευτής</span><span>Κωδικός τιμολογίου</span><span>Τελευταία τιμή</span><span>Τελευταία αγορά</span><span></span></div>{edit.draft.supplierCodes.map((row,index)=>{const history=(productDetails?.supplierCodes||[]).find(x=>x.supplierId===row.supplierId);return <div key={`${row.supplierId}-${index}`}><select disabled={!can("edit")} value={row.supplierId} onChange={e=>editChange("supplierCodes",edit.draft.supplierCodes.map((x,i)=>i===index?{...x,supplierId:e.target.value}:x))}><option value="">Επιλογή προμηθευτή</option>{(productDetails?.suppliers||[]).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><input disabled={!can("edit")} value={row.supplierCode} placeholder="Κωδικός είδους στο τιμολόγιο" onChange={e=>editChange("supplierCodes",edit.draft.supplierCodes.map((x,i)=>i===index?{...x,supplierCode:e.target.value}:x))}/><span>{money(history?.lastCost)}</span><span>{when(history?.lastPurchaseAt)}</span><button disabled={loading||!can("edit")} onClick={()=>removeSupplierCode(index)}>Διαγραφή</button></div>})}<button disabled={loading||!can("edit")} className="ia-add-row" onClick={()=>editChange("supplierCodes",[...edit.draft.supplierCodes,{supplierId:"",supplierCode:""}])}>+ Νέος κωδικός προμηθευτή</button></div>}
      {editTab==="statistics"&&<div className="ia-stat-grid">{[["Ποσότητα πωλήσεων",qty(productDetails?.statistics?.soldQuantity)],["Συνολικός τζίρος",money(productDetails?.statistics?.salesGross)],["Τζίρος χωρίς ΦΠΑ",money(productDetails?.statistics?.salesNet)],["Απόθεμα",qty(productDetails?.statistics?.currentStock)],["Ποσότητα αγορών",qty(productDetails?.statistics?.purchaseQuantity)],["Αγορές χωρίς ΦΠΑ",money(productDetails?.statistics?.purchasesNet)],["Τελευταία πώληση",when(productDetails?.statistics?.lastSaleAt)],["Τελευταία απογραφή",when(productDetails?.statistics?.lastStocktakeAt)],["Τελευταία αλλαγή λιανικής",when(productDetails?.statistics?.lastPriceChangeAt)]].map(([label,value])=><article key={label}><small>{label}</small><b>{value}</b></article>)}</div>}
      {editTab==="purchases"&&<div className="ia-card-table purchases"><div className="head"><span>Προμηθευτής</span><span>Ημερομηνία</span><span>Παραστατικό</span><span>Ποσότητα</span><span>Καθαρή αγορά</span><span>Τιμή αγοράς</span><span>Σύνολο</span><span>ΦΠΑ</span></div>{(productDetails?.purchases||[]).map(row=><div key={row.id}><b>{row.supplierName||"—"}</b><span>{when(row.documentDate)}</span><span>{row.documentNumber||"—"}</span><span>{qty(row.quantity)}</span><span>{money(row.netAmount)}</span><span>{money(row.unitCost)}</span><span>{money(row.grossAmount)}</span><span>{qty(row.vatRate)}%</span></div>)}</div>}
      <div className="ia-modal-actions"><button onClick={()=>{if(savingCardRef.current)return;newCardGeneration.current++;setModal(null);setEdit(null);setChecked([]);setSelected(null);setBulk(bulkBlank());setData({items:[],categories:[],subcategories:[],taxonomy:{categories:[],subcategories:[]},page:1,pages:1,total:0,totals:{}});setProductDetails(null)}}>Επιστροφή</button><button hidden={reportCardView} className="primary" onClick={saveEdit} disabled={loading||(!can("edit")&&!can("prices")&&!can("barcodes"))}>{loading?"Αποθήκευση…":"Καταχώρηση"}</button></div></Modal>}

    {modal==="delivery"&&delivery&&<Modal wide title={`e‑Delivery · ${selected?.name||"Είδος"}`} onClose={()=>{setModal(null);setDelivery(null)}}><ProductDeliveryFields editable={can("edit")} pricesEditable={can("prices")} draft={delivery} onChange={(key,value)=>setDelivery(d=>({...d,[key]:value}))}/><div className="ia-modal-actions"><button onClick={()=>{setModal(null);setDelivery(null)}}>Επιστροφή</button><button className="primary" onClick={saveDelivery} disabled={loading||!can("edit")}>Καταχώρηση</button></div></Modal>}

    {preparation&&staffCan("products.preparation")&&<ProductPreparationEditor api={ownerToolApi(api,"products.preparation")} product={preparation} onClose={()=>setPreparation(null)}/>}
    {modal==="transfer"&&transfer&&selected&&<Modal title={`Μεταφορά αποθέματος · ${selected.name}`} onClose={()=>{setModal(null);setTransfer(null)}}><div className="ia-form-grid"><label>Από κατάστημα<input readOnly value={store?.name||data.store?.name||""}/></label><label>Διαθέσιμο stock<input readOnly value={qty(selected.currentStock)}/></label><label>Προς κατάστημα<select value={transfer.destinationStoreId} onChange={e=>setTransfer(x=>({...x,destinationStoreId:e.target.value}))}><option value="">Επίλεξε κατάστημα</option>{transferStores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Ποσότητα<input type="number" min="0.001" max={Number(selected.currentStock||0)} step="0.001" value={transfer.quantity} onChange={e=>setTransfer(x=>({...x,quantity:e.target.value}))}/></label><label className="wide">Αιτιολογία<textarea value={transfer.reason} onChange={e=>setTransfer(x=>({...x,reason:e.target.value}))}/></label><div className="ia-transfer-warning">Η καταχώρηση αφαιρεί από το επιλεγμένο κατάστημα και προσθέτει ακριβώς την ίδια ποσότητα στο κατάστημα προορισμού.</div></div><div className="ia-modal-actions"><button onClick={()=>{setModal(null);setTransfer(null)}}>Επιστροφή</button><button className="primary" onClick={saveTransfer} disabled={loading}>{loading?"Μεταφορά…":"Καταχώρηση μεταφοράς"}</button></div></Modal>}

    {modal==="import"&&<Modal wide title="Εισαγωγή ειδών από Excel / CSV" onClose={()=>setModal(null)}><div className="ia-import"><label>Αρχείο<input type="file" accept=".xlsx,.xls,.csv" onChange={e=>chooseImport(e.target.files?.[0]||null)}/></label><label className="check"><input type="checkbox" checked={applyStock} disabled={operatorMode} onChange={e=>setApplyStock(e.target.checked)}/>Ενημέρωση stock και στα υπάρχοντα είδη</label><button onClick={previewImport} disabled={!importFile||loading}>Προεπισκόπηση χωρίς καταχώρηση</button>{preview&&<><div className="ia-preview-summary"><b>{preview.summary.total} γραμμές</b><span>Νέα: {preview.summary.create}</span><span>Ενημέρωση: {preview.summary.update}</span><span className={preview.summary.invalid?"bad":""}>Μη έγκυρες: {preview.summary.invalid}</span></div><div className="ia-preview-table"><div className="head"><span>Γραμμή</span><span>Ενέργεια</span><span>SKU</span><span>Γραμμωτός κώδικας</span><span>Περιγραφή</span><span>Λιανική</span><span>Απόθεμα</span><span>Έλεγχος</span></div>{[...preview.rows].sort((a,b)=>(b.action==="INVALID")-(a.action==="INVALID")||a.row-b.row).slice(0,80).map(r=><div key={r.row}><span>{r.row}</span><span>{r.action}</span><span>{r.sku||"—"}</span><span>{r.barcode||"—"}</span><span>{r.name||"—"}</span><span>{money(r.salePrice)}</span><span>{r.stock===null?"—":qty(r.stock)}</span><span>{r.errors.join(", ")||"OK"}</span></div>)}</div></>}</div><div className="ia-modal-actions"><button onClick={()=>setModal(null)}>Επιστροφή</button><button className="primary" disabled={!preview||preview.summary.invalid>0||loading} onClick={runImport}>Τελική εισαγωγή</button></div></Modal>}
  </div>;
}
