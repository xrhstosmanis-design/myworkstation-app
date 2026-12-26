import test from 'node:test';
import assert from 'node:assert/strict';
import {assertSingleBarcode,barcodeValues,splitBarcode,splitBarcodeRows} from '../src/lib/product-barcode-codes.js';

test('a joined value gives its codes; words and prices stay together',()=>{
  assert.deepEqual(splitBarcode('5201024783558, 5201024009580,'),{codes:['5201024783558','5201024009580'],rest:''});
  assert.deepEqual(splitBarcode('4001686519820,MAOAM,4001686519042'),{codes:['4001686519820','4001686519042'],rest:'MAOAM'});
  assert.deepEqual(splitBarcode('8500001031420,19,00'),{codes:['8500001031420'],rest:'19,00'});
  assert.deepEqual(splitBarcode('ΠΑΙΧΝΙΔΙΑ 0,70'),{codes:[],rest:'ΠΑΙΧΝΙΔΙΑ 0,70'});
  assert.deepEqual(barcodeValues('5201024783558'),['5201024783558']);
  assert.deepEqual(barcodeValues(''),[]);
});

test('card rows: one row per code, same price, no repeats, stored old values stay',()=>{
  const row={barcode:'111111,222222',unitMultiplier:1,salePrice:2,name:null},plain={barcode:'222222',unitMultiplier:6,salePrice:null,name:'x'};
  assert.deepEqual(splitBarcodeRows([row,plain]),[{...row,barcode:'111111'},plain]);
  assert.deepEqual(splitBarcodeRows([row],['111111,222222']),[row]);
  assert.equal(splitBarcodeRows([plain,plain]).length,2,'a real repeat still reaches the duplicate check');
});

test('one-barcode screens refuse several codes',()=>{
  assert.throws(()=>assertSingleBarcode('111111,222222'),error=>error.status===400);
  assertSingleBarcode('111111,222222','111111,222222');
  for(const value of [null,undefined,'','111111','ΠΑΙΧΝΙΔΙΑ 0,70'])assertSingleBarcode(value);
});
