import {readFileSync} from 'node:fs';

const definition=JSON.parse(readFileSync(new URL('../../../ops/backup/lifecycle/pos-cash-paper-definition.proposed.json',import.meta.url),'utf8'));
export const POS_CASH_PAPER_PROFILE_SUFFIX='__POS_CASH_PAPERS_V1';

export function posCashPaperSchemaStartupMode(env){
  if(env.NODE_ENV!=='production')return 'SKIP';
  const install=env.POS_CASH_PAPERS_SCHEMA_INSTALL==='true';
  const enabled=env.POS_CASH_PAPERS_ENABLED==='true';
  if(!install&&!enabled)return 'SKIP';
  if(!env.MWS_STORE_LIFECYCLE_PROFILE?.endsWith(POS_CASH_PAPER_PROFILE_SUFFIX)){
    throw new Error('POS cash papers require the matching lifecycle profile.');
  }
  if(install&&enabled)throw new Error('Provision POS cash paper storage before enabling photo uploads.');
  return install?'INSTALL':'VERIFY';
}

function fail(){
  throw Object.assign(new Error('Invalid POS cash paper lifecycle profile.'),{status:409,code:'POS_CASH_PAPER_PROFILE_CHANGED'});
}

const productionCatalogue=definition.reportsOnlyProductionCatalogue;

// Existing operational tables remain in the full backup. The reports-only
// profile cannot execute a scoped reset, restore or deletion for these tables.
export function posCashPaperProductionCatalogue(source){
  if(source.id!==productionCatalogue.sourceId)return null;
  if(source.executionDisabled!==true)fail();
  return productionCatalogue;
}

function replaceReviewedGuardHashes(manifest,catalogue,from,to){
  for(const guard of catalogue.updatedGuards){
    const trigger=manifest.tables.find(table=>table.name===guard.table)?.existingTriggers?.find(row=>row.name===guard.name);
    if(trigger?.bodySha256!==guard[from])fail();
    trigger.bodySha256=guard[to];
  }
}

function applyProductionCatalogue(result,catalogue){
  replaceReviewedGuardHashes(result,catalogue,'prior','current');
  if(result.knownColumns.DispatchNote.some(([name])=>name===catalogue.dispatchNoteColumn[0]))fail();
  result.knownColumns.DispatchNote.push(structuredClone(catalogue.dispatchNoteColumn));
  result.reviewedColumns.push('DispatchNote.supplierId');
  for(const {name,columns} of catalogue.tables){
    if(result.knownTables.includes(name)||Object.hasOwn(result.knownColumns,name)||result.tables.some(row=>row.name===name))fail();
    result.knownTables.push(name);
    result.knownColumns[name]=structuredClone(columns);
    result.reviewedColumns.push(...columns.map(([column])=>name+'.'+column));
  }
}

export function withPosCashPaperProductionCatalogue(source){
  const result=structuredClone(source);
  const catalogue=posCashPaperProductionCatalogue(source);
  if(catalogue)applyProductionCatalogue(result,catalogue);
  return result;
}

export function withPosCashPaperLifecycleProfile(base){
  if(!base?.id||base.purpose!==undefined||base.id.endsWith(POS_CASH_PAPER_PROFILE_SUFFIX))fail();
  const result=withPosCashPaperProductionCatalogue(base);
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
  const catalogue=posCashPaperProductionCatalogue(base);
  if(catalogue){
    replaceReviewedGuardHashes(base,catalogue,'current','prior');
    base.knownColumns.DispatchNote.pop();
    const removed=new Set(['DispatchNote.supplierId']);
    for(const {name,columns} of catalogue.tables){
      base.knownTables=base.knownTables.filter(value=>value!==name);
      delete base.knownColumns[name];
      for(const [column] of columns)removed.add(name+'.'+column);
    }
    base.reviewedColumns=base.reviewedColumns.filter(column=>!removed.has(column));
  }
  if(JSON.stringify(withPosCashPaperLifecycleProfile(base))!==JSON.stringify(manifest))fail();
  return base;
}
