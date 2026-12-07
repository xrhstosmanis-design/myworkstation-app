// A legacy dialog can live outside either React root. Withdraw the whole old
// document, including dialogs appended by a late callback, without touching
// credentials belonging to a newer tab.
export function createBackofficeDocumentSurface({window:win,document:doc,onRetire=()=>{}}){
  let retired=false;
  return reason=>{
    if(retired)return;
    retired=true;
    doc.documentElement.setAttribute("data-backoffice-document-retired","");
    const style=doc.createElement("style");
    style.textContent='html[data-backoffice-document-retired] body > :not([data-backoffice-session-fence]){display:none!important}';
    doc.head.appendChild(style);
    for(const child of doc.body.children)child.inert=true;
    // A native modal also makes nodes outside it inert. Close its top layer
    // before focusing recovery; keep React-owned nodes until their unmount.
    for(const dialog of doc.querySelectorAll("dialog[open]")){
      try{dialog.close()}catch{dialog.remove()}
    }
    const fence=doc.createElement("main");
    fence.setAttribute("data-backoffice-session-fence","");
    fence.setAttribute("role","alert");
    fence.style.cssText="position:fixed;inset:0;z-index:2147483647;background:#eef3f6;display:grid;place-content:center;padding:24px;color:#142d4e;font:16px sans-serif";
    const title=doc.createElement("h1"),message=doc.createElement("p"),button=doc.createElement("button");
    title.textContent="Η προβολή Backoffice διακόπηκε";
    message.textContent=reason==="unauthorized"?"Η συνεδρία δεν είναι πλέον ενεργή.":reason==="context-committed"?"Άνοιγμα της νέας προβολής…":"Η σύνδεση άλλαξε. Τα δεδομένα της προηγούμενης προβολής αποσύρθηκαν.";
    button.textContent="Άνοιγμα Backoffice";
    const rejectedSession=reason==="unauthorized"
      ? ["token","user","supportContext"].map(key=>[key,win.localStorage.getItem(key)])
      : null;
    button.addEventListener("click",()=>{
      if(rejectedSession?.every(([key,value])=>win.localStorage.getItem(key)===value)){
        for(const [key] of rejectedSession)win.localStorage.removeItem(key);
        win.sessionStorage.removeItem("platformToken");
      }
      win.location.assign("/");
    });
    fence.append(title,message,button);doc.body.appendChild(fence);
    const stopOldEvent=event=>{if(!fence.contains(event.target)){event.preventDefault();event.stopImmediatePropagation()}};
    for(const name of ["click","submit","keydown","pointerdown"])doc.addEventListener(name,stopOldEvent,true);
    onRetire();
    button.focus();
  };
}
