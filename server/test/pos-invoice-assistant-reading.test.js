import assert from "node:assert/strict";
import test from "node:test";
import {assistantRowsToProductLines} from "../src/lib/pos-invoice-assistant-reading.js";
import {claimsCompletePrintedTable,verifiedPrintedTableForPersistence} from "../src/invoice-line-reconciliation.js";
import {alreadyDiscountedUnitCost,alreadyDiscountedUnitCosts,invoiceAssistantDiscounts,resolveLineDiscount} from "../src/lib/invoice-assistant-discounts.js";

const line=(overrides={})=>({page:"1",rawText:"001 ΚΑΦΕΣ 2 1,00 2,00 13% 2,26",code:"001",description:"ΚΑΦΕΣ",quantity:"2",unit:"PIECE",unitsPerPackage:"1",unitCost:"1",discount1:"0",discount2:"0",discount3:"0",netAmount:"2",exciseTotal:"0",vatRate:"13",grossAmount:"2.26",confidence:"certain",...overrides});
const reading=(overrides={})=>({expectedPageCount:1,visiblePageNumbers:[1],printedTotal:"2.26",lines:[line()],...overrides});

test("assistant maps a complete physical line into the existing POS draft format",()=>{
  const rows=assistantRowsToProductLines(reading(),{pageCount:1,totalGross:2.26});
  assert.equal(rows.length,1);
  assert.equal(rows[0].quantity,2);
  assert.equal(rows[0].sourceColumnsVerified,true);
  assert.equal(rows[0].sourceFileIndex,0);
});

test("assistant cannot fill a draft when only page two of two is visible",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({expectedPageCount:2,visiblePageNumbers:[2]}),{pageCount:1,totalGross:2.26}),/όλες τις φυσικές σελίδες/);
});

test("one unnumbered full sheet can fill the existing draft",()=>{
  const rows=assistantRowsToProductLines(reading({expectedPageCount:0,visiblePageNumbers:[],singlePageComplete:true}),{pageCount:1,totalGross:2.26});
  assert.equal(rows.length,1);
  assert.equal(rows[0].sourceColumnsVerified,true);
});

test("one complete sheet marked page 1 without a printed page count can fill the draft",()=>{
  const rows=assistantRowsToProductLines(reading({expectedPageCount:0,visiblePageNumbers:[1],singlePageComplete:true}),{pageCount:1,totalGross:2.26});
  assert.equal(rows.length,1);
});

test("one unnumbered sheet with unverified footer cannot fill the draft",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({expectedPageCount:0,visiblePageNumbers:[],singlePageComplete:false}),{pageCount:1,totalGross:2.26}),/όλες τις φυσικές σελίδες/);
});

test("matching header total does not conceal a wrong physical row",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({lines:[line({quantity:"3"})]}),{pageCount:1,totalGross:2.26}),/αριθμητική/);
});

test("printed invoice quantity stays separate from stock package conversion",()=>{
  const rows=assistantRowsToProductLines(reading({printedTotal:"5424",lines:[line({rawText:"001 ΚΑΦΕΣ 48 ΠΑΚ 100 100,00 4800,00 13% 5424,00",quantity:"48",unit:"PACKAGE",unitsPerPackage:"100",unitCost:"100",netAmount:"4800",grossAmount:"5424"})]}),{pageCount:1,totalGross:5424});
  assert.equal(rows[0].quantity,48);
  assert.equal(rows[0].unitsPerPackage,100);
  assert.equal(rows[0].unit,"PACKAGE");
});


test("printed quantity catches an omitted physical row even when payable matches",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({printedQuantityTotal:"3"}),{pageCount:1,totalGross:2.26}),/τυπωμένες ποσότητες/);
});

test("printed net catches a description-only reading",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({printedNetTotal:"3.00"}),{pageCount:1,totalGross:2.26}),/καθαρές αξίες/);
});

test("fixed basket discount preserves original price and printed percentage",()=>{
  const item=line({rawText:"001 ΡΟΛΟ 2 1,270 0,23 1,040 18% 1,70 13%",unitCost:"1.27",unitDiscountAmount:"0.23",discount1:"18",netAmount:"1.70",grossAmount:"1.92"});
  const [mapped]=assistantRowsToProductLines(reading({printedTotal:"1.92",printedQuantityTotal:"2",printedNetTotal:"1.70",lines:[item]}),{pageCount:1,totalGross:1.92});
  assert.equal(mapped.unitCost,1.27);
  assert.ok(Math.abs(mapped.discount1-0.23/1.27*100)<0.5);
  assert.equal(mapped.discount2,18);
  assert.ok(Math.abs(mapped.quantity*mapped.unitCost*(1-mapped.discount1/100)*(1-mapped.discount2/100)-1.70)<1e-8);
});

