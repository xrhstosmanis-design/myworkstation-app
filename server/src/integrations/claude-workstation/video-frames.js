import {spawn} from 'node:child_process';
import {mkdtemp, writeFile, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Καρέ από ένα mp4 με το ffmpeg του server. Ένα τη φορά, χαμηλή προτεραιότητα και ένα thread:
// ο ίδιος server εξυπηρετεί τα POS.
let queue = Promise.resolve();
export const FFMPEG_MISSING = 'FFMPEG_MISSING';

function run(args, timeoutMs, command = 'nice') {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['-n', '19', 'ffmpeg', ...args], {stdio: ['ignore', 'ignore', 'pipe']});
    let log = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stderr.on('data', d => {if (log.length < 20_000) log += d;});
    child.on('error', error => {clearTimeout(timer); reject(error);});
    child.on('close', code => {clearTimeout(timer); resolve({code, log});});
  });
}

async function extract(bytes, {count, fromSecond, toSecond, width}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'mws-frames-'));
  try {
    const input = path.join(dir, 'clip.mp4');
    await writeFile(input, bytes, {mode: 0o600});
    const probe = await run(['-hide_banner', '-nostdin', '-i', input], 10_000);
    if (probe.code === 127) throw new Error(FFMPEG_MISSING);
    const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(probe.log);
    const duration = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : null;
    if (!duration) throw new Error('CLIP_UNREADABLE');
    const start = Math.min(fromSecond ?? 0, Math.max(0, duration - 1)), end = Math.min(Math.max(toSecond ?? duration, start + 0.5), duration);
    const step = (end - start) / count;
    const out = await run(['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1', '-ss', start.toFixed(3), '-t', (end - start).toFixed(3), '-i', input,
      '-an', '-vf', `select='gte(t,selected_n*${step.toFixed(4)})',scale='min(${width},iw)':-2`, '-fps_mode', 'passthrough', '-frames:v', String(count), '-q:v', '5', path.join(dir, 'f%03d.jpg')], 60_000);
    const names = (await readdir(dir)).filter(n => /^f\d{3}\.jpg$/.test(n)).sort();
    if (out.code !== 0 && !names.length) throw new Error('CLIP_UNREADABLE');
    const frames = [];
    for (const [i, name] of names.entries()) frames.push({second: Math.round((start + i * step) * 10) / 10, data: (await readFile(path.join(dir, name))).toString('base64')});
    return {duration: Math.round(duration * 10) / 10, frames};
  } finally {await rm(dir, {recursive: true, force: true});}
}

export function clipFrames(bytes, {count = 8, fromSecond, toSecond, width = 960} = {}) {
  const job = queue.then(() => extract(bytes, {count, fromSecond, toSecond, width}));
  queue = job.catch(() => {});
  return job;
}
