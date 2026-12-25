import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {reviewedTriggerBodyMatches} from '../src/services/store-lifecycle-executor.js';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const enrolled=read('./fixtures/preparation-stock-guard/enrolled.plpgsql');
const summed=read('./fixtures/preparation-stock-guard/summed-ingredients.plpgsql');
const sha=value=>createHash('sha256').update(value).digest('hex');
const rule={name:'mws_consume_preparation_stock_after_pos_sale',functionName:'mws_consume_preparation_stock_from_pos_audit',bodySha256:sha(enrolled)};

test('startup accepts exactly the two reviewed preparation bodies',()=>{
 assert.equal(reviewedTriggerBodyMatches(rule,enrolled),true);
 assert.equal(reviewedTriggerBodyMatches(rule,summed),true);
 for(const body of ['',enrolled+' ',summed+' ',summed.replace('SUM(','MAX(')])assert.equal(reviewedTriggerBodyMatches(rule,body),false);
});

test('no other trigger, function or enrolled digest gains the second body',()=>{
 for(const change of [{name:'other'},{functionName:'other'},{bodySha256:sha('other')}])assert.equal(reviewedTriggerBodyMatches({...rule,...change},summed),false);
});

test('the enrolled digest is the production one and the source holds one of the two bodies',()=>{
 const definition=JSON.parse(read('../../ops/backup/lifecycle/pos-cash-paper-definition.proposed.json'));
 assert.equal(definition.reportsOnlyProductionCatalogue.updatedGuards.find(guard=>guard.name===rule.name).current,rule.bodySha256);
 const body=read('../src/routes/store-preparation.js').match(/FUNCTION mws_consume_preparation_stock_from_pos_audit\(\) RETURNS trigger AS \$\$([\s\S]*?)\$\$/)[1];
 assert.ok([enrolled,summed].includes(body));
});