test("cent-rounded printed net survives the draft percentage calculation across many lines",()=>{
  const rows=Array.from({length:18},()=>({quantity:2,unitCost:1.27,unitDiscountAmount:0.23,printedDiscounts:[18,0,0],netAmount:1.70}));
  const calculated=rows.reduce((sum,row)=>{
    const discounts=invoiceAssistantDiscounts(row);
    assert.equal(discounts[1],18);
    return sum+row.quantity*row.unitCost*discounts.reduce((factor,value)=>factor*(1-value/100),1);
  },0);
  assert.ok(Math.abs(calculated-18*1.70)<1e-8);
});

test("an incorrect printed net cannot be used to tune a basket discount",()=>{
  const discounts=invoiceAssistantDiscounts({quantity:2,unitCost:1.27,unitDiscountAmount:0.23,printedDiscounts:[18,0,0],netAmount:1.55});
  assert.ok(Math.abs(discounts[0]-0.23/1.27*100)<1e-8);
});

test("small gross rounding noise across a full table uses net, excise and VAT before footer comparison",()=>{
  const lines=Array.from({length:18},()=>line({grossAmount:"2.27"}));
  const rows=assistantRowsToProductLines(reading({printedTotal:"40.68",printedQuantityTotal:"36",printedNetTotal:"36.00",lines}),{pageCount:1,totalGross:40.68});
  assert.equal(rows.length,18);
  assert.ok(Math.abs(rows.reduce((sum,row)=>sum+row.grossAmount,0)-40.68)<0.000001);
});

test("material gross contradiction in one row cannot be repaired by the footer",()=>{
  assert.throws(()=>assistantRowsToProductLines(reading({lines:[line({grossAmount:"2.40"})]}),{pageCount:1,totalGross:2.26}),/μικτή αξία της γραμμής/);
});

test("printed whole-line discount preserves the first physical row economics",()=>{
  const item=line({rawText:"703177 ΓΑΛΟΠΟΥΛΑ 3 1,5900 4,77 1,91 2,86 13%",code:"703177",description:"ΓΑΛΟΠΟΥΛΑ",quantity:"3",unitCost:"1.59",lineDiscountAmount:"1.91",netAmount:"2.86",grossAmount:"3.23"});
  const [row]=assistantRowsToProductLines(reading({printedTotal:"3.23",printedQuantityTotal:"3",printedNetTotal:"2.86",lines:[item]}),{pageCount:1,totalGross:3.23});
  assert.equal(row.unitCost,1.59);
  assert.ok(Math.abs(row.discount1-(1.91/4.77*100))<0.1);
  assert.ok(Math.abs(row.quantity*row.unitCost*(1-row.discount1/100)-2.86)<0.000001);
});

test("contradictory printed whole-line discount remains blocked",()=>{
  const item=line({rawText:"703177 ΓΑΛΟΠΟΥΛΑ 3 1,5900 4,77 1,91 2,86 13%",code:"703177",description:"ΓΑΛΟΠΟΥΛΑ",quantity:"3",unitCost:"1.59",lineDiscountAmount:"1.00",netAmount:"2.86",grossAmount:"3.23"});
  assert.throws(()=>assistantRowsToProductLines(reading({printedTotal:"3.23",lines:[item]}),{pageCount:1,totalGross:3.23}),/τυπωμένη έκπτωση/);
});

