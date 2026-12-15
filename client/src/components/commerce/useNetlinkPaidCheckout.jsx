import {useEffect,useRef,useState} from 'react';
import {printNetlinkVoucher} from './netlink-voucher-print.mjs';
import {netlinkIntentIdsFromItems} from '../../../../shared/netlink-checkout-items.mjs';
export const netlinkIntentFromItems=items=>netlinkIntentIdsFromItems(items)[0]||null;
export function useNetlinkPaidCheckout({api,storeId,operatorId,storeName,getCheckoutId,onReady,onError,onMessage}){
 const token=useRef(null);if(token.current?.api!==api||token.current?.storeId!==storeId||token.current?.operatorId!==operatorId)token.current={api,storeId,operatorId};
 const alive=useRef(true),locks=useRef(new Set()),printed=useRef(new Set());const [buying,setBuying]=useState(false),[vouchers,setVouchers]=useState([]);
 const voucher=vouchers[0]||null;
 useEffect(()=>{alive.current=true;setBuying(false);setVouchers([]);return()=>{alive.current=false}},[storeId,api,operatorId]);
 const renderToken=token.current;
 const current=()=>()=>alive.current&&token.current===renderToken;
 async function printOnce(result){
  const valid=current(),key=storeId+':'+result.requestId+':'+(result.deliveryId||'initial'),lock='print:'+key;
  if(!valid()||!result.lines||printed.current.has(key)||locks.current.has(lock))return;locks.current.add(lock);
  setVouchers(rows=>rows.map(row=>row.requestId===result.requestId?{...row,printing:true}:row));
  let ok=false,submitted=false;try{ok=await printNetlinkVoucher(window,result,storeName,{beforePrint:()=>{if(!valid()||printed.current.has(key))return false;submitted=true;printed.current.add(key);return true}});if(ok)printed.current.add(key);else if(valid())onMessage?.(submitted?'Η εντολή εκτύπωσης δόθηκε. Αν δεν βγήκε σωστά η κάρτα, ζήτησε υπεύθυνο.':'Δεν άνοιξε η αρχική εκτύπωση. Επίτρεψε τα αναδυόμενα παράθυρα και πάτησε «Εκτύπωση κάρτας».');}
  finally{locks.current.delete(lock);if(valid())setVouchers(rows=>rows.map(row=>row.requestId===result.requestId?{...row,printing:false,printed:ok||submitted,...(ok||submitted?{lines:undefined}: {})}:row))}
 }
 async function receipt(id,{autoPrint=false}={}){const valid=current();const result=await api(`/api/netlink/issuance-intents/${encodeURIComponent(id)}/receipt`,{method:'POST',body:JSON.stringify({storeId})});if(!valid())return;setVouchers(rows=>rows.some(row=>row.requestId===result.requestId)?rows.map(row=>row.requestId===result.requestId?result:row):[...rows,result]);onMessage?.('Η κάρτα εκδόθηκε. Η αρχική εκτύπωση παραδίδεται στον πελάτη.');if(autoPrint)await printOnce(result);}
 async function complete(itemsOrId,{recovery=false}={}){
  const batchValid=current();if(!batchValid())return;
  if(Array.isArray(itemsOrId)){for(const id of netlinkIntentIdsFromItems(itemsOrId)){if(!batchValid())break;await complete(id)}return}
  const id=itemsOrId;if(!id)return;const key=storeId+':'+id;if(locks.current.has(key))return;locks.current.add(key);const valid=current();
  try{const result=await api(`/api/netlink/issuance-intents/${encodeURIComponent(id)}/${recovery?'recover-paid':'issue'}`,{method:'POST',body:JSON.stringify({storeId,...(recovery?{fulfillExistingPaidPurchase:true}:{})})});if(!valid())return;if(result.status==='COMPLETED'){try{await receipt(id,{autoPrint:result.idempotentReplay!==true})}catch{if(valid())onError?.('Η κάρτα έχει εκδοθεί. Η πρόσβαση στην εκτύπωση χρειάζεται υπεύθυνο. Μην κάνεις νέα αγορά.')}}else onError?.(result.operatorNotice==='NETLINK_LIMIT_REPORTED'?(result.diagnosticMessage||'Η Netlink ανέφερε υπέρβαση ορίου. Η έκδοση χρειάζεται έλεγχο. Μην χρεώσεις ξανά.'):'Η έκδοση της κάρτας εκκρεμεί για έλεγχο Netlink. Μην κάνεις δεύτερη πληρωμή ή νέα αγορά κάρτας.');}
  catch{if(valid())onError?.('Η έκδοση Netlink δεν επιβεβαιώθηκε. Έλεγξε την εκκρεμή κάρτα από το Netlink, χωρίς δεύτερη πληρωμή.');}finally{locks.current.delete(key)}
 }
 return {buying,voucher,pendingVoucherCount:vouchers.length,closeVoucher:()=>setVouchers(rows=>rows.slice(1)),canPrintVoucher:Boolean(voucher&&!voucher.printed&&!voucher.printing),printVoucher:async()=>{if(voucher)await printOnce(voucher)},
  async selectCard(productId){if(locks.current.has('buy'))return;locks.current.add('buy');const valid=current();setBuying(true);try{const intent=await api('/api/netlink/issuance-intents',{method:'POST',body:JSON.stringify({storeId,productId,requestId:crypto.randomUUID(),checkoutId:getCheckoutId()})});if(valid())onReady(intent);}catch(e){if(valid())onError?.(e.message||'Δεν προστέθηκε η κάρτα.')}finally{locks.current.delete('buy');if(valid())setBuying(false)}},
  async beforePayment(method,items,total,clientTransactionId){
   const ids=netlinkIntentIdsFromItems(items);if(!ids.length)return true;
   const groups=new Set(items.filter(row=>ids.includes(row.netlinkIntentId)).map(row=>row.netlinkCheckoutId));
   if(groups.size!==1||!groups.has(clientTransactionId))throw Error('Οι κάρτες δεν συμφωνούν με την τρέχουσα συναλλαγή.');
   if(!['CASH','CARD'].includes(method))throw Error('Το καλάθι με κάρτες Netlink πληρώνεται με μετρητά ή κάρτα.');
   const valid=current();
   const checkoutPath=`/api/netlink/issuance-checkouts/${encodeURIComponent(clientTransactionId)}`;
   const result=await api(`${checkoutPath}/check-limits`,{method:'POST',body:JSON.stringify({storeId,requestIds:ids})});
   if(!valid())return false;
   if(result?.allowed!==true)throw Error('Δεν επιβεβαιώθηκαν τα διαθέσιμα όρια Netlink.');
   if(method==='CASH'){
    if(!window.confirm(`Εισέπραξες το συνολικό ποσό ${Number(total).toLocaleString('el-GR',{style:'currency',currency:'EUR'})} για όλα τα προϊόντα, τις κάρτες και τις παροχές;`))return false;
    await api(`${checkoutPath}/cash-received`,{method:'POST',body:JSON.stringify({storeId,received:true,amount:Number(total),requestIds:ids})});
   }return valid();
  },
  complete,
  async issueVodafoneReplacement(originalId){
   const valid=current(),key='replacement:'+storeId+':'+originalId;
   if(!valid()||locks.current.has(key))return;
   locks.current.add(key);
   try{
    const result=await api(`/api/netlink/issuance-intents/${encodeURIComponent(originalId)}/vodafone-replacement-issue`,{
     method:'POST',body:JSON.stringify({storeId,fulfillExistingPaidPurchase:true})
    });
    if(!valid())return;
    if(result.status==='COMPLETED')await receipt(result.requestId,{autoPrint:result.idempotentReplay!==true});
    else onError?.(result.operatorNotice==='NETLINK_LIMIT_REPORTED'?(result.diagnosticMessage||'Η Netlink ανέφερε υπέρβαση ορίου. Η έκδοση χρειάζεται έλεγχο. Μην χρεώσεις ξανά.'):'Η έκδοση της αντικατάστασης εκκρεμεί για έλεγχο. Μην εισπράξεις ξανά τη διαφορά.');
   }catch(error){if(valid())onError?.(error.message||'Δεν επιβεβαιώθηκε η έκδοση της αντικατάστασης.');}
   finally{locks.current.delete(key);}
  },
  async recover(intent){if(intent.status==='COMPLETED'){try{await receipt(intent.requestId)}catch{onError?.('Δεν φορτώθηκε η ήδη εκδοθείσα κάρτα. Δεν έγινε νέα αγορά.')}}else if(intent.status==='RECOVERY_READY'){if(window.confirm('Να ολοκληρωθεί μία φορά η ήδη πληρωμένη κάρτα; Δεν θα γίνει νέα είσπραξη ή νέα απόδειξη.'))await complete(intent.requestId,{recovery:true})}else if(intent.paid&&intent.status==='READY_FOR_PAYMENT')await complete(intent.requestId)}
 };
}
