export function consentPage({requestId, csrf, nonce}) {
  // Only random server-generated handles are embedded; no OAuth query/user data.
  return `<!doctype html><html lang="el"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Σύνδεση ChatGPT με MyWorkStation LAB</title>
<style nonce="${nonce}">body{font:17px system-ui;max-width:620px;margin:48px auto;padding:20px;line-height:1.55;color:#18323c;background:#f4f8fa}main{background:white;padding:28px;border-radius:16px}button,a{font:inherit}button{padding:12px 18px;margin:8px 8px 0 0;border-radius:8px;cursor:pointer}#allow{background:#154f66;color:white}button:disabled{opacity:.5}#message{white-space:pre-wrap}</style>
<main><h1>Σύνδεση με το LAB</h1><p>Η πρόσβαση αφορά μόνο το <strong>MYWORKSTATION LAB · ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ</strong>.</p>
<p>Επιτρέπονται ανάγνωση της σύνδεσης και προεπισκόπηση εικονικών τραπεζικών κινήσεων για έως 15 λεπτά. Δεν επιτρέπονται πραγματικά αρχεία ή καταχωρίσεις πληρωμών.</p>
<p><a href="/platform-admin" target="_blank" rel="noopener">Σύνδεση στο MyWorkStation με την υπάρχουσα ασφαλή είσοδο</a></p>
<p>Μετά τη σύνδεση επέστρεψε εδώ και πάτησε «Έλεγχος λογαριασμού».</p>
<button id="check">Έλεγχος λογαριασμού</button><p id="message" role="status">Ο λογαριασμός δεν έχει επιβεβαιωθεί ακόμη.</p>
<button id="allow" disabled>Επιτρέπω μόνο το LAB</button><button id="deny" disabled>Δεν επιτρέπω</button></main>
<script nonce="${nonce}">
const binding=${JSON.stringify({requestId, csrf})};
const message=document.getElementById('message'),allow=document.getElementById('allow'),deny=document.getElementById('deny'),check=document.getElementById('check');
async function send(path,extra={}){
 const token=localStorage.getItem('token');
 if(!token)throw Error('Συνδέσου πρώτα στο MyWorkStation από την ασφαλή είσοδο.');
 const response=await fetch('/chatgpt-lab/oauth/'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({...binding,...extra})});
 const data=await response.json();if(!response.ok)throw Error('Η συνεδρία ή η πρόσβαση στο LAB δεν επιβεβαιώθηκε. Συνδέσου ξανά ή άνοιξε νέα σύνδεση από το ChatGPT.');return data;
}
check.onclick=async()=>{allow.disabled=deny.disabled=true;try{const data=await send('context');message.textContent='Λογαριασμός: '+data.displayName+String.fromCharCode(10)+'Κατάστημα: '+data.store;allow.disabled=deny.disabled=false;}catch(error){message.textContent=error.message;}};
for(const [button,decision] of [[allow,'allow'],[deny,'deny']])button.onclick=async()=>{allow.disabled=deny.disabled=check.disabled=true;try{const data=await send('consent',{decision});location.assign(data.redirect);}catch(error){message.textContent=error.message;check.disabled=false;}};
</script></html>`;
}
