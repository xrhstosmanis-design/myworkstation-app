import React,{useEffect,useRef,useState} from "react";
import {ArrowLeftRight,Barcode,Check,ChevronLeft,ChevronRight,Download,Edit3,Plus,RefreshCw,Search,Trash2,X} from "lucide-react";
import "./management-categories.css";

const CLASS_LABELS={MERCHANDISE:"Εμπόρευμα",SERVICE:"Υπηρεσία",PRODUCT:"Προϊόν",FIXED_ASSET:"Πάγιο"};
const PROPERTY_LABELS={STOCK_ITEM:"Είδη αποθήκης",NON_STOCK:"Μη αποθηκευτικό"};
const money=v=>`${Number(v||0).toFixed(2)} €`;
const pct=v=>`${Number(v||0).toFixed(2)}%`;
const csvCell=value=>`"${String(value??"").replaceAll('"','""')}"`;
const downloadCsv=(name,headers,rows)=>{const body=[headers.map(csvCell).join(";"),...rows.map(row=>row.map(csvCell).join(";"))].join("\n");const blob=new Blob(["\ufeff",body],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url)};

function Modal({title,children,onClose,wide=false}){return <div className="mg-modal-backdrop"><section className={`mg-modal ${wide?"wide":""}`}><header><b>{title}</b><button onClick={onClose}><X/></button></header>{children}</section></div>}

function CategoryForm({item,onSave,onClose,busy}){
  const [name,setName]=useState(item?.name||"");const [active,setActive]=useState(item?.active!==false);const [legacyCode,setLegacyCode]=useState(item?.legacyCode||"");
  return <><div className="mg-form"><label>Περιγραφή<input autoFocus value={name} onChange={e=>setName(e.target.value)}/></label><label className="check"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/> Ενεργή</label>{item?.legacyCode&&<label>Κωδικός<input value={legacyCode} onChange={e=>setLegacyCode(e.target.value)}/></label>}</div><footer className="mg-modal-actions"><button onClick={onClose}><ChevronLeft/>Επιστροφή</button><button className="primary" disabled={busy||!name.trim()} onClick={()=>onSave({name:name.trim(),active,legacyCode})}><Check/>Καταχώρηση</button></footer></>
}

function SubcategoryForm({item,category,onSave,onClose,busy}){
  const [draft,setDraft]=useState({name:item?.name||"",active:item?.active!==false,property:item?.property||"STOCK_ITEM",points:String(Number(item?.points||0)),pluGroup:String(Number(item?.pluGroup||0)),classification:item?.classification||"MERCHANDISE",eshopCode:item?.eshopCode||"",legacyCode:item?.legacyCode||""});
  const ch=(k,v)=>setDraft(d=>({...d,[k]:v}));
  return <><div className="mg-sub-form"><div className="mg-belongs"><b>ανήκει σε:</b><span>{category?.name||"—"}</span><label><input type="checkbox" checked={draft.active} onChange={e=>ch("active",e.target.checked)}/> Ενεργή</label></div><label>Περιγραφή<input autoFocus value={draft.name} onChange={e=>ch("name",e.target.value)}/></label><label>Ιδιότητα<select value={draft.property} onChange={e=>ch("property",e.target.value)}><option value="STOCK_ITEM">Είδη αποθήκης</option><option value="NON_STOCK">Μη αποθηκευτικό</option></select></label><div className="mg-inline-fields"><label>Πόντοι<input type="number" min="0" step="0.01" value={draft.points} onChange={e=>ch("points",e.target.value)}/></label><label>Ομάδα PLU<input type="number" min="0" step="1" value={draft.pluGroup} onChange={e=>ch("pluGroup",e.target.value)}/></label><label>κωδ. eshop<input value={draft.eshopCode} onChange={e=>ch("eshopCode",e.target.value)}/></label></div><div className="mg-classification">{Object.entries(CLASS_LABELS).map(([value,label])=><label key={value}><input type="radio" name="classification" checked={draft.classification===value} onChange={()=>ch("classification",value)}/>{label}</label>)}</div></div><footer className="mg-modal-actions"><button onClick={onClose}><ChevronLeft/>Επιστροφή</button><button className="primary" disabled={busy||!draft.name.trim()} onClick={()=>onSave({...draft,name:draft.name.trim(),points:Number(draft.points||0),pluGroup:Number(draft.pluGroup||0)})}><Check/>Καταχώρηση</button></footer></>
}