// Real rows (24/12/2026): the same discount printed as percentage and as amount.
test("one discount printed both as percentage and as line amount is deducted once",()=>{
  const cases=[
    {quantity:"1",unitCost:"5.24",discount1:"15",lineDiscountAmount:"0.79",netAmount:"4.45",grossAmount:"5.03"},
    {quantity:"12",unitCost:"2.12",discount1:"15",lineDiscountAmount:"3.82",netAmount:"21.62",grossAmount:"24.43"},
    {quantity:"24",unitCost:"1.69",discount1:"5",lineDiscountAmount:"2.03",netAmount:"38.53",grossAmount:"43.54"},
    {quantity:"10",unitCost:"10",discount1:"10",discount2:"5",discount3:"2",lineDiscountAmount:"16.21",netAmount:"83.79",grossAmount:"94.68"}
  ];
  for(const values of cases){
    const item=line({rawText:`703177 ΕΙΔΟΣ ${values.quantity} ${values.netAmount}`,code:"703177",description:"ΕΙΔΟΣ",...values});
    const [row]=assistantRowsToProductLines(reading({printedTotal:values.grossAmount,lines:[item]}),{pageCount:1,totalGross:Number(values.grossAmount)});
    assert.ok(Math.abs(row.discount1-Number(values.discount1))<0.1);
    assert.ok(Math.abs(row.quantity*row.unitCost*(1-row.discount1/100)*(1-row.discount2/100)*(1-row.discount3/100)-Number(values.netAmount))<=0.05);
  }
});

test("line amount wins when the printed percentage is only its rounded view, and successive discounts still work",()=>{
  assert.deepEqual(resolveLineDiscount({quantity:100,unitCost:10,lineDiscountAmount:333.33,printedDiscounts:[33,0,0],netAmount:666.67}),{lineDiscountAmount:333.33,printedDiscounts:[0,0,0]});
  assert.deepEqual(resolveLineDiscount({quantity:10,unitCost:10,lineDiscountAmount:20,printedDiscounts:[10,0,0],netAmount:72}),{lineDiscountAmount:20,printedDiscounts:[10,0,0]});
  assert.equal(resolveLineDiscount({quantity:10,unitCost:10,lineDiscountAmount:20,printedDiscounts:[10,0,0],netAmount:75}),null);
});

// Real layout (004547): paid drinks followed by free ones at 100%.
const paid=()=>line({rawText:"1676447 FUZE TEA 24 1,26 30,24 13",code:"1676447",description:"FUZE TEA",quantity:"24",unitCost:"1.26",netAmount:"30.24",grossAmount:"34.17"});
const free=(values={})=>line({rawText:"9907051 POWERADE 2 1,31 100,00 0,00 13",code:"9907051",description:"POWERADE",quantity:"2",unitCost:"1.31",discount1:"100",netAmount:"0",grossAmount:"0",...values});
const withFree=item=>assistantRowsToProductLines(reading({printedTotal:"34.17",printedQuantityTotal:"26",printedNetTotal:"30.24",lines:[paid(),item]}),{pageCount:1,totalGross:34.17});

test("free goods enter with their printed price, 100% discount and zero value, however the discount is printed",()=>{
  for(const values of [{},{lineDiscountAmount:"2.62"},{discount1:"0",lineDiscountAmount:"2.62"},{discount1:"0",unitDiscountAmount:"1.31"}]){
    const rows=withFree(free(values));
    assert.deepEqual([rows[1].quantity,rows[1].unitCost,rows[1].discount1,rows[1].discount2,rows[1].netAmount,rows[1].grossAmount],[2,1.31,100,0,0,0]);
    assert.equal(claimsCompletePrintedTable(rows),true);
    const saved=verifiedPrintedTableForPersistence(rows,34.17);
    assert.equal(saved[1].discount1,100);
    assert.equal(saved[1].netAmount,0);
  }
});

test("a zero amount without a full discount, or a full discount with an amount, still needs review",()=>{
  assert.throws(()=>withFree(free({discount1:"0"})),/γραμμής 2/);
  assert.throws(()=>withFree(free({discount1:"50"})),/γραμμής 2/);
  assert.throws(()=>assistantRowsToProductLines(reading({printedTotal:"36.43",lines:[paid(),free({netAmount:"2",grossAmount:"2.26"})]}),{pageCount:1,totalGross:36.43}),/γραμμή 2/);
  const rows=withFree(free());
  assert.equal(verifiedPrintedTableForPersistence([rows[0],{...rows[1],discount1:0}],34.17),null);
  assert.equal(verifiedPrintedTableForPersistence([rows[0],{...rows[1],netAmount:undefined}],34.17),null);
});

