import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// StockMovement.createdByUserId references "User". A STORE_OPERATOR id is never a User id,
// so every POS route that writes a movement must leave the column empty.
const read=file=>readFile(new URL('../src/routes/'+file,import.meta.url),'utf8');
test('POS routes never store an operator id as the User of a stock movement',async()=>{
  for(const file of ['store-pos-online-new-product.js','store-pos-sale-display.js','purchase-order-posting-guard.js']){
    const inserts=(await read(file)).split('INSERT INTO "StockMovement"').slice(1).map(part=>part.slice(0,part.indexOf('`;')));
    assert.ok(inserts.length,file);
    for(const insert of inserts)if(insert.includes('req.user.id'))assert.match(insert,/tokenType===['"]STORE_OPERATOR['"]\?null:req\.user\.id/,file);
  }
  const pack=await read('purchase-order-unresolved-guard.js');
  assert.match(pack,/movementUserId=req\?\.user\?\.tokenType==="STORE_OPERATOR"\?null/);
  assert.match(pack,/details\.join\(" \| "\)\}`\},\$\{movementUserId\}\)/);
});
