import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// "Sale"."occurredAt" is TIMESTAMP WITHOUT TIME ZONE holding UTC (verified in
// production information_schema, 19/12/2026). Grouping must convert UTC ->
// Europe/Athens; a bare AT TIME ZONE 'Europe/Athens' shifts the wrong way and
// moves 00:00-02:00 Athens sales into the previous day.
test('sales reports group days and hours in Athens time', async () => {
  const source = await readFile(new URL('../src/routes/commerce-v1.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /DATE\("occurredAt" AT TIME ZONE 'Europe\/Athens'\)/);
  assert.doesNotMatch(source, /EXTRACT\(HOUR FROM "occurredAt"\)/);
  const report = source.slice(source.indexOf('router.get("/sales/advanced-report",'));
  assert.match(report, /SELECT DATE\(\("occurredAt" AT TIME ZONE 'UTC'\) AT TIME ZONE 'Europe\/Athens'\) AS day/);
  assert.match(report, /SELECT EXTRACT\(HOUR FROM \("occurredAt" AT TIME ZONE 'UTC'\) AT TIME ZONE 'Europe\/Athens'\)::int AS hour/);
});
