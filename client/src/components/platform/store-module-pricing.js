// Τι εφάπαξ προτείνει η φόρμα. Σε module με πλάνα (εφάπαξ ή μηνιαία) η πρόταση του καταλόγου
// μπαίνει μόνο πριν ρυθμιστεί το κατάστημα· μετά, η συμφωνία (και τα 0 €) δεν αλλάζει μόνη της.
export function initialSetupFee(module){
  if(module.setupFeeEur===undefined)return "";
  return String(module.pricingPlans&&module.configured?0:module.setupFeeEur);
}
