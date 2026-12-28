// Εκτύπωση ετικέτας από το σχέδιο του καταστήματος. Η εικόνα φτιάχνεται ακριβώς στις
// κουκκίδες του εκτυπωτή και σε καθαρό μαύρο/άσπρο, ώστε ο driver να μην την ξαναμετρά.
const FONT = 'Arial, sans-serif';
export const dots = (mm, dpi) => Math.max(1, Math.floor(mm * dpi / 25.4 + 1e-6));

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

function drawText(ctx, box, text, element, dpi, {multiline = false, whole = false} = {}) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return;
  const weight = element.bold ? 'bold' : 'normal';
  const minimum = 5 * dpi / 72;
  let size = element.pt * dpi / 72, lines = [value];
  for (;;) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    lines = multiline ? wrap(ctx, value, box.w) : [value];
    const fits = lines.length * size * 1.12 <= box.h + 1 && lines.every(line => ctx.measureText(line).width <= box.w);
    if (fits || size <= minimum) {
      // Η τιμή δεν κόβεται ποτέ· προτιμάμε να σταματήσει η εκτύπωση.
      if (!fits && whole) throw new Error('Η τιμή δεν χωρά στο πλαίσιό της. Μεγάλωσε το πλαίσιο της τιμής στο σχέδιο ετικέτας.');
      break;
    }
    size = Math.max(minimum, size * 0.96);
  }
  const lineHeight = size * 1.12;
  const maxLines = Math.max(1, Math.floor((box.h + 1) / lineHeight));
  if (lines.length > maxLines) lines = [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(' ')];
  lines = lines.map(line => {
    if (ctx.measureText(line).width <= box.w) return line;
    const chars = Array.from(line);
    while (chars.length && ctx.measureText(chars.join('') + '…').width > box.w) chars.pop();
    return chars.join('') + '…';
  });
  ctx.textAlign = element.align;
  ctx.textBaseline = 'middle';
  const x = element.align === 'left' ? box.x : element.align === 'right' ? box.x + box.w : box.x + box.w / 2;
  const top = box.y + (box.h - lines.length * lineHeight) / 2;
  lines.forEach((line, index) => ctx.fillText(line, x, top + (index + 0.5) * lineHeight));
}

// Πλάτος γραμμής barcode σε κουκκίδες· 14 κενές στήλες για την ήσυχη ζώνη.
export function barcodeModule(element, bitCount, dpi) {
  return Math.floor(dots(element.w, dpi) / (bitCount + 14));
}

