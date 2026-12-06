import {readFileSync} from 'node:fs';

const definition=JSON.parse(readFileSync(new URL('../../../ops/backup/lifecycle/pos-cash-paper-definition.proposed.json',import.meta.url),'utf8'));
export const POS_CASH_PAPER_PROFILE_SUFFIX='__POS_CASH_PAPERS_V1';

function fail(){
  throw Object.assign(new Error('Invalid POS cash paper lifecycle profile.'),{status:409,code:'POS_CASH_PAPER_PROFILE_CHANGED'});
}

export function withPosCashPaperLifecycleProfile(base){
  if(!base?.id||base.purpose!==undefined||base.id.endsWith(POS_CASH_PAPER_PROFILE_SUFFIX))fail();
  const result=structuredClone(base);
  result.id+=POS_CASH_PAPER_PROFILE_SUFFIX;
  for(const {name,columns,owner,reset,reviewedColumns} of definition.tables){
    if(result.knownTables.includes(name)||Object.hasOwn(result.knownColumns,name)||result.tables.some(row=>row.name===name))fail();
    result.knownTables.push(name);
    result.knownColumns[name]=structuredClone(columns);
    result.tables.push({name,owner:structuredClone(owner),reset});
    result.reviewedColumns.push(...reviewedColumns);
  }
  return result;
}

export function assertPosCashPaperLifecycleProfile(manifest){
  const base=structuredClone(manifest);
  base.id=base.id.slice(0,-POS_CASH_PAPER_PROFILE_SUFFIX.length);
  for(const {name,reviewedColumns} of definition.tables){
    base.knownTables=base.knownTables.filter(value=>value!==name);
    delete base.knownColumns[name];
    base.tables=base.tables.filter(value=>value.name!==name);
    base.reviewedColumns=base.reviewedColumns.filter(value=>!reviewedColumns.includes(value));
  }
  if(JSON.stringify(withPosCashPaperLifecycleProfile(base))!==JSON.stringify(manifest))fail();
  return base;
}
