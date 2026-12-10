function gtinKey(barcode){
  if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(barcode??""))return null;
  const sum=[...barcode].reverse().reduce((total,digit,index)=>total+Number(digit)*(index%2?3:1),0);
  return sum%10===0?barcode.padStart(14,"0"):null;
}

export function centralSalesProductTotals(stores){
  const totals=new Map();
  for(const store of stores){
    for(const product of store.products){
      const gtin=gtinKey(product.barcode);
      const key=gtin?`gtin:${gtin}`:product.productId?`product:${product.productId}`:`description:${JSON.stringify([store.id,product.name])}`;
      if(!totals.has(key))totals.set(key,{...product,key,quantity:0,amount:0});
      const total=totals.get(key);
      total.quantity+=product.quantity;
      total.amount+=product.amount;
      if(total.sku!==product.sku)total.sku=null;
    }
  }
  return [...totals.values()].sort((a,b)=>a.name.localeCompare(b.name,"el")||a.key.localeCompare(b.key));
}
