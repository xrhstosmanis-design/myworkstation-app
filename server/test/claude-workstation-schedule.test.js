import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {weekOf, shiftHours} from '../src/integrations/claude-workstation/schedule-tools.js';
import {TOOL_PERMISSIONS, CLAUDE_PERMISSIONS} from '../src/integrations/claude-workstation/store-controls.js';

const grant = {kind: 'OWNER', displayName: 'Ι', identity: {userId: 'u', companyId: 'c1', sessionId: 's', sessionVersion: 1, authorization: 'Bearer n'}};
const base = '/api/platform/store-modules/companies/c1/stores/st1/workforce-v2';
const clean = {blocked: [], warnings: [], errors: [], approvals: [], replaces: [], canSave: true, canPublish: true};
function fake({check = clean, reply = null, templates, allowed = ['REPORTS', 'SCHEDULE']} = {}) {
  const calls = [];
  const shifts = templates ?? [{id: 'm', name: 'Πρωί', category: 'MORNING', startTime: '07:00', endTime: '15:00', minimumPeople: 1, maximumPeople: 2, active: true}, {id: 'n', name: 'Βράδυ', category: 'NIGHT', startTime: '23:00', endTime: '07:00', minimumPeople: 1, active: true}];
  const native = async (g, r) => {
    calls.push(r);
    const ok = data => ({ok: true, status: 200, data});
    if (r.method === 'POST' && r.path === `${base}/schedules/week`) return r.body.dryRun ? (check.ok === false ? check : ok({dryRun: true, ...check})) : reply || ok({schedule: {status: r.body.publish ? 'PUBLISHED' : 'DRAFT', version: 3, assignments: r.body.assignments.length}});
    if (r.method === 'POST' && r.path === `${base}/shift-templates`) return ok({item: {id: 'x'}});
    if (r.path === `${base}/employees`) return ok({items: [{id: 'e1', fullName: 'Άννα', active: true, baseStoreId: 'st1', phone: '6900000000', email: 'a@x.gr', hasPin: true, notes: 'ιδιωτικό', hourlyRates: [{hourlyRate: 7}], maxDaysPerWeek: 5, maxHoursPerWeek: 40, worksMorning: true, worksNight: true,
      roles: [], rules: [{ruleType: 'INCOMPATIBLE_EMPLOYEE', relatedEmployeeId: 'e2', active: true, value: {}}]}, {id: 'e2', fullName: 'Βασίλης', active: true, baseStoreId: 'zz', storeAccess: [{storeId: 'st1', active: true, canSchedule: true}]}, {id: 'e3', fullName: 'Άλλου', active: true, baseStoreId: 'zz', storeAccess: [{storeId: 'st1', active: true, canSchedule: false}]}]});
    if (r.path === `${base}/shift-templates`) return ok({items: shifts});
    if (r.path === `${base}/schedules`) return ok({items: [{periodStart: '2027-01-04', periodEnd: '2027-01-10', status: 'DRAFT', version: 2, assignments: [{date: '2027-01-04', shiftTemplate: {id: 'm', name: 'Πρωί'}, employee: {id: 'e1', fullName: 'Άννα'}}]}, {periodStart: '2027-01-04', periodEnd: '2027-01-10', status: 'SUPERSEDED', version: 1, assignments: []}]});
    if (r.path === `${base}/leaves`) return ok({items: [{employee: {id: 'e1'}, startDate: '2027-01-06', endDate: '2027-01-07', leaveType: 'SICKNESS', comments: 'πυρετός'}]});
    return assert.fail(r.path);
  };
  return {calls, ctx: {native, confirmations: createConfirmations(), moduleGate: {enabled: async ids => new Set(ids)}, controls: {permissions: async ids => new Map(ids.map(id => [id, new Set(allowed)]))}}};
}
const shifts = [{date: '2027-01-04', shiftTypeId: 'm', employeeId: 'e1'}, {date: '2027-01-05', shiftTypeId: 'n', employeeId: 'e1'}];
const posts = f => f.calls.filter(c => c.method === 'POST' && !c.body.dryRun);

test('weeks start on Monday, also across the year, and night shifts pass midnight', () => {
  const w = weekOf('2027-01-01'); assert.equal(w.start, '2026-12-28'); assert.equal(w.end, '2027-01-03'); assert.equal(w.days[4].day, 'Παρασκευή');
  assert.equal(weekOf('2027-01-03').start, '2026-12-28'); assert.throws(() => weekOf('2027-02-31'));
  assert.equal(shiftHours({startTime: '23:00', endTime: '07:00'}), 8);
});

test('schedule reading leaves out pay, contact details and the reason of an absence', async () => {
  const f = fake(), r = await callClaudeTool(grant, 'mws_schedule', {storeId: 'st1', week: '2027-01-06'}, f.ctx), text = JSON.stringify(r);
  assert.equal(r.ok, true); assert.equal(r.week.from, '2027-01-04'); assert.deepEqual(r.employees.map(e => e.name), ['Άννα', 'Βασίλης']);
  assert.deepEqual(r.employees[0].absences, [{from: '2027-01-06', to: '2027-01-07'}]); assert.equal(r.employees[0].rules[0].with, 'Βασίλης'); assert.equal(r.schedules.length, 1); assert.equal(r.current.length, 1);
  for (const secret of ['6900000000', 'a@x.gr', 'SICKNESS', 'πυρετός', 'hourly', 'ιδιωτικό']) assert.ok(!text.includes(secret), secret);
  assert.match((await callClaudeTool(grant, 'mws_schedule', {storeId: 'st1', week: '2027-01-06'}, fake({templates: []}).ctx)).next, /mws_prepare_shift_types/);
});

