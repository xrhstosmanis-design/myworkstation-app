import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

// ACTIVE_WORK_2026.md reached ~460 KB on 18/12/2026 and is kept as history.
// The previous list is accepted with a warning only while open PRs move over.
export const ACTIVE_LIST="CHECKPOINTS/ACTIVE_WORK_2026-12.md";
export const PREVIOUS_ACTIVE_LISTS=["CHECKPOINTS/ACTIVE_WORK_2026.md"];
const CHECKPOINT_PREFIX="CHECKPOINTS/CHANGES/";

export function validateCheckpointFiles(files=[]){
  const changed=[...new Set(files.map(value=>String(value).trim()).filter(Boolean))];
  const implementation=changed.filter(path=>
    !path.startsWith("CHECKPOINTS/")&&
    !path.startsWith("checkpoints/")&&
    !path.endsWith(".md")
  );
  if(!implementation.length)return {required:false,ok:true,errors:[]};
  const errors=[],warnings=[];
  if(!changed.includes(ACTIVE_LIST)){
    const previous=PREVIOUS_ACTIVE_LISTS.find(path=>changed.includes(path));
    if(previous)warnings.push(`Ενημερώθηκε το προηγούμενο μητρώο ${previous}· οι νέες εγγραφές μπαίνουν στο ${ACTIVE_LIST}.`);
    else errors.push(`Λείπει ενημέρωση της ενιαίας λίστας: ${ACTIVE_LIST}`);
  }
  if(!changed.some(path=>path.startsWith(CHECKPOINT_PREFIX)&&path.endsWith(".md")))errors.push(`Λείπει νέο checkpoint στο ${CHECKPOINT_PREFIX}`);
  return {required:true,ok:errors.length===0,errors,warnings};
}

function changedFiles(base,head){
  if(!base||!head||/^0+$/.test(base))return [];
  return execFileSync("git",["diff","--name-only",base,head],{encoding:"utf8"}).split(/\r?\n/).filter(Boolean);
}

function main(){
  const [base,head]=process.argv.slice(2);
  const result=validateCheckpointFiles(changedFiles(base,head));
  if(!result.required){console.log("Δεν απαιτείται checkpoint: δεν άλλαξε κώδικας ή ρύθμιση.");return}
  for(const warning of result.warnings||[])console.warn(`::warning::${warning}`);
  if(!result.ok){for(const error of result.errors)console.error(error);process.exit(1)}
  console.log("Η ενιαία λίστα και το νέο checkpoint ενημερώθηκαν μαζί με την αλλαγή.");
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main();
