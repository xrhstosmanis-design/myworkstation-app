import {ownerToolHeader} from '../../../../shared/backoffice-owner-tools.mjs';
// One stable wrapper per api and tool, so screens that reload on api change don't loop.
const wrappers=new WeakMap();
export function ownerToolApi(api,key){
  if(!wrappers.has(api))wrappers.set(api,new Map());
  const byKey=wrappers.get(api);
  if(!byKey.has(key))byKey.set(key,(path,options={})=>api(path,{...options,headers:{...options.headers,[ownerToolHeader]:key}}));
  return byKey.get(key);
}
