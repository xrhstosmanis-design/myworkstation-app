// Σχέδιο ετικέτας ανά κατάστημα. Όλες οι διαστάσεις σε mm, τα γράμματα σε pt.
// Κοινό σε client και server: ό,τι αποθηκεύεται ή τυπώνεται περνά από normalizeLabelDesign.
export const LABEL_ELEMENTS = Object.freeze({
  name:{label:'Όνομα είδους', pt:14, bold:true, align:'center'},
  price:{label:'Τιμή', pt:34, bold:true, align:'center'},
  barcode:{label:'Barcode', digits:true},
  unitPrice:{label:'Τιμή ανά κιλό/λίτρο', pt:9, bold:true, align:'center'},
  storeName:{label:'Όνομα καταστήματος', pt:8, bold:false, align:'center'},
  date:{label:'Ημερομηνία εκτύπωσης', pt:7, bold:false, align:'right'},
  text:{label:'Δικό μου κείμενο', pt:8, bold:false, align:'center'},
  line:{label:'Γραμμή'},
});
export const LABEL_DPI = Object.freeze([203, 300, 600]);
export const LABEL_LIMITS = Object.freeze({minWidth:20, maxWidth:210, minHeight:10, maxHeight:297});
export const LABEL_PAPERS = Object.freeze([
  [40, 30], [50, 30], [57, 32], [58, 40], [60, 38], [60, 40], [62, 29], [70, 38], [80, 50], [100, 50],
].map(([widthMm, heightMm]) => Object.freeze({widthMm, heightMm})));
export const LABEL_SHEETS = Object.freeze([
  {label:'A4 · 21 ετικέτες (63,5 × 38,1)', widthMm:63.5, heightMm:38.1, cols:3, rows:7, marginLeft:7.2, marginTop:15.1, gapX:2.5, gapY:0},
  {label:'A4 · 24 ετικέτες (70 × 37)', widthMm:70, heightMm:37, cols:3, rows:8, marginLeft:0, marginTop:0.5, gapX:0, gapY:0},
  {label:'A4 · 65 ετικέτες (38,1 × 21,2)', widthMm:38.1, heightMm:21.2, cols:5, rows:13, marginLeft:4.7, marginTop:10.7, gapX:2.5, gapY:0},
]);

const round = value => Math.round(value * 100) / 100;
function number(value, min, max, fallback) {
  const parsed = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(parsed) ? round(Math.min(max, Math.max(min, parsed))) : fallback;
}
const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function normalizeElement(raw, paper) {
  const base = raw && Object.hasOwn(LABEL_ELEMENTS, raw.type) ? LABEL_ELEMENTS[raw.type] : null;
  if (!base) return null;
  const minHeight = raw.type === 'line' ? 0.2 : 2;
  const w = number(raw.w, 3, paper.widthMm, Math.min(20, paper.widthMm));
  const h = number(raw.h, minHeight, paper.heightMm, Math.min(6, paper.heightMm));
  const element = {
    type:raw.type, w, h,
    x:number(raw.x, 0, round(paper.widthMm - w), 0),
    y:number(raw.y, 0, round(paper.heightMm - h), 0),
  };
  if (raw.type === 'barcode') element.digits = raw.digits !== false;
  else if (raw.type !== 'line') {
    element.pt = number(raw.pt, 4, 150, base.pt);
    element.bold = typeof raw.bold === 'boolean' ? raw.bold : base.bold;
    element.align = ['left', 'center', 'right'].includes(raw.align) ? raw.align : base.align;
    if (raw.type === 'text') element.text = cleanText(raw.text, 120);
  }
  return element;
}

// Επιστρέφει καθαρό σχέδιο ή null όταν δεν είναι σχέδιο ετικέτας.
export function normalizeLabelDesign(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.elements)) return null;
  const {minWidth, maxWidth, minHeight, maxHeight} = LABEL_LIMITS;
  const paper = {
    kind:raw.paper?.kind === 'sheet' ? 'sheet' : 'roll',
    widthMm:number(raw.paper?.widthMm, minWidth, maxWidth, null),
    heightMm:number(raw.paper?.heightMm, minHeight, maxHeight, null),
  };
  if (paper.widthMm === null || paper.heightMm === null) return null;
  if (paper.kind === 'sheet') {
    paper.cols = Math.round(number(raw.paper.cols, 1, 10, 1));
    paper.rows = Math.round(number(raw.paper.rows, 1, 29, 1));
    for (const key of ['marginLeft', 'marginTop']) paper[key] = number(raw.paper[key], 0, 100, 0);
    for (const key of ['gapX', 'gapY']) paper[key] = number(raw.paper[key], 0, 50, 0);
    // Το φύλλο πρέπει να χωρά όλες τις ετικέτες σε A4.
    const width = paper.marginLeft + paper.cols * paper.widthMm + (paper.cols - 1) * paper.gapX;
    const height = paper.marginTop + paper.rows * paper.heightMm + (paper.rows - 1) * paper.gapY;
    if (width > 210.5 || height > 297.5) return null;
  }
  const seen = new Set();
  const elements = raw.elements.slice(0, 20).map(row => normalizeElement(row, paper)).filter(row => {
    if (!row) return false;
    if (['text', 'line'].includes(row.type)) return true;
    if (seen.has(row.type)) return false;
    return seen.add(row.type);
  });
  // Ετικέτα ραφιού χωρίς όνομα ή τιμή δεν επιτρέπεται.
  if (!seen.has('name') || !seen.has('price')) return null;
  return {
    version:1, paper, elements,
    dpi:LABEL_DPI.includes(raw.dpi) ? raw.dpi : 203,
    rotate:[0, 90, 180, 270].includes(raw.rotate) ? raw.rotate : 0,
    offsetX:number(raw.offsetX, -10, 10, 0),
    offsetY:number(raw.offsetY, -10, 10, 0),
    storeName:cleanText(raw.storeName, 80),
  };
}

