import test from 'node:test';
import assert from 'node:assert/strict';
import {businessQuestionPeriod} from '../src/services/assistant-business-period.js';

const at=(day,q)=>{const p=businessQuestionPeriod('πωλήσεις '+q,{now:new Date(day+'T10:00:00Z')});return p&&[p.from,p.to]};
test('a date without a year is the latest one that is not in the future',()=>{
  const ny='2027-01-01';
  assert.deepEqual(at(ny,'από 1/10 έως σήμερα'),['2026-10-01','2027-01-01']);
  assert.deepEqual(at(ny,'από 1/10 έως 16/10/2026'),['2026-10-01','2026-10-16']);
  assert.deepEqual(at(ny,'από 1/10 έως 16/10'),['2026-10-01','2026-10-16']);
  assert.deepEqual(at(ny,'από 20/12 έως 2/1/2027'),['2026-12-20','2027-01-02']);
  assert.deepEqual(at(ny,'από 1/10/2026 έως 16/10'),['2026-10-01','2026-10-16']);
  assert.deepEqual(at(ny,'δεκέμβριο'),['2026-12-01','2026-12-31']);
  assert.deepEqual(at(ny,'31/12'),['2026-12-31','2026-12-31']);
});
test('inside the year nothing changes',()=>{
  const d='2027-10-16';
  assert.deepEqual(at(d,'από 1/10 έως σήμερα'),['2027-10-01','2027-10-16']);
  assert.deepEqual(at(d,'από 1/10 έως 31/10'),['2027-10-01','2027-10-31']);
  assert.deepEqual(at(d,'σεπτέμβριο'),['2027-09-01','2027-09-30']);
  assert.deepEqual(at(d,'από 1/10/2026 έως 16/10/2026'),['2026-10-01','2026-10-16']);
  assert.equal(at(d,'31/2'),null);
});
