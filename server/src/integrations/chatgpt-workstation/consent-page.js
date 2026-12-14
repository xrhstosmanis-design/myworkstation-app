export function consentPage({requestId, csrf, nonce}) {
  return '<!doctype html><html lang="el"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Σύνδεση ChatGPT με MyWorkStation</title><style nonce="' + nonce + '">body{font:17px system-ui;max-width:680px;margin:32px auto;padding:24px;line-height:1.55;background:#f4f8fa;color:#18323c}main{background:white;padding:28px;border-radius:16px}button{font:inherit;padding:12px;margin:8px 8px 0 0}#message{white-space:pre-wrap}</style>' +
    '<main><h1>Πρόσβαση στα πραγματικά στοιχεία</h1><p>Συνδέεις τον δικό σου λογαριασμό MyWorkStation με το ChatGPT.</p>' +
    '<p><strong>Αυτή η πρόσβαση διαβάζει πραγματικά δεδομένα, όχι εικονικό δείγμα LAB.</strong> Επιτρέπει αναφορές πωλήσεων, αποθήκης, ταμείων, προμηθευτών, παραστατικών και άλλων ήδη συνδεδεμένων πηγών, μαζί με Excel/PDF.</p>' +
    '<p>Ο Super Admin μπορεί να ζητήσει ρητά κεντρικές αναφορές των εξουσιοδοτημένων καταστημάτων. Ο Ιδιοκτήτης περιορίζεται στα δικά του δικαιώματα, εταιρείες, καταστήματα και ενεργά modules.</p>' +
    '<p>Η αρχική έκδοση αφορά μόνο ανάγνωση για έως 15 λεπτά. Δεν πραγματοποιεί πληρωμές, καταχωρίσεις ή αλλαγές. Ανέβασμα αρχείων, ενέργειες και δικαιώματα συνεταίρου δεν έχουν ενεργοποιηθεί ακόμη.</p>' +
    '<a href="/platform-admin" target="_blank" rel="noopener">Ασφαλής είσοδος Super Admin</a> · <a href="/" target="_blank" rel="noopener">Υπάρχουσα είσοδος Ιδιοκτήτη</a><p>Μετά τη σύνδεση επέστρεψε και έλεγξε τον λογαριασμό σου.</p>' +
    '<button id="check">Έλεγχος λογαριασμού</button><p role="status" id="message">Δεν έχει επιβεβαιωθεί ο λογαριασμός.</p>' +
    '<button id="allow" disabled>Επιτρέπω ανάγνωση πραγματικών στοιχείων</button><button id="deny" disabled>Δεν επιτρέπω</button></main>' +
    '<script nonce="' + nonce + '">const binding=' + JSON.stringify({requestId, csrf}) + ';' +
    "const message=document.getElementById('message'),check=document.getElementById('check'),allow=document.getElementById('allow'),deny=document.getElementById('deny');" +
    "async function send(path,extra={}){const token=localStorage.getItem('token');if(!token)throw Error('Χρειάζεται ασφαλής σύνδεση στο MyWorkStation.');const response=await fetch('/chatgpt-workstation/oauth/'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({...binding,...extra})});const data=await response.json();if(!response.ok)throw Error('Δεν επιβεβαιώθηκε η συνεδρία ή η πρόσβαση. Άνοιξε νέα σύνδεση από το ChatGPT.');return data;}" +
    "check.onclick=async()=>{allow.disabled=deny.disabled=true;try{const data=await send('context');message.textContent='Λογαριασμός: '+data.displayName+String.fromCharCode(10)+'Πρόσβαση: '+data.access;allow.disabled=deny.disabled=false;}catch(error){message.textContent=error.message;}};" +
    "for(const [button,decision] of [[allow,'allow'],[deny,'deny']])button.onclick=async()=>{allow.disabled=deny.disabled=check.disabled=true;try{const data=await send('consent',{decision});location.assign(data.redirect);}catch(error){message.textContent=error.message;check.disabled=false;}};" +
    '</script></html>';
}
