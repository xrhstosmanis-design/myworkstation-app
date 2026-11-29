export function roundSupplierQuantity(quantity, pack, minimum = 0) {
 if (!(quantity > 0)) return quantity;
 quantity = Math.max(quantity, minimum);
 if (!(pack > 1)) return quantity;
 return Number((Math.ceil(Number((quantity / pack).toPrecision(12))) * pack).toFixed(4));
}

export function compareProposalPacks(offers, need, minimum=0) {
 if(!(need>0))return [];
 return offers.flatMap(offer=>{
  if(!(offer.pack>=1)||!offer.code||offer.cost==null||!Number.isFinite(offer.cost)||offer.cost<0)return [];
  const quantity=roundSupplierQuantity(need,offer.pack,minimum);
  return [{...offer,quantity,cents:Math.round(quantity/offer.pack*offer.cost*100)}];
 }).sort((a,b)=>a.cents-b.cents||a.quantity-b.quantity||a.code.localeCompare(b.code));
}

export function applyProposalPacks(report, selections={}) {
 const remaining=new Set(Object.keys(selections));
 const rows=report.rows.map(row=>{
  if(!remaining.delete(row.productId))return row;
  const option=row.packOptions?.find(item=>item.id===selections[row.productId]);
  if(!option)throw new Error('Η συσκευασία δεν ανήκει στην πρόταση.');
  return {...row,orderSupplierCode:option.code,supplierPack:option.pack>1?option.pack:null,
   orderPackageCost:option.pack>1?option.cost:null,orderUnitCost:option.cost/option.pack,
   suggestedQuantity:option.quantity};
 });
 if(remaining.size)throw new Error('Βρέθηκε είδος εκτός της εμφανιζόμενης πρότασης.');
 return {...report,rows};
}

export function applyProposalQuantities(report, edits = {}) {
 const remaining = new Set(Object.keys(edits));
 const rows = report.rows.map(row => {
  if (!remaining.delete(row.productId)) return row;
  const quantity = edits[row.productId];
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000 ||
      Number(quantity.toFixed(4)) !== quantity) throw new Error('Μη έγκυρη ποσότητα πρότασης.');
  const warnings = (row.warnings || []).filter(w => w !== 'Χειροκίνητη ποσότητα.');
  if (quantity > 0 && roundSupplierQuantity(quantity, row.supplierPack) !== quantity) {
   warnings.push('Η ποσότητα δεν είναι πολλαπλάσιο της γνωστής συσκευασίας.');
  }
  return {...row, suggestedQuantity: quantity, warnings: [...warnings, 'Χειροκίνητη ποσότητα.']};
 });
 if (remaining.size) throw new Error('Βρέθηκε είδος εκτός της εμφανιζόμενης πρότασης.');
 return {...report, rows};
}

export function proposalSupplierTotals(rows) {
 const totals = new Map();
 for (const row of rows) {
  if (row.suggestedQuantity === 0) continue;
  const id = row.orderSupplierId ?? null;
  if (!totals.has(id)) totals.set(id, {id, name: row.orderSupplierName || 'Χωρίς προμηθευτή', cents: 0, missing: 0});
  const total = totals.get(id);
  if (!(row.suggestedQuantity > 0) || row.orderUnitCost == null) total.missing++;
  else total.cents += Math.round(row.suggestedQuantity * row.orderUnitCost * 100);
 }
 return [...totals.values()];
}

export function proposalUrgency(row, leadDays) {
 if (row.currentStock == null) return 0;
 if (row.currentStock <= 0) return row.dailyDemand > 0 ? 3 : 1;
 if (row.daysRemaining != null && row.daysRemaining <= leadDays) return 2;
 return 0;
}
