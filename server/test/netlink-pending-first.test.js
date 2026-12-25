import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('every pending Netlink card is listed before issued ones, so the 100-row limit cannot hide it',async()=>{
  const store=await readFile(new URL('../src/integrations/netlink/paid-issuance-store.js',import.meta.url),'utf8');
  const panel=await readFile(new URL('../../client/src/components/commerce/NetlinkPosPanel.jsx',import.meta.url),'utf8');
  const order=store.match(/ORDER BY (.*?) LIMIT 100/)[1];
  assert.ok(order.indexOf("'UNKNOWN'")<order.indexOf('n."createdAt" DESC'));
  const pending=JSON.parse(panel.match(/const pendingStatuses=new Set\((\[.*?\])\)/)[1]);
  for(const status of pending)assert.match(order,new RegExp(`'${status}'`));
  // Cards dropped from a basket keep READY_FOR_PAYMENT for ever; they are not pending work.
  assert.doesNotMatch(order,/READY_FOR_PAYMENT/);
});
