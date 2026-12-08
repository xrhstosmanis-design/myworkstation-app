export const invoiceMeasureLabels = Object.freeze({ KG: 'kg', GR: 'g', LITER: 'L', ML: 'ml' });

const aliases = new Map([
  ...['KG', 'KGR', 'KILO', 'ΚΙΛΟ', 'ΚΙΛΑ', 'ΚΙΛ'].map(unit => [unit, 'KG']),
  ...['G', 'GR', 'GRAM', 'ΓΡ', 'ΓΡΜ', 'ΓΡΑΜΜΑΡΙΟ', 'ΓΡΑΜΜΑΡΙΑ'].map(unit => [unit, 'GR']),
  ...['L', 'LT', 'LITER', 'LITRE', 'ΛΤ', 'ΛΙΤΡΟ', 'ΛΙΤΡΑ'].map(unit => [unit, 'LITER']),
  ...['ML', 'ΜΛ', 'MILLILITER', 'MILLILITRE', 'ΧΙΛΙΟΣΤΟΛΙΤΡΟ', 'ΧΙΛΙΟΣΤΟΛΙΤΡΑ'].map(unit => [unit, 'ML']),
]);

export function invoiceMeasureUnit(value) {
  const key = String(value ?? '').trim().normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\.+$/, '');
  return aliases.get(key) ?? null;
}

export function invoiceMeasureFactor(printed, stock) {
  const source = invoiceMeasureUnit(printed);
  const target = invoiceMeasureUnit(stock);
  if (!source || !target) return null;
  if (source === target) return 1;
  if ((source === 'KG' && target === 'GR') || (source === 'LITER' && target === 'ML')) return 1000;
  return null;
}

export function isExactInvoiceMeasureQuantity(value) {
  const quantity = Number(value);
  const scaled = quantity * 10000;
  return Number.isFinite(quantity) && quantity > 0 && quantity <= 1000000
    && Math.round(scaled) > 0
    && Math.abs(scaled - Math.round(scaled)) < 0.00001;
}
