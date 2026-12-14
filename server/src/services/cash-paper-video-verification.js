import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {JUMBO_LAB_STORE_ID,JUMBO_LAB_POS1_PATTERN} from './jumbo-lab-video-command.js';

const previous='2d7f0f4f7b0632d54eed07a3f03331ee895d07e2235dbc5c8be0c3966a6402fb';
const jumbo='e0d34157fffcbd112e06420f515c1c9981ad00a1db66cb77da6257cf8ae04cf3';
const tables=new Set(['CashShiftSession','StoreTransaction','PosSaleActionAudit']);

// Static SQL only. Never execute the bootstrap or derive the expected digest from the database.
export function reviewedVideoBody(source){
  const parts=source.split('FUNCTION "captureVideoOperationalEvent"() RETURNS TRIGGER AS $$');
  if(parts.length!==2)return null;
  const body=parts[1].split('$$ LANGUAGE plpgsql');
  if(body.length<2)return null;
  const sql=body[0].replace('${JUMBO_LAB_STORE_ID}',()=>JUMBO_LAB_STORE_ID)
    .replace('${JUMBO_LAB_POS1_PATTERN}',()=>JUMBO_LAB_POS1_PATTERN);
  const digest=createHash('sha256').update(sql).digest('hex');
  return digest===jumbo||digest===previous?digest:null;
}

// Only the already installed, reports-only startup check has this projection.
// Enrollment, generated guard bodies and reset/restore plans retain their original manifest.
export function cashPaperVerificationPlan(plan,schema,source){
  if(schema!=='public'||!plan.posCatalogue||plan.executionDisabled!==true)return plan;
  const digest=reviewedVideoBody(source??readFileSync(new URL('../video-events-bootstrap.js',import.meta.url),'utf8'));
  if(!digest)throw new Error('Unreviewed video event bootstrap for cash paper verification');
  if(digest===previous)return plan;
  const seen=new Set();
  const ordered=plan.ordered.map(node=>{
    if(!tables.has(node.name))return node;
    const matches=(node.existingTriggers||[]).filter(rule=>rule.name===node.name+'_video_event');
    const rule=matches[0];
    if(matches.length!==1||rule.functionSchema!=='public'||rule.functionName!=='captureVideoOperationalEvent'||
      rule.language!=='plpgsql'||rule.definer!==false||rule.bodySha256!==previous){
      throw new Error('Unexpected video event manifest for '+node.name);
    }
    seen.add(node.name);
    return {...node,existingTriggers:node.existingTriggers.map(item=>item===rule?{...item,bodySha256:jumbo}:item)};
  });
  if(seen.size!==tables.size)throw new Error('Incomplete video event manifest');
  return {...plan,ordered};
}
