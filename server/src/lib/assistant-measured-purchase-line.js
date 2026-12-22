import { invoiceMeasureFactor, invoiceMeasureUnit, isExactInvoiceMeasureQuantity } from '../../../shared/invoice-measured-units.mjs';

const reviewError = message => Object.assign(new Error(message), { status: 409 });

export function measuredPurchaseLineInput(input, current = {}) {
  const printedMeasureUnit = input.printedMeasureUnit ?? current.printedMeasureUnit;
  const stockMeasureUnit = input.stockMeasureUnit ?? current.stockMeasureUnit;
  if (!printedMeasureUnit && !stockMeasureUnit) return input;
  const factor = invoiceMeasureFactor(printedMeasureUnit, stockMeasureUnit);
  if (!factor || !isExactInvoiceMeasureQuantity(input.quantity ?? current.quantity)
    || input.invoiceUnit && input.invoiceUnit !== 'PACKAGE'
    || input.stockUnitsPerInvoiceUnit != null && Number(input.stockUnitsPerInvoiceUnit) !== factor) {
    throw reviewError('Έλεγξε την τυπωμένη ποσότητα και την αντιστοίχιση μονάδων τιμολογίου και αποθήκης.');
  }
  return { ...input, printedMeasureUnit, stockMeasureUnit, invoiceUnit: 'PACKAGE', stockUnitsPerInvoiceUnit: factor };
}

// A line transferred from myDATA in kilograms or litres has no stock unit yet.
// Choosing an item takes the unit from the item card, never from the client.
export function resolvePendingMeasuredLine(input, current, product) {
  if (!current?.printedMeasureUnit || current.stockMeasureUnit || input.stockMeasureUnit || !product) return input;
  const stockMeasureUnit = invoiceMeasureUnit(product.unit);
  const factor = invoiceMeasureFactor(current.printedMeasureUnit, stockMeasureUnit);
  if (!factor) {
    const liquid = ['LITER', 'ML'].includes(invoiceMeasureUnit(current.printedMeasureUnit));
    throw reviewError(`Η γραμμή είναι σε ${liquid ? 'λίτρα' : 'κιλά'}. Διάλεξε είδος με μονάδα ${liquid ? 'λίτρα' : 'κιλά ή γραμμάρια'}.`);
  }
  return { ...input, printedMeasureUnit: current.printedMeasureUnit, stockMeasureUnit, invoiceUnit: 'PACKAGE', stockUnitsPerInvoiceUnit: factor };
}

export function assertMeasuredPurchasePosting(lines, products) {
  const unitsById = new Map(products.map(product => [product.id, invoiceMeasureUnit(product.unit)]));
  for (const line of lines) {
    const storedUnit = unitsById.get(line.productId);
    if (!storedUnit || storedUnit !== line.stockMeasureUnit || line.invoiceUnit !== 'PACKAGE'
      || Number(line.stockUnitsPerInvoiceUnit) !== invoiceMeasureFactor(line.printedMeasureUnit, storedUnit)
      || !isExactInvoiceMeasureQuantity(line.quantity)) {
      throw reviewError('Αντιστοίχισε τη γραμμή σε ενεργό είδος με τη μονάδα αποθήκης που επιβεβαίωσες στον Βοηθό.');
    }
  }
}
