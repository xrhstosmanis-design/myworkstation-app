import test from "node:test";
import assert from "node:assert/strict";
import {validateCheckpointFiles,ACTIVE_LIST} from "../../tools/verify-checkpoint-policy.mjs";

test("implementation changes require active list and a new checkpoint",()=>{
  const missing=validateCheckpointFiles(["server/src/index.js"]);
  assert.equal(missing.required,true);
  assert.equal(missing.ok,false);
  assert.equal(missing.errors.length,2);
  assert.match(missing.errors[0],/ACTIVE_WORK_2026-12\.md/);

  const complete=validateCheckpointFiles([
    "server/src/index.js",
    "CHECKPOINTS/ACTIVE_WORK_2026-12.md",
    "CHECKPOINTS/CHANGES/2026-09-06-example.md"
  ]);
  assert.equal(ACTIVE_LIST,"CHECKPOINTS/ACTIVE_WORK_2026-12.md");
  assert.equal(complete.ok,true);
  assert.deepEqual(complete.warnings,[]);
});

test("the previous active list is accepted only with a transition warning",()=>{
  const previous=validateCheckpointFiles([
    "server/src/index.js",
    "CHECKPOINTS/ACTIVE_WORK_2026.md",
    "CHECKPOINTS/CHANGES/2026-12-18-example.md"
  ]);
  assert.equal(previous.ok,true);
  assert.equal(previous.warnings.length,1);
  assert.match(previous.warnings[0],/ACTIVE_WORK_2026-12\.md/);
  const noCheckpoint=validateCheckpointFiles(["server/src/index.js","CHECKPOINTS/ACTIVE_WORK_2026.md"]);
  assert.equal(noCheckpoint.ok,false);
  assert.equal(noCheckpoint.errors.length,1);
});

test("documentation-only work does not demand a second checkpoint",()=>{
  assert.deepEqual(validateCheckpointFiles(["README.md","CHECKPOINTS/ACTIVE.md"]),{required:false,ok:true,errors:[]});
});