function drawBarcode(ctx, box, element, row, dpi) {
  const unit = barcodeModule(element, row.bits.length, dpi);
  if (unit < 1) throw new Error('Το barcode δεν χωρά στο πλαίσιό του. Φάρδυνε το barcode στο σχέδιο ετικέτας.');
  const digits = element.digits ? Math.min(8 * dpi / 72, box.h * 0.3) : 0;
  const height = Math.round(box.h - (digits ? digits * 1.15 : 0));
  const start = Math.round(box.x + (box.w - row.bits.length * unit) / 2);
  for (let index = 0; index < row.bits.length; index += 1) {
    if (row.bits[index] === '1') ctx.fillRect(start + index * unit, box.y, unit, height);
  }
  if (digits) {
    ctx.font = `normal ${digits}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(row.barcode, box.x + box.w / 2, box.y + box.h - digits * 0.12, box.w);
  }
}

export function drawDesignedLabel(canvas, design, row, {now = new Date()} = {}) {
  const {dpi, paper} = design;
  canvas.width = dots(paper.widthMm, dpi);
  canvas.height = dots(paper.heightMm, dpi);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  if (!ctx) throw new Error('Ο browser δεν μπορεί να δημιουργήσει την εικόνα της ετικέτας.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (const element of design.elements) {
    const box = {x:Math.round(element.x * dpi / 25.4), y:Math.round(element.y * dpi / 25.4), w:dots(element.w, dpi), h:dots(element.h, dpi)};
    if (element.type === 'barcode') drawBarcode(ctx, box, element, row, dpi);
    else if (element.type === 'line') ctx.fillRect(box.x, box.y, box.w, Math.max(1, box.h));
    else if (element.type === 'name') drawText(ctx, box, row.productName, element, dpi, {multiline:true});
    else if (element.type === 'price') drawText(ctx, box, row.priceText, element, dpi, {whole:true});
    else if (element.type === 'unitPrice') drawText(ctx, box, row.unitPriceText, element, dpi, {whole:true});
    else if (element.type === 'storeName') drawText(ctx, box, design.storeName, element, dpi);
    else if (element.type === 'date') drawText(ctx, box, now.toLocaleDateString('el-GR', {timeZone:'Europe/Athens'}), element, dpi);
    else if (element.type === 'text') drawText(ctx, box, element.text, element, dpi, {multiline:true});
  }
  if (dpi <= 300) {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height), data = image.data;
    for (let index = 0; index < data.length; index += 4) {
      data[index] = data[index + 1] = data[index + 2] = data[index] < 150 ? 0 : 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

function placeOnPaper(source, design) {
  const quarter = design.rotate % 180 !== 0;
  const target = document.createElement('canvas');
  target.width = quarter ? source.height : source.width;
  target.height = quarter ? source.width : source.height;
  const ctx = target.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.translate(Math.round(design.offsetX * design.dpi / 25.4), Math.round(design.offsetY * design.dpi / 25.4));
  if (design.rotate === 90) ctx.translate(target.width, 0);
  if (design.rotate === 180) ctx.translate(target.width, target.height);
  if (design.rotate === 270) ctx.translate(0, target.height);
  ctx.rotate(design.rotate * Math.PI / 180);
  ctx.drawImage(source, 0, 0);
  return target;
}

// Τρέχει μέσα στο παράθυρο προεπισκόπησης.
async function preparePages(sheet, printWhenReady) {
  const button = document.getElementById('print-label'), status = document.getElementById('label-status');
  const images = [...document.querySelectorAll('.label')];
  button.addEventListener('click', () => window.print());
  try {
    await Promise.all(images.map(image => image.decode()));
    if (sheet) {
      const input = document.getElementById('label-start'), pages = document.getElementById('pages');
      const layout = () => {
        const size = sheet.cols * sheet.rows;
        const start = Math.min(size, Math.max(1, Math.trunc(Number(input.value)) || 1)) - 1;
        pages.replaceChildren();
        images.forEach((image, index) => {
          const slot = (start + index) % size;
          if (!pages.lastChild || slot === 0) pages.append(Object.assign(document.createElement('div'), {className:'page'}));
          image.style.left = sheet.marginLeft + (slot % sheet.cols) * (sheet.widthMm + sheet.gapX) + 'mm';
          image.style.top = sheet.marginTop + Math.floor(slot / sheet.cols) * (sheet.heightMm + sheet.gapY) + 'mm';
          pages.lastChild.append(image);
        });
      };
      input.addEventListener('input', layout);
      layout();
    }
    button.disabled = false;
    status.textContent = images.length === 1 ? 'Η ετικέτα είναι έτοιμη για εκτύπωση.' : images.length + ' ετικέτες έτοιμες για εκτύπωση.';
    document.body.dataset.labelReady = 'true';
    if (printWhenReady && !sheet) window.print();
  } catch {
    document.body.dataset.labelReady = 'error';
    status.textContent = 'Δεν δημιουργήθηκε η εικόνα ετικέτας. Κλείστε την προεπισκόπηση και δοκιμάστε ξανά.';
  }
}

const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));

export function writeDesignedLabels(printWindow, rows, design, {printerName = '', printWhenReady = false} = {}) {
  const {paper, dpi} = design, sheet = paper.kind === 'sheet' ? paper : null;
  const canvas = document.createElement('canvas');
  const images = rows.map(row => {
    const output = placeOnPaper(drawDesignedLabel(canvas, design, row), sheet ? {...design, rotate:0} : design);
    const image = `<img class="label" alt="${escapeHtml([row.productName, row.barcode, row.priceText].join(' · '))}" src="${output.toDataURL('image/png')}" style="width:${output.width * 25.4 / dpi}mm;height:${output.height * 25.4 / dpi}mm">`;
    return sheet ? image : `<div class="page">${image}</div>`;
  }).join('');
  const quarter = !sheet && design.rotate % 180 !== 0;
  const page = sheet ? [210, 297] : quarter ? [paper.heightMm, paper.widthMm] : [paper.widthMm, paper.heightMm];
  const sheetData = JSON.stringify(sheet).replace(/</g, '\\u003c');
  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="el"><head><meta charset="utf-8"><title>Ετικέτες προϊόντων</title><style>
@page{size:${page[0]}mm ${page[1]}mm;margin:0}
html,body{margin:0;padding:0;color:#000;font-family:Arial,sans-serif}
.page{position:relative;width:${page[0]}mm;height:${page[1]}mm;overflow:hidden;break-inside:avoid;break-after:page}.page:last-of-type{break-after:auto}
.label{display:block;image-rendering:pixelated;print-color-adjust:exact;-webkit-print-color-adjust:exact}
${sheet ? '.label{position:absolute}' : ''}
.action{margin:16px;font-size:16px}button.action{padding:12px}
@media screen{.page{outline:1px dashed #999;margin:8px}}
@media print{.action{display:none!important}}
</style></head><body><div id="pages">${images}</div><button id="print-label" class="action" disabled>${rows.length === 1 ? 'Εκτύπωση ετικέτας' : 'Εκτύπωση όλων'}</button>${sheet ? `<p class="action"><label>Ξεκίνα από τη θέση <input id="label-start" type="number" min="1" max="${sheet.cols * sheet.rows}" value="1"> του φύλλου</label></p>` : ''}<p id="label-status" class="action" role="status">Προετοιμασία ετικέτας…</p><p class="action">Εκτυπωτής: ${escapeHtml(printerName || 'επιλέξτε εκτυπωτή')} · Χαρτί ${page.map(value => String(value).replace('.', ',')).join(' × ')} mm · Κλίμακα 100% · Χωρίς περιθώρια</p><script>(${preparePages.toString()})(${sheetData},${printWhenReady === true})</script></body></html>`);
  printWindow.document.close();
}
