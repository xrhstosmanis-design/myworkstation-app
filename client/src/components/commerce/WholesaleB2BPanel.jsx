import React,{useEffect,useRef,useState} from "react";
import WholesalePortalAdmin from "./WholesalePortalAdmin.jsx";
import WholesaleSalesAssignments from "./WholesaleSalesAssignments.jsx";

export default function WholesaleB2BPanel(props){
 return props.readOnly?<WholesaleOrderReadView {...props}/>:<WholesaleB2BEditable {...props}/>;
}

function WholesaleB2BEditable({api,stores=[],activeStoreId="",onSubmissionLockChange,suspended=false,onlyTabs=null}){
  const shows=key=>!onlyTabs||onlyTabs.includes(key);
  const [submissionLocked,setSubmissionLocked]=useState(false);
  const [tab,setTab]=useState(onlyTabs?.[0]||"customers"),[customers,setCustomers]=useState([]),[lists,setLists]=useState([]),[error,setError]=useState("");
  const [selectedList,setSelectedList]=useState(""),[productQuery,setProductQuery]=useState(""),[products,setProducts]=useState([]);
  const [tiers,setTiers]=useState([]),[tierTotal,setTierTotal]=useState(0),[tierPage,setTierPage]=useState(1),[tierRefresh,setTierRefresh]=useState(0),[tiersLoading,setTiersLoading]=useState(false),[tiersError,setTiersError]=useState("");
  const [assigningCustomers,setAssigningCustomers]=useState([]);
  const mounted=useRef(false),loadGeneration=useRef(0),pendingAssignments=useRef(new Set()),tierGeneration=useRef(0),selectedListRef=useRef(selectedList);
  selectedListRef.current=selectedList;
  const load=async()=>{const generation=++loadGeneration.current;try{setError("");const [c,p]=await Promise.all([api("/api/wholesale/customers"),api("/api/wholesale/price-lists")]);if(!mounted.current||generation!==loadGeneration.current)return;setCustomers(c.items||[]);setLists(p.items||[]);setSelectedList(current=>current||p.items?.[0]?.id||"")}catch(e){if(mounted.current&&generation===loadGeneration.current)setError(e.message)}};
  useEffect(()=>{mounted.current=true;load();return()=>{mounted.current=false;loadGeneration.current++;tierGeneration.current++}},[]);
  useEffect(()=>{
    const generation=++tierGeneration.current;
    let cancelled=false;
    setTiers([]);setTierTotal(0);setTiersError("");
    if(!selectedList){setTiersLoading(false);return()=>{cancelled=true}};
    setTiersLoading(true);
    const q=new URLSearchParams({page:String(tierPage),pageSize:"50"});
    api("/api/wholesale/price-lists/"+encodeURIComponent(selectedList)+"/products?"+q).then(data=>{
      if(cancelled||!mounted.current||generation!==tierGeneration.current)return;
      setTiers(data.items||[]);setTierTotal(Number(data.total||0));setTiersLoading(false);
    }).catch(e=>{if(cancelled||!mounted.current||generation!==tierGeneration.current)return;setTiersError(e.message);setTiersLoading(false)});
    return()=>{cancelled=true};
  },[api,selectedList,tierPage,tierRefresh]);
  const selectList=value=>{selectedListRef.current=value;tierGeneration.current++;setSelectedList(value);setTierPage(1)};
  const addCustomer=async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);try{await api("/api/wholesale/customers",{method:"POST",body:JSON.stringify({name:f.get("name"),code:f.get("code")||null,taxId:f.get("taxId")||null,creditLimit:Number(f.get("creditLimit")||0),paymentTermsDays:Number(f.get("paymentTermsDays")||0),active:true})});if(!mounted.current)return;form.reset();await load()}catch(x){if(mounted.current)setError(x.message)}};
  const addList=async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);try{await api("/api/wholesale/price-lists",{method:"POST",body:JSON.stringify({code:f.get("code"),name:f.get("name"),discountPercent:Number(f.get("discountPercent")||0),active:true})});if(!mounted.current)return;form.reset();await load()}catch(x){if(mounted.current)setError(x.message)}};
  const searchProducts=async()=>{try{const q=new URLSearchParams({q:productQuery,page:"1",pageSize:"50"});const data=await api("/api/price-catalog/products?"+q);if(mounted.current)setProducts(data.items||[])}catch(x){if(mounted.current)setError(x.message)}};
  const saveTier=async(productId,form)=>{if(!selectedList)return setError("Επίλεξε πρώτα τιμοκατάλογο.");const listId=selectedList,f=new FormData(form),priceBasis=String(f.get("priceBasis")||"");if(f.get("unitPrice")!==""&&!priceBasis)return setError("Επίλεξε αν η τιμή είναι χωρίς ή με ΦΠΑ.");try{await api("/api/wholesale/price-lists/"+encodeURIComponent(listId)+"/products",{method:"PUT",body:JSON.stringify({productId,...(priceBasis?{priceBasis}:{}),minimumQuantity:Number(f.get("minimumQuantity")||1),unitPrice:f.get("unitPrice")===""?null:Number(f.get("unitPrice")),discountPercent:f.get("discountPercent")===""?null:Number(f.get("discountPercent"))})});if(!mounted.current||selectedListRef.current!==listId)return;form.reset();setError("");setTierPage(1);setTierRefresh(value=>value+1)}catch(x){if(mounted.current&&selectedListRef.current===listId)setError(x.message)}};
  const assignList=async(customerId,priceListId)=>{if(pendingAssignments.current.has(customerId))return;pendingAssignments.current.add(customerId);setAssigningCustomers([...pendingAssignments.current]);try{await api("/api/wholesale/customers/"+encodeURIComponent(customerId)+"/price-list",{method:"PUT",body:JSON.stringify({priceListId:priceListId||null})});if(mounted.current)await load()}catch(x){if(mounted.current)setError(x.message)}finally{pendingAssignments.current.delete(customerId);if(mounted.current)setAssigningCustomers([...pendingAssignments.current])}};
  const classifyTier=async(tier,priceBasis)=>{if(!priceBasis)return;const listId=selectedList;try{await api("/api/wholesale/price-lists/"+encodeURIComponent(listId)+"/products/"+encodeURIComponent(tier.id)+"/price-basis",{method:"PUT",body:JSON.stringify({priceBasis,expectedVersion:tier.version})});if(mounted.current&&selectedListRef.current===listId)setTierRefresh(value=>value+1)}catch(x){if(mounted.current&&selectedListRef.current===listId){setError(x.status===409?"Η τιμή άλλαξε. Ανανεώθηκε ο τιμοκατάλογος· έλεγξε ξανά πριν ορίσεις ΦΠΑ.":x.message);setTierRefresh(value=>value+1)}}};
  const submissionLock=value=>{setSubmissionLocked(value);onSubmissionLockChange?.(value)};
  return <section className="wholesale-b2b-panel">
    {!suspended&&<><div className="wholesale-head"><div><h2>Χονδρική / B2B</h2><p>Πελάτες χονδρικής και ειδικοί τιμοκατάλογοι, χωρίς αλλαγή στις τιμές λιανικής.</p></div></div>
    <div className="wholesale-tabs" style={onlyTabs?.length===1?{display:"none"}:undefined}><button style={shows("customers")?undefined:{display:"none"}} disabled={submissionLocked} className={tab==="customers"?"active":""} onClick={()=>setTab("customers")}>Πελάτες</button><button style={shows("prices")?undefined:{display:"none"}} disabled={submissionLocked} className={tab==="prices"?"active":""} onClick={()=>setTab("prices")}>Τιμοκατάλογοι</button><button style={shows("orders")?undefined:{display:"none"}} disabled={submissionLocked} className={tab==="orders"?"active":""} onClick={()=>setTab("orders")}>Παραγγελίες</button><button style={shows("portal")?undefined:{display:"none"}} disabled={submissionLocked} className={tab==="portal"?"active":""} onClick={()=>setTab("portal")}>Site πελατών</button><button style={shows("sellers")?undefined:{display:"none"}} disabled={submissionLocked} className={tab==="sellers"?"active":""} onClick={()=>setTab("sellers")}>Αναθέσεις πωλητών</button></div>
    {error&&<div className="wholesale-error">{error}</div>}
    {(tab==="customers"||tab==="prices")&&(tab==="customers"?<><form className="wholesale-form" onSubmit={addCustomer}><input name="code" placeholder="Κωδικός πελάτη"/><input name="name" placeholder="Επωνυμία" required/><input name="taxId" placeholder="ΑΦΜ"/><input name="creditLimit" type="number" min="0" step="0.01" placeholder="Πιστωτικό όριο €"/><input name="paymentTermsDays" type="number" min="0" placeholder="Ημέρες πίστωσης"/><button>Νέος πελάτης</button></form><div className="wholesale-table"><div className="wholesale-row wholesale-customer-row wholesale-th"><span>Κωδικός</span><span>Επωνυμία</span><span>ΑΦΜ</span><span>Όριο</span><span>Πίστωση</span><span>Τιμοκατάλογος</span></div>{customers.map(row=><div className="wholesale-row wholesale-customer-row" key={row.id}><span>{row.code||"—"}</span><span><b>{row.name}</b></span><span>{row.taxId||"—"}</span><span>{Number(row.creditLimit||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"})}</span><span>{row.paymentTermsDays||0} ημέρες</span><select disabled={assigningCustomers.includes(row.id)} aria-label={"Τιμοκατάλογος · "+row.name} value={row.priceListId||""} onChange={e=>assignList(row.id,e.target.value)}><option value="">Χωρίς τιμοκατάλογο</option>{lists.map(list=><option key={list.id} value={list.id}>{list.name}</option>)}</select></div>)}</div></>:<><form className="wholesale-form wholesale-list-form" onSubmit={addList}><input name="code" placeholder="Κωδικός π.χ. B2B-A" required/><input name="name" placeholder="Όνομα τιμοκαταλόγου" required/><input name="discountPercent" type="number" min="0" max="100" step="0.01" placeholder="Βασική έκπτωση %"/><button>Νέος τιμοκατάλογος</button></form><div className="wholesale-price-editor"><label>Τιμοκατάλογος<select value={selectedList} onChange={e=>selectList(e.target.value)}><option value="">Επίλεξε</option>{lists.map(list=><option key={list.id} value={list.id}>{list.code} · {list.name}</option>)}</select></label><div className="wholesale-search"><input value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="Αναζήτηση προϊόντος"/><button type="button" onClick={searchProducts}>Αναζήτηση</button></div></div><section className="wholesale-saved-tiers" aria-label="Αποθηκευμένες τιμές" aria-busy={tiersLoading}>
      <div className="wholesale-tier-heading"><h3>Αποθηκευμένες τιμές</h3>{selectedList&&<span>{tierTotal} εγγραφές</span>}</div>
      {!selectedList?<p>Επίλεξε τιμοκατάλογο για να δεις τις αποθηκευμένες τιμές.</p>:tiersLoading?<p role="status">Φόρτωση αποθηκευμένων τιμών…</p>:tiersError?<div className="wholesale-error" role="alert">{tiersError}<button type="button" onClick={()=>setTierRefresh(value=>value+1)}>Επανάληψη</button></div>:tiers.length===0?<p>Δεν υπάρχουν αποθηκευμένες τιμές σε αυτόν τον τιμοκατάλογο.</p>:<><div className="wholesale-tier-scroll"><table><thead><tr><th scope="col">Προϊόν</th><th scope="col">SKU</th><th scope="col">Από ποσότητα</th><th scope="col">Τιμή €/τεμ.</th><th scope="col">Έκπτωση %</th><th scope="col">Βάση ΦΠΑ</th></tr></thead><tbody>{tiers.map(tier=><tr key={tier.id}><td>{tier.name}</td><td>{tier.sku||"—"}</td><td>{Number(tier.minimumQuantity).toLocaleString("el-GR",{maximumFractionDigits:4})}</td><td>{tier.unitPrice==null?"—":Number(tier.unitPrice).toLocaleString("el-GR",{minimumFractionDigits:2,maximumFractionDigits:4})}</td><td>{tier.discountPercent==null?"—":Number(tier.discountPercent).toLocaleString("el-GR",{maximumFractionDigits:3})}</td><td>{tier.priceBasis==="NET"?"Χωρίς ΦΠΑ":tier.priceBasis==="GROSS"?"Με ΦΠΑ":"Χρειάζεται ορισμός ΦΠΑ"}<select aria-label={"Ορισμός ΦΠΑ · "+tier.name} value="" onChange={e=>classifyTier(tier,e.target.value)}><option value="">Ορισμός βάσης</option><option value="NET">Χωρίς ΦΠΑ</option><option value="GROSS">Με ΦΠΑ</option></select></td></tr>)}</tbody></table></div><nav className="wholesale-tier-pages" aria-label="Σελίδες αποθηκευμένων τιμών"><button type="button" disabled={tierPage<=1} onClick={()=>setTierPage(value=>value-1)}>Προηγούμενη</button><span>Σελίδα {tierPage} από {Math.max(1,Math.ceil(tierTotal/50))}</span><button type="button" disabled={tierPage*50>=tierTotal} onClick={()=>setTierPage(value=>value+1)}>Επόμενη</button></nav></>}
    </section><div className="wholesale-products">{products.map(product=><article key={product.id}><div><b>{product.name}</b><small>{product.sku||"Χωρίς SKU"} · Λιανική {Number(product.salePrice||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"})}</small></div><form onSubmit={e=>{e.preventDefault();saveTier(product.id,e.currentTarget)}}><input name="minimumQuantity" type="number" min="0.0001" step="0.0001" defaultValue="1" title="Από ποσότητα"/><input name="unitPrice" type="number" min="0" step="0.0001" placeholder="Τιμή €/τεμ."/><input name="discountPercent" type="number" min="0" max="100" step="0.001" placeholder="ή Έκπτωση %"/><select name="priceBasis" aria-label="Βάση ΦΠΑ τιμής"><option value="">Επίλεξε βάση ΦΠΑ</option><option value="NET">Χωρίς ΦΠΑ</option><option value="GROSS">Με ΦΠΑ</option></select><button>Αποθήκευση</button></form></article>)}</div><div className="wholesale-table"><div className="wholesale-row wholesale-list-row wholesale-th"><span>Κωδικός</span><span>Τιμοκατάλογος</span><span>Βασική έκπτωση</span></div>{lists.map(row=><div className="wholesale-row wholesale-list-row" key={row.id}><span>{row.code}</span><span><b>{row.name}</b></span><span>{Number(row.discountPercent||0).toLocaleString("el-GR")}%</span></div>)}</div></>)}
    {tab==="sellers"&&<WholesaleSalesAssignments api={api} customers={customers} stores={stores} activeStoreId={activeStoreId}/>}
    {tab==="portal"&&<WholesalePortalAdmin api={api} customers={customers} stores={stores} activeStoreId={activeStoreId}/>}
    </>}
    <div hidden={suspended||tab!=="orders"}><WholesaleOrders suspended={suspended} api={api} stores={stores} activeStoreId={activeStoreId} customers={customers} active={tab==="orders"} onLock={submissionLock}/></div>
  </section>;
}

const decimalQuantity=value=>/^\d{1,10}(?:\.\d{1,4})?$/.test(value)&&Number(value)>0;
const amount=value=>{const text=String(value??""),match=/^(\d+)(?:\.(\d{1,2}))?$/.exec(text);return match?BigInt(match[1]).toLocaleString("el-GR")+","+(match[2]||"").padEnd(2,"0"):"—"};
function WholesaleOrders({api,stores,activeStoreId,customers,active,onLock,suspended=false}){
  const allowed=id=>Boolean(id&&stores.some(store=>store.id===id&&store.active!==false));
  const [storeId,setStoreId]=useState(()=>allowed(activeStoreId)?activeStoreId:""),[customerId,setCustomerId]=useState(""),[query,setQuery]=useState(""),[results,setResults]=useState([]),[cart,setCart]=useState([]),[notes,setNotes]=useState("");
  const [quote,setQuote]=useState(null),[error,setError]=useState(""),[quoting,setQuoting]=useState(false),[searching,setSearching]=useState(false),[phase,setPhase]=useState("idle"),[ack,setAck]=useState(null);
  const [orders,setOrders]=useState([]),[total,setTotal]=useState(0),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(false),[listError,setListError]=useState(""),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState("");
  const live=useRef(true),generation=useRef(0),searchGeneration=useRef(0),listGeneration=useRef(0),detailGeneration=useRef(0),frozen=useRef(null),uncertain=useRef(false),busy=useRef(false),scope=useRef(storeId),lockCallback=useRef(onLock);
  lockCallback.current=onLock;scope.current=storeId;
  const locked=phase==="pending"||phase==="uncertain",validStore=allowed(storeId);
  const invalidate=()=>{generation.current++;searchGeneration.current++;setQuote(null);setQuoting(false);setSearching(false);setResults([]);setError("");setAck(null)};
  const changeStore=value=>{if(frozen.current)return;invalidate();listGeneration.current++;detailGeneration.current++;setStoreId(value);scope.current=value;setCart([]);setDetail(null);setOrders([]);setPage(1)};
  useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;searchGeneration.current++;listGeneration.current++;detailGeneration.current++}},[]);
  useEffect(()=>{if(!frozen.current)changeStore(allowed(activeStoreId)?activeStoreId:"")},[activeStoreId]);
  useEffect(()=>{if(!validStore&&!frozen.current){generation.current++;searchGeneration.current++;setQuote(null);setQuoting(false);setResults([]);setOrders([]);setDetail(null)}},[validStore]);
  useEffect(()=>{if(!locked)return;const warn=event=>{event.preventDefault();event.returnValue=""};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn)},[locked]);
  useEffect(()=>{
    const serial=++listGeneration.current;let cancelled=false;
    setOrders([]);setTotal(0);setListError("");setLoading(false);
    if(suspended||!active||!validStore)return;
    setLoading(true);const q=new URLSearchParams({storeId,page:String(page),pageSize:"50"});
    api("/api/wholesale/orders?"+q).then(data=>{if(cancelled||!live.current||serial!==listGeneration.current)return;setOrders(data.items||[]);setTotal(Number(data.total||0));setLoading(false)}).catch(e=>{if(cancelled||!live.current||serial!==listGeneration.current)return;setListError(e.message);setLoading(false)});
    return()=>{cancelled=true};
  },[api,active,storeId,validStore,page,refresh,suspended]);
  const changeCustomer=value=>{if(frozen.current)return;invalidate();setCustomerId(value)};
  const editCart=next=>{if(frozen.current)return;invalidate();setCart(next)};
  const search=async()=>{if(!validStore||frozen.current)return;const serial=++searchGeneration.current;setSearching(true);setError("");setResults([]);try{const q=new URLSearchParams({q:query,storeId,page:"1",pageSize:"50"}),data=await api("/api/wholesale/products?"+q);if(live.current&&serial===searchGeneration.current){setResults(data.items||[]);setSearching(false)}}catch(e){if(live.current&&serial===searchGeneration.current){setError(e.message);setSearching(false)}}};
  const requestQuote=async()=>{if(!validStore||!customerId||!cart.length||cart.some(item=>!decimalQuantity(item.quantity))||frozen.current)return;const serial=++generation.current;setQuote(null);setQuoting(true);setError("");try{const data=await api("/api/wholesale/quotes",{method:"POST",body:JSON.stringify({customerId,storeId,items:cart.map(({productId,quantity})=>({productId,quantity}))})});if(live.current&&serial===generation.current){setQuote(data);setQuoting(false)}}catch(e){if(live.current&&serial===generation.current){setError(e.message);setQuoting(false)}}};
  const send=async()=>{
    if(busy.current)return;
    if(!frozen.current){if(!quote||!validStore)return;frozen.current=JSON.stringify({clientOrderId:crypto.randomUUID(),customerId,storeId,items:cart.map(({productId,quantity})=>({productId,quantity})),quoteId:quote.quoteId,notes});}
    busy.current=true;setPhase("pending");lockCallback.current?.(true);setError("");
    try{const response=await api("/api/wholesale/orders",{method:"POST",body:frozen.current});if(!live.current)return;
      const expected=JSON.parse(frozen.current);if(!response?.orderId||response.status!=="SUBMITTED"||response.order?.id!==response.orderId||response.order?.clientOrderId!==expected.clientOrderId||response.order?.storeId!==expected.storeId||response.order?.customerId!==expected.customerId)throw new Error("Δεν επιβεβαιώθηκε η παραγγελία.");
      frozen.current=null;uncertain.current=false;setPhase("idle");lockCallback.current?.(false);setAck(response);setQuote(null);setCart([]);setNotes("");setPage(1);setRefresh(value=>value+1);
    }catch(e){if(!live.current)return;const definitive=(!uncertain.current&&Number(e.status)===400)||(Number(e.status)===409&&e.code==="PRICE_CHANGED");
      if(definitive){frozen.current=null;uncertain.current=false;setPhase("idle");lockCallback.current?.(false);setQuote(null);setError(e.code==="PRICE_CHANGED"?"Οι τιμές άλλαξαν. Ζήτησε νέο υπολογισμό πριν υποβάλεις.":e.message)}else{uncertain.current=true;setPhase("uncertain");setError("Η έκβαση δεν έχει επιβεβαιωθεί. Επανάλαβε το ίδιο αίτημα για να ελεγχθεί η καταχώρηση.")}
    }finally{busy.current=false}
  };
  const openOrder=async id=>{const serial=++detailGeneration.current,selected=storeId;setDetail(null);setDetailError("");try{const data=await api("/api/wholesale/orders/"+encodeURIComponent(id)+"?"+new URLSearchParams({storeId:selected}));if(live.current&&serial===detailGeneration.current&&scope.current===selected)setDetail(data.order)}catch(e){if(live.current&&serial===detailGeneration.current&&scope.current===selected)setDetailError(e.message)}};
  // Keep the submission refs mounted while removing private views from the DOM.
  if(suspended)return null;
  return <section className="wholesale-orders" aria-label="Παραγγελίες χονδρικής">
    <h3>Νέα παραγγελία προς έγκριση</h3><p>Η υποβολή καταχωρίζει αίτημα. Δεν εκδίδεται παραστατικό και δεν μεταβάλλονται απόθεμα ή πληρωμές.</p>
    {locked&&<div role="status" className="wholesale-order-lock">{phase==="pending"?"Αναμονή επιβεβαίωσης παραγγελίας…":"Εκκρεμεί επιβεβαίωση. Η παραγγελία παραμένει κλειδωμένη για ασφαλή επανάληψη του ίδιου αιτήματος."} Δεν υποστηρίζεται ανάκτηση μετά από κλείσιμο ή επαναφόρτωση της σελίδας.</div>}
    <fieldset disabled={locked} className="wholesale-order-fields"><label>Κατάστημα<select aria-label="Κατάστημα παραγγελίας" value={validStore?storeId:""} onChange={e=>changeStore(e.target.value)}><option value="">Επίλεξε κατάστημα</option>{stores.filter(store=>store.active!==false).map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label><label>Πελάτης<select aria-label="Πελάτης παραγγελίας" value={customerId} onChange={e=>changeCustomer(e.target.value)}><option value="">Επίλεξε πελάτη</option>{customers.filter(customer=>customer.active!==false).map(customer=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label></fieldset>
    {!validStore&&<p role="status">Επίλεξε έγκυρο κατάστημα για προϊόντα και παραγγελίες.</p>}
    <fieldset disabled={locked||!validStore} className="wholesale-order-fields"><label>Αναζήτηση προϊόντος<input aria-label="Αναζήτηση προϊόντος παραγγελίας" value={query} onChange={e=>{setQuery(e.target.value);searchGeneration.current++;setResults([]);setSearching(false)}}/></label><button type="button" onClick={search} disabled={searching}>{searching?"Αναζήτηση…":"Εύρεση προϊόντων"}</button><div className="wholesale-order-results">{results.map(product=><button type="button" key={product.id} onClick={()=>{if(!cart.some(item=>item.productId===product.id))editCart([...cart,{productId:product.id,name:product.name,unit:product.unit,quantity:"1"}])}} disabled={cart.some(item=>item.productId===product.id)}>Προσθήκη · {product.name} ({product.unit})</button>)}</div></fieldset>
    <fieldset disabled={locked} className="wholesale-order-cart"><legend>Είδη παραγγελίας · βασική μονάδα προϊόντος</legend>{cart.length===0?<p>Δεν έχουν προστεθεί είδη.</p>:cart.map(item=><div key={item.productId}><span>{item.name} · {item.unit}</span><label>Ποσότητα<input aria-label={"Ποσότητα · "+item.name} inputMode="decimal" value={item.quantity} onChange={e=>editCart(cart.map(row=>row.productId===item.productId?{...row,quantity:e.target.value}:row))}/></label><button type="button" onClick={()=>editCart(cart.filter(row=>row.productId!==item.productId))}>Αφαίρεση · {item.name}</button>{!decimalQuantity(item.quantity)&&<span role="alert">Βάλε θετική ποσότητα με έως 4 δεκαδικά, με τελεία.</span>}</div>)}<label>Σημειώσεις<textarea aria-label="Σημειώσεις παραγγελίας" maxLength={2000} value={notes} onChange={e=>{generation.current++;setQuote(null);setQuoting(false);setNotes(e.target.value)}}/></label><button type="button" disabled={!validStore||!customerId||!cart.length||cart.some(item=>!decimalQuantity(item.quantity))||quoting} onClick={requestQuote}>{quoting?"Υπολογισμός…":"Υπολογισμός τιμών"}</button></fieldset>
    {error&&<div className="wholesale-error" role="alert">{error}</div>}
    {quote&&validStore&&!locked&&<section className="wholesale-order-quote" aria-label="Υπολογισμός παραγγελίας"><h4>Υπολογισμός · {quote.customerName}</h4><OrderSnapshot snapshot={quote}/><p>Δεν έχει γίνει έλεγχος πίστωσης. Η διαθεσιμότητα δεν αποτελεί δέσμευση αποθέματος.</p><button type="button" onClick={send}>Υποβολή προς έγκριση</button></section>}
    {phase==="uncertain"&&<button type="button" onClick={send}>Επανάληψη ίδιου αιτήματος</button>}
    {ack&&<p role="status">Προς έγκριση · {ack.orderId}{ack.replayed?" · Επιβεβαιώθηκε η αρχική καταχώρηση":""}</p>}
    <WholesaleOrderHistory validStore={validStore} loading={loading} listError={listError} orders={orders} total={total} page={page} onRefresh={()=>setRefresh(value=>value+1)} onPrevious={()=>setPage(value=>value-1)} onNext={()=>setPage(value=>value+1)} openOrder={openOrder} detail={detail} detailError={detailError}/>

  </section>;
}
function OrderSnapshot({snapshot}){return <><div className="wholesale-tier-scroll"><table><thead><tr><th>Προϊόν</th><th>Ποσότητα</th><th>Καθαρή αξία</th><th>ΦΠΑ</th><th>Σύνολο</th></tr></thead><tbody>{(snapshot?.items||[]).map(item=><tr key={item.productId}><td>{item.name}</td><td>{item.quantity} {item.unit}</td><td>{amount(item.netTotal)} €</td><td>{amount(item.vatTotal)} €</td><td>{amount(item.grossTotal)} €</td></tr>)}</tbody></table></div><p className="wholesale-order-totals">Καθαρή αξία {amount(snapshot?.totals?.net)} € · ΦΠΑ {amount(snapshot?.totals?.vat)} € · Σύνολο {amount(snapshot?.totals?.gross)} €</p></>}

function WholesaleOrderHistory({validStore,loading,listError,orders,total,page,onRefresh,onPrevious,onNext,openOrder,detail,detailError}){return <>
    <section aria-label="Καταχωρισμένες παραγγελίες"><h3>Παραγγελίες καταστήματος</h3>{!validStore?null:loading?<p role="status">Φόρτωση παραγγελιών…</p>:listError?<div role="alert">{listError}<button type="button" onClick={onRefresh}>Επανάληψη φόρτωσης</button></div>:validStore&&orders.length===0?<p>Δεν υπάρχουν παραγγελίες.</p>:orders.map(order=><button type="button" className="wholesale-order-list-row" key={order.id} onClick={()=>openOrder(order.id)}>{order.snapshot?.customerName||order.customerId} · {order.status==="SUBMITTED"?"Προς έγκριση":order.status} · {amount(order.grossTotal)} € · {order.id}</button>)}{validStore&&total>50&&<nav><button type="button" disabled={page<=1||loading} onClick={onPrevious}>Προηγούμενες παραγγελίες</button><span>Σελίδα {page}</span><button type="button" disabled={page*50>=total||loading} onClick={onNext}>Επόμενες παραγγελίες</button></nav>}</section>
    {detailError&&<div role="alert">{detailError}</div>}{detail&&validStore&&<section aria-label="Λεπτομέρειες παραγγελίας"><h3>Προς έγκριση · {detail.id}</h3><p>{detail.snapshot?.customerName} · {detail.createdAt}</p><OrderSnapshot snapshot={detail.snapshot}/>{detail.notes&&<p>{detail.notes}</p>}</section>}
</>}
function WholesaleOrderReadView({api,companyId,stores=[],activeStoreId=''}){
 const [page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[result,setResult]=useState(null),[loadedScope,setLoadedScope]=useState(''),[detail,setDetail]=useState(null),[detailScope,setDetailScope]=useState(''),[loading,setLoading]=useState(false),[listError,setListError]=useState(''),[detailError,setDetailError]=useState('');
 const sequence=useRef(0),detailSequence=useRef(0),currentScope=useRef('');
 const scope=JSON.stringify([companyId,activeStoreId,page,refresh]);currentScope.current=scope;
 const validStore=Boolean(activeStoreId&&stores.some(store=>store.id===activeStoreId&&store.active!==false));
 const orders=loadedScope===scope?result?.items||[]:[],total=loadedScope===scope?result?.total||0:0;
 const visibleDetail=detailScope===scope?detail:null;
 const validOrder=order=>order?.companyId===companyId&&order.storeId===activeStoreId&&order.snapshot?.storeId===activeStoreId;
 useEffect(()=>{setPage(1)},[activeStoreId,companyId]);
 useEffect(()=>{
  const current=++sequence.current,own=scope;detailSequence.current++;setResult(null);setLoadedScope('');setDetail(null);setDetailScope('');setListError('');setDetailError('');setLoading(validStore);
  if(!validStore)return;
  const query=new URLSearchParams({storeId:activeStoreId,page:String(page),pageSize:'50'});
  api('/api/wholesale/orders?'+query).then(value=>{
   if(current!==sequence.current||own!==currentScope.current)return;
   if(value?.companyId!==companyId||value.storeId!==activeStoreId||!Array.isArray(value.items)||value.items.some(order=>!validOrder(order))||Number(value.page)!==page||Number(value.pageSize)!==50)throw Error('Δεν επιβεβαιώθηκε το κατάστημα των παραγγελιών χονδρικής.');
   setResult(value);setLoadedScope(own);
  }).catch(e=>{if(current===sequence.current&&own===currentScope.current)setListError(e.message)}).finally(()=>{if(current===sequence.current&&own===currentScope.current)setLoading(false)});
  return()=>{sequence.current++;detailSequence.current++};
 },[api,scope,validStore]);
 const openOrder=async id=>{
  const current=++detailSequence.current,own=scope;setDetail(null);setDetailScope('');setDetailError('');
  try{
   const value=await api('/api/wholesale/orders/'+encodeURIComponent(id)+'?'+new URLSearchParams({storeId:activeStoreId}));
   if(current!==detailSequence.current||own!==currentScope.current)return;
   if(value?.companyId!==companyId||value.storeId!==activeStoreId||value.order?.id!==id||!validOrder(value.order))throw Error('Δεν επιβεβαιώθηκε η παραγγελία χονδρικής του καταστήματος.');
   setDetail(value.order);setDetailScope(own);
  }catch(e){if(current===detailSequence.current&&own===currentScope.current){setDetail(null);setResult(null);setLoadedScope('');setDetailError(e.message)}}
 };
 return <section className="wholesale-b2b-panel"><div className="wholesale-head"><div><h2>Χονδρική / B2B · Παραγγελίες</h2><p>{stores.find(store=>store.id===activeStoreId)?.name||activeStoreId}</p></div><button type="button" disabled={loading||!validStore} onClick={()=>setRefresh(value=>value+1)}>Ανανέωση παραγγελιών</button></div><WholesaleOrderHistory validStore={validStore} loading={loading} listError={listError} orders={orders} total={total} page={page} onRefresh={()=>setRefresh(value=>value+1)} onPrevious={()=>setPage(value=>value-1)} onNext={()=>setPage(value=>value+1)} openOrder={openOrder} detail={visibleDetail} detailError={detailError}/></section>;
}
