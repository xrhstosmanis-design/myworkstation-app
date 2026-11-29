import test from 'node:test';
import assert from 'node:assert/strict';
import {compareProposalPacks,applyProposalPacks,applyProposalQuantities,proposalSupplierTotals} from '../../shared/order-proposal-quantities.mjs';

test('compares total purchase cost and applies only offers from the report',()=>{
 const packs=compareProposalPacks([{id:'a',code:'12PK',pack:12,cost:3.45},{id:'b',code:'24PK',pack:24,cost:6.20}],30);
 assert.deepEqual(packs.map(x=>[x.id,x.quantity,x.cents]),[['a',36,1035],['b',48,1240]]);
 const report={rows:[{productId:'water',orderSupplierId:'supplier',packOptions:packs}]};
 const picked=applyProposalPacks(report,{water:'b'});
 assert.equal(picked.rows[0].orderSupplierCode,'24PK');
 assert.equal(proposalSupplierTotals(picked.rows)[0].cents,1240);
 assert.equal(proposalSupplierTotals(applyProposalQuantities(picked,{water:0}).rows).length,0);
 assert.throws(()=>applyProposalPacks(report,{water:'foreign'}),/δεν ανήκει/);
});
