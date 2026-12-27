// Ίδιος κανόνας με τις mws_preparation_stock_card / mws_preparation_stock_quantity (routes/store-preparation.js),
// για διαδρομές που γράφουν απόθεμα συνταγής από Node (online παραγγελίες).
// Γραμμή PreparationRecipeLine με "automatic"=FALSE: «productId» = γενικό υλικό (ή η ίδια η κάρτα),
// «ingredientProductId» = κάρτα αγοράς, «quantity/unit» = τι περιέχει μία μονάδα αποθέματος της κάρτας.
const round4=value=>Math.round((Number(value)+Number.EPSILON)*10000)/10000;
const MEASURED={KG:'GR',LITER:'ML'};

export async function recipeStockTarget(db,{companyId,storeId,ingredientProductId,quantity,unit}){
  const used=Number(quantity||0);
  const cards=await db.$queryRaw`SELECT p."id" AS "productId",r."quantity" AS "content",sp."id" AS "storeProductId",COALESCE(sp."currentStock",0) AS "currentStock"
    FROM "PreparationRecipeLine" r
    JOIN "Product" p ON p."id"=r."ingredientProductId" AND p."companyId"=r."companyId" AND p."active"=TRUE
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=TRUE
    WHERE r."companyId"=${companyId} AND r."productId"=${ingredientProductId} AND r."ingredientProductId"<>${ingredientProductId}
      AND r."automatic"=FALSE AND r."unit"=${unit} AND r."quantity">0`;
  if(cards.length===1)return {...cards[0],linked:true,quantity:round4(used/Number(cards[0].content))};
  const own=(await db.$queryRaw`SELECT p."unit",(SELECT r."quantity" FROM "PreparationRecipeLine" r WHERE r."companyId"=p."companyId" AND r."ingredientProductId"=p."id" AND r."automatic"=FALSE AND r."unit"=${unit} AND r."quantity">0 ORDER BY (r."productId"=p."id") DESC,r."productId" LIMIT 1) AS "content" FROM "Product" p WHERE p."id"=${ingredientProductId} AND p."companyId"=${companyId}`)[0];
  if(own&&MEASURED[own.unit]===unit)return {productId:ingredientProductId,linked:false,quantity:round4(used/1000)};
  if(own?.content&&['PIECE','PCS','PACKAGE'].includes(own.unit))return {productId:ingredientProductId,linked:false,quantity:round4(used/Number(own.content))};
  return {productId:ingredientProductId,linked:false,quantity:used};
}

export async function isMilkCard(db,{companyId,ingredientProductId}){
  return (await db.$queryRaw`SELECT 1 AS "ok" FROM "PreparationRecipeLine" r JOIN "Product" m ON m."id"=r."productId" AND m."companyId"=r."companyId" WHERE r."companyId"=${companyId} AND r."ingredientProductId"=${ingredientProductId} AND r."automatic"=FALSE AND m."sku" LIKE 'MWS-PREP-MILK%' LIMIT 1`).length>0;
}
