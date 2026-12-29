// 29/12/2026 (αίτημα ιδιοκτήτη): η περιγραφή που γράφεται στη γραμμή τιμολογίου περνά και στην κάρτα του
// είδους, μόνο όταν ο χρήστης απάντησε «ναι» στην ερώτηση της φόρμας (renameProduct:true).
import {requireStaffGrant} from "../services/backoffice-staff-access.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const fail=(status,message)=>Object.assign(new Error(message),{status});

export async function renameCardFromInvoiceLine(tx,req,{companyId,storeId,productId,name},verify=requireStaffGrant){
 const user=req.user||{};
 // Ίδιο δικαίωμα με την «Περιγραφή» της κάρτας στην Αποθήκη, επανελεγμένο στην ίδια συναλλαγή.
 if(user.staffAccess===true)await verify(tx,user,storeId,"products.edit");
 else if(user.tokenType==="STORE_OPERATOR"||!roles.has(user.role))throw fail(403,"Δεν έχεις δικαίωμα αλλαγής ονόματος κάρτας.");
 const next=String(name||"").trim();
 if(!productId||next.length<2)throw fail(400,"Διάλεξε πρώτα το είδος και γράψε την περιγραφή.");
 const [card]=await tx.$queryRaw`SELECT p."id",p."name" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=true
  WHERE p."id"=${productId} AND p."companyId"=${companyId} AND p."active"=true LIMIT 1 FOR UPDATE OF p`;
 if(!card)throw fail(404,"Δεν βρέθηκε ενεργό είδος στο κατάστημα.");
 if(card.name===next)return null;
 await tx.$executeRaw`UPDATE "Product" SET "name"=${next},"updatedAt"=NOW() WHERE "id"=${card.id} AND "companyId"=${companyId}`;
 return {productId:card.id,from:card.name,to:next};
}