const unnumberedReading=(overrides={})=>reading({
  expectedPageCount:0,
  visiblePageNumbers:[],
  singlePageComplete:false,
  printedQuantityTotal:"4",
  printedNetTotal:"4.00",
  printedVatTotal:"0.52",
  printedTotal:"4.52",
  unnumberedPageEvidence:[
    {imageIndex:1,documentNumber:"LAB-UNNUMBERED-01",fullPageVisible:true,printedTotalsVisible:false},
    {imageIndex:2,documentNumber:"LAB-UNNUMBERED-01",fullPageVisible:true,printedTotalsVisible:true}
  ],
  lines:[line(),line({page:"2"})],
  ...overrides
});
const unnumberedContext={pageCount:2,totalGross:4.52,documentNumber:"LAB-UNNUMBERED-01"};

test("two unnumbered photographs fill the draft only with matching sheet identity and printed totals",()=>{
  const rows=assistantRowsToProductLines(unnumberedReading(),unnumberedContext);
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(row=>row.sourceFileIndex),[0,1]);
  assert.ok(rows.every(row=>row.sourceColumnsVerified));
});

test("unnumbered pages in one PDF preserve physical page provenance",()=>{
  const rows=assistantRowsToProductLines(unnumberedReading(),{
    ...unnumberedContext,
    pageSources:[{sourceFileIndex:0,sourcePage:1},{sourceFileIndex:0,sourcePage:2}]
  });
  assert.deepEqual(rows.map(row=>[row.sourceFileIndex,row.sourcePage]),[[0,1],[0,2]]);
});

test("matching amounts cannot authorize an unnumbered sheet from another invoice",()=>{
  const input=unnumberedReading();
  input.unnumberedPageEvidence[1].documentNumber="ANOTHER-INVOICE";
  assert.throws(()=>assistantRowsToProductLines(input,unnumberedContext),/όλες τις φυσικές σελίδες/);
  assert.throws(()=>assistantRowsToProductLines(unnumberedReading(),{...unnumberedContext,documentNumber:undefined}),/όλες τις φυσικές σελίδες/);
});

test("missing, repeated or cropped unnumbered sheet evidence cannot fill a draft",()=>{
  for(const change of [
    input=>input.unnumberedPageEvidence.pop(),
    input=>input.unnumberedPageEvidence[1].imageIndex=1,
    input=>input.unnumberedPageEvidence[0].fullPageVisible=false,
    input=>input.unnumberedPageEvidence[1].printedTotalsVisible=false
  ]){
    const input=unnumberedReading();
    change(input);
    assert.throws(()=>assistantRowsToProductLines(input,unnumberedContext),/όλες τις φυσικές σελίδες/);
  }
});

test("unnumbered sheet evidence requires readable and reconciling printed quantity, net and payable",()=>{
  for(const overrides of [
    {printedQuantityTotal:""},{printedNetTotal:""},{printedTotal:""},
    {printedQuantityTotal:"4?"},{printedNetTotal:"4?"},
    {printedQuantityTotal:"5"},{printedNetTotal:"5.00"},{printedTotal:"5.00"}
  ])assert.throws(()=>assistantRowsToProductLines(unnumberedReading(overrides),unnumberedContext));
});

test("complete unnumbered evidence does not waive VAT or per-line discount verification",()=>{
  assert.throws(()=>assistantRowsToProductLines(unnumberedReading({printedVatTotal:"0.80"}),unnumberedContext),/ΦΠΑ/);
  assert.throws(()=>assistantRowsToProductLines(unnumberedReading({lines:[line({discount1:"10"}),line({page:"2"})]}),unnumberedContext),/αριθμητική/);
});

test("numbered multipage invoices retain their existing validation without unnumbered evidence",()=>{
  const rows=assistantRowsToProductLines(unnumberedReading({expectedPageCount:2,visiblePageNumbers:[1,2],unnumberedPageEvidence:[]}),{pageCount:2,totalGross:4.52});
  assert.equal(rows.length,2);
});

