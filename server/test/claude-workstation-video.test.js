import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createNativeClient} from '../src/integrations/claude-workstation/native-client.js';
import {clipFrames} from '../src/integrations/claude-workstation/video-frames.js';

const grant = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u', companyId: 'c1', authorization: 'Bearer n'}};
const CMD = '11111111-1111-4111-8111-111111111111', ART = '22222222-2222-4222-8222-222222222222';
const event = {storeId: 'st1', storeName: 'Κ', cameraKey: '10', cameraName: 'ΤΑΜΕΙΟ', eventAt: '2026-12-29T10:01:53.000Z', timeOffsetSeconds: -1};
const clipWindow = {startAt: '2026-12-29T10:01:22.000Z', endAt: '2026-12-29T10:02:52.000Z'};

function fake({readyAfter = 1, commandStore = 'st1', commandStatus = 'CLAIMED', online = true, cached = false, eventStore = 'st1'} = {}) {
  const calls = []; let polls = 0;
  const native = async (g, r) => {
    calls.push(r); const ok = data => ({ok: true, status: 200, data});
    if (r.path === '/api/reports/video-time-requests') return ok({sourceType: 'VideoTimeRequest', sourceId: 'abc', cameraKey: r.body.cameraKey});
    if (r.path.endsWith('/video-context')) {
      const ready = cached || polls >= readyAfter;
      return ok({available: true, event: {...event, storeId: eventStore}, clipWindow, mediaUrl: ready ? `/api/reports/video-media/${ART}` : null, commandId: online && !ready ? CMD : null, clipReason: online ? null : 'offline'});
    }
    if (r.path.startsWith('/api/reports/video-commands/')) {polls++; const done = polls >= readyAfter;
      return ok({storeId: commandStore, status: done ? 'COMPLETED' : commandStatus, errorCode: commandStatus === 'FAILED' ? 'HIKVISION_RECORDING_NOT_FOUND' : null, createdAt: new Date().toISOString(), sourceType: 'StoreTransaction', sourceId: 't1', cameraKey: '10', mediaUrl: done ? `/api/reports/video-media/${ART}` : null});}
    if (r.path.startsWith('/api/reports/video-media/')) return {ok: true, status: 200, bytes: Buffer.from('mp4'), mimeType: 'video/mp4'};
    if (r.path.endsWith('/video-access')) return ok({ok: true});
    return {ok: false, status: 404};
  };
  return {calls, ctx: {native, videoPollMs: 1, videoWaitMs: 200, clipFrames: async (b, o) => ({duration: 90, frames: [{second: 0, data: 'AA'}, {second: 30, data: 'BB'}].slice(0, o.count)})}};
}
const run = (f, args) => callClaudeTool(grant, 'mws_video_clip', {storeId: 'st1', ...args}, f.ctx);

test('event clip: one download request, frames with Greek time, the view is recorded', async () => {
  const f = fake({readyAfter: 3}), r = await run(f, {sourceType: 'StoreTransaction', sourceId: 't1'});
  assert.equal(r.ok, true); assert.equal(r._content.length, 2); assert.equal(r._content[0].type, 'image');
  assert.equal(r.eventAt, '2026-12-29 12:01:53'); assert.equal(r.clipFrom, '2026-12-29 12:01:23'); assert.equal(r.frames[1].time, '12:01:53');
  const names = f.calls.map(c => c.path.split('/').at(-1));
  assert.equal(names.slice(0, names.indexOf(CMD)).filter(n => n === 'video-context').length, 1);
  assert.equal(names.filter(n => n === 'video-context').length, 2, 'no new request while the download runs');
  assert.deepEqual(f.calls.at(-1).body, {action: 'VIEW', outcome: 'OPENED'});
});

test('clip by time: exact window in Greek time, then the same download', async () => {
  const f = fake(), r = await run(f, {cameraKey: '10', date: '2026-12-29', time: '12:01', timeTo: '12:03', video: true});
  assert.equal(r.ok, true);
  assert.deepEqual(f.calls[0].body, {storeId: 'st1', cameraKey: '10', from: '2026-12-29T10:01:00.000Z', to: '2026-12-29T10:03:00.000Z'});
  const video = r._content.at(-1); assert.equal(video.resource.mimeType, 'video/mp4'); assert.equal(Buffer.from(video.resource.blob, 'base64').toString(), 'mp4');
  assert.match(r.file, /^2026-12-29_120123_kamera-10\.mp4$/);
  assert.deepEqual(f.calls.at(-1).body, {action: 'EXPORT', outcome: 'EXPORTED'});
});

