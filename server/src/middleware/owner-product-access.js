import {staffProductBridge} from './backoffice-staff-products.js';
export function requireOwnerProductAccess(req,res,next){
  if(req.user?.staffAccess===true){
    const path=String(req.originalUrl||'').split('?')[0];
    if(req.method==='GET'&&req.staffGrant?.capability==='stock.read'&&/^\/api\/inventory-ledger\/[^/]+\/movements$/.test(path))return next();
    // auth admitted this one exact request; the native owner route answers it.
    if(req.staffOwnerArea)return next();
    if(req.staffOwnerAction&&req.staffOwnerAction===req.staffGrant?.capability)return next();
    return staffProductBridge(req,res,next);
  }
  const role=String(req.user?.role||"").toUpperCase();
  const platformRole=String(req.user?.platformRole||"").toUpperCase();
  const allowed=req.user?.isSuperAdmin===true||role==="SUPER_ADMIN"||role==="OWNER"||platformRole==="SUPER_ADMIN";
  if(!allowed)return res.status(403).json({error:"Η διαχείριση προϊόντων, τιμών, προσφορών και απογραφής επιτρέπεται μόνο σε OWNER ή SUPER_ADMIN."});

  if(req.method==="POST"&&req.path==="/activate"){
    const price=Number(req.body?.basePrice);
    if(!Number.isFinite(price)||price<=0)return res.status(400).json({error:"Πριν ενεργοποιηθεί το προϊόν πρέπει να οριστεί έγκυρη λιανική τιμή μεγαλύτερη από 0 €."});
  }
  if(req.method==="POST"&&req.path==="/promotions"&&req.body?.promotionType==="FIXED_PRICE"){
    const price=Number(req.body?.fixedPrice);
    if(!Number.isFinite(price)||price<=0)return res.status(400).json({error:"Η τελική τιμή προσφοράς πρέπει να είναι μεγαλύτερη από 0 €."});
  }
  next();
}
