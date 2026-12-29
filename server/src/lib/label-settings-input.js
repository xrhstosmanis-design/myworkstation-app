import {normalizeLabelDesign} from "../../../shared/label-design.mjs";

const basicFields=["widthMm","heightMm","printerName","design"];
const invalid=message=>Object.assign(new Error(message),{status:400});
export function parseLabelSettings(body,storeName){
  if(!body||typeof body!=="object"||Object.keys(body).some(key=>!basicFields.includes(key))||typeof body.printerName!=="string"||body.printerName.trim().length>120)throw invalid("Μη έγκυρες διαστάσεις ή όνομα εκτυπωτή.");
  const printerName=body.printerName.trim();
  if(body.design){
    // Το όνομα καταστήματος μπαίνει πάντα από τον server, ώστε η αντιγραφή να μη μεταφέρει ξένο όνομα.
    const design=normalizeLabelDesign({...body.design,storeName});
    if(!design)throw invalid("Μη έγκυρο σχέδιο ετικέτας: χρειάζονται όνομα είδους και τιμή, και οι ετικέτες να χωρούν στο χαρτί.");
    return {printerName,design,widthMm:design.paper.widthMm,heightMm:design.paper.heightMm};
  }
  const {widthMm,heightMm}=body;
  if(!Number.isInteger(widthMm)||widthMm<30||widthMm>100||!Number.isInteger(heightMm)||heightMm<25||heightMm>80)throw invalid("Μη έγκυρες διαστάσεις ή όνομα εκτυπωτή.");
  return {printerName,widthMm,heightMm,...(body.design===null?{design:null}:{})};
}
