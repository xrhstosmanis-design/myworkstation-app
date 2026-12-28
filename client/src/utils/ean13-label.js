import {shelfLabelBarcodeFormat} from "../../../shared/shelf-label-barcode.mjs";
import {normalizeLabelDesign} from "../../../shared/label-design.mjs";
import {writeDesignedLabels} from "./label-design-print.js";

const left = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const even = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const right = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const parity = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function isValidEan13(value) {
  if (typeof value !== "string" || !/^\d{13}$/.test(value)) return false;
  const sum = [...value.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(value[12]);
}

export function encodeEan13(value) {
  if (!isValidEan13(value)) throw new Error("Το EAN-13 δεν έχει έγκυρο ψηφίο ελέγχου.");
  const mode = parity[Number(value[0])];
  let bits = "101";
  for (let index = 0; index < 6; index += 1) {
    const digit = Number(value[index + 1]);
    bits += mode[index] === "L" ? left[digit] : even[digit];
  }
  bits += "01010";
  for (let index = 7; index < 13; index += 1) bits += right[Number(value[index])];
  return bits + "101";
}

export function encodeShelfLabelBarcode(value) {
  const format = shelfLabelBarcodeFormat(value);
  if (!format) throw new Error('Η ετικέτα απαιτεί έγκυρο EAN-13, EAN-8, UPC-A ή UPC-E.');
  if (format === 'EAN-13' || format === 'UPC-A') {
    return {bits:encodeEan13(format === 'UPC-A' ? '0' + value : value), guards:[[0, 3], [45, 50], [92, 95]]};
  }
  if (format === 'EAN-8') {
    const first = [...value.slice(0, 4)].map(digit => left[digit]).join('');
    const second = [...value.slice(4)].map(digit => right[digit]).join('');
    return {bits:'101' + first + '01010' + second + '101', guards:[[0, 3], [31, 36], [64, 67]]};
  }
  // UPC-E complements the EAN parity pattern for number system 0.
  const mode = parity[Number(value[7])];
  const payload = [...value.slice(1, 7)].map((digit, index) => {
    const useEven = value[0] === '0' ? mode[index] === 'L' : mode[index] === 'G';
    return useEven ? even[digit] : left[digit];
  }).join('');
  return {bits:'101' + payload + '010101', guards:[[0, 3], [45, 51]]};
}

// This function runs inside the detached preview window. Keep it self-contained:
// the printable document contains only one decoded PNG, never live SVG/fonts.
async function prepareRasterLabel(labels, printWhenReady) {
  const images = [...document.querySelectorAll('.label')];
  const button = document.getElementById('print-label');
  const status = document.getElementById('label-status');
  const nativePrint = window.print.bind(window);
  let ready = false;
  window.print = () => { if (ready) nativePrint(); };
  button.addEventListener('click', () => window.print());
  try {
    for (const [index, data] of labels.entries()) {
      const image = images[index];
      const dpi = 300;
      const px = mm => Math.round(mm * dpi / 25.4);
      const canvas = document.createElement('canvas');
      canvas.width = px(data.widthMm);
      canvas.height = px(data.heightMm);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const paddingX = px(2), paddingY = px(1.5);
      const innerWidth = canvas.width - paddingX * 2;
      const innerHeight = canvas.height - paddingY * 2;
      const textLine = (text, pt, weight, y, x = canvas.width / 2, width = innerWidth) => {
        ctx.font = `${weight} ${pt * dpi / 72}px Arial, sans-serif`;
        let value = String(text).replace(/[\r\n\t]/g, ' ');
        if (ctx.measureText(value).width > width) {
          const chars = Array.from(value);
          let low = 0, high = chars.length;
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= width) low = mid;
            else high = mid - 1;
          }
          value = chars.slice(0, low).join('') + '…';
        }
        ctx.fillText(value, x, y);
      };
      // Shelf label: product above, compact EAN left and a dominant price right.
      // Narrow stock retains a stacked fallback so the barcode stays scannable.
      const sideBySide = innerWidth >= px(46);
      const fontScale = Math.min(1, innerHeight / px(34));
      const productPt = 14.5 * fontScale;
      const evenPrices = data.uniformPriceText && data.unitPriceText;
      const pricePt = (evenPrices ? (sideBySide ? 14 : 11) :
        (sideBySide ? (data.unitPriceText ? 28 : 36) : (data.unitPriceText ? 16 : 22))) * fontScale;
      const unitPt = evenPrices ? pricePt : 9 * fontScale;
      const unitPriceHeight = data.unitPriceText ? unitPt * dpi / 72 * 1.1 : 0;
      ctx.font = `bold ${productPt * dpi / 72}px Arial, sans-serif`;
      const name = Array.from(String(data.productName).replace(/[\r\n\t]/g, ' ').trim());
      let split = name.length;
      if (ctx.measureText(name.join('')).width > innerWidth) {
        let low = 0, high = name.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          if (ctx.measureText(name.slice(0, mid).join('')).width <= innerWidth) low = mid;
          else high = mid - 1;
        }
        split = Math.max(1, low);
        const space = name.slice(0, split).lastIndexOf(' ');
        if (space > 0) split = space;
      }
      const productLines = [name.slice(0, split).join('').trim()];
      if (split < name.length) productLines.push(name.slice(split).join('').trim());
      const nameLineHeight = productPt * dpi / 72 * 1.1;
      const nameHeight = nameLineHeight * productLines.length;
      const digitsHeight = 8 * dpi / 72 * fontScale;
      const priceHeight = pricePt * dpi / 72 * 1.1 + unitPriceHeight;
      const barHeight = px(7 * fontScale);
      const digitsGap = px(0.7 * fontScale);
      const barcodeHeight = barHeight + digitsGap + digitsHeight;
      const columnGap = px(2);
      const barcodeWidth = sideBySide ? Math.floor((innerWidth - columnGap) * 0.48) : innerWidth;
      const priceWidth = sideBySide ? innerWidth - barcodeWidth - columnGap : innerWidth;
      const barcodeCenter = sideBySide ? paddingX + barcodeWidth / 2 : canvas.width / 2;
      const priceCenter = sideBySide ? paddingX + barcodeWidth + columnGap + priceWidth / 2 : canvas.width / 2;
      const layoutHeight = Math.min(innerHeight, px(34));
      const contentTop = paddingY + (innerHeight - layoutHeight) / 2;
      productLines.forEach((line, index) => ctx.fillText(line, canvas.width / 2, contentTop + index * nameLineHeight, innerWidth));
      const bottomHeight = sideBySide ? Math.max(priceHeight, barcodeHeight) : priceHeight + barcodeHeight + px(1);
      const bottomY = Math.max(contentTop + nameHeight + px(1), contentTop + layoutHeight - bottomHeight);
      const barY = sideBySide ? bottomY + (bottomHeight - barcodeHeight) / 2 : bottomY;
      // Integer pixel modules and >=10-module quiet spaces within the EAN column.
      const moduleWidth = Math.min(4, Math.floor(barcodeWidth / (data.bits.length + 20)));
      if (moduleWidth < 1) throw new Error('BARCODE_TOO_NARROW');
      const start = Math.floor(barcodeCenter - data.bits.length * moduleWidth / 2);
      const top = Math.round(barY);
      for (let index = 0; index < data.bits.length; index += 1) {
        if (data.bits[index] !== '1') continue;
        const guard = data.guards.some(([start, end]) => index >= start && index < end);
        ctx.fillRect(start + index * moduleWidth, top, moduleWidth, guard ? barHeight : Math.round(barHeight * 52 / 58));
      }
      textLine(data.barcode, 8 * fontScale, 'normal', barY + barHeight + digitsGap, barcodeCenter, barcodeWidth);
      // Fit the entire amount; never truncate monetary digits or the currency.
      ctx.font = `bold ${pricePt * dpi / 72}px Arial, sans-serif`;
      const priceY = sideBySide ? bottomY + (bottomHeight - priceHeight) / 2 : bottomY + barcodeHeight + px(1);
      if (evenPrices) {
        const width = Math.max(ctx.measureText(data.priceText).width, ctx.measureText(data.unitPriceText).width);
        const fit = Math.min(1, priceWidth / width);
        if (fit * pricePt < 7 || priceY + priceHeight > canvas.height - paddingY) throw new Error('PRICE_LABEL_TOO_SMALL');
        ctx.font = `bold ${fit * pricePt * dpi / 72}px Arial, sans-serif`;
      }
      ctx.fillText(data.priceText, priceCenter, priceY, priceWidth);
      if (data.unitPriceText) {
        if (!evenPrices) ctx.font = `bold ${unitPt * dpi / 72}px Arial, sans-serif`;
        ctx.fillText(data.unitPriceText, priceCenter, priceY + priceHeight - unitPriceHeight, priceWidth);
      }
      const png = canvas.toDataURL('image/png');
      if (!png.startsWith('data:image/png;base64,')) throw new Error('PNG_UNAVAILABLE');
      image.src = png;
      await image.decode();
      if (image.naturalWidth !== canvas.width || image.naturalHeight !== canvas.height) throw new Error('IMAGE_INCOMPLETE');
    }
    images.forEach(image => { image.hidden = false; });
    ready = true;
    document.body.dataset.labelReady = 'true';
    status.textContent = labels.length === 1 ? 'Η ετικέτα είναι έτοιμη για εκτύπωση.' : labels.length + ' ετικέτες έτοιμες για εκτύπωση.';
    button.disabled = false;
    if (printWhenReady) window.print();
  } catch {
    images.forEach(image => { image.removeAttribute('src'); image.hidden = true; });
    document.body.dataset.labelReady = 'error';
    status.textContent = 'Δεν δημιουργήθηκε η εικόνα ετικέτας. Κλείστε την προεπισκόπηση και δοκιμάστε ξανά.';
  }
}

