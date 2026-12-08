function hasValidCheckDigit(value) {
  const digits = [...value].reverse();
  const sum = digits.reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

function expandUpce(value) {
  const [system, a, b, c, d, e, last, check] = value;
  if (last <= '2') return system + a + b + last + '0000' + c + d + e + check;
  if (last === '3') return system + a + b + c + '00000' + d + e + check;
  if (last === '4') return system + a + b + c + d + '00000' + e + check;
  return system + a + b + c + d + e + '0000' + last + check;
}

export function shelfLabelBarcodeFormat(value) {
  if (typeof value !== 'string' || !/^(?:\d{8}|\d{12}|\d{13})$/.test(value)) return null;
  // A plain eight-digit scan may validate in both formats. Keep EAN-8 in that case.
  if (hasValidCheckDigit(value)) {
    if (value.length === 13) return 'EAN-13';
    if (value.length === 12) return 'UPC-A';
    return 'EAN-8';
  }
  if (/^[01]\d{7}$/.test(value) && hasValidCheckDigit(expandUpce(value))) return 'UPC-E';
  return null;
}

export function isShelfLabelBarcode(value) {
  return shelfLabelBarcodeFormat(value) !== null;
}