export const LABEL_PRESETS = Object.freeze([
  {id:'classic', label:'Κλασική'},
  {id:'bigPrice', label:'Μεγάλη τιμή'},
  {id:'full', label:'Με όλα τα στοιχεία'},
  {id:'simple', label:'Χωρίς barcode'},
]);

export function presetElements(id, {widthMm:W, heightMm:H}) {
  const m = Math.min(2, W * 0.04), inner = W - 2 * m;
  const pt = mm => Math.max(4, Math.round(mm * 72 / 25.4 * 0.86 * 2) / 2);
  const box = (type, x, y, w, h, extra = {}) => ({type, x, y, w, h, ...extra});
  // 29 mm χωρούν EAN-13 με δύο κουκκίδες ανά γραμμή στα 203 dpi.
  const side = W >= 54, code = side ? 29 : inner;
  const right = m + code + 1.5, rightWidth = W - right - m;
  if (id === 'simple') return [
    box('name', m, m, inner, H * 0.4, {pt:pt(H * 0.17)}),
    box('price', m, H * 0.46, inner, H * 0.48, {pt:pt(H * 0.44)}),
  ];
  if (id === 'bigPrice') return [
    box('name', m, m, inner, H * 0.27, {pt:pt(H * 0.12)}),
    box('price', m, H * 0.32, inner, H * 0.4, {pt:pt(H * 0.4)}),
    box('barcode', side ? (W - 36) / 2 : m, H * 0.75, side ? 36 : inner, H * 0.22, {digits:H >= 36}),
  ];
  if (id === 'full') return [
    box('storeName', m, 1, inner * 0.62, H * 0.1, {pt:pt(H * 0.08), align:'left'}),
    box('date', m + inner * 0.64, 1, inner * 0.36, H * 0.1, {pt:pt(H * 0.075), align:'right'}),
    box('line', m, 1 + H * 0.11, inner, 0.3),
    box('name', m, H * 0.16, inner, H * 0.3, {pt:pt(H * 0.13)}),
    ...(side ? [
      box('barcode', m, H * 0.52, code, H * 0.42),
      box('price', right, H * 0.5, rightWidth, H * 0.32, {pt:pt(H * 0.32)}),
      box('unitPrice', right, H * 0.83, rightWidth, H * 0.12, {pt:pt(H * 0.1)}),
    ] : [
      box('price', m, H * 0.46, inner * 0.62, H * 0.24, {pt:pt(H * 0.23)}),
      box('unitPrice', m + inner * 0.64, H * 0.5, inner * 0.36, H * 0.16, {pt:pt(H * 0.09)}),
      box('barcode', m, H * 0.72, inner, H * 0.25, {digits:H >= 36}),
    ]),
  ];
  return [
    box('name', m, m, inner, H * 0.36, {pt:pt(H * 0.15)}),
    ...(side ? [
      box('barcode', m, H * 0.5, code, H * 0.42),
      box('price', right, H * 0.46, rightWidth, H * 0.36, {pt:pt(H * 0.36)}),
      box('unitPrice', right, H * 0.83, rightWidth, H * 0.12, {pt:pt(H * 0.1)}),
    ] : [
      box('price', m, H * 0.4, inner, H * 0.28, {pt:pt(H * 0.28)}),
      box('barcode', m, H * 0.7, inner, H * 0.27, {digits:H >= 28}),
    ]),
  ];
}

export function createLabelDesign({widthMm = 60, heightMm = 38, storeName = '', dpi = 203, preset = 'classic'} = {}) {
  const paper = {kind:'roll', widthMm:Number(widthMm), heightMm:Number(heightMm)};
  return normalizeLabelDesign({paper, dpi, storeName, elements:presetElements(preset, paper)});
}

// Αλλαγή χαρτιού: τα στοιχεία μένουν στην ίδια αναλογία.
export function resizeLabelDesign(design, paper) {
  const sx = paper.widthMm / design.paper.widthMm, sy = paper.heightMm / design.paper.heightMm, s = Math.min(sx, sy);
  return normalizeLabelDesign({...design, paper, elements:design.elements.map(row => ({
    ...row, x:row.x * sx, y:row.y * sy, w:row.w * sx, h:row.type === 'line' ? row.h : row.h * sy,
    ...(row.pt ? {pt:row.pt * s} : {}),
  }))});
}
