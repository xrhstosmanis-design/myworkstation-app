// Initial scoped rules for packaged goods, Article 2B. Not a legal certification.
export const regulationSource = 'https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/';
export const commercialTerms = Object.freeze({netCents:15000, billing:'ONE_TIME', currency:'EUR'});
const finite = n => typeof n === 'number' && Number.isFinite(n);
export function unitPriceRequirement(store = {}, item = {}) {
  const unknown = reason => ({status:'REVIEW',reason});
  const exempt = reason => ({status:'EXEMPT',reason});
  if (item.packaged !== true || item.salesChannel !== 'IN_STORE') return unknown('OUTSIDE_PACKAGED_IN_STORE_SCOPE');
  if (store.type === 'KIOSK') return exempt('KIOSK');
  if (finite(store.areaM2) && store.areaM2 > 0 && store.areaM2 < 50 && store.sellsBakery === false) return exempt('SMALL_STORE_NO_BAKERY');
  const q = item.netQuantity;
  if (['COSMETIC','PERFUME','JEWELLERY'].includes(item.legalCategory)) return exempt(item.legalCategory);
  if (finite(q) && q > 0) {
    if (item.quantityUnit === 'g' && item.legalCategory === 'ICE_CREAM' && q <= 200) return exempt('ICE_CREAM_200G');
    if (item.quantityUnit === 'g' && item.legalCategory === 'CHOCOLATE' && q <= 100) return exempt('CHOCOLATE_100G');
    if (['g','ml'].includes(item.quantityUnit) && q <= 50 && item.customarilySoldByPiece === true) return exempt('SMALL_PACK_BY_PIECE');
  }
  if (!store.type || !finite(store.areaM2) || store.areaM2 <= 0 || (store.areaM2 < 50 && typeof store.sellsBakery !== 'boolean')) return unknown('STORE_DATA_MISSING');
  if (item.legalCategory !== 'STANDARD' || item.specialRulesReviewed !== true) return unknown('PRODUCT_RULE_REVIEW');
  if (!finite(q) || q <= 0 || !['g','kg','ml','L','piece','m','m2','wash'].includes(item.quantityUnit)) return unknown('QUANTITY_MISSING');
  return {status:'REQUIRED',reason:'STANDARD_PACKAGED'};
}
export function calculateUnitPrice(grossCents, quantity, unit) {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0 || !finite(quantity) || quantity <= 0) return null;
  const factor = {g:1000,kg:1,ml:1000,L:1,piece:1,m:1,m2:1,wash:1};
  if (!Object.hasOwn(factor,unit)) return null;
  const cents = Math.round(grossCents * factor[unit] / quantity);
  if (!Number.isSafeInteger(cents)) return null;
  return {cents,unit:unit==='g'?'kg':unit==='ml'?'L':unit};
}
export function labelStatus(currentVersion, printedVersion, confirmedVersion) {
  if (typeof currentVersion !== 'string' || !currentVersion) return 'REVIEW';
  if (printedVersion !== currentVersion) return 'PRINT_REQUIRED';
  if (confirmedVersion !== currentVersion) return 'PLACEMENT_REQUIRED';
  return 'CONFIRMED';
}
