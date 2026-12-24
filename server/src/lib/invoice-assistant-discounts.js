// PurchaseOrderLine stores percentage discounts and calculates without the
// supplier's per-line cent rounding. Keep the printed percentage in slot two;
// slot one represents the effective fixed deduction for that printed net.
export function invoiceAssistantDiscounts({quantity,unitCost,unitDiscountAmount,printedDiscounts,netAmount}){
  const discounts=unitDiscountAmount>0?[unitDiscountAmount/unitCost*100,printedDiscounts[0],printedDiscounts[1]]:[...printedDiscounts];
  if(!(unitDiscountAmount>0))return discounts;
  const factor=(1-discounts[1]/100)*(1-discounts[2]/100);
  const calculated=quantity*unitCost*(1-discounts[0]/100)*factor;
  if(!Number.isFinite(calculated)||!Number.isFinite(netAmount)||Math.abs(calculated-netAmount)>0.05||!(factor>0))return discounts;
  const effective=100*(1-netAmount/(quantity*unitCost*factor));
  if(Number.isFinite(effective)&&effective>=0&&effective<100)discounts[0]=effective;
  return discounts;
}

// Many invoices print the SAME discount twice: once as a percentage and once
// as its amount for the whole line (5,24 | 15% | 0,79 | 4,45). The printed net
// decides whether the two are successive or two views of one deduction.
// Returns null when no reading of the printed discounts gives the printed net.
export function resolveLineDiscount({quantity,unitCost,lineDiscountAmount,printedDiscounts,netAmount}){
  const factor=printedDiscounts.reduce((value,discount)=>value*(1-discount/100),1),gross=quantity*unitCost;
  const readings=[
    {lineDiscountAmount,printedDiscounts,net:(gross-lineDiscountAmount)*factor},
    {lineDiscountAmount:0,printedDiscounts,net:gross*factor},
    {lineDiscountAmount,printedDiscounts:[0,0,0],net:gross-lineDiscountAmount}
  ].map(reading=>({...reading,difference:Math.abs(reading.net-netAmount)})).filter(reading=>reading.difference<=0.05);
  if(!readings.length)return null;
  const best=readings.reduce((chosen,reading)=>reading.difference<chosen.difference-1e-9?reading:chosen);
  return {lineDiscountAmount:best.lineDiscountAmount,printedDiscounts:best.printedDiscounts};
}

// A free line keeps its printed list price and is wholly discounted: 100%, or a
// discount amount equal to the price. The printed net must itself be zero.
export function freeLineDiscounts({quantity,unitCost,unitDiscountAmount=0,lineDiscountAmount=0,printedDiscounts,netAmount}){
  if(!(quantity>0&&unitCost>0)||!Number.isFinite(netAmount)||Math.abs(netAmount)>=0.005)return null;
  const free=printedDiscounts.some(value=>value===100)||
    lineDiscountAmount>0&&Math.abs(lineDiscountAmount-quantity*unitCost)<=0.01||
    unitDiscountAmount>0&&Math.abs(unitDiscountAmount-unitCost)<0.005;
  return free?[100,0,0]:null;
}

// Some suppliers print the unit price AFTER the discount and still show the
// discount for information (6 | 0,72 | 20% | 0,18 | 4,30). Subtracting it again
// is wrong. A candidate only when quantity x price already gives the printed net
// within the cent rounding of the price, and no reading that deducts a printed
// discount gives it. Returns the net unit price, otherwise null.
export function alreadyDiscountedUnitCost({quantity,unitCost,unitDiscountAmount=0,lineDiscountAmount=0,printedDiscounts,netAmount}){
  const amount=value=>Number.isFinite(value)&&value>0?value:0;
  const percentages=printedDiscounts.map(amount),perUnit=amount(unitDiscountAmount),perLine=amount(lineDiscountAmount);
  if(!(quantity>0&&unitCost>0&&netAmount>0)||![quantity,unitCost,netAmount].every(Number.isFinite))return null;
  if(!perUnit&&!perLine&&!percentages.some(value=>value>0))return null;
  const gross=quantity*unitCost,factor=percentages.reduce((value,discount)=>value*(1-discount/100),1);
  const difference=Math.abs(gross-netAmount);
  if(difference>quantity*0.005+0.0051)return null;
  const deductions=[perUnit*quantity,perLine].filter(value=>value>0);
  const discounted=[...(factor<1?[gross*factor]:[]),...deductions.flatMap(value=>[gross-value,(gross-value)*factor])];
  if(discounted.some(net=>Math.abs(net-netAmount)<=Math.max(0.05,difference)))return null;
  return Math.round(netAmount/quantity*1e6)/1e6;
}

// One mismatched line may just be a misread discount, so a candidate also needs
// evidence from the paper: the printed amount is the discount that led to this
// net price (0,72 x 20/80 = 0,18), or at least two discounted lines and every
// discounted line of the document follow the same pattern. Returns, per line,
// the net unit price or null.
export function alreadyDiscountedUnitCosts(rows){
  const amount=value=>Number.isFinite(value)&&value>0?value:0;
  const costs=rows.map(row=>alreadyDiscountedUnitCost(row));
  const discounted=rows.flatMap((row,index)=>row.netAmount>0&&[...row.printedDiscounts,row.unitDiscountAmount,row.lineDiscountAmount].some(value=>amount(value)>0)?[index]:[]);
  const wholeDocument=discounted.length>=2&&discounted.every(index=>costs[index]!==null);
  return costs.map((cost,index)=>{
    if(cost===null||wholeDocument)return cost;
    const {quantity,unitCost,printedDiscounts,unitDiscountAmount,lineDiscountAmount}=rows[index];
    const factor=printedDiscounts.map(amount).reduce((value,discount)=>value*(1-discount/100),1);
    if(!(factor>0&&factor<1))return null;
    const ratio=(1-factor)/factor,perUnit=unitCost*ratio,rounding=0.005*(1+ratio)+0.0001;
    const matches=amount(unitDiscountAmount)>0&&Math.abs(unitDiscountAmount-perUnit)<=rounding||
      amount(lineDiscountAmount)>0&&(Math.abs(lineDiscountAmount-perUnit)<=rounding||Math.abs(lineDiscountAmount-perUnit*quantity)<=rounding*quantity);
    return matches?cost:null;
  });
}
