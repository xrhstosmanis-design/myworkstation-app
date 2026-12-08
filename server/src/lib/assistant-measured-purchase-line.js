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