// ΤΔΑ1555 (23/12/2026): the printed unit price is already after the 20%.
const netPriceRows=[
  ["000169","ΠΑΣΤΕΛΙ ΑΝΑΜΕΙΚΤΟ","6","0,72","0,18","4,30","0,56","4,86"],
  ["000024","ΠΑΣΤΕΛΙ ΜΕ ΣΟΥΣΑΜΙ","6","0,72","0,18","4,30","0,56","4,86"],
  ["000025","ΠΑΣΤΕΛΙ ΜΕ ΦΥΣΤΙΚΙ","6","0,85","0,21","5,10","0,66","5,76"],
  ["000012","ΚΑΡΑΜΕΛΕΣ ΦΙΛΙΟΥ ΤΡΙΑΝΤΑΦΥΛΛΟ 60ΓΡ","12","0,79","0,20","9,45","1,23","10,68"]
];
const netPriceReading=discount=>reading({printedTotal:"26.16",printedQuantityTotal:"",printedNetTotal:"23.15",printedVatTotal:"3.01",lines:netPriceRows.map(([code,description,quantity,unitCost,amount,netAmount,vat,grossAmount])=>
  line({rawText:`${code} ${description} ΤΕΜ ${quantity} ${unitCost} 20 ${amount} 13 ${netAmount} ${vat} ${grossAmount}`,code,description,quantity,unitCost,netAmount,grossAmount,...discount(amount,quantity)}))});

for(const [name,discount] of [
  ["percentage and unit amount",amount=>({discount1:"20",unitDiscountAmount:amount})],
  ["percentage only",()=>({discount1:"20"})],
  ["percentage and the same amount read as line amount",amount=>({discount1:"20",lineDiscountAmount:amount})]
])test(`a price printed after the discount is not discounted again: ${name}`,()=>{
  const rows=assistantRowsToProductLines(netPriceReading(discount),{pageCount:1,totalGross:26.16});
  assert.equal(rows.length,4);
  assert.deepEqual(rows.map(row=>[row.discount1,row.discount2,row.discount3]),Array(4).fill([0,0,0]));
  const net=rows.reduce((sum,row)=>sum+row.quantity*row.unitCost,0);
  assert.ok(Math.abs(net-23.15)<0.001);
  assert.ok(Math.abs(net*1.13-26.16)<0.005);
});

test("a real discount is never dropped as an already discounted price",()=>{
  const round=value=>Math.round(value*100)/100;
  for(const quantity of [1,2,3,6,12,24,100,500])for(const unitCost of [0.05,0.1,0.72,1.27,5.24,19.9,120])for(const percent of [0.5,1,2,3,5,10,15,20,33.33,50]){
    const netAmount=round(quantity*unitCost*(1-percent/100)),amount=round(quantity*unitCost*percent/100);
    if(!(netAmount>0))continue;
    const base={quantity,unitCost,netAmount};
    for(const input of [
      {...base,printedDiscounts:[percent,0,0]},
      {...base,printedDiscounts:[0,0,0],lineDiscountAmount:amount},
      {...base,printedDiscounts:[percent,0,0],lineDiscountAmount:amount}
    ])assert.equal(alreadyDiscountedUnitCost(input),null,JSON.stringify(input));
  }
});

test("no printed discount, a free line or a price that does not give the net stay untouched",()=>{
  assert.equal(alreadyDiscountedUnitCost({quantity:6,unitCost:0.72,printedDiscounts:[0,0,0],netAmount:4.3}),null);
  assert.equal(alreadyDiscountedUnitCost({quantity:6,unitCost:0.72,printedDiscounts:[100,0,0],netAmount:0}),null);
  assert.equal(alreadyDiscountedUnitCost({quantity:6,unitCost:0.72,printedDiscounts:[20,0,0],netAmount:4}),null);
  assert.equal(alreadyDiscountedUnitCost({quantity:6,unitCost:0.72,printedDiscounts:[20,0,0],netAmount:NaN}),null);
});

test("one line needs the printed discount amount as evidence, not only a mismatch",()=>{
  const row={quantity:6,unitCost:0.72,printedDiscounts:[20,0,0],netAmount:4.3};
  assert.deepEqual(alreadyDiscountedUnitCosts([row]),[null]);
  assert.deepEqual(alreadyDiscountedUnitCosts([{...row,unitDiscountAmount:0.05}]),[null]);
  assert.deepEqual(alreadyDiscountedUnitCosts([{...row,unitDiscountAmount:0.18}]),[0.716667]);
  assert.deepEqual(alreadyDiscountedUnitCosts([{...row,lineDiscountAmount:1.08}]),[0.716667]);
  const normal={quantity:6,unitCost:1,printedDiscounts:[20,0,0],netAmount:4.8};
  assert.deepEqual(alreadyDiscountedUnitCosts([row,row,normal]),[null,null,null]);
  assert.deepEqual(alreadyDiscountedUnitCosts([row,row,{...normal,printedDiscounts:[0,0,0],netAmount:6}]),[0.716667,0.716667,null]);
});
