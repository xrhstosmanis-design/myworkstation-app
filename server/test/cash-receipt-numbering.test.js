import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readReceiptNumbering} from '../src/services/cash-receipt-numbering.js';
import {receiptNumbering} from '../src/integrations/claude-workstation/cash-tools.js';
import {buildKatShiftReconciliation} from '../src/kat-shift-reconciliation.js';

const scope={companyId:'C',storeId:'S',from:'2026-12-16',to:'2026-12-16'};
const day={serialNumber:'REG',dayId:'526',receipts:3,firstNumber:1,lastNumber:7,total:'30.50',firstAt:'2026-12-16T05:00:00Z',lastAt:'2026-12-16T20:00:00Z',gaps:[{from:2,to:4,after:'2026-12-16T06:00:00Z',before:'2026-12-16T07:00:00Z'},{from:6,to:6,after:'2026-12-16T08:00:00Z',before:'2026-12-16T08:02:00Z'}]};

test('gaps are counted per register day and unverified attempts stay separate from sales',async()=>{
  const queries=[];
  const db={$queryRaw:async(parts,...values)=>{const sql=parts.join('?');queries.push(sql);
    if(sql.includes('to_regclass'))return [{receiptSource:'"FtextCashRequest"'}];
    assert.ok(values.includes('C')&&values.includes('S'));
    return sql.includes('"hasSale"')?[{hasSale:true,count:1,total:'3.20'},{hasSale:false,count:2,total:'9.10'}]:[day];}};
  const result=await readReceiptNumbering(db,scope);
  assert.equal(result.available,true);assert.equal(result.missing,4);
  assert.deepEqual(result.days[0].gaps.map(gap=>[gap.from,gap.to,gap.count]),[[2,4,3],[6,6,1]]);
  assert.equal(result.days[0].total,30.5);
  assert.deepEqual(result.unverified,{withSale:{count:1,total:3.2},withoutSale:{count:2,total:9.1}});
  // The staff reader accepts only SELECT/WITH statements without writes.
  for(const sql of queries){assert.match(sql,/^\s*\(?(SELECT|WITH)\b/);assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i)}
});

test('stores without receipt numbers (RBS) or without the table report unavailable, not zero gaps',async()=>{
  assert.equal((await readReceiptNumbering({$queryRaw:async()=>[{receiptSource:null}]},scope)).available,false);
  assert.equal((await readReceiptNumbering({$queryRaw:async()=>[]},scope)).available,false);
  assert.equal((await readReceiptNumbering({$queryRaw:async parts=>parts.join('').includes('to_regclass')?[{receiptSource:'x'}]:[]},scope)).available,false);
});

test('Claude keeps only register days that opened inside the requested period',()=>{
  const next={...day,dayId:'527',firstAt:'2026-12-17T05:00:00Z',missing:9};
  const result=receiptNumbering({available:true,days:[{...day,missing:4},next]},{from:'2026-12-16',to:'2026-12-16'});
  assert.deepEqual(result.days.map(row=>row.dayId),['526']);assert.equal(result.missing,4);
  assert.equal(receiptNumbering({available:false,days:[]},{from:'2026-12-16',to:'2026-12-16'}),null);
});

test('issued sales are read from the sale itself; a sale that was not issued stays pending',()=>{
  const route=readFileSync(new URL('../src/routes/cash-control.js',import.meta.url),'utf8');
  const query=route.match(/SELECT DISTINCT s\."id" AS "saleId"[^`]*/)[0];
  assert.match(query,/s\."fiscalStatus"='ISSUED' OR EXISTS\(SELECT 1 FROM "FiscalDocument"/);
  assert.match(query,/a\."companyId"=\$\{req\.user\.companyId\} AND a\."storeId"=\$\{store\.id\}/);
  const auditEvents=['issued','not-issued'].map(saleId=>({details:{saleId,sessionId:'shift',terminalPos:'POS',total:5,payments:[{method:'CASH',amount:5}]}}));
  const sessions=[{id:'shift',terminalPos:'POS',status:'CLOSED',variance:0,cardVariance:0}];
  const result=buildKatShiftReconciliation({sessions,auditEvents,fiscalDocuments:[{saleId:'issued'}]});
  assert.deepEqual(result.issues,[{code:'PENDING_FISCALIZATION',saleId:'not-issued',count:0}]);
});
