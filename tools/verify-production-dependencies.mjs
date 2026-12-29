// Production installs without devDependencies. On 21/12/2026 a package imported by the server but declared
// only for tests stopped a deploy at startup. Every package imported by shipped code must be a real dependency.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {builtinModules} from 'node:module';import {pathToFileURL} from 'node:url';

const builtins=new Set(builtinModules);
const files=dir=>!fs.existsSync(dir)?[]:fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.name==='node_modules'||entry.name==='dist'?[]
  :entry.isDirectory()?files(path.join(dir,entry.name)):/\.(m?js|jsx|cjs)$/.test(entry.name)?[path.join(dir,entry.name)]:[]);
export function importedPackages(source){
  const code=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,''),found=new Set();
  for(const pattern of [/(?:^|;)\s*(?:import|export)\b[^;'"`()]*?\bfrom\s*["']([^"']+)["']/gm,/(?:^|;)\s*import\s*["']([^"']+)["']/gm,/\b(?:import|require|require\.resolve|import\.meta\.resolve)\(\s*["']([^"']+)["']\s*\)/g])
    for(const [,name] of code.matchAll(pattern)){
      if(/^(?:[./#]|node:|https?:|data:|virtual:)/.test(name)||!/^(?:@[\w.-]+\/)?[\w.-]+(?:[/?]|$)/.test(name))continue;
      const id=name.split('?')[0].split('/').slice(0,name[0]==='@'?2:1).join('/');
      if(!builtins.has(id))found.add(id);
    }
  return found;
}
// Review tool run from a full checkout and from the backup image, never by the web service.
const notShipped=new Set(['server/scripts/backoffice-company-current-default-review.mjs']);
// SheetJS publishes its fixed versions only on its own site, so the official file is kept in the repository.
const vendored=(root,{resolved='',integrity=''})=>{
  const file=/^file:(server\/vendor\/[\w.-]+\.tgz)$/.exec(resolved)?.[1];
  return Boolean(file&&fs.existsSync(path.join(root,file))&&integrity===`sha512-${createHash('sha512').update(fs.readFileSync(path.join(root,file))).digest('base64')}`);
};
export function verifyProductionDependencies(root,{installed=false}={}){
  const json=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8')),lock=json('package-lock.json').packages,problems=[];
  for(const [workspace,dirs] of [['server',['server/src','server/scripts','server/prisma','shared']],['client',['client/src','client/scripts']]]){
    const declared=json(`${workspace}/package.json`).dependencies||{};
    for(const file of dirs.flatMap(dir=>files(path.join(root,dir))))for(const name of importedPackages(fs.readFileSync(file,'utf8'))){
      const where=path.relative(root,file).replaceAll('\\','/');if(notShipped.has(where))continue;
      if(installed&&![`${workspace}/node_modules`,'node_modules'].some(dir=>fs.existsSync(path.join(root,dir,name,'package.json'))))problems.push(`${where}: το «${name}» δεν εγκαταστάθηκε`);
      if(!declared[name])problems.push(`${where}: το «${name}» δεν είναι στα dependencies του ${workspace}/package.json`);
      else if((lock[`${workspace}/node_modules/${name}`]||lock[`node_modules/${name}`])?.dev!==undefined)problems.push(`${where}: το «${name}» είναι κλειδωμένο μόνο για δοκιμές`);
      else if(!lock[`${workspace}/node_modules/${name}`]&&!lock[`node_modules/${name}`])problems.push(`${where}: το «${name}» λείπει από το package-lock.json`);
    }
  }
  for(const [key,entry] of Object.entries(lock))if(key.includes('node_modules/')&&!entry.link&&!entry.inBundle&&!vendored(root,entry)&&(!entry.resolved?.startsWith('https://registry.npmjs.org/')||!entry.integrity))problems.push(`package-lock.json: το «${key}» δεν έχει επίσημη πηγή και υπογραφή`);
  return problems;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const problems=verifyProductionDependencies(process.cwd(),{installed:process.argv.includes('--installed')});
  if(problems.length){console.error(problems.join('\n'));process.exit(1)}
  console.log('Τα πακέτα της παραγωγής είναι δηλωμένα και κλειδωμένα.');
}
