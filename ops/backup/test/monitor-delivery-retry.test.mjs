import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync, symlinkSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const job=fileURLToPath(new URL("../run-backup.sh",import.meta.url));

// Execute the real shell flow. All network/database/storage commands are fakes;
// openssl signs real HMACs, checked independently by the fake receiver.
function runJob({responses={},dumpFails=false,emptyDump=false,uploadFails=false,corruptRead=false,guard="normal",lock="days",head="ok",clock="normal",readVersion="ok",interrupt=""}={}) {
  const dir=mkdtempSync(join(tmpdir(),"backup-retry-test-"));
  try {
    const stub=join(dir,"command.cjs");
    writeFileSync(stub,`#!${process.execPath}
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const args=process.argv.slice(2), command=path.basename(process.argv[1]);
const log=e=>fs.appendFileSync(process.env.FAKE_LOG,JSON.stringify(e)+'\\n');
const statePath=path.join(process.env.FAKE_DIR,'state.json');
const state=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath)):{};
const save=()=>fs.writeFileSync(statePath,JSON.stringify(state));
if(command==='date') {
  if(args[0]==='+%s') {state.clock=(state.clock||1800000000)+1;save();console.log(state.clock);}
  else if(args.includes('+%Y/%m/%d')) console.log(process.env.FAKE_CLOCK==='midnight'?'2026/10/13':'2026/10/12');
  else if(args.includes('+%Y%m%dT%H%M%SZ')) console.log(process.env.FAKE_CLOCK==='midnight'?'20261012T235959Z':'20261012T090019Z');
  else console.log(process.env.FAKE_CLOCK==='malformed'?'invalid-clock':process.env.FAKE_CLOCK==='midnight'?'2026-10-13T00:00:00Z':'2026-10-12T09:00:19Z');
} else if(command==='sleep') {log({command,seconds:Number(args[0])});}
else if(command==='curl') {
  const bodyText=args[args.indexOf('--data')+1], body=JSON.parse(bodyText);
  const headers=args.filter((a,i)=>args[i-1]==='-H');
  const timestamp=headers.find(h=>h.startsWith('X-Backup-Timestamp: ')).slice(20);
  const signature=headers.find(h=>h.startsWith('X-Backup-Signature: ')).slice(20);
  const expected=crypto.createHmac('sha256',process.env.BACKUP_MONITOR_SECRET).update(timestamp+'.'+bodyText).digest('hex');
  log({command,body,timestamp,signatureValid:signature===expected});
  const count=state[body.status]||0;state[body.status]=count+1;save();
  const options=JSON.parse(process.env.FAKE_RESPONSES)[body.status]||[];
  const response=options[count]||{http:'200',code:0};
  process.stdout.write(response.http);process.exit(response.code);
} else if(command==='aws') {
  log({command,operation:args.slice(0,2).join(' ')+(args[0]==='s3'?(args[2]==='-'?' upload':' download'):''),retryMode:process.env.AWS_RETRY_MODE,maxAttempts:process.env.AWS_MAX_ATTEMPTS});
  if(args[0]==='s3api'&&args[1]==='head-bucket'&&process.env.FAKE_INTERRUPT) {
    process.kill(process.ppid,process.env.FAKE_INTERRUPT);process.exit(0);
  }
  if(args[0]==='s3'&&args[1]==='cp') {
    const object=path.join(process.env.FAKE_DIR,'object');
    if(args[2]==='-') {
      if(process.env.FAKE_UPLOAD_FAIL==='1') process.exit(17);
      fs.writeFileSync(object,fs.readFileSync(0));
      log({command:"synthetic-object-committed",bytes:fs.statSync(object).size});
      state.run=args[args.indexOf('--metadata')+1].split('=')[1];
      state.encryption=args[args.indexOf('--sse')+1];
      state.uri=args[3];save();
    } else {
      process.stdout.write(fs.readFileSync(object));
      if(process.env.FAKE_CORRUPT_READ==='1') process.stdout.write('corruption');
    }
  }
  if(args[1]==='get-object') {
    const value=option=>args[args.indexOf(option)+1];
    if(value('--version-id')!=='synthetic-v1' ||
       's3://'+value('--bucket')+'/'+value('--key')!==state.uri ||
       value('--query')!=='VersionId'||value('--output')!=='json'||
       !args.at(-1).startsWith('/proc/self/fd/')) process.exit(94);
    const object=path.join(process.env.FAKE_DIR,'object');
    if(process.env.FAKE_READ_VERSION==='unsupported') process.exit(95);
    const fd=fs.openSync(args.at(-1),'w');
    fs.writeFileSync(fd,fs.readFileSync(object));
    if(process.env.FAKE_CORRUPT_READ==='1') fs.writeFileSync(fd,'corruption');
    fs.closeSync(fd);
    if(process.env.FAKE_READ_VERSION==='missing') process.exit(0);
    console.log(JSON.stringify(process.env.FAKE_READ_VERSION==='different'?'synthetic-v2':'synthetic-v1'));
  }
  if(args[1]==='get-bucket-versioning') console.log('Enabled');
  if(args[1]==='get-object-lock-configuration') {
    const scenario=process.env.FAKE_LOCK;
    for (const [option,expected] of [['--bucket','synthetic'],['--region','synthetic'],
        ['--endpoint-url','https://synthetic.invalid'],['--output','json']]) {
      if(!args.includes(option)||args[args.indexOf(option)+1]!==expected) process.exit(94);
    }
    if(scenario==='denied') {console.error('private-token');process.exit(21);}
    if(scenario==='malformed') {console.log('private-token');process.exit(0);}
    const policy={Mode:'GOVERNANCE',Days:14};
    if(scenario==='years') {delete policy.Days;policy.Years=1;policy.Mode='COMPLIANCE';}
    if(scenario==='ambiguous') policy.Years=1;
    if(scenario==='zero') policy.Days=0;
    if(scenario==='bool') policy.Days=true;
    if(scenario==='string') policy.Days='14';
    if(scenario==='mode') policy.Mode='OTHER';
    const config={ObjectLockEnabled:scenario==='disabled'?'Disabled':'Enabled'};
    if(scenario!=='noDefault') config.Rule={DefaultRetention:policy};
    const policyJSON=JSON.stringify({ObjectLockConfiguration:config});
    if(scenario==='conflictingPolicy')console.log(policyJSON.replace('"Mode":','"Mode":"OTHER","Mode":'));
    else if(scenario==='oversizePolicy')console.log(' '.repeat(70000)+policyJSON);
    else console.log(policyJSON);
  }
  if(args[1]==='head-object') {
    const value=option=>args[args.indexOf(option)+1];
    if('s3://'+value('--bucket')+'/'+value('--key')!==state.uri)process.exit(94);
    state.heads=(state.heads||0)+1;save();
    const s=process.env.FAKE_HEAD;
    const obj={ContentLength:fs.statSync(path.join(process.env.FAKE_DIR,'object')).size,
      VersionId:'synthetic-v1',Metadata:{'run-id':state.run},ServerSideEncryption:state.encryption};
    obj.ObjectLockMode=process.env.FAKE_LOCK==='years'?'COMPLIANCE':'GOVERNANCE';
    obj.ObjectLockRetainUntilDate='2099-01-01T00:00:00+00:00';
    if(s==='noMode')delete obj.ObjectLockMode;
    if(s==='noExpiry')delete obj.ObjectLockRetainUntilDate;
    if(s==='wrongMode')obj.ObjectLockMode='COMPLIANCE';
    if(s==='expired')obj.ObjectLockRetainUntilDate='2020-01-01T00:00:00Z';
    if(s==='shortRetention')obj.ObjectLockRetainUntilDate=new Date(Date.now()+86400000).toISOString();
    if(s==='naive')obj.ObjectLockRetainUntilDate='2099-01-01T00:00:00';
    if(s==='invalidExpiry')obj.ObjectLockRetainUntilDate='private-token';
    if(s==='lateLoss'&&state.heads===2)delete obj.ObjectLockMode;
    if(s==='lateShorter'&&state.heads===2)obj.ObjectLockRetainUntilDate='2098-01-01T00:00:00Z';
    if(s==='foreign')obj.Metadata['run-id']='private-token';
    if(s==='absent')delete obj.Metadata;
    if(s==='plaintext')delete obj.ServerSideEncryption;
    if(s==='deleted')obj.DeleteMarker=true;
    if(s==='short')obj.ContentLength--;
    if(s==='nullVersion')obj.VersionId='null';
    if(s==='noVersion')delete obj.VersionId;
    if(s==='changed'&&state.heads===2)obj.VersionId='synthetic-v2';
    if(s==='lateMismatch'&&state.heads===2)obj.Metadata={};
    const raw=JSON.stringify(obj);
    if(s==='twoVersions')console.log(raw.replace('"VersionId":','"VersionId":"synthetic-v2","VersionId":'));
    else if(s==='twoRuns')console.log(raw.replace('"run-id":','"run-id":"different","run-id":'));
    else if(s==='twoLengths')console.log(raw.replace('"ContentLength":','"ContentLength":0,"ContentLength":'));
    else if(s==='lateDelete'&&state.heads===2)console.log('{"DeleteMarker":true,"DeleteMarker":false,'+raw.slice(1));
    else if(s==='lateMode'&&state.heads===2)console.log(raw.replace('"ObjectLockMode":','"ObjectLockMode":"OTHER","ObjectLockMode":'));
    else if(s==='oversizeHead'||(s==='oversizeLate'&&state.heads===2))console.log(' '.repeat(70000)+raw);
    else if(s==='malformed'&&value('--output')==='json')console.log('private-token');
    else console.log(value('--query')==='ContentLength'?obj.ContentLength:JSON.stringify(obj));
  }
} else if(command==='psql') {
  log({command});
  fs.readFileSync(0);
  if(process.env.TEST_GUARD==='offline') process.exit(1);
  console.log('ABSENT');
  setInterval(()=>{
    if(!fs.existsSync(path.join(process.env.FAKE_DIR,'dump-active'))) return;
    if(process.env.TEST_GUARD==='lost') process.exit(1);
    if(process.env.TEST_GUARD==='stall') return;
    if(process.env.TEST_GUARD==='never-seen'){console.log('ABSENT');return;}
    if(process.env.TEST_GUARD==='normal'){
      console.log('RUNNING');
      fs.writeFileSync(path.join(process.env.FAKE_DIR,'observed'),'1');
      return;
    }
    console.log(process.env.TEST_GUARD==='block'?'BLOCKING':'RUNNING');
  },100);
} else if(command==='pg_dump') {
  fs.writeFileSync(path.join(process.env.FAKE_DIR,'dump-active'),'1');
  if(process.env.TEST_GUARD==='normal') {
    // Successful fixtures must be visible to the watchdog, even on a busy runner.
    const wait=setInterval(()=>{
      if(fs.existsSync(path.join(process.env.FAKE_DIR,'observed'))) clearInterval(wait);
    },10);
    setTimeout(()=>process.exit(44),3000).unref();
  } else if (process.env.TEST_GUARD==='never-seen') setTimeout(()=>process.exit(0),300);
  else setTimeout(()=>process.exit(0),4500);
  log({command});
  if(process.env.FAKE_DUMP_FAIL==='1') process.exit(9);
  if(process.env.FAKE_EMPTY_DUMP!=='1') process.stdout.write('fake archive\\n');
} else if(command==='pg_restore') {
  if(!args.includes('--file=/dev/null')) process.exit(99);
  log({command});
  fs.readFileSync(0);
} else process.exit(98);
`,{mode:0o755});
    for(const name of ["curl","aws","psql","pg_dump","pg_restore","sleep","date"]) symlinkSync(stub,join(dir,name));
    writeFileSync(join(dir,"events.jsonl"),"");
    const result=spawnSync("/bin/sh",[job],{encoding:"utf8",timeout:10000,env:{
      ...process.env,PATH:dir+":"+process.env.PATH,
      DATABASE_URL:"postgres://synthetic.invalid/not-a-database",
      AWS_REGION:"synthetic",S3_BUCKET_NAME:"synthetic",S3_ENDPOINT_URL:"https://synthetic.invalid",
      BACKUP_MONITOR_URL:"https://synthetic.invalid/private-token",
      BACKUP_MONITOR_SECRET:"synthetic-test-secret-never-production",
      AWS_RETRY_MODE:"legacy",AWS_MAX_ATTEMPTS:"1",FAKE_LOCK:lock,FAKE_HEAD:head,FAKE_CLOCK:clock,FAKE_READ_VERSION:readVersion,FAKE_INTERRUPT:interrupt,RANDOM:"7",
      TEST_GUARD:guard,FAKE_DIR:dir,FAKE_LOG:join(dir,"events.jsonl"),FAKE_RESPONSES:JSON.stringify(responses),FAKE_EMPTY_DUMP:emptyDump?"1":"0",FAKE_DUMP_FAIL:dumpFails?"1":"0",FAKE_UPLOAD_FAIL:uploadFails?"1":"0",FAKE_CORRUPT_READ:corruptRead?"1":"0"
    }});
    assert.equal(result.error,undefined);
    const events=readFileSync(join(dir,"events.jsonl"),"utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    assert.ok(events.filter(e=>e.command==="curl").every(e=>e.signatureValid));
    assert.doesNotMatch(result.stdout+result.stderr,/synthetic-test-secret|private-token/);
    return {...result,events};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
const http=(status)=>({http:String(status),code:status>=400?22:0});
const deliveries=(r,status)=>r.events.filter(e=>e.command==="curl"&&e.body.status===status);
for(const head of ['foreign','absent','plaintext','deleted','short','nullVersion','noVersion',
    'malformed','changed','lateMismatch','noMode','noExpiry','wrongMode','expired',
    'shortRetention','naive','invalidExpiry','lateLoss','lateShorter','lateDelete','lateMode','twoVersions','twoRuns','twoLengths']) test('HEAD rejects '+head+' without a success marker',()=>{
  const r=runJob({head});
  const late=['changed','lateMismatch','lateLoss','lateShorter','lateDelete','lateMode'].includes(head);
  assert.equal(r.status,12);
  assert.equal(deliveries(r,'SUCCEEDED').length,0);
  assert.equal(deliveries(r,'FAILED').length,1);
  assert.equal(deliveries(r,'FAILED')[0].body.errorCode,'HEAD_VERIFY_FAILED');
  assert.equal(r.events.filter(e=>e.operation==='s3api head-object').length,late?2:1);
  assert.equal(r.events.filter(e=>e.operation==='s3 cp upload').length,1);
  assert.equal(r.events.filter(e=>e.operation==='s3api get-object').length,late?1:0);
  assert.equal(r.events.filter(e=>e.command==='pg_restore').length,late?1:0);
});
test('HEAD checks surround a single synthetic readback before SUCCEEDED',()=>{
  const r=runJob();
  assert.equal(r.status,0);
  assert.deepEqual(r.events.filter(e=>e.command==='synthetic-object-committed').map(e=>e.bytes),[13]);
  const ops=r.events.map(e=>e.operation||e.body?.status)
    .filter(x=>['s3api head-object','s3api get-object','SUCCEEDED'].includes(x));
  assert.deepEqual(ops,['s3api head-object','s3api get-object','s3api head-object','SUCCEEDED']);
});
for(const lock of ['disabled','noDefault','denied','conflictingPolicy','malformed','ambiguous','zero','bool','string','mode']) {
  test('retention preflight refuses '+lock+' before observer, dump and upload',()=>{
    const r=runJob({lock});
    assert.equal(r.status,15);
    assert.equal(deliveries(r,'STARTED').length,1);
    assert.equal(deliveries(r,'FAILED').length,1);
    assert.equal(deliveries(r,'FAILED')[0].body.errorCode,'BUCKET_ACCESS_FAILED');
    assert.equal(deliveries(r,'FAILED')[0].body.dryRunStatus,'NOT_RUN');
    assert.equal(deliveries(r,'SUCCEEDED').length,0);
    assert.equal(r.events.filter(e=>e.operation==='s3api get-object-lock-configuration').length,1);
    assert.ok(!r.events.some(e=>['psql','pg_dump','pg_restore'].includes(e.command)
      || e.operation?.startsWith('s3 cp') || e.operation==='s3api head-object'));
    assert.match(r.stderr,/default Object Lock retention unverified/);
  });
}
for(const lock of ['days','years']) test('retention '+lock+' precedes synthetic observer',()=>{
  const r=runJob({lock});
  const inspected=r.events.findIndex(e=>e.operation==='s3api get-object-lock-configuration');
  assert.ok(inspected>=0 && inspected<r.events.findIndex(e=>e.command==='psql'));
  assert.equal(r.status,0);
  assert.equal(r.events.filter(e=>e.command==='pg_dump').length,1);
  assert.equal(deliveries(r,'SUCCEEDED').length,1);
});
function sameSignedEvent(events) {
  assert.ok(events.length>1);
  assert.ok(events.every(e=>JSON.stringify(e.body)===JSON.stringify(events[0].body)));
  assert.equal(new Set(events.map(e=>e.timestamp)).size,events.length);
}

test("interrupted dump delivers PG_DUMP_FAILED after receiver recovery; no dump retry/upload",()=>{
  const r=runJob({dumpFails:true,responses:{FAILED:[http(500),http(503),http(200)]}});
  assert.equal(r.status,9);
  const events=deliveries(r,"FAILED");sameSignedEvent(events);
  assert.equal(events.length,3);assert.equal(events[0].body.errorCode,"PG_DUMP_FAILED");
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
  assert.equal(r.events.filter(e=>e.command==="pg_restore").length,0);
  assert.equal(r.events.filter(e=>e.operation==="s3api get-object").length,0);
  assert.deepEqual(r.events.filter(e=>e.command==="sleep").map(e=>e.seconds),[2,4]);
});

test("success callback survives 503 and lost response with one archive/upload and unchanged evidence",()=>{
  const r=runJob({responses:{SUCCEEDED:[http(503),{http:"000",code:28},http(200)]}});
  assert.equal(r.status,0);
  const events=deliveries(r,"SUCCEEDED");sameSignedEvent(events);
  assert.equal(events.length,3);assert.equal(events[0].body.dryRunStatus,"PASSED");
  assert.equal(events[0].body.sizeBytes,13);assert.match(events[0].body.checksum,/^[a-f0-9]{64}$/);
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
  assert.equal(r.events.filter(e=>e.operation==="s3 cp upload").length,1);
  assert.equal(deliveries(r,"FAILED").length,0);
});

test("STARTED must be acknowledged before bucket/database work",()=>{
  const r=runJob({responses:{STARTED:[{http:"000",code:7},http(200)]}});
  assert.equal(r.status,0);sameSignedEvent(deliveries(r,"STARTED"));
  assert.ok(r.events.findIndex(e=>e.command==="aws")>r.events.findLastIndex(e=>e.command==="curl"&&e.body.status==="STARTED"));
});

test("permanent signature rejection is not retried or reported successful",()=>{
  const r=runJob({responses:{SUCCEEDED:[http(401)]}});
  assert.equal(r.status,1);assert.equal(deliveries(r,"SUCCEEDED").length,1);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"MONITOR_SUCCESS_NOTIFY_FAILED");
  assert.equal(r.events.filter(e=>e.command==="sleep").length,0);
});

test("unavailable failure receiver stops at five deliveries, preserving original dump exit",()=>{
  const r=runJob({dumpFails:true,responses:{FAILED:Array(5).fill(http(503))}});
  assert.equal(r.status,9);assert.equal(deliveries(r,"FAILED").length,5);
  assert.deepEqual(r.events.filter(e=>e.command==="sleep").map(e=>e.seconds),[2,4,6,8]);
  assert.match(r.stderr,/delivery failed: status=FAILED http=503 curl=22 attempts=5/);
});

test("redirect cannot silently acknowledge STARTED or begin an export",()=>{
  const r=runJob({responses:{STARTED:[http(302)]}});
  assert.equal(r.status,1);assert.equal(deliveries(r,"STARTED").length,1);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"MONITOR_START_NOTIFY_FAILED");
  assert.equal(r.events.filter(e=>e.command==="aws"||e.command==="pg_dump").length,0);
});

test("upload alone receives bounded SDK retries; inherited settings remain on bucket and verification calls",()=>{
  const r=runJob();
  assert.equal(r.status,0);
  const uploads=r.events.filter(e=>e.operation==="s3 cp upload");
  assert.equal(uploads.length,1);
  assert.equal(uploads[0].retryMode,"standard");assert.equal(uploads[0].maxAttempts,"8");
  const other=r.events.filter(e=>e.command==="aws"&&e.operation!=="s3 cp upload");
  assert.ok(other.some(e=>e.operation==="s3api get-object"));
  assert.ok(other.every(e=>e.retryMode==="legacy"&&e.maxAttempts==="1"));
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
});

test("exhausted upload reports failure with original exit and no second dump, upload or success",()=>{
  const r=runJob({uploadFails:true});
  assert.equal(r.status,10);
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
  assert.equal(r.events.filter(e=>e.operation==="s3 cp upload").length,1);
  assert.equal(r.events.filter(e=>e.operation==="s3api get-object").length,0);
  assert.equal(deliveries(r,"SUCCEEDED").length,0);
  assert.equal(deliveries(r,"FAILED").length,1);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"UPLOAD_FAILED");
});

