import React,{Suspense,useEffect,useRef,useState} from 'react';
const Archive=React.lazy(()=>import('../commerce/InventoryArchivePanel.jsx'));
const euro=n=>new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR'}).format(Number(n));
export default function NegativeMarginReport({api,storeId,version=0,filterControls=null}){
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[term,setTerm]=useState(''),[result,setResult]=useState(null),[menu,setMenu]=useState(null),[product,setProduct]=useState(null);
 const openSequence=useRef(0);
 const key=JSON.stringify([storeId,page,term,version]),latest=useRef({key,api});latest.current={key,api};
 useEffect(()=>{const t=setTimeout(()=>{setTerm(search.trim());setPage(1)},250);return()=>clearTimeout(t)},[search]);
 useEffect(()=>{setMenu(null);setProduct(null)},[storeId,api]);
 useEffect(()=>{let live=true;setResult(null);api(`/api/commerce/sales/financial-reports/negative-margin?${new URLSearchParams({storeId,page,search:term})}`,{cache:'no-store'}).then(data=>{if(!live)return;if(data.storeId!==storeId)throw Error('Δεν επιβεβαιώθηκε το κατάστημα.');if(data.total&&page>data.pages){setPage(data.pages);return}setResult({key,api,data})}).catch(e=>{if(live)setResult({key,api,error:e.message})});return()=>{live=false}},[key,api,storeId]);
 const own=result?.key===key&&result.api===api?result:null,data=own?.data;
 const open=(row,tab)=>{if(latest.current.key!==key||latest.current.api!==api)return;setMenu(null);setProduct({productId:row.productId,tab,openId:++openSequence.current})};
 return <section className="negative-margin-report" aria-label="Είδη με αρνητικό margin"><div className="store-financial-filters">{filterControls}<label className="store-financial-search">Αναζήτηση είδους<input type="search" placeholder="Όνομα ή κωδικός (SKU)" value={search} maxLength={120} onChange={e=>setSearch(e.target.value)}/></label></div>
 {!own&&<p role="status">Έλεγχος ειδών…</p>}{own?.error&&<p role="alert">{own.error}</p>}
 {data&&<><p>{data.basis}</p><strong>{data.total} είδη με αρνητικό margin</strong><p>Δεξί κλικ σε είδος για καρτέλα ή αγορές. Άγνωστο κόστος ή ΦΠΑ δεν θεωρείται μηδενικό.</p>
 <div className="store-financial-table"><table><thead><tr><th>Κωδικός</th><th>Είδος</th><th>Κόστος / τεμ.</th><th>Καθαρή λιανική</th><th>Διαφορά / τεμ.</th><th>Margin</th><th>Παραστατικό κόστους</th><th>Καρτέλα / αγορές</th></tr></thead><tbody>{data.items.map(r=><tr key={r.productId} onContextMenu={e=>{e.preventDefault();setMenu(r)}}><td>{r.sku}</td><th>{r.name}</th><td>{euro(r.netCost)}</td><td>{euro(r.netRetail)}</td><td>{euro(r.unitDifference)}</td><td>{Number(r.margin).toLocaleString('el-GR',{maximumFractionDigits:2})}%</td><td>{r.purchaseDocumentNumber||"—"}{r.purchaseSupplierName&&<div>{r.purchaseSupplierName}</div>}{r.purchaseDate&&<div>{new Date(r.purchaseDate).toLocaleDateString("el-GR",{timeZone:"Europe/Athens"})}</div>}{r.purchaseReviewReason&&<div role="note">{r.purchaseReviewReason}</div>}</td><td><button onClick={()=>setMenu(r)}>Επιλογές είδους</button></td></tr>)}</tbody></table></div>
 <div className="store-financial-pagination" aria-label="Σελιδοποίηση ειδών"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Προηγούμενη</button><span>Σελίδα {page} / {data.pages}</span><button disabled={page>=data.pages} onClick={()=>setPage(page+1)}>Επόμενη</button></div></>}
 {menu&&<div className="store-financial-item-menu" role="dialog" aria-modal="true" aria-label="Επιλογές είδους" style={{position:'fixed',top:'50%',left:'50%',transform:'translate(-50%,-50%)',zIndex:100010,background:'white',padding:20,border:'1px solid #16486b',boxShadow:'0 8px 40px #0006',display:'flex',gap:12,flexWrap:'wrap'}}><b>{menu.name}</b><button onClick={()=>open(menu,'basic')}>Καρτέλα είδους</button><button onClick={()=>open(menu,'purchases')}>Αγορές είδους</button><button onClick={()=>setMenu(null)}>Κλείσιμο</button></div>}
 {product&&<Suspense fallback={<p role="status">Άνοιγμα καρτέλας…</p>}><Archive key={product.openId} api={api} storeId={storeId} readOnly reportCardView initialProduct={product} onClose={()=>setProduct(null)}/></Suspense>}
 </section>;
}
