import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createHeavyGate,HEAVY_TOOLS,runGated} from '../src/integrations/claude-workstation/heavy-gate.js';
import {listClaudeTools} from '../src/integrations/claude-workstation/tools.js';
import {buildKatShiftReconciliation} from '../src/kat-shift-reconciliation.js';
const later=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('heavy reports run one at a time, in order, and light tools never wait',async()=>{
 const gate=createHeavyGate();let running=0,most=0;const order=[];
 const heavy=at=>runGated('mws_store_activity',async()=>{running++;most=Math.max(most,running);await later(5);order.push(at);running--;return at},gate);
 const all=Promise.all([1,2,3,4,5].map(heavy));
 assert.equal(await runGated('mws_confirm',async()=>'now',gate),'now');assert.deepEqual(order,[]);
 assert.deepEqual(await all,[1,2,3,4,5]);assert.deepEqual(order,[1,2,3,4,5]);assert.equal(most,1);
});
test('a failed report frees the next one; a long queue gets a clear answer',async()=>{
 const gate=createHeavyGate({waitMs:20,maxWaiting:1});
 const first=gate(async()=>{await later(60);throw Error('x')}),second=gate(async()=>'late');
 await assert.rejects(gate(async()=>'third'),{code:'MWS_BUSY'});await assert.rejects(second,{code:'MWS_BUSY'});await assert.rejects(first,/x/);
 assert.equal(await gate(async()=>'free'),'free');
 assert.match(readFileSync(new URL('../src/integrations/claude-workstation/http-app.js',import.meta.url),'utf8'),/MWS_BUSY' \? '/);
});
test('every gated tool exists and only reads',()=>{
 const tools=new Map(listClaudeTools().map(tool=>[tool.name,tool]));
 for(const name of HEAVY_TOOLS)assert.equal(tools.get(name)?.annotations.readOnlyHint,true,name);
});
test('the cash report reads only the needed fields and gives the same result',()=>{
 const source=readFileSync(new URL('../src/routes/cash-control.js',import.meta.url),'utf8');
 assert.ok(!source.includes('SELECT "details","createdAt" FROM "StoreOperatorAudit"')&&source.includes(`"actionType" ~* '(RETURN|VOID|CANCEL)'`));
 const sessions=[{id:'s1',terminalPos:'P1',status:'CLOSED',variance:0,cardVariance:0}];
 const full=[{details:{saleId:'a',sessionId:'s1',terminalPos:'P1',total:5,payments:[{method:'CASH',amount:5}],receipt:{qr:'x'.repeat(50)}}},{details:{saleId:'b',sessionId:'gone',total:'2.5',onlineOrderId:'o',payments:[{method:'CARD',amount:2.5}]}},{details:{total:1}}];
 const pick=(row,keys)=>({...row,details:Object.fromEntries(keys.map(key=>[key,row.details?.[key]??null]))});
 const actions=[{actionType:'RETURN_ITEMS',details:{reversalTotal:-3,items:[1]}},{actionType:'CART_CANCEL',details:{total:4}},{actionType:'CART_ITEM_ADD',details:{total:9}}];
 const input={sessions,fiscalDocuments:[{saleId:'a'}],paymentAttempts:[]};
 const before=buildKatShiftReconciliation({...input,auditEvents:full,actionEvents:actions});
 const after=buildKatShiftReconciliation({...input,auditEvents:full.map(row=>pick(row,['saleId','sessionId','terminalPos','total','onlineOrderId','payments'])),actionEvents:actions.filter(row=>/(RETURN|VOID|CANCEL)/i.test(row.actionType)).map(row=>pick(row,['reversalTotal','total']))});
 assert.deepEqual(after,before);assert.equal(before.totals.returns,3);assert.equal(before.totals.voids,4);assert.deepEqual(before.sales.map(row=>row.status),['AGREEMENT','NEEDS_REVIEW']);
});
