import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isExciseChargeLine} from '../src/lib/excise-line.js';

// 23/12/2026 (Λυκόβρυση ΝΙΟΜΑΣ ΤΔΑ_2_Α 31811, Αχαρνών ΧΡΙΣΤΟΦΟΡΑΤΟΣ ΤΔΑ-Β 62207): γραμμή ΕΦΚ έγινε καρτέλα είδους.
test('excise charge lines are recognised, ordinary products are not',()=>{
  for(const line of [
    {description:'Ειδικός Φόρος Κατανάλωσης(Ποσότητα * αξία ΕΦΚ Είδους)',supplierCode:'ΕΦΚ2'},
    {description:'Ειδικός Φόρος Κατανάλωσης(Ποσότητα * αξία Κατηγορίας)',supplierCode:'ΕΦΚ'},
    {description:'ΕΙΔΙΚΟΣ ΦΟΡΟΣ ΚΑΤΑΝΑΛΩΣΗΣ'},{description:'ΕΦΚ ΑΛΚΟΟΛ'},{description:'Ε.Φ.Κ.'},
    {description:'Κάτι',supplierCode:'ΕΦΚ'},{description:'Κάτι',itemCode:'efk1'}])assert.equal(isExciseChargeLine(line),true,JSON.stringify(line));
  for(const line of [
    {description:'ΤΥΡΝΑΒΟΥ ΤΣΙΠΟΥΡΟ 0.200L Χ.ΓΛΥΚΑΝΙΣΟ',supplierCode:'56045'},{description:'MARLBORO RED (ΕΦΚ ΠΕΡΙΛ.)',supplierCode:'1'},
    {description:'ΕΦΚΑ ΚΑΤΙ'},{description:'Lost Mary Tappo - Pod Mix',supplierCode:'LM1'},{description:''},{}])assert.equal(isExciseChargeLine(line),false,JSON.stringify(line));
});

test('every path that links an invoice line to a product refuses excise lines',async()=>{
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const [ocr,orders,mydata,tool]=await Promise.all([read('../src/routes/purchase-order-ocr-resolution.js'),read('../src/routes/purchase-orders.js'),read('../src/mydata-original.js'),read('../src/integrations/claude-workstation/purchase-fix-tools.js')]);
  assert.equal((ocr.match(/if\(isExciseChargeLine\(line\)\)return res\.status\(400\)/g)||[]).length,2);
  assert.match(orders,/async function addPurchaseLine\(tx,req,found,body\)\{\n  if\(body\.productId&&isExciseChargeLine\(body\)\)/);
  assert.match(orders,/if\(body\.productId&&isExciseChargeLine\(\{description:body\.description\?\?current\.description/);
  assert.match(orders,/if\(isExciseChargeLine\(line\)\)return \[\];/);
  assert.match(orders,/if\(isExciseChargeLine\(line\)\)return false;/);
  assert.match(mydata,/line\.measurePending \|\| isExciseChargeLine\(\{description:line\.description,itemCode:line\.itemCode\}\) \? null/);
  assert.match(tool,/'gift', 'exciseTotal'\]/);
});
