import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import {z} from 'zod';
import {staffRequestCapability} from '../../shared/backoffice-staff.mjs';
import {createValuationDeliveryHandler} from '../src/services/inventory-valuation-delivery.js';
import {valuationAttachment, valuationEmail} from '../src/services/inventory-valuation-export.js';

const day = '2026-11-30T08:00:00.000Z';
const storeId = 'lab-store';
const selection = {storeId, stocktakeIds:['stocktake-one']};
const sample = {
  storeName:'Εργαστήριο Δοκιμών',
  startedAt:day,
  completedAt:day,
  stocktakes:[{id:'stocktake-one', startedAt:day, status:'FINALIZED'}],
  items:[
    {sku:'0001',name:'Δείγμα με κόστος',quantity:'1.5',retailValue:'3.00',costValue:'1.25',unitCost:'0.83'},
    {sku:'0002',name:'Δοκιμή & σήμανση',quantity:'2',retailValue:'5.00',costValue:null,unitCost:null},
    {sku:'0003',name:'Μηδέν χωρίς κόστος',quantity:'0',retailValue:'0.00',costValue:'0.00',unitCost:null},
  ],
  retailTotal:8,costTotal:1.25,missingRetail:0,missingCost:2,
};

test('Excel preserves SKU, quantity, unknown cost and red rows; PDF and email use the same report', async () => {
  const excel = await valuationAttachment(sample, 'xlsx');
  const wb = XLSX.read(excel.content);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Είδη'], {header:1, defval:null});
  assert.deepEqual(rows[1], ['0001', 'Δείγμα με κόστος', 1.5, 3, 1.25, 'Καταγεγραμμένο']);
  assert.deepEqual(rows[2], ['0002', 'Δοκιμή & σήμανση', 2, 5, null, 'Χωρίς κόστος']);
  assert.equal(rows[3][4], 0);
  assert.equal(rows[3][5], 'Χωρίς κόστος');
  const zip = await JSZip.loadAsync(excel.content);
  assert.match(await zip.file('xl/styles.xml').async('string'), /FFFFC7CE/);
  const sheet = await zip.file('xl/worksheets/sheet2.xml').async('string');
  assert.match(sheet, /r="F3"[^>]* s="1"/);
  assert.doesNotMatch(sheet, /r="F2"[^>]* s="1"/);
  const pdf = await valuationAttachment(sample, 'pdf');
  assert.equal(pdf.content.subarray(0, 5).toString(), '%PDF-');
  const email = valuationEmail(sample);
  assert.match(email.subject, /Εργαστήριο Δοκιμών · 30\/11\/2026$/);
  assert.match(email.html, /Δοκιμή &amp; σήμανση/);
  assert.match(email.html, /background-color:#fff0f0/);
});

test('delegated routes require the dedicated store capability', () => {
  const path = '/api/inventory-v2/stocktakes/valuation-report';
  for (const suffix of ['', '/export', '/email', '/history']) {
    assert.equal(staffRequestCapability('POST', path + suffix, {}, {}), 'inventory.valuation');
    assert.equal(staffRequestCapability('GET', path + suffix, {}, {}), null);
  }
  assert.equal(staffRequestCapability('POST', path + '/other', {}, {}), null);
});

function fixture(send) {
  const events = new Map();
  const whereMatches = (row, where) => Object.entries(where).every(([k,v]) => v?.in ? v.in.includes(row[k]) : row[k] === v);
  const audit = {
    findUnique:async ({where}) => events.get(where.id),
    findFirst:async ({where}) => [...events.values()].find(row => whereMatches(row, where)),
    findMany:async ({where}) => [...events.values()].filter(row => whereMatches(row, where)),
    createMany:async ({data:[row]}) => {
      if (events.has(row.id)) return {count:0};
      events.set(row.id,{...row,createdAt:day});
      return {count:1};
    },
    create:async ({data}) => { events.set(data.id,data); },
  };
  const handler = createValuationDeliveryHandler({
    db:{workforceAuditLog:audit},
    schema:z.object({storeId:z.string(),stocktakeIds:z.array(z.string())}).strict(),
    readValuation:async (req,input) => {
      if (req.user.companyId !== 'lab-company' || input.storeId !== storeId ||
          input.stocktakeIds.join() !== 'stocktake-one') return null;
      return sample;
    },
    authorizeValuation:async req => req.historyAllowed !== false,
    canDistributeValuation:user => user.role !== 'ADMIN',
    send,
  });
  async function call(action, body, overrides={}) {
    let result;
    const req = {body,user:{id:'lab-actor',companyId:'lab-company'},...overrides};
    await handler(action)(req,{set(){},json(value){result=value;}},err=>{throw err;});
    return result;
  }
  return {call, events};
}
const request = {
  ...selection, operationId:'f64a4ed7-8da0-45cf-969e-e4f821f0e4b3',
  formats:['pdf','xlsx'], recipients:['a@example.com','B@example.com','A@example.com'],
};

test('the same email operation sends once, records partial acceptance, and rejects changed payload or scope', async () => {
  const mails = [];
  const {call} = fixture(async mail => {
    mails.push(mail);
    return {messageId:'lab-proof', accepted:['a@example.com']};
  });
  const preview = await call('preview', selection);
  const body = {...request,reportHash:preview.reportHash};
  const outcomes = await Promise.all([call('email',body),call('email',body)]);
  assert.equal(mails.length, 1);
  assert.ok(outcomes.some(outcome => outcome.status === 'PARTIAL'));
  assert.deepEqual(mails[0].to,['a@example.com','b@example.com']);
  assert.deepEqual(mails[0].attachments.map(file=>file.filename.split('.').at(-1)),['pdf','xlsx']);
  const result = await call('email',body);
  assert.deepEqual(result.rejected,['b@example.com']);
  assert.equal(result.messageId,'lab-proof');
  const history = await call('history',selection);
  assert.equal(history.items.length,1);
  assert.equal(history.items[0].status,'PARTIAL');
  await assert.rejects(call('email',{...body,formats:['pdf']}),{status:409});
  await assert.rejects(call('email',{...body,reportHash:'0'.repeat(64)}),{status:409});
  await assert.rejects(call('email',{...body,recipients:['a@example.com\r\nBcc: b@example.com']}),{status:400});
  await assert.rejects(call('history',{...selection,storeId:'another-store'}),{status:404});
  await assert.rejects(call('email',body,{user:{id:'lab-actor',companyId:'another-company'}}),{status:404});
  await assert.rejects(call('email',body,{historyAllowed:false}),{status:403});
  const legacyAdmin = {user:{id:'lab-admin',companyId:'lab-company',role:'ADMIN'}};
  assert.equal((await call('preview',selection,legacyAdmin)).deliveryAllowed,false);
  await assert.rejects(call('email',body,legacyAdmin),{status:403});
  assert.equal(mails.length,1);
});

test('ambiguous transport failure is recorded and never replayed', async () => {
  let attempts = 0;
  const {call} = fixture(async () => { attempts++; throw new Error('Transport timeout'); });
  const {reportHash} = await call('preview',selection);
  const payload = {...request,reportHash};
  assert.equal((await call('email',payload)).status,'UNKNOWN');
  assert.equal((await call('email',payload)).status,'UNKNOWN');
  assert.equal(attempts,1);
});