function TransferForm({item,categories,onSave,onClose,busy}){const [categoryId,setCategoryId]=useState(item?.categoryId||categories[0]?.id||"");return <><div className="mg-transfer"><b>ΜΕΤΑΦΟΡΑ ΥΠΟΚΑΤΗΓΟΡΙΑΣ</b><p>{item?.name}</p><label>Επιλέξτε νέα Κατηγορία<select value={categoryId} onChange={e=>setCategoryId(e.target.value)}>{categories.filter(c=>c.active).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div><footer className="mg-modal-actions"><button onClick={onClose}><ChevronLeft/>Επιστροφή</button><button className="primary" disabled={busy||!categoryId||categoryId===item?.categoryId} onClick={()=>onSave(categoryId)}><Check/>Καταχώρηση</button></footer></>}

function ProductList({api,scope,storeId,categories,onClose}){
  const [data,setData]=useState({items:[],total:0,page:1,pages:1,pageSize:100});const [q,setQ]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [checked,setChecked]=useState([]);const [bulk,setBulk]=useState(false);const [categoryId,setCategoryId]=useState(scope.categoryId||categories[0]?.id||"");const [subcategories,setSubcategories]=useState([]);const [subcategoryId,setSubcategoryId]=useState("");
  const load=async(page=data.page||1)=>{setBusy(true);setError("");try{const params=new URLSearchParams({page:String(page),pageSize:String(data.pageSize||100)});if(scope.categoryId)params.set("categoryId",scope.categoryId);if(scope.subcategoryId)params.set("subcategoryId",scope.subcategoryId);if(storeId)params.set("storeId",storeId);if(q.trim())params.set("q",q.trim());const result=await api(`/api/management/products?${params}`);setData(result);setChecked(ids=>ids.filter(id=>result.items.some(r=>r.id===id)))}catch(e){setError(e.message)}finally{setBusy(false)}};
  useEffect(()=>{load(1)},[]);
  useEffect(()=>{if(!bulk||!categoryId)return;api(`/api/management/categories?categoryId=${encodeURIComponent(categoryId)}`).then(d=>setSubcategories(d.subcategories||[])).catch(()=>setSubcategories([]))},[bulk,categoryId]);
  const all=data.items.length>0&&data.items.every(r=>checked.includes(r.id));
  const exportCsv=()=>downloadCsv(`είδη_${scope.name||"κατηγορίας"}.csv`,["Περιγραφή είδους","Λιανική","Κατηγορία","Υποκατηγορία","Προμηθευτής","ΦΠΑ","Εσωτ. κωδ","Barcode"],data.items.map(r=>[r.name,money(r.salePrice),r.categoryName||"—",r.subcategoryName||"—",r.supplierName||"—",`${r.vatRate}%`,r.sku||"—",r.barcode||"—"]));
  const applyBulk=async()=>{if(!checked.length)return;setBusy(true);setError("");try{await api("/api/management/products/bulk-move",{method:"PATCH",body:JSON.stringify({productIds:checked,categoryId,subcategoryId:subcategoryId||null})});setBulk(false);setChecked([]);await load(1)}catch(e){setError(e.message)}finally{setBusy(false)}};
  return <Modal wide title={`Προβολή ειδών · ${scope.name}`} onClose={onClose}><div className="mg-products-toolbar"><form onSubmit={e=>{e.preventDefault();load(1)}}><Search/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Περιγραφή / κωδικός"/><button>Αναζήτηση</button></form><span>{data.total} είδη</span></div>{error&&<div className="mg-alert error">{error}</div>}<div className="mg-products-table"><div className="mg-product-row head"><span></span><span><input type="checkbox" checked={all} onChange={()=>setChecked(all?[]:data.items.map(r=>r.id))}/></span><span>Περιγραφή είδους</span><span>Λιανική</span><span>Κατηγορία</span><span>Υποκατηγορία</span><span>Προμηθευτής</span><span>Τμήμα ΦΠΑ</span><span>Εσωτ. κωδ</span></div>{data.items.map(r=><div className="mg-product-row" key={r.id}><span className="mg-product-pencil"><Edit3/></span><span><input type="checkbox" checked={checked.includes(r.id)} onChange={()=>setChecked(v=>v.includes(r.id)?v.filter(x=>x!==r.id):[...v,r.id])}/></span><span className="link">{r.name}</span><span>{money(r.salePrice)}</span><span>{r.categoryName||"—"}</span><span>{r.subcategoryName||"—"}</span><span>{r.supplierName||"—"}</span><span>{r.vatRate}%</span><span>{r.sku||"—"}</span></div>)}</div><div className="mg-products-pager"><span>Σελίδα {data.page} / {data.pages}</span><button disabled={data.page<=1||busy} onClick={()=>load(data.page-1)}><ChevronLeft/></button><button disabled={data.page>=data.pages||busy} onClick={()=>load(data.page+1)}><ChevronRight/></button></div><footer className="mg-modal-actions product-actions"><button onClick={onClose}><ChevronLeft/>Επιστροφή</button><button onClick={()=>load(data.page)}><RefreshCw/>Ανανέωση</button><button onClick={exportCsv}><Download/>Excel / CSV</button><button disabled={!checked.length} onClick={()=>setBulk(true)}><Edit3/>Ομαδική διόρθωση</button></footer>{bulk&&<div className="mg-nested-dialog"><div className="mg-nested-card"><b>Ομαδική μεταφορά {checked.length} ειδών</b><label>Κατηγορία<select value={categoryId} onChange={e=>{setCategoryId(e.target.value);setSubcategoryId("")}}>{categories.filter(c=>c.active).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Υποκατηγορία<select value={subcategoryId} onChange={e=>setSubcategoryId(e.target.value)}><option value="">Χωρίς υποκατηγορία</option>{subcategories.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><div><button onClick={()=>setBulk(false)}>Άκυρο</button><button className="primary" onClick={applyBulk}>Καταχώρηση</button></div></div></div>}</Modal>
}

export default function ManagementCategoriesPanel({api,store,onClose}){
  const [data,setData]=useState(null);
  const [dialog,setDialog]=useState(null);
  const [busy,setBusy]=useState(true);
  const [loadError,setLoadError]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const operationInProgress=useRef(false);
  const selectedCategoryId=data?.selectedCategoryId||null;
  const selectedCategory=data?.categories.find(category=>category.id===selectedCategoryId);

  const readCategories=async(categoryId)=>{
    try{
      const suffix=categoryId?`?categoryId=${encodeURIComponent(categoryId)}`:"";
      const result=await api(`/api/management/categories${suffix}`);
      setData(result);
      setLoadError("");
      return true;
    }catch(error){
      setLoadError(error.message||"Η φόρτωση απέτυχε.");
      return false;
    }
  };

  const runOperation=async(action)=>{
    if(operationInProgress.current)return;
    operationInProgress.current=true;
    setBusy(true);
    setError("");
    try{await action()}
    catch(error){setError(error.message||"Η ενέργεια απέτυχε.")}
    finally{
      operationInProgress.current=false;
      setBusy(false);
    }
  };

  const load=(categoryId=selectedCategoryId)=>runOperation(()=>readCategories(categoryId));
  useEffect(()=>{load(null)},[]);

  const mutate=(path,options,confirmation,categoryId=selectedCategoryId)=>runOperation(async()=>{
    setMessage("");
    await api(path,options);
    setDialog(null);
    await readCategories(categoryId);
    setMessage(confirmation);
  });

  const saveCategory=payload=>{
    const item=dialog?.item;
    return mutate(item?`/api/management/categories/${item.id}`:"/api/management/categories",
      {method:item?"PATCH":"POST",body:JSON.stringify(payload)},
      "Η κατηγορία αποθηκεύτηκε.",item?.id||selectedCategoryId);
  };

  const saveSubcategory=payload=>{
    const item=dialog?.item;
    return mutate(item?`/api/management/subcategories/${item.id}`:"/api/management/subcategories",
      {method:item?"PATCH":"POST",body:JSON.stringify(item?payload:{...payload,categoryId:selectedCategoryId})},
      "Η υποκατηγορία αποθηκεύτηκε.");
  };

  const transfer=categoryId=>mutate(`/api/management/subcategories/${dialog.item.id}/transfer`,
    {method:"PATCH",body:JSON.stringify({categoryId})},"Η υποκατηγορία και τα είδη της μεταφέρθηκαν.");

  const softDelete=(type,item)=>{
    if(busy||!window.confirm(`Να απενεργοποιηθεί «${item.name}»;`))return;
    return mutate(`/api/management/${type}/${item.id}`,{method:"DELETE"},
      "Η εγγραφή απενεργοποιήθηκε χωρίς διαγραφή ιστορικού.");
  };
  const actionsDisabled=busy||!data||Boolean(loadError);
  const newRecord=()=>setDialog({type:"choose-new"});
  const exportCategories=()=>downloadCsv("κατηγορίες_ειδών.csv",["Κωδικός","Περιγραφή","Υποκατηγορίες","Είδη","% ειδών","Ενεργή"],data.categories.map(c=>[c.legacyCode||"",c.name,c.subcategoryCount,c.productCount,pct(c.percent),c.active?"ΝΑΙ":"ΟΧΙ"]));
  const openProducts=(scope)=>setDialog({type:"products",scope});
  return <div className="management-suite" aria-busy={busy}><div className="mg-top-groups"><span>PoS προμήθειες</span><span>Business Units</span></div><div className="mg-tabs"><button className="active">Κατηγορίες ειδών</button>{["Τμήματα ΦΠΑ","Κατηγορίες εξόδων","Εταιρείες","Modifiers","Κατηγορίες πελατών","Επαγγέλματα","Τράπεζες","Τρόποι αποστολής","PoS τερματικά"].map(x=><button key={x} disabled title="Αναμονή επόμενης φωτογραφίας">{x}</button>)}</div>{busy&&<div role="status">{data?"Ενημέρωση κατηγοριών…":"Φόρτωση κατηγοριών…"}</div>}
  {loadError&&!busy&&<div className="mg-alert error" role="alert">{data?"Η λίστα δεν ανανεώθηκε. Εμφανίζονται τα τελευταία διαθέσιμα στοιχεία.":"Αποτυχία φόρτωσης κατηγοριών."} {loadError} Πάτησε «Ανανέωση».</div>}
  {error&&<div className="mg-alert error" role="alert">{error}</div>}
  {message&&<div className="mg-alert success" role="status">{message}</div>}
  {data&&<div className="mg-workspace"><section className="mg-panel"><header><b>Κατηγορίες</b><span>{data.categories.length}</span></header><div className="mg-category-head"><span></span><span>Κωδικός</span><span></span><span>Περιγραφή</span><span>Υποκατηγορίες</span><span>Είδη</span><span>% ειδών</span></div><div className="mg-category-list">{data.categories.map(c=><div key={c.id} className={`mg-category-row ${c.id===selectedCategoryId?"selected":""} ${!c.active?"inactive":""}`} onClick={()=>{if(!actionsDisabled)load(c.id)}}><button className="danger" disabled={actionsDisabled} onClick={e=>{e.stopPropagation();softDelete("categories",c)}}><Trash2/></button><span>{c.legacyCode||"—"}</span><button disabled={actionsDisabled} onClick={e=>{e.stopPropagation();setDialog({type:"category",item:c})}}><Edit3/></button><strong>{c.name}</strong><span>{c.subcategoryCount}</span><button className="barcode-count" disabled={actionsDisabled} onClick={e=>{e.stopPropagation();openProducts({categoryId:c.id,name:c.name})}}><Barcode/>{c.productCount}</button><span>{pct(c.percent)}</span></div>)}</div><footer><b>{data.categories.length}</b><span>{data.categories.reduce((s,c)=>s+c.subcategoryCount,0)} υποκατηγορίες</span><span>{data.totalProducts} είδη</span><span>100,00%</span></footer></section><section className="mg-panel sub"><header><b>Υποκατηγορίες {selectedCategory?`(${selectedCategory.name})`:""}</b><span>{data.subcategories.length}</span></header><div className="mg-sub-head"><span>Μεταφορά</span><span>Περιγραφή</span><span>Ιδιότητα</span><span>Είδη</span><span>Πόντοι</span><span>Ομάδα PLU</span><span>Χαρακτηρισμός</span><span>Κωδικός</span><span></span></div><div className="mg-sub-list">{data.subcategories.map(s=><div className={`mg-sub-row ${!s.active?"inactive":""}`} key={s.id}><button title="Μεταφορά" disabled={actionsDisabled} onClick={()=>setDialog({type:"transfer",item:s})}><ArrowLeftRight/></button><button className="description" disabled={actionsDisabled} onClick={()=>setDialog({type:"subcategory",item:s})}>{s.name}</button><span>{PROPERTY_LABELS[s.property]||s.property}</span><button className="barcode-count" disabled={actionsDisabled} onClick={()=>openProducts({subcategoryId:s.id,categoryId:s.categoryId,name:s.name})}><Barcode/>{s.productCount}</button><span>{Number(s.points||0).toFixed(2)}</span><span>{s.pluGroup||0}</span><span>{CLASS_LABELS[s.classification]||s.classification}</span><span>{s.legacyCode||"—"}</span><button className="danger" disabled={actionsDisabled} onClick={()=>softDelete("subcategories",s)}><Trash2/></button></div>)}</div><footer><span>{data.subcategories.length} υποκατηγορίες</span><b>{data.subcategories.reduce((sum,s)=>sum+s.productCount,0)} είδη</b></footer></section></div>}<div className="mg-footer"><button onClick={onClose}><X/>Κλείσιμο</button><button disabled={busy} onClick={()=>load()}><RefreshCw/>Ανανέωση</button><button className="primary" disabled={actionsDisabled} onClick={newRecord}><Plus/>Νέα εγγραφή</button><button disabled={actionsDisabled} onClick={exportCategories}><Download/>Excel / CSV</button></div>
  {dialog?.type==="category"&&<Modal title="Διόρθωση Κατηγορίας" onClose={()=>setDialog(null)}><CategoryForm item={dialog.item} busy={busy} onClose={()=>setDialog(null)} onSave={saveCategory}/></Modal>}
  {dialog?.type==="subcategory"&&<Modal title="Διόρθωση υποκατηγορίας ειδών" onClose={()=>setDialog(null)}><SubcategoryForm item={dialog.item} category={selectedCategory} busy={busy} onClose={()=>setDialog(null)} onSave={saveSubcategory}/></Modal>}
  {dialog?.type==="transfer"&&<Modal title="Μεταφορά υποκατηγορίας" onClose={()=>setDialog(null)}><TransferForm item={dialog.item} categories={data.categories} busy={busy} onClose={()=>setDialog(null)} onSave={transfer}/></Modal>}
  {dialog?.type==="choose-new"&&<Modal title="Νέα εγγραφή" onClose={()=>setDialog(null)}><div className="mg-new-choice"><button onClick={()=>setDialog({type:"category",item:null})}><Plus/>Νέα κατηγορία</button><button disabled={!selectedCategoryId} onClick={()=>setDialog({type:"subcategory",item:null})}><Barcode/>Νέα υποκατηγορία στην επιλεγμένη κατηγορία</button></div><footer className="mg-modal-actions"><button onClick={()=>setDialog(null)}><ChevronLeft/>Επιστροφή</button></footer></Modal>}
  {dialog?.type==="products"&&<ProductList api={api} scope={dialog.scope} storeId={store?.id} categories={data.categories} onClose={()=>setDialog(null)}/>} </div>
}