test('slow download answers pending and continues with commandId without a new request', async () => {
  const f = fake({readyAfter: 1e9}); f.ctx.videoWaitMs = 5;
  const r = await run(f, {sourceType: 'StoreTransaction', sourceId: 't1'});
  assert.equal(r.pending, true); assert.equal(r.commandId, CMD);
  const g = fake(), next = await run(g, {commandId: r.commandId});
  assert.equal(next.ok, true); assert.match(g.calls[0].path, /video-commands/); assert.equal(next.sourceId, 't1');
});

test('other store, offline, failed recorder and wrong arguments give no picture', async () => {
  const event1 = {sourceType: 'StoreTransaction', sourceId: 't1'};
  for (const f of [fake({eventStore: 'st2', cached: true}), fake({commandStore: 'st2'}), fake({online: false, readyAfter: 9}), fake({readyAfter: 9, commandStatus: 'FAILED'})]) {
    const r = await run(f, event1); assert.equal(r.ok, false); assert.equal(r._content, undefined); assert.ok(!f.calls.some(c => c.path.includes('video-media')));
  }
  for (const args of [{}, {sourceType: 'Other', sourceId: 'x'}, {date: '2026-12-29', time: '12:01'}, {cameraKey: '1', date: '2026-12-29', time: '12:00', timeTo: '12:10'}, {...event1, commandId: CMD}, {...event1, frames: 40}])
    await assert.rejects(run(fake(), args), e => e.code === 'MWS_INVALID_ARGUMENTS');
});

test('no picture when the view cannot be recorded', async () => {
  const f = fake({cached: true}), native = f.ctx.native;
  f.ctx.native = async (g, r) => r.path.endsWith('/video-access') ? {ok: false, status: 503} : native(g, r);
  const r = await run(f, {sourceType: 'StoreTransaction', sourceId: 't1'}); assert.equal(r.ok, false); assert.equal(r._content, undefined);
});

test('events list keeps the store, the cameras and only what has video', async () => {
  const items = [{id: 'a', storeId: 'st1', sourceType: 'StoreTransaction', createdAt: '2026-12-29T10:01:53Z', eventType: 'SALE', description: 'Hell', amount: 2.5}, {id: 'b', storeId: 'st2', sourceType: 'StoreTransaction', createdAt: '2026-12-29T10:00:00Z'}, {id: 'c', storeId: 'st1', sourceType: 'StockMovement', createdAt: '2026-12-29T10:00:00Z'}];
  let query, allowed = true;
  const native = async (g, r) => {query = r.query; return {ok: true, status: 200, data: {items, videoAccessAllowed: allowed, videoCameras: [{cameraKey: '10', displayName: 'ΤΑΜΕΙΟ'}]}};};
  const ask = () => callClaudeTool(grant, 'mws_video_events', {storeId: 'st1', date: '2026-12-29', timeFrom: '12:00', timeTo: '12:05'}, {native});
  const r = await ask();
  assert.deepEqual(r.events.map(e => [e.sourceId, e.at]), [['a', '2026-12-29 12:01:53']]); assert.deepEqual(r.cameras, [{cameraKey: '10', name: 'ΤΑΜΕΙΟ'}]);
  assert.equal(query.from, '2026-12-29'); assert.equal(query.timeTo, '12:05');
  allowed = false; assert.equal((await ask()).ok, false);
});

test('binary answers only from the video route and within the limit', async () => {
  const client = createNativeClient({nativeOrigin: 'http://127.0.0.1:1', fetchImpl: async () => new Response(Buffer.from([0, 255, 1]), {headers: {'content-type': 'video/mp4', 'content-length': '3'}})});
  const get = extra => client(grant, {method: 'GET', path: `/api/reports/video-media/${ART}`, binary: true, ...extra});
  assert.deepEqual([...(await get()).bytes], [0, 255, 1]);
  await assert.rejects(get({maxBytes: 2}), e => e.code === 'MWS_RESULT_TOO_LARGE');
  await assert.rejects(get({path: '/api/stores'}), e => e.code === 'MWS_TOOL_INVALID');
});

