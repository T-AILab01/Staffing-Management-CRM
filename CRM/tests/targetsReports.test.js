const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

describe('targets, reports and excel', () => {
let ctx;

const today = () => new Date().toISOString().slice(0, 10);

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('targets reject overlapping periods and allow scoped leaders', async () => {
  const employee = ctx.userFor('employee');
  const created = await ctx.as('admin').post('/api/targets').send({
    scope: 'employee',
    employee: employee._id,
    period: 'daily',
    companyTarget: 10,
    easyApplyTarget: 5,
    effectiveFrom: today(),
    notes: 'Daily target for verification',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.item.totalTarget, 15);
  assert.equal(created.body.item.scope, 'employee');

  const overlap = await ctx.as('admin').post('/api/targets').send({
    scope: 'employee',
    employee: employee._id,
    period: 'daily',
    companyTarget: 4,
    easyApplyTarget: 1,
    effectiveFrom: today(),
  });
  assert.equal(overlap.status, 409);
  assert.match(overlap.body.error, /overlapping/i);

  const otherEmployeeTarget = await ctx.as('lead').post('/api/targets').send({
    scope: 'employee',
    employee: ctx.userFor('vikram')._id,
    period: 'weekly',
    companyTarget: 40,
    easyApplyTarget: 10,
    effectiveFrom: today(),
  });
  assert.equal(otherEmployeeTarget.status, 201);

  const otherTeamEmployee = await ctx.as('lead').post('/api/targets').send({
    scope: 'employee',
    employee: ctx.userFor('sneha')._id,
    period: 'weekly',
    companyTarget: 30,
    easyApplyTarget: 10,
    effectiveFrom: today(),
  });
  assert.equal(otherTeamEmployee.status, 403);

  const otherTeamTarget = await ctx.as('lead').post('/api/targets').send({
    scope: 'team',
    team: ctx.teamByCode.BETA._id,
    period: 'weekly',
    companyTarget: 100,
    easyApplyTarget: 50,
    effectiveFrom: today(),
  });
  assert.equal(otherTeamTarget.status, 403);
});

test('target detail and progress respect employee and team scope', async () => {
  const employee = ctx.userFor('employee');
  const vikramTargets = await ctx.as('admin').get(`/api/targets?employee=${ctx.userFor('vikram')._id}`);
  assert.equal(vikramTargets.status, 200);
  assert.ok(vikramTargets.body.items.length > 0);
  const otherTargetId = vikramTargets.body.items[0]._id;

  const ownList = await ctx.as('employee').get('/api/targets?limit=50');
  assert.equal(ownList.status, 200);
  const ownTarget = ownList.body.items.find((row) => {
    const employeeId = row.employee && row.employee._id ? row.employee._id : row.employee;
    return String(employeeId) === String(employee._id);
  });
  assert.ok(ownTarget);

  const ownDetail = await ctx.as('employee').get(`/api/targets/${ownTarget._id}`);
  assert.equal(ownDetail.status, 200);
  const otherDetail = await ctx.as('employee').get(`/api/targets/${otherTargetId}`);
  assert.equal(otherDetail.status, 403);

  const ownProgress = await ctx.as('employee').get('/api/targets/progress?period=monthly');
  assert.equal(ownProgress.status, 200);
  assert.equal(ownProgress.body.rows.length, 1);
  const ownRow = ownProgress.body.rows[0];
  assert.equal(String(ownRow.employee._id), String(employee._id));
  assert.equal(ownRow.target.companyTarget, 100);
  assert.equal(ownRow.target.easyApplyTarget, 40);
  assert.equal(typeof ownRow.actual.total, 'number');
  assert.equal(typeof ownRow.remaining.total, 'number');
  assert.equal(typeof ownRow.percent.total, 'number');

  const teamProgress = await ctx.as('lead').get('/api/targets/progress?period=monthly&limit=100');
  assert.equal(teamProgress.status, 200);
  assert.ok(teamProgress.body.rows.length > 0);
  for (const row of teamProgress.body.rows) {
    assert.equal(String(row.employee.team), String(ctx.teamByCode.ALPHA._id));
  }
  assert.ok(teamProgress.body.rows.every((row) => String(row.employee._id) !== String(ctx.userFor('sneha')._id)));
});

test('productivity reports are scoped and exports are permission gated', async () => {
  const adminSummary = await ctx.as('admin').get('/api/reports/summary?groupBy=weekly');
  assert.equal(adminSummary.status, 200);
  assert.ok(adminSummary.body.totals);
  assert.ok(Array.isArray(adminSummary.body.employees));

  const leadSummary = await ctx.as('lead').get('/api/reports/summary?groupBy=weekly');
  assert.equal(leadSummary.status, 200);
  assert.ok(leadSummary.body.employees.length > 0);
  for (const row of leadSummary.body.employees) {
    assert.equal(String(row.employee.team._id), String(ctx.teamByCode.ALPHA._id));
  }

  const employeeSummary = await ctx.as('employee').get('/api/reports/summary');
  assert.equal(employeeSummary.status, 403);

  const adminExport = await ctx.as('admin').get('/api/reports/export?groupBy=weekly');
  assert.equal(adminExport.status, 200);
  assert.match(adminExport.headers['content-type'], /spreadsheetml/);

  const leadExport = await ctx.as('lead').get('/api/reports/export');
  assert.equal(leadExport.status, 200);
  assert.match(leadExport.headers['content-type'], /spreadsheetml/);

  const employeeExport = await ctx.as('employee').get('/api/reports/export');
  assert.equal(employeeExport.status, 403);

  const badStatus = await ctx.as('admin').get('/api/reports/export?status=not_a_status');
  assert.equal(badStatus.status, 400);
});

test('Excel import templates and exports enforce module permissions', async () => {
  const adminTemplate = await ctx.as('admin').get('/api/import-export/templates/candidates');
  assert.equal(adminTemplate.status, 200);
  assert.match(adminTemplate.headers['content-type'], /spreadsheetml/);

  const hrTemplate = await ctx.as('hr').get('/api/import-export/templates/employees');
  assert.equal(hrTemplate.status, 200);

  const employeeTemplate = await ctx.as('employee').get('/api/import-export/templates/candidates');
  assert.equal(employeeTemplate.status, 403);

  const hrExport = await ctx.as('hr').get('/api/import-export/export/candidates');
  assert.equal(hrExport.status, 200);
  assert.match(hrExport.headers['content-type'], /spreadsheetml/);

  const employeeExport = await ctx.as('employee').get('/api/import-export/export/candidates');
  assert.equal(employeeExport.status, 403);

  const unknown = await ctx.as('admin').get('/api/import-export/templates/nonsense');
  assert.equal(unknown.status, 400);
});
});
