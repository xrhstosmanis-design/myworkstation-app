// 27/12/2026: «Ταμπελάκια προσφορών» — εκτύπωση στον εκτυπωτή ετικετών του καταστήματος, στο μέγεθος των ρυθμίσεων ετικέτας.
// Κάθε ταμπελάκι: σήμα προσφοράς (-25% / -0,40 € / 2+1 ΔΩΡΟ), είδος, κανονική τιμή διαγραμμένη, τιμή προσφοράς, διάστημα.
const euro = value => Number(value).toLocaleString("el-GR", {style: "currency", currency: "EUR"});
const day = value => new Date(value).toLocaleDateString("el-GR", {day: "numeric", month: "numeric", timeZone: "Europe/Athens"});

export function promoTagPeriod({validFrom, validUntil}) {
  return validUntil ? `${day(validFrom)} – ${day(validUntil)}` : `από ${day(validFrom)}`;
}

export function promoTagHtml(tags, settings) {
  if (!tags.length || tags.length > 50) throw new Error("Η λίστα πρέπει να έχει από 1 έως 50 ταμπελάκια.");
  const dimension = (value, fallback, min, max) => {const n = Number(value); return Number.isFinite(n) && n >= min && n <= max ? n : fallback;};
  const widthMm = dimension(settings?.widthMm, 60, 20, 210), heightMm = dimension(settings?.heightMm, 38, 10, 297);
  const esc = text => String(text ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const unit = Math.min(widthMm / 60, heightMm / 38);
  const body = tags.map(tag => {
    const offer = tag.offerPrice != null && tag.offerPrice < tag.price;
    return `<section class="tag"><div class="badge">${esc(tag.badge)}</div><div class="name">${esc(tag.productName)}</div>${
      offer ? `<div class="old">${esc(euro(tag.price))}</div><div class="new">${esc(euro(tag.offerPrice))}</div>`
        : `<div class="new">${esc(euro(tag.price))}</div>`}<div class="period">${esc(promoTagPeriod(tag))}${tag.company ? ` · ${esc(tag.company)}` : ""}</div></section>`;
  }).join("");
  return `<!doctype html><html lang="el"><head><meta charset="utf-8"><title>Ταμπελάκια προσφορών</title><style>
@page{size:${widthMm}mm ${heightMm}mm;margin:0}
html,body{margin:0;padding:0;color:#000;font-family:Arial,sans-serif}
.tag{box-sizing:border-box;width:${widthMm}mm;height:${heightMm}mm;padding:${(1.5 * unit).toFixed(2)}mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;overflow:hidden;break-after:page;border:0.3mm solid #000}
.tag:last-of-type{break-after:auto}
.badge{font-weight:bold;font-size:${(11 * unit).toFixed(1)}pt;background:#000;color:#fff;padding:0 2mm;border-radius:1mm;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.name{font-weight:bold;font-size:${(8.5 * unit).toFixed(1)}pt;line-height:1.1;max-height:2.3em;overflow:hidden}
.old{font-size:${(9 * unit).toFixed(1)}pt;text-decoration:line-through}
.new{font-weight:bold;font-size:${(22 * unit).toFixed(1)}pt;line-height:1}
.period{font-size:${(6.5 * unit).toFixed(1)}pt}
.action{margin:16px;font-size:16px}
@media print{html,body{width:${widthMm}mm}.action{display:none!important}}
</style></head><body>${body}<button class="action" onclick="window.print()">${tags.length === 1 ? "Εκτύπωση ταμπελακιού" : "Εκτύπωση όλων"}</button></body></html>`;
}

export function writePromoTagBatch(printWindow, tags, settings, {printWhenReady = false} = {}) {
  const html = promoTagHtml(tags, settings);
  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  if (printWhenReady) printWindow.setTimeout(() => printWindow.print(), 300);
}