test('real frames from a real mp4', {skip: spawnSync('ffmpeg', ['-version']).status !== 0}, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mws-video-test-'));
  try {
    const file = path.join(dir, 'a.mp4');
    assert.equal(spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=20:size=1280x720:rate=10', '-pix_fmt', 'yuv420p', file]).status, 0);
    const bytes = await readFile(file), all = await clipFrames(bytes, {count: 8}), near = await clipFrames(bytes, {count: 4, fromSecond: 5, toSecond: 7});
    assert.equal(all.duration, 20); assert.equal(all.frames.length, 8); assert.equal(all.frames[2].second, 5);
    assert.deepEqual(near.frames.map(f => f.second), [5, 5.5, 6, 6.5]); assert.equal(Buffer.from(near.frames[0].data, 'base64').readUInt16BE(0), 0xffd8);
    assert.notEqual(all.frames[0].data, all.frames[7].data);
    await assert.rejects(clipFrames(Buffer.from('όχι βίντεο')), /CLIP_UNREADABLE/);
  } finally {await rm(dir, {recursive: true, force: true});}
});

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' && ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
test('time request stays inside company, store and retention', {skip: !isolated()}, async () => {
  const {PrismaClient} = await import('@prisma/client'), {createVideoTimeRequest} = await import('../src/services/video-time-clips.js');
  const schema = 'vtime_' + crypto.randomUUID().replaceAll('-', ''), url = new URL(process.env.DATABASE_URL); url.searchParams.set('schema', schema);
  const admin = new PrismaClient(), db = new PrismaClient({datasources: {db: {url: url.toString()}}});
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for (const sql of [`CREATE TABLE "Company" ("id" text PRIMARY KEY)`, `CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"name" text)`, `INSERT INTO "Company" VALUES('c'),('x')`, `INSERT INTO "Store" VALUES('s','c','Κ')`]) await db.$executeRawUnsafe(sql);
    const bootstrap = await readFile(new URL('../src/video-events-bootstrap.js', import.meta.url), 'utf8');
    for (const name of ['StoreVideoConnection', 'StoreVideoCamera', 'VideoOperationalEvent']) {const at = bootstrap.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`); await db.$executeRawUnsafe(bootstrap.slice(at, bootstrap.indexOf('`', at)));}
    await db.$executeRawUnsafe(`CREATE UNIQUE INDEX ON "VideoOperationalEvent"("companyId","sourceType","sourceId","eventType")`);
    await db.$executeRawUnsafe(`INSERT INTO "StoreVideoConnection" ("id","companyId","storeId","provider","protocol","endpoint","active","timeOffsetSeconds","retentionDays") VALUES('v','c','s','HIKVISION','VENDOR_API','http://192.168.1.2',true,-2,30)`);
    await db.$executeRawUnsafe(`INSERT INTO "StoreVideoCamera" ("id","companyId","storeId","connectionId","cameraKey","displayName","zone","active") VALUES('k','c','s','v','10','Ταμείο','POS_1',true)`);
    const from = new Date(Date.now() - 3600_000), ask = {companyId: 'c', storeId: 's', cameraKey: '10', from, to: new Date(+from + 60_000)};
    const one = await createVideoTimeRequest(ask, db), again = await createVideoTimeRequest(ask, db);
    assert.equal(one.sourceId, again.sourceId);
    const rows = await db.$queryRawUnsafe(`SELECT EXTRACT(EPOCH FROM "clipStartAt"-"eventAt")::int AS shift,EXTRACT(EPOCH FROM "clipEndAt"-"clipStartAt")::int AS span,"companyId" FROM "VideoOperationalEvent"`);
    assert.deepEqual(rows, [{shift: -2, span: 60, companyId: 'c'}]);
    const old = new Date(Date.now() - 31 * 86400_000);
    for (const wrong of [{companyId: 'x'}, {boundStoreId: 't'}, {cameraKey: '9'}, {to: new Date(+from + 400_000)}, {from: new Date(Date.now() - 10_000), to: new Date(Date.now() + 60_000)}, {from: old, to: new Date(+old + 60_000)}])
      await assert.rejects(createVideoTimeRequest({...ask, ...wrong}, db), e => [400, 404].includes(e.status));
    assert.ok(await createVideoTimeRequest({...ask, companyId: null, superAdmin: true}, db));
  } finally {await db.$disconnect(); await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.$disconnect();}
});
