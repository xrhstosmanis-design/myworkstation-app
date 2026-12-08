const clean=value=>value==null?null:String(value).trim()||null;
const number=value=>{const n=Number(String(value??"").replace(",","."));return Number.isFinite(n)?n:0};
const entity=value=>String(value||"").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'");
function tag(xml,name){const match=new RegExp(`<(?:[A-Za-z0-9_-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${name}>`,`i`).exec(xml);return match?entity(match[1].trim()):null}

// Production RequestDocs may serialize the entire XML document as an escaped
// .NET string. Decode only that envelope, never the invoice's own text fields.
export function unwrapMyDataXml(value){
  const xml=String(value||"").trim();
  if(!/^(?:<\?xml[^?]*\?>\s*)?<(?:[A-Za-z0-9_-]+:)?string(?:\s[^>]*)?>/i.test(xml))return xml;
  const inner=tag(xml,"string");
  if(!inner||!/^\s*(?:<\?xml[^?]*\?>\s*)?<(?:[A-Za-z0-9_-]+:)?(?:RequestedDoc|Response|InvoicesDoc)(?:\s|>)/i.test(inner))throw new Error("Μη έγκυρο XML περιτύλιγμα απάντησης myDATA.");
  return inner;
}

export function myDataError(xml){return /<(?:[A-Za-z0-9_-]+:)?error(?:\s[^>]*)?>/i.test(String(xml||""))?(tag(xml,"message")||"Ελέγξτε τους κωδικούς και το δοκιμαστικό περιβάλλον."):null}
export function invoiceNodes(xml){return [...String(xml||"").matchAll(/<(?:[A-Za-z0-9_-]+:)?invoice(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?invoice>/gi)].map(match=>match[1])}
export function nextPage(xml){const partition=clean(tag(xml,"nextPartitionKey")),row=clean(tag(xml,"nextRowKey"));if(Boolean(partition)!==Boolean(row))throw new Error("Η απάντηση myDATA περιέχει ελλιπή στοιχεία σελιδοποίησης.");return partition?{partition,row}:null}
// A missing recipient branch does not identify the head office.
export function invoiceRecipientBranch(invoiceXml){
  const counterpart=tag(String(invoiceXml??""),"counterpart");
  const branch=counterpart===null?null:clean(tag(counterpart,"branch"));
  if(branch===null||!/^\d+$/.test(branch))return null;
  const parsed=Number(branch);
  return Number.isSafeInteger(parsed)?parsed:null;
}

export function invoiceSummary(invoiceXml,{requireExplicitTotals=false}={}){
  const header=tag(invoiceXml,"invoiceHeader")||"",summary=tag(invoiceXml,"invoiceSummary")||"",issuer=tag(invoiceXml,"issuer")||"",counterpart=tag(invoiceXml,"counterpart")||"";
  const rawNet=tag(summary,"totalNetValue"),rawVat=tag(summary,"totalVatAmount"),rawGross=tag(summary,"totalGrossValue");
  if(requireExplicitTotals&&[rawNet,rawVat,rawGross].some(value=>!/^\d+(?:[.,]\d+)?$/.test(value??"")))return null;
  const totalNet=number(rawNet),totalVat=number(rawVat),totalGross=number(rawGross);
  return {mark:clean(tag(invoiceXml,"mark")),uid:clean(tag(invoiceXml,"uid")),issuerVat:clean(tag(issuer,"vatNumber")),counterpartVat:clean(tag(counterpart,"vatNumber")),series:clean(tag(header,"series")),documentNumber:clean(tag(header,"aa")),issueDate:clean(tag(header,"issueDate")),invoiceType:clean(tag(header,"invoiceType")),currency:clean(tag(header,"currency"))||"EUR",totalNet,totalVat,totalGross:requireExplicitTotals?totalGross:totalGross||(totalNet+totalVat)};
}

export function invoiceDetailLines(invoiceXml) {
  const decimal = (xml, name) => {
    const value = clean(tag(xml, name));
    if (!value || !/^[+-]?\d+(?:[.,]\d+)?$/.test(value)) return null;
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  };
  return [...String(invoiceXml || "").matchAll(/<(?:[A-Za-z0-9_-]+:)?invoiceDetails(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?invoiceDetails>/gi)].map(([, xml]) => ({
    lineNumber: decimal(xml, "lineNumber"),
    itemCode: clean(tag(xml, "itemCode")),
    description: clean(tag(xml, "itemDescr")),
    quantity: decimal(xml, "quantity"),
    measurementUnit: decimal(xml, "measurementUnit"),
    measurementUnitTitle: clean(tag(xml, "otherMeasurementUnitTitle")),
    netValue: decimal(xml, "netValue"),
    vatCategory: decimal(xml, "vatCategory"),
    vatAmount: decimal(xml, "vatAmount"),
  }));
}

// A verified myDATA issuer name is presentation evidence, never a supplier ID.
export function invoiceIssuerName(invoiceXml) {
  return clean(tag(tag(String(invoiceXml || ""), "issuer") || "", "name"));
}
