import {parentPort, workerData} from 'node:worker_threads';
import XLSX from '../lib/xlsx.js';

const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
const gr = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false});
function spreadsheetLines(data) {
  const wb = XLSX.read(data, {type: 'buffer', cellDates: true, cellNF: true});
  const dmy = d => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const cellText = c => {
    if (!c) return '';
    if (c.t === 'd' && c.v instanceof Date) return dmy(new Date(c.v.getTime() + 12 * 3600_000));
    if (c.t === 'n') {
      const z = String(c.z || '');
      if (/[dy]/i.test(z) && !/0\.0/.test(z)) {const d = XLSX.SSF.parse_date_code(c.v); return d ? `${String(d.d).padStart(2, '0')}/${String(d.m).padStart(2, '0')}/${d.y}` : String(c.v);}
      return /0\.00|0,00/.test(z) || !Number.isInteger(c.v) ? gr(c.v) : String(c.v);
    }
    return clean(c.w ?? c.v);
  };
  const lines = [];
  for (const name of wb.SheetNames.slice(0, 5)) {
    const ws = wb.Sheets[name]; if (!ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 5000); r++) {
      const cells = [];
      for (let col = range.s.c; col <= Math.min(range.e.c, range.s.c + 40); col++) cells.push(cellText(ws[XLSX.utils.encode_cell({r, c: col})]));
      const line = cells.filter(Boolean).join('\t');
      if (line) lines.push(line);
    }
  }
  return lines;
}

let message;
try {message = {lines: spreadsheetLines(Buffer.from(workerData))};} catch {message = {error: true};}
parentPort.postMessage(message);