export function labelRow({barcode, productName, price, unitPrice, uniformPriceText}) {
  return {
    barcode, ...encodeShelfLabelBarcode(barcode), productName:String(productName ?? ''),
    priceText:Number(price || 0).toLocaleString('el-GR', {style:'currency', currency:'EUR'}),
    ...(unitPrice ? {unitPriceText:`${Number(unitPrice.price).toLocaleString('el-GR', {style:'currency',currency:'EUR'})}/${unitPrice.unit}`} : {}),
    uniformPriceText: uniformPriceText === true,
  };
}

export function writeEan13Label(printWindow, {settings, ...label}) {
  writeEan13LabelBatch(printWindow, [label], settings);
}

export function writeEan13LabelBatch(printWindow, labels, settings, {printWhenReady = false} = {}) {
  if (!labels.length || labels.length > 50) throw new Error('Η λίστα πρέπει να έχει από 1 έως 50 ετικέτες.');
  // Κατάστημα με δικό του σχέδιο: ίδια δεδομένα, δική του διάταξη, χαρτί και ανάλυση εκτυπωτή.
  const design = normalizeLabelDesign(settings?.design);
  if (design) {
    writeDesignedLabels(printWindow, labels.map(labelRow), design, {printerName:settings.printerName, printWhenReady});
    return;
  }
  const dimension = (value, fallback, min, max) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
  };
  const widthMm = dimension(settings?.widthMm, 60, 30, 100);
  const heightMm = dimension(settings?.heightMm, 38, 25, 80);
  const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const rows = labels.map(label => ({...labelRow(label), widthMm, heightMm}));
  const data = JSON.stringify(rows).replace(/</g, '\\u003c');
  const images = rows.map(({productName, barcode, priceText}, index) =>
    `<img id="${index === 0 ? 'label-image' : 'label-image-' + index}" class="label" hidden alt="${escapeHtml([productName, barcode, priceText].join(' · '))}">`
  ).join('');
  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="el"><head><meta charset="utf-8"><title>Ετικέτες προϊόντων</title><style>
@page{size:${widthMm}mm ${heightMm}mm;margin:0}
html,body{margin:0;padding:0;color:#000;font-family:Arial,sans-serif}
.label{display:block;width:${widthMm}mm;height:${heightMm}mm;margin:0;break-inside:avoid;break-after:page}.label:last-of-type{break-after:auto}
.label[hidden]{display:none}.action{margin:16px;font-size:16px}button.action{padding:12px}
@media print{html,body{width:${widthMm}mm}.action{display:none!important}.label{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
</style></head><body>${images}<button id="print-label" class="action" disabled>${rows.length === 1 ? 'Εκτύπωση ετικέτας' : 'Εκτύπωση όλων'}</button><p id="label-status" class="action" role="status">Προετοιμασία εικόνας ετικέτας…</p><p class="action">Προτεινόμενος εκτυπωτής: ${escapeHtml(settings?.printerName || 'επιλέξτε εκτυπωτή')} · Χαρτί ${widthMm} × ${heightMm} mm · Κλίμακα 100% · Χωρίς περιθώρια</p><script>(${prepareRasterLabel.toString()})(${data},${printWhenReady === true});</script></body></html>`);
  printWindow.document.close();
}
