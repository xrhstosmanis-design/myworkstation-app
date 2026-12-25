// 25/12/2026, owner approval: two invoices of ΜΑΝΤΖΙΛΑΣ at Διαδόχου (00ΤΔΓ 16397 of 25/11 and 14452 of 7/11) kept 17 lines
// as one piece at the price of a whole carton, so reports charged a carton for every piece sold. Every other invoice of the
// supplier has the same pack size for the same code. Only the pack size of the line changes: stock was counted on 27/11.
// Runs through the audited pack repair, once per line, all or nothing. Never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {applyPackRepair,previewPackRepair} from '../src/services/purchase-pack-repair.js';

export const MARKER='owner-invoice-pack-units-20261225';
export const STORE_ID='cmulmjjoc000qqlbf2bn2ifj0';
// lineId, pieces per invoice unit, line value (net + excise)
export const LINES=[
  ['3e532dab-415c-473b-ba59-66d47301f1fa',20,41.14],['e2a775cb-3f09-415f-a508-3e739d5f8757',24,49.82],
  ['6bbe7523-792f-4f86-a114-e5f3dafb343e',4,12.69],['b7d26461-9c3e-4e0d-bb4c-d6b0640e6ff4',24,15.15],
  ['177a68fa-61df-4d0f-b33a-4069684d0099',24,13.49],['f3e22ff9-dd56-4cea-a7eb-ff4bf3b5e42b',24,13.49],
  ['38a83255-0bf6-4538-9cad-95e92163d443',6,3.11],['367e3fb4-9d48-4c06-821c-2f33f1d18d77',4,3.28],
  ['1e14e448-2695-4b2d-a31a-e62bb72920f7',24,17.26],['5d437bdf-a5da-4680-baa3-3dddd79fc95e',4,5.62],
  ['5600d2f0-7088-4c99-b9fb-c906ab934c75',4,5.62],['cfa23513-27ae-4814-b0ef-e295051e07e2',4,5.62],
  ['a98abfc9-2e3c-4dd9-a299-b8e9810f71b3',24,21.6],['1127191a-292b-4a12-8d4f-28221729c945',6,3.3],
  ['ec3c00f7-5103-404b-bbfb-dfe45aabee5a',12,6.9],
  ['b823bf41-bbcc-43bb-82c6-d8d6fb4403af',4,3.23],['7b05c28b-aebc-442e-a7e6-82d3e51ac474',4,12.69]
];

export async function fixInvoicePackUnits(db,service={previewPackRepair,applyPackRepair}){
  const items=LINES.map(([lineId,factor])=>({lineId,factor}));
  const preview=await service.previewPackRepair(db,{items});
  if(preview.lines.every(line=>line.reason==='ALREADY_REPAIRED'))return {done:true,fixed:0};
  for(const line of preview.lines){
    const [,factor,value]=LINES.find(([lineId])=>lineId===line.lineId);
    // Anything other than a pure pack-size change on the known lines stops all of them.
    if(!line.ok||line.storeId!==STORE_ID||!line.lineOnly||line.stockDelta!==0||line.updatesProductCost||line.updatesStoreCost
      ||Math.abs(line.pieceCost*line.quantity*factor-value)>0.01)throw new Error(`Line ${line.lineId} changed (${line.reason||'state'}); nothing was corrected.`);
  }
  const result=await service.applyPackRepair(db,{id:MARKER},{items,confirm:true,previewHash:preview.hash});
  return {done:false,fixed:result.results.filter(row=>!row.skipped).length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await fixInvoicePackUnits(prisma);
    console.log(result.done?'Invoice pack units 25/12: already corrected.':`Invoice pack units 25/12: ${result.fixed} lines corrected.`);
  }catch(error){console.error('Invoice pack units 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
