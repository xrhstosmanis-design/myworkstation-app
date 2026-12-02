import AdvancedPromotionAnalytics from '../commerce/AdvancedPromotionAnalytics.jsx';
import NativePromotionAnalysis from "../commerce/NativePromotionAnalysis.jsx";
import {greeceDateTimeInput,greeceDateTimeToIso} from "../../../../shared/greece-time.mjs";
import React,{useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {Gift,Search,Tag,XCircle} from "lucide-react";

const api=async(path,options={})=>{const token=localStorage.getItem("token");const response=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}) ,...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Σφάλμα ${response.status}`);return data};
const localNow=()=>greeceDateTimeInput();

export default function PlatformPromotionCenter(){
  const [toolbar,setToolbar]=useState(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState("");
  const [catalog,setCatalog]=useState({rows:[],categories:[],subcategories:[]}),[promotionList,setPromotionList]=useState([]),[analysis,setAnalysis]=useState({items:[],totals:{}}),[targets,setTargets]=useState([]),[query,setQuery]=useState(""),[category,setCategory]=useState(""),[subcategory,setSubcategory]=useState("");
  const [products,setProducts]=useState([]),[giftProducts,setGiftProducts]=useState([]),[stores,setStores]=useState([]),[type,setType]=useState("LEAFLET"),[offerMode,setOfferMode]=useState("DISCOUNT_PERCENT"),[discount,setDiscount]=useState("10"),[discountAmount,setDiscountAmount]=useState("0.50"),[offerPrice,setOfferPrice]=useState(""),[saleQty,setSaleQty]=useState("1"),[bonusQty,setBonusQty]=useState("1"),[validFrom,setValidFrom]=useState(localNow()),[validUntil,setValidUntil]=useState("");
  const [efoodStoreIds, setEfoodStoreIds] = useState([]);
  const [analyticsOpen,setAnalyticsOpen]=useState(false);
  const [analyticsStoreId,setAnalyticsStoreId]=useState("");
  const analyticsStores=targets.flatMap(company=>(company.stores||[]).map(store=>({...store,companyName:company.name})));
  const analyticsStore=analyticsStores.find(store=>store.id===analyticsStoreId);
  const [efoodStoreId, setEfoodStoreId] = useState("");
  const efoodStores = targets.flatMap(company =>
    (company.stores || []).filter(store => efoodStoreIds.includes(store.id))
      .map(store => ({ ...store, companyName: company.name }))
  );

  async function exportEfood() {
    setError("");
    setDone("");
    setBusy(true);
    try {
      const { xlsx, exported, skipped } = await api(
        `/api/platform/master-catalog/bulk/promotions/efood-xlsx?storeId=${encodeURIComponent(efoodStoreId)}`
      );
      const bytes = Uint8Array.from(atob(xlsx), character => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "prosfores-efood.xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(`Εξήχθησαν ${exported} προσφορές efood.${skipped ? ` Προς έλεγχο: ${skipped}.` : ""}`);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(()=>{const resolve=()=>setToolbar(document.querySelector(".platform-title-actions"));resolve();const t=setInterval(resolve,500);return()=>clearInterval(t)},[]);
  const load=async()=>{setBusy(true);setError("");try{const p=new URLSearchParams();if(query.trim())p.set("q",query.trim());if(category)p.set("category",category);if(subcategory)p.set("subcategory",subcategory);const [c,t,l,a]=await Promise.all([api(`/api/platform/master-catalog/bulk/products?${p}`),api("/api/platform/master-catalog/bulk/targets"),api("/api/platform/master-catalog/bulk/promotions"),api("/api/platform/master-catalog/bulk/promotions/analysis")]);setCatalog(c);setPromotionList(l.items||[]);setTargets(t.companies||[]);setEfoodStoreIds(t.efoodStoreIds||[]);setProducts(ids=>ids.filter(id=>(c.rows||[]).some(r=>r.id===id)));setAnalysis(a)}catch(e){setError(e.message)}finally{setBusy(false)}};
  useEffect(()=>{if(open)load()},[open]);
  const toggleProduct=id=>setProducts(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);
  const toggleStore=id=>setStores(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);
  const toggleCompany=c=>{const ids=(c.stores||[]).map(s=>s.id),all=ids.length&&ids.every(id=>stores.includes(id));setStores(all?stores.filter(id=>!ids.includes(id)):[...new Set([...stores,...ids])])};
  const combinations=products.length*stores.length;
  const save=async()=>{setError("");setDone("");if(!products.length)return setError("Επίλεξε τουλάχιστον ένα προϊόν.");if(type==="GIFT"&&!giftProducts.length)return setError("Επίλεξε τα προϊόντα που επιτρέπεται να δοθούν ως δώρο.");if(!stores.length)return setError("Επίλεξε τουλάχιστον ένα κατάστημα.");if(combinations>10000)return setError("Η ενέργεια ξεπερνά τους 10.000 συνδυασμούς προϊόν × κατάστημα.");if(!window.confirm(`Να δημιουργηθεί ${type==="LEAFLET"?"προσφορά":"δώρο"} για ${products.length} προϊόντα σε ${stores.length} καταστήματα;`))return;setBusy(true);try{const r=await api("/api/platform/master-catalog/bulk/promotions",{method:"POST",body:JSON.stringify({masterProductIds:products,giftMasterProductIds:type==="GIFT"?giftProducts:[],storeIds:stores,promotionType:type,offerMode,discountPercent:Number(discount||0),discountAmount:Number(discountAmount||0),offerPrice:offerPrice===""?null:Number(offerPrice),saleQuantity:Number(saleQty||1),bonusQuantity:Number(bonusQty||0),validFrom:greeceDateTimeToIso(validFrom),validUntil:validUntil?greeceDateTimeToIso(validUntil):null,active:true})});await load();setDone(`Δημιουργήθηκαν ${r.createdPromotions} πραγματικές ${type==="LEAFLET"?"προσφορές":"ενέργειες δώρου"}. Προϊόντα: ${r.products} · Καταστήματα: ${r.stores}.`)}catch(e){setError(e.message)}finally{setBusy(false)}};
  const visibleAll=(catalog.rows||[]).length>0&&(catalog.rows||[]).every(r=>products.includes(r.id));
  const toggleVisible=()=>setProducts(visibleAll?products.filter(id=>!(catalog.rows||[]).some(r=>r.id===id)):[...new Set([...products,...(catalog.rows||[]).map(r=>r.id)])]);
  const launcher=toolbar?createPortal(<button onClick={()=>setOpen(true)}><Gift/>Προσφορές & Δώρα</button>,toolbar):null;
  return <>{launcher}{open&&<div className="platform-promo-overlay"><section className="platform-promo-modal"><header><div><small>SUPER ADMIN</small><h2>Κεντρικές Προσφορές & Δώρα</h2><p>Επίλεξε προϊόντα και ακριβώς τα καταστήματα όπου θα ισχύει η ενέργεια.</p></div><button onClick={()=>setOpen(false)}><XCircle/></button></header>{error&&<div className="pp-alert error">{error}</div>}{done&&<div className="pp-alert success">{done}</div>}
    <div className="pp-controls">
      <button type="button" aria-expanded={analyticsOpen} onClick={()=>setAnalyticsOpen(value=>!value)}>Προηγμένες αναλύσεις προσφορών</button>
    </div>
    {analyticsOpen&&<section>
      <label>Κατάστημα αναφοράς
        <select value={analyticsStoreId} onChange={event=>setAnalyticsStoreId(event.target.value)}>
          <option value="">Επιλογή καταστήματος</option>
          {analyticsStores.map(store=><option key={store.id} value={store.id}>{store.companyName} · {store.name}</option>)}
        </select>
      </label>
      {analyticsStore&&<AdvancedPromotionAnalytics key={analyticsStore.id} api={api} storeId={analyticsStore.id} storeName={analyticsStore.name}/>}
    </section>}
    <div className="pp-controls">
      <label>Κατάστημα για Excel efood
        <select value={efoodStoreId} onChange={event => setEfoodStoreId(event.target.value)}>
          <option value="">Επιλογή καταστήματος</option>
          {efoodStores.map(store => <option key={store.id} value={store.id}>{store.companyName} · {store.name}</option>)}
        </select>
      </label>
      <button type="button" onClick={exportEfood} disabled={busy || !efoodStores.some(store => store.id === efoodStoreId)}>
        Excel ενεργών προσφορών efood
      </button>
      {!busy && !efoodStores.length && <small>Δεν υπάρχουν καταστήματα με ενεργά είδη και τιμές efood.</small>}
    </div>
    <div className="pp-existing"><div className="pp-title"><b>Υπάρχουσες προσφορές</b><span>{promotionList.length}</span></div>{promotionList.slice(0,100).map(p=><div className="pp-existing-row" key={p.id}><span><b>{p.productName||"Προϊόν"}</b><small>{p.sku||"—"} · {p.promotionType==="GIFT"?"Δώρο":"Προσφορά"} · {p.companyName||"Εταιρεία"}</small></span><span>{p.offerPrice===null||p.offerPrice===undefined?"—":`${Number(p.offerPrice).toFixed(2)} €`} {p.discountPercent?`(-${Number(p.discountPercent).toFixed(2)}%)`:""}</span><span>{p.active?"Ενεργή":"Ανενεργή"}</span><small>{(p.stores||[]).map(s=>s.name).join(", ")||"Χωρίς κατάστημα"}</small></div>)}</div><NativePromotionAnalysis analysis={analysis}/><div className="pp-controls"><select value={type} onChange={e=>setType(e.target.value)}><option value="LEAFLET">Προσφορά</option><option value="GIFT">Δώρο</option></select>{type==="LEAFLET"?<><select value={offerMode} onChange={e=>setOfferMode(e.target.value)}><option value="DISCOUNT_PERCENT">Έκπτωση %</option><option value="DISCOUNT_AMOUNT">Έκπτωση ποσού</option><option value="FIXED_PRICE">Σταθερή τιμή</option></select>{offerMode==="DISCOUNT_PERCENT"?<label>Έκπτωση %<input type="number" min="0" max="100" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>:offerMode==="DISCOUNT_AMOUNT"?<label>Έκπτωση €<input type="number" min="0.01" step="0.01" value={discountAmount} onChange={e=>setDiscountAmount(e.target.value)}/></label>:<label>Τιμή προσφοράς<input type="number" min="0" step="0.01" value={offerPrice} onChange={e=>setOfferPrice(e.target.value)}/></label>}</>:<><label>Αγορά τεμαχίων<input type="number" min="1" value={saleQty} onChange={e=>setSaleQty(e.target.value)}/></label><label>Δώρο τεμαχίων<input type="number" min="1" value={bonusQty} onChange={e=>setBonusQty(e.target.value)}/></label></>}<label>Από<input lang="en-GB" type="datetime-local" value={validFrom} onChange={e=>setValidFrom(e.target.value)}/></label><label>Έως<input lang="en-GB" type="datetime-local" value={validUntil} onChange={e=>setValidUntil(e.target.value)}/></label></div>
    <div className="pp-search"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Περιγραφή, κωδικός ή barcode"/><select value={category} onChange={e=>{setCategory(e.target.value);setSubcategory("")}}><option value="">Όλες οι κατηγορίες</option>{(catalog.categories||[]).map(x=><option key={x}>{x}</option>)}</select><select value={subcategory} onChange={e=>setSubcategory(e.target.value)}><option value="">Όλες οι υποκατηγορίες</option>{(catalog.subcategories||[]).map(x=><option key={x}>{x}</option>)}</select><button onClick={load} disabled={busy}>Αναζήτηση</button></div>
    <div className="pp-grid"><div className="pp-products"><div className="pp-title"><label><input type="checkbox" checked={visibleAll} onChange={toggleVisible}/> Βασικά προϊόντα</label><b>{products.length} προϊόντα</b></div>{(catalog.rows||[]).map(r=><label className="pp-product" key={r.id}><input type="checkbox" checked={products.includes(r.id)} onChange={()=>toggleProduct(r.id)}/><span><b>{r.name}</b><small>{r.sourceCode} · {r.categoryName||"Χωρίς κατηγορία"}{r.subcategoryName?` → ${r.subcategoryName}`:""}</small></span><strong>{r.defaultRetailPrice===null?"—":`${Number(r.defaultRetailPrice).toFixed(2)} €`}</strong></label>)}</div><div className="pp-stores"><div className="pp-title"><b>Καταστήματα</b><span>{stores.length} επιλεγμένα</span></div>{targets.map(c=><div className="pp-company" key={c.id}><button type="button" onClick={()=>toggleCompany(c)}><b>{c.name}</b><small>Όλα / κανένα</small></button>{(c.stores||[]).map(s=><label key={s.id}><input type="checkbox" checked={stores.includes(s.id)} onChange={()=>toggleStore(s.id)}/><span>{s.name}<small>{s.city||""}</small></span></label>)}</div>)}</div></div>{type==="GIFT"&&<div className="pp-products" style={{marginTop:12,maxHeight:"34vh"}}><div className="pp-title"><b>Επιτρεπόμενα δώρα — μόνο αυτά θα βλέπει το POS</b><span>{giftProducts.length}</span></div>{(catalog.rows||[]).map(r=><label className="pp-product" key={`gift-${r.id}`}><input type="checkbox" checked={giftProducts.includes(r.id)} onChange={()=>setGiftProducts(current=>current.includes(r.id)?current.filter(id=>id!==r.id):[...current,r.id])}/><span><b>{r.name}</b><small>{r.sourceCode} · {r.categoryName||"Χωρίς κατηγορία"}</small></span></label>)}</div>}
    <footer><span><Tag/> {products.length} προϊόντα × {stores.length} καταστήματα = <b>{combinations}</b></span><button className="primary" onClick={save} disabled={busy||!products.length||!stores.length||combinations>10000}>{busy?"Καταχώρηση…":type==="LEAFLET"?"Δημιουργία προσφοράς":"Δημιουργία δώρου"}</button></footer>
    <style>{`.platform-promo-overlay{position:fixed;inset:0;z-index:10050;background:#081c2baa;display:grid;place-items:center;padding:20px}.platform-promo-modal{width:min(1380px,98vw);max-height:94vh;overflow:auto;background:#f5f8fa;border-radius:18px;padding:18px;color:#17384e;box-shadow:0 24px 70px #061e2d66}.platform-promo-modal>header{display:flex;justify-content:space-between;border-bottom:1px solid #d4e0e7;padding-bottom:12px}.platform-promo-modal header small{font-weight:900;color:#0f8f83}.platform-promo-modal header h2{margin:3px 0}.platform-promo-modal header p{margin:0;color:#657d89}.platform-promo-modal header button{border:0;background:#e1e9ee;border-radius:10px;width:38px;height:38px}.pp-alert{padding:11px;margin:12px 0;border-radius:10px;font-weight:800}.pp-alert.error{background:#fff0ef;color:#8f302a}.pp-alert.success{background:#eaf8f5;color:#176a60}.pp-existing,.pp-analysis{background:#fff;border:1px solid #cad9e1;border-radius:12px;margin:12px 0;max-height:28vh;overflow:auto}.pp-analysis{display:grid;gap:4px;padding:11px;color:#17384e}.pp-analysis span{font-weight:800;color:#0f8f83}.pp-analysis small{color:#718691}.pp-existing-row{display:grid;grid-template-columns:1.2fr .7fr .5fr 1.4fr;gap:10px;padding:9px 11px;border-bottom:1px solid #e3eaee;align-items:center}.pp-existing-row span{display:grid}.pp-existing-row small{color:#718691;font-size:11px}.pp-controls{display:grid;grid-template-columns:repeat(6,minmax(120px,1fr));gap:9px;margin:13px 0}.pp-controls label{display:grid;gap:4px;font-size:12px;font-weight:800}.pp-controls input,.pp-controls select,.pp-search input,.pp-search select{border:1px solid #bfd0da;border-radius:8px;padding:9px;background:#fff}.pp-controls>select{min-height:40px}.pp-search{display:grid;grid-template-columns:auto 1.4fr .8fr .8fr auto;gap:8px;align-items:center}.pp-search svg{width:18px}.pp-search button,.pp-company button{border:0;border-radius:8px;padding:9px 12px;background:#0f2f4a;color:#fff;font-weight:800}.pp-grid{display:grid;grid-template-columns:1.4fr .8fr;gap:12px;margin-top:12px}.pp-products,.pp-stores{background:#fff;border:1px solid #cad9e1;border-radius:12px;max-height:48vh;overflow:auto}.pp-title{position:sticky;top:0;background:#0f2f4a;color:#fff;padding:10px;display:flex;justify-content:space-between;z-index:1}.pp-product{display:grid;grid-template-columns:auto 1fr auto;gap:9px;align-items:center;padding:9px 11px;border-bottom:1px solid #e3eaee}.pp-product span,.pp-company label span{display:grid}.pp-product small,.pp-company small{color:#718691;font-size:11px}.pp-company{border-bottom:1px solid #e3eaee;padding:8px}.pp-company>button{width:100%;display:flex;justify-content:space-between;background:#e8f2f5;color:#17384e}.pp-company label{display:flex;gap:8px;padding:8px}.platform-promo-modal footer{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:12px;border-top:1px solid #d4e0e7}.platform-promo-modal footer span{display:flex;align-items:center;gap:6px}.platform-promo-modal footer .primary{border:0;border-radius:10px;padding:12px 18px;background:#0f8f83;color:#fff;font-weight:900}@media(max-width:900px){.pp-controls{grid-template-columns:repeat(2,1fr)}.pp-grid{grid-template-columns:1fr}.pp-search{grid-template-columns:1fr}.pp-search svg{display:none}}`}</style>
  </section></div>}</>;
}