test("corrupt readback is never reported as a successful backup",()=>{
  const r=runJob({corruptRead:true});
  assert.equal(r.status,11);
  assert.equal(deliveries(r,"SUCCEEDED").length,0);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"ARCHIVE_DRY_RUN_FAILED");
});

test("no dump if the observer cannot connect",()=>{
  const r=runJob({guard:"offline"});
  assert.equal(r.status,14);
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,0);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"LOCK_GUARD_UNAVAILABLE");
});
test("a blocking dump is abandoned without a retry, verification or success",()=>{
  const r=runJob({guard:"block"});
  assert.equal(r.status,13);
  assert.match(r.stderr,/dump blocking another session/);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"DUMP_YIELDED_TO_LOCK");
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
  assert.equal(r.events.filter(e=>e.operation==="s3api get-object").length,0);
  assert.equal(deliveries(r,"FAILED").length,1);
  assert.equal(deliveries(r,"SUCCEEDED").length,0);
});

for (const guard of ["lost","stall"]) test("observer "+guard+" interrupts the stream safely",()=>{
  const r=runJob({guard});
  assert.equal(r.status,14);
  assert.equal(deliveries(r,"FAILED")[0].body.errorCode,"LOCK_GUARD_UNAVAILABLE");
  assert.equal(deliveries(r,"SUCCEEDED").length,0);
  assert.equal(r.events.filter(e=>e.command==="pg_dump").length,1);
  assert.equal(r.events.filter(e=>e.operation==="s3api get-object").length,0);
});

