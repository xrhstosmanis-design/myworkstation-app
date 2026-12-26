// Πρόσβαση υποστήριξης (Super Admin μέσα σε πελάτη). Το token υποστήριξης γράφει μέσα του ποιον πελάτη αφορά·
// αν η αποθηκευμένη ετικέτα «ΠΡΟΣΒΑΣΗ SUPER ADMIN · …» δεν ταιριάζει με το τρέχον token, έχει μείνει από παλιά σύνδεση.
const payload=token=>{
  try{
    const part=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const bytes=Uint8Array.from(atob(part.padEnd(Math.ceil(part.length/4)*4,"=")),c=>c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }catch{return null}
};

export function clearSupportSession(local,temporary){
  local.removeItem("supportContext");local.removeItem("user");temporary.removeItem("platformToken");
}

export function supportContextIsStale(token,stored){
  if(!stored)return false;
  let context;try{context=JSON.parse(stored)}catch{return true}
  if(!context)return false;
  const claims=token?payload(token):null;
  // Ταμείο ανοιγμένο από το BackOffice: το token υποστήριξης επιστρέφει όταν βγει ο χειριστής.
  if(claims?.tokenType==="STORE_OPERATOR")return false;
  const actual=claims?.supportContext;
  return !actual||actual.companyId!==context.companyId||(actual.storeId||null)!==(context.storeId||null);
}

export function dropStaleSupportSession(local,temporary){
  if(!supportContextIsStale(local.getItem("token"),local.getItem("supportContext")))return false;
  clearSupportSession(local,temporary);
  return true;
}
