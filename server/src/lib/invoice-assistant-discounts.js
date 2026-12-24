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
