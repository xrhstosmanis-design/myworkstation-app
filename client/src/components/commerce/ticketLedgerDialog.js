
const sessions=new WeakMap();
export function closeTicketLedger(root){sessions.get(root)?.close()}
export function installTicketLedgerEntry(root){
 const hub=root.closest('.commerce-hub'),select=root.querySelector('[data-op-store]');
 if(!hub||!select||root.querySelector('[data-tickets-open]'))return;
 const button=document.createElement('button');button.type='button';button.dataset.ticketsOpen='1';button.textContent='Εισιτήρια';
 select.closest('label').after(button);
 const selected=()=>hub.dataset.reportStoreId&&select.value===hub.dataset.reportStoreId?select.value:null;
 const update=()=>{button.disabled=!selected();if(sessions.get(root))closeTicketLedger(root)};
 button.disabled=!selected();select.addEventListener('change',update);
 button.addEventListener('click',async()=>{
  const storeId=selected(),token=localStorage.getItem('token'),user=localStorage.getItem('user');
  if(!storeId||!token)return;
  let TicketLedgerPanel,React,createRoot;
  try{const [panel,react,dom]=await Promise.all([import('./TicketLedgerPanel.jsx'),import('react'),import('react-dom/client')]);TicketLedgerPanel=panel.default;React=react.default;createRoot=dom.createRoot;}catch{const message=document.createElement('p');message.setAttribute('role','alert');message.textContent='Δεν φορτώθηκε η καρτέλα εισιτηρίων. Δοκίμασε ξανά.';root.append(message);return}
  if(!root.isConnected||selected()!==storeId||localStorage.getItem('token')!==token||localStorage.getItem('user')!==user)return;
  closeTicketLedger(root);
  const dialog=document.createElement('dialog'),closeButton=document.createElement('button'),mount=document.createElement('div');
  dialog.className='ticket-dialog';dialog.setAttribute('aria-label','Παρακολούθηση εισιτηρίων');
  closeButton.type='button';closeButton.textContent='Κλείσιμο';dialog.append(closeButton,mount);root.append(dialog);
  const react=createRoot(mount);let closed=false;
  const current=()=>!closed&&root.isConnected&&selected()===storeId&&localStorage.getItem('token')===token&&localStorage.getItem('user')===user;
  const close=()=>{if(closed)return;closed=true;observer.disconnect();window.removeEventListener('storage',verify);window.removeEventListener('pagehide',close);react.unmount();dialog.close();dialog.remove();sessions.delete(root)};
  const verify=()=>{if(!current()||!hub.classList.contains('owner-payments-active'))close()};
  const observer=new MutationObserver(verify);observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-report-store-id','class']});
  const api=async(path,options={})=>{
   if(!current())throw Error('Η επιλογή καταστήματος ή η σύνδεση άλλαξε.');
   const response=await fetch(path,{...options,cache:'no-store',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});
   const result=await response.json().catch(()=>({}));
   if(!current())throw Error('Η επιλογή καταστήματος ή η σύνδεση άλλαξε.');
   if(!response.ok)throw Object.assign(Error(result.error||`Η ενέργεια δεν ολοκληρώθηκε (${response.status}).`),{status:response.status});
   return result;
  };
  sessions.set(root,{close});closeButton.addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  window.addEventListener('storage',verify);window.addEventListener('pagehide',close);
  react.render(React.createElement(TicketLedgerPanel,{api,storeId,storeName:hub.dataset.reportStoreName||select.selectedOptions[0]?.textContent}));dialog.showModal();
 });
}
