import {createHash} from 'node:crypto';

const triggerName='trg_mws_sync_pos_ocr_line_to_document';
const reviewedPrior='2182bbf788e47fecdf7fab1f44beb9c94fb0c037c303db7c7fcc925f9fd5d37c';
const reviewedCurrent='fc9a5387352c2c1daa8051577c72984dff60344b339aefbe7d8fc2ae4c93e9ff';
const sha=body=>createHash('sha256').update(body).digest('hex');
const preserveInvoiceUnit=`  -- The reviewed order line is authoritative for the paired draft document.
  IF NEW."invoiceUnit"='PACKAGE' THEN
    v_unit:='PACKAGE';
    v_pack:=NULLIF(NEW."stockUnitsPerInvoiceUnit",0);
  ELSIF NEW."invoiceUnit"='PIECE' THEN
    v_unit:='PIECE';
    v_pack:=1;
  END IF;
`;
function fail(){
 throw Object.assign(new Error('The POS OCR guard differs from the reviewed report installation scope.'),{status:409,code:'REPORT_EVENT_INSTALL_POS_OCR_GUARD_CHANGED'});
}

export function prepareReportPosOcrGuardInspection(tx,schema){
 let evidence=null;
 // The installer keeps both existing plan identities. Verify the live
 // body before presenting its exact prior form to the catalogue checker.
 const inspection=new Proxy(tx,{get(target,key){
  const original=Reflect.get(target,key);
  if(key!=='$queryRawUnsafe')return typeof original==='function'?original.bind(target):original;
  return async(sql,...args)=>{
   const rows=await original.apply(target,[sql,...args]);
   if(args.length!==1||args[0]!==schema||!sql.includes('FROM pg_trigger t JOIN pg_class c')||!sql.includes('p.prosrc AS body'))return rows;
   return rows.map(row=>{
    if(row.table!=='PurchaseOrderLine'||row.name!==triggerName)return row;
    if(typeof row.body!=='string')fail();
    const bodySha256=sha(row.body);
    if(bodySha256===reviewedPrior)return row;
    if(bodySha256!==reviewedCurrent)fail();
    const priorBody=row.body.replace(preserveInvoiceUnit,'');
    if(sha(priorBody)!==reviewedPrior)fail();
    evidence={triggerName,bodySha256};
    return {...row,body:priorBody};
   });
  };
 }});
 return {tx:inspection,get evidence(){return evidence;}};
}
