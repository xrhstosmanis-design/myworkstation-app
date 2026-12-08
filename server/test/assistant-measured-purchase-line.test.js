import test from 'node:test';
import assert from 'node:assert/strict';
import { measuredPurchaseLineInput, assertMeasuredPurchasePosting } from '../src/lib/assistant-measured-purchase-line.js';

test('kg and liters retain printed quantity and price, with a single stock multiplier', () => {
  for (const [printedMeasureUnit, stockMeasureUnit, quantity, stock] of [['KG','GR',2.5,2500],['LITER','ML',0.75,750]]) {
    const input={printedMeasureUnit,stockMeasureUnit,quantity,unitCost:10,productId:'catalog'};
    const line=measuredPurchaseLineInput(input);
    assert.equal(line.quantity,quantity);
    assert.equal(line.unitCost,10);
    assert.equal(line.quantity*line.stockUnitsPerInvoiceUnit,stock);
    assert.doesNotThrow(()=>assertMeasuredPurchasePosting([line],[{id:'catalog',unit:stockMeasureUnit}]));
    assert.throws(()=>assertMeasuredPurchasePosting([line],[{id:'catalog',unit:printedMeasureUnit}]),{status:409});
    assert.throws(()=>assertMeasuredPurchasePosting([line],[]),{status:409});
    assert.throws(()=>measuredPurchaseLineInput({...input,stockUnitsPerInvoiceUnit:1}),{status:409});
    assert.throws(()=>measuredPurchaseLineInput({invoiceUnit:'PIECE'},line),{status:409});
  }
});

test('receipt math does not invent a unit or round away printed quantity',()=>{
  const legacy={invoiceUnit:'PIECE',quantity:2,description:'Two 500 ml bottles'};
  assert.equal(measuredPurchaseLineInput(legacy),legacy);
  for(const quantity of [0.000001,1.00001,0,-1]){
    assert.throws(()=>measuredPurchaseLineInput({printedMeasureUnit:'KG',stockMeasureUnit:'GR',quantity}),{status:409});
  }
  assert.throws(()=>measuredPurchaseLineInput({printedMeasureUnit:'KG',stockMeasureUnit:'ML',quantity:1}),{status:409});
  assert.equal(measuredPurchaseLineInput({printedMeasureUnit:'KG',stockMeasureUnit:'KG',quantity:1}).stockUnitsPerInvoiceUnit,1);
});