test('prepare writes nothing; confirm sends exactly the checked week, once', async () => {
  const f = fake(), p = await callClaudeTool(grant, 'mws_prepare_schedule', {storeId: 'st1', week: '2027-01-04', shifts}, f.ctx);
  assert.equal(p.ok, true); assert.equal(posts(f).length, 0); assert.match(p.preview.action, /πρόχειρο/);
  assert.equal(p.preview.schedule[0].hours, 16); assert.equal(p.preview.schedule[0].days[1].shift, 'Βράδυ 23:00–07:00'); assert.equal(p.preview.schedule[1].days[0].shift, 'ΡΕΠΟ');
  const done = await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx); assert.equal(done.status, 'Πρόχειρο'); assert.equal(done.chat, undefined);
  await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx); assert.equal(posts(f).length, 1);
  const {body} = posts(f)[0]; assert.equal(body.publish, false); assert.equal(body.replace, false); assert.equal(body.dryRun, undefined); assert.equal(body.assignments.length, 2);
});

test('refused shifts, missing people, warnings and an existing schedule never reach a confirmation', async () => {
  const ask = (check, extra = {}) => callClaudeTool(grant, 'mws_prepare_schedule', {storeId: 'st1', week: '2027-01-04', shifts, ...extra}, fake({check}).ctx);
  const one = {date: '2027-01-04', employeeId: 'e1', shiftTemplateId: 'm', message: 'Έχει άδεια.'};
  const blocked = await ask({...clean, blocked: [one], canSave: false, canPublish: false}); assert.equal(blocked.ok, false); assert.equal(blocked.checks.notAllowed[0].employee, 'Άννα'); assert.equal(blocked.confirmationId, undefined);
  const gaps = await ask({...clean, errors: [{date: '2027-01-05', message: 'χρειάζεται 1'}], canPublish: false}, {publish: true}); assert.match(gaps.reason, /λείπουν άτομα/);
  assert.equal((await ask({...clean, errors: [{date: '2027-01-05', message: 'χρειάζεται 1'}], canPublish: false})).ok, true, 'a draft may have gaps');
  const warn = await ask({...clean, warnings: [{...one, message: 'Πάνω από το όριο'}], approvals: [{date: one.date, employeeId: 'e1', message: 'Πάνω από το όριο'}], canPublish: false}, {publish: true}); assert.match(warn.reason, /approveWarnings/);
  const exists = await ask({ok: false, status: 409, code: 'SCHEDULE_EXISTS', message: 'Υπάρχει ήδη'}); assert.match(exists.next, /Ρώτησε/); assert.equal(exists.confirmationId, undefined);
  await assert.rejects(ask(clean, {publish: 'ναι'})); await assert.rejects(ask(clean, {shifts: [{...shifts[0], pay: 5}]}));
});

test('its own switch: closed by default, open for the owner only, never for staff', async () => {
  assert.equal(CLAUDE_PERMISSIONS.at(-1).key, 'SCHEDULE'); assert.equal(TOOL_PERMISSIONS.mws_schedule, 'REPORTS');
  const closed = fake({allowed: ['REPORTS', 'INVOICES', 'PRODUCTS', 'PAYMENTS', 'MESSAGES']}), r = await callClaudeTool(grant, 'mws_prepare_schedule', {storeId: 'st1', week: '2027-01-04', shifts}, closed.ctx);
  assert.equal(r.code, 'MWS_NOT_PERMITTED'); assert.equal(closed.calls.length, 0);
  const f = fake(), native = f.ctx.native; f.ctx.native = async (g, q) => q.path === '/api/backoffice-staff/me' ? {ok: true, status: 200, data: {stores: [{id: 'st1', capabilities: ['claude.use']}]}} : native(g, q);
  const staff = await callClaudeTool({...grant, kind: 'STAFF'}, 'mws_prepare_schedule', {storeId: 'st1', week: '2027-01-04', shifts}, f.ctx); assert.equal(staff.ok, false); assert.match(staff.reason, /μόνο ο Ιδιοκτήτης/); assert.equal(f.calls.length, 0);
});

test('shift types: preview first, duplicates by name refused, lost reply is not retried', async () => {
  const type = {name: 'Απόγευμα', category: 'AFTERNOON', from: '15:00', to: '23:00', minimumPeople: 1}, f = fake();
  const p = await callClaudeTool(grant, 'mws_prepare_shift_types', {storeId: 'st1', shiftTypes: [type]}, f.ctx); assert.equal(p.ok, true); assert.equal(posts(f).length, 0);
  assert.deepEqual((await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx)).created, ['Απόγευμα']); assert.equal(posts(f).length, 1);
  assert.equal((await callClaudeTool(grant, 'mws_prepare_shift_types', {storeId: 'st1', shiftTypes: [{...type, name: 'πρωι'}]}, f.ctx)).ok, false);
  await assert.rejects(callClaudeTool(grant, 'mws_prepare_shift_types', {storeId: 'st1', shiftTypes: [{...type, maximumPeople: 0}]}, f.ctx));
  const lost = fake({reply: {ok: false, status: 503}}), q = await callClaudeTool(grant, 'mws_prepare_schedule', {storeId: 'st1', week: '2027-01-04', shifts, publish: true}, lost.ctx);
  assert.equal((await callClaudeTool(grant, 'mws_confirm', {confirmationId: q.confirmationId}, lost.ctx)).outcome, 'UNKNOWN');
});