// Run the paired HEAD budget cases in the existing isolated CI test target.
// The Python test intercepts every provider call and uses only local child
// fixtures. No inherited app/DB/provider env or credentials.
test('paired HEAD identity and shared deadline regression',()=>{
  const dir=mkdtempSync(join(tmpdir(),"backup-head-budget-test-"));
  try {
    const script=fileURLToPath(new URL("./paired-head-budget.py",import.meta.url));
    const source=fileURLToPath(new URL("../backup-transfer.py",import.meta.url));
    const result=spawnSync("python3",[script,source],{
      encoding:"utf8",timeout:20000,
      env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:"C"}
    });
    assert.equal(result.error,undefined);
    assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/8\/8 paired HEAD budget cases PASS/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('actual local stream idle and EOF deadline regression',()=>{
  const dir=mkdtempSync(join(tmpdir(),"backup-stream-idle-test-"));
  try {
    const script=fileURLToPath(new URL("./stream-idle-deadline.py",import.meta.url));
    const source=fileURLToPath(new URL("../backup-transfer.py",import.meta.url));
    const result=spawnSync("python3",[script,source],{
      encoding:"utf8",timeout:20000,
      env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:"C"}
    });
    assert.equal(result.error,undefined);
    assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/12\/12 stream lifecycle cases PASS/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});


function assertIdentity(body) {
  assert.match(body.runId,/^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{32}$/);
  const timestamp=body.startedAt.replace(/[-:]/g,"");
  assert.ok(body.runId.startsWith(timestamp+"-"));
  const partition=body.startedAt.slice(0,10).replaceAll("-","/");
  assert.equal(body.objectKey,"myworkstation/"+partition+"/backup-"+body.runId+".dump");
}
test("run identity: distinct backup keys on two frozen UTC-second starts",()=>{
  const results=[runJob(),runJob()];
  for(const r of results) {
    assert.equal(r.status,0);
    const start=deliveries(r,"STARTED")[0].body;
    const finish=deliveries(r,"SUCCEEDED")[0].body;
    assert.equal(finish.runId,start.runId);
    assert.equal(finish.objectKey,start.objectKey);
  }
  const starts=results.map(r=>deliveries(r,"STARTED")[0].body);
  assert.equal(starts[0].startedAt,starts[1].startedAt);
  assert.notEqual(starts[0].runId,starts[1].runId);
  assert.notEqual(starts[0].objectKey,starts[1].objectKey);
  starts.forEach(assertIdentity);
});
test("run identity: UTC midnight cannot split prefix, start time and key partition",()=>{
  const r=runJob({clock:"midnight"});
  assert.equal(r.status,0);
  assertIdentity(deliveries(r,"STARTED")[0].body);
  assertIdentity(deliveries(r,"SUCCEEDED")[0].body);
});
test("run identity: invalid start clock fails closed before any external event",()=>{
  const r=runJob({clock:"malformed",responses:{STARTED:[http(401)]}});
  assert.notEqual(r.status,0);
  assert.deepEqual(r.events,[]);
  assert.match(r.stderr,/Invalid backup start timestamp/);
});

for(const readVersion of ['different','missing','unsupported']) test('version bound rejects '+readVersion+' without fallback',()=>{
 const r=runJob({readVersion});
 assert.equal(r.status,11);
 assert.equal(deliveries(r,'SUCCEEDED').length,0);
 assert.equal(deliveries(r,'FAILED').length,1);
 assert.equal(r.events.filter(e=>e.operation==='s3api get-object').length,1);
 assert.equal(r.events.filter(e=>e.operation==='s3 cp download').length,0);
});

test('guard receipt: an unseen short dump cannot receive a success callback',()=>{
  const r=runJob({guard:'never-seen'});
  assert.equal(r.status,14);
  assert.equal(deliveries(r,'SUCCEEDED').length,0);
  assert.equal(deliveries(r,'FAILED').length,1);
  assert.equal(deliveries(r,'FAILED')[0].body.errorCode,'LOCK_GUARD_UNAVAILABLE');
  assert.equal(r.events.filter(e=>e.command==='pg_dump').length,1);
  assert.equal(r.events.filter(e=>e.operation==='s3api head-object'||e.operation==='s3api get-object'||e.command==='pg_restore').length,0);
});
test('guard receipt: native EOF barrier and in-flight blocker',()=>{
  const dir=mkdtempSync(join(tmpdir(),"backup-guard-eof-"));
  try {
    const script=fileURLToPath(new URL("./heartbeat-framing.py",import.meta.url));
    const source=fileURLToPath(new URL("../backup-transfer.py",import.meta.url));
    const result=spawnSync("python3",[script,source],{encoding:"utf8",timeout:18000,
      env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir,LANG:"C"}});
    assert.equal(result.error,undefined);
    assert.equal(result.status,0,result.stdout+"\n"+result.stderr);
    assert.match(result.stderr,/test_blocker_at_eof/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});


for(const scenario of ['oversizePolicy','oversizeHead','oversizeLate']) test('bounded CLI metadata refuses '+scenario+' without success',()=>{
  const lock=scenario==='oversizePolicy'?scenario:'days',head=scenario==='oversizePolicy'?'ok':scenario;
  const r=runJob({lock,head});
  const pre=scenario==='oversizePolicy',late=scenario==='oversizeLate';
  assert.equal(r.status,pre?15:12);
  assert.equal(deliveries(r,'SUCCEEDED').length,0);
  assert.equal(deliveries(r,'FAILED').length,1);
  assert.equal(deliveries(r,'FAILED')[0].body.errorCode,pre?'BUCKET_ACCESS_FAILED':'HEAD_VERIFY_FAILED');
  assert.equal(r.events.filter(e=>e.command==='pg_dump').length,pre?0:1);
  assert.equal(r.events.filter(e=>e.operation==='s3api head-object').length,pre?0:late?2:1);
  assert.equal(r.events.filter(e=>e.operation==='s3api get-object').length,late?1:0);
});

test('empty dump with exit zero cannot finalize an object or start verification',()=>{
  const r=runJob({emptyDump:true});
  assert.deepEqual(r.events.filter(e=>e.command==='synthetic-object-committed'),[]);
  assert.equal(r.status,9);
  assert.equal(r.events.filter(e=>e.command==='pg_dump').length,1);
  assert.equal(r.events.filter(e=>e.operation==='s3api head-object'||e.operation==='s3api get-object').length,0);
  assert.equal(deliveries(r,'SUCCEEDED').length,0);
  assert.deepEqual(deliveries(r,'FAILED').map(e=>e.body.errorCode),['PG_DUMP_FAILED']);
});

// Real POSIX shell signal handling: a successful foreground preflight command
// can leave $? equal to zero when a pending signal trap runs.
for(const [interrupt,status] of [["SIGINT",130],["SIGTERM",143]]) {
  test("interruption: "+interrupt+" during successful preflight fails closed",()=>{
    const r=runJob({interrupt});
    assert.equal(r.status,status);
    assert.equal(deliveries(r,'STARTED').length,1);
    const failed=deliveries(r,'FAILED');
    assert.equal(failed.length,1);
    assert.equal(failed[0].body.errorCode,'BUCKET_ACCESS_FAILED');
    assert.equal(failed[0].body.runId,deliveries(r,'STARTED')[0].body.runId);
    assert.equal(failed[0].body.dryRunStatus,'NOT_RUN');
    assert.equal(deliveries(r,'SUCCEEDED').length,0);
    assert.ok(!r.events.some(e=>['psql','pg_dump','pg_restore'].includes(e.command)
      || e.operation?.startsWith('s3 cp')));
    assert.doesNotMatch(r.stdout,/Backup completed/);
  });
}
