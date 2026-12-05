const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');
const { User } = require('../server/models/User');
const { DailyWork } = require('../server/models/DailyWork');
const { Candidate } = require('../server/models/Candidate');

describe('rbac, permissions and record scope', () => {
let ctx;

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('login returns tokens and effective permissions for all four roles', async () => {
  const credentials = {
    admin: ['admin@staffingcrm.local', 'Admin@12345'],
    hr: ['hr@staffingcrm.local', 'Admin@12345'],
    team_leader: ['lead@staffingcrm.local', 'Admin@12345'],
    employee: ['employee@staffingcrm.local', 'Employee@12345'],
  };
  for (const [role, [email, password]] of Object.entries(credentials)) {
    const res = await ctx.request(ctx.app).post('/api/auth/login').send({ email, password });
    assert.equal(res.status, 200, `${role} login should succeed`);
    assert.ok(res.body.token, `${role} should receive a JWT`);
    assert.equal(res.body.user.role, role);
    assert.ok(res.body.permissions, `${role} should receive a permission grid`);
    assert.ok(res.body.permissionList.length > 0);
  }
});

test('invalid credentials and missing fields are rejected', async () => {
  const wrong = await ctx.request(ctx.app).post('/api/auth/login')
    .send({ email: 'admin@staffingcrm.local', password: 'not-the-password' });
  assert.equal(wrong.status, 401);

  const missing = await ctx.request(ctx.app).post('/api/auth/login').send({ email: 'admin@staffingcrm.local' });
  assert.equal(missing.status, 400);
});

test('Admin always has full access and cannot be locked down', async () => {
  const me = await ctx.as('admin').get('/api/permissions/me');
  assert.equal(me.status, 200);
  for (const actions of Object.values(me.body.permissions)) {
    for (const scope of Object.values(actions)) assert.equal(scope, 'all');
  }

  const roleAttempt = await ctx.as('admin').put('/api/permissions/roles/admin').send({ grants: {} });
  assert.equal(roleAttempt.status, 403);

  const adminId = ctx.userFor('admin')._id;
  const userAttempt = await ctx.as('admin').put(`/api/permissions/users/${adminId}`).send({ grants: {} });
  assert.equal(userAttempt.status, 403);
});

test('non-admin roles cannot configure permissions or read the matrix', async () => {
  for (const who of ['hr', 'lead', 'employee']) {
    const matrix = await ctx.as(who).get('/api/permissions/matrix');
    assert.equal(matrix.status, 403, `${who} must not read the permission matrix`);
    const change = await ctx.as(who).put('/api/permissions/roles/employee').send({ grants: {} });
    assert.equal(change.status, 403, `${who} must not configure roles`);
  }
});

test('individual overrides take priority and revocation applies immediately', async () => {
  const employeeId = ctx.userFor('employee')._id;

  const before = await ctx.as('employee').get('/api/reports/summary');
  assert.equal(before.status, 403, 'employee has no reports permission by default');

  const grant = await ctx.as('admin').put(`/api/permissions/users/${employeeId}`)
    .send({ grants: { reports: { view: 'own' } }, note: 'Temporary own-scope reporting' });
  assert.equal(grant.status, 200);
  assert.deepEqual(grant.body.overrides, { reports: { view: 'own' } });
  assert.equal(grant.body.effective.reports.view, 'own');
  assert.equal(grant.body.effective.reports.export, 'none');

  const detail = await ctx.as('admin').get(`/api/permissions/users/${employeeId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.hasOverrides, true);
  assert.deepEqual(detail.body.overrides, { reports: { view: 'own' } });

  const allowed = await ctx.as('employee').get('/api/reports/summary');
  assert.equal(allowed.status, 200, 'override should take effect on the next request');

  const reset = await ctx.as('admin').delete(`/api/permissions/users/${employeeId}`);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.effective.reports.view, 'none');

  const revoked = await ctx.as('employee').get('/api/reports/summary');
  assert.equal(revoked.status, 403, 'reset must revoke access immediately');
});

test('permission changes are recorded in the audit history', async () => {
  const audit = await ctx.as('admin').get('/api/permissions/audit?limit=50');
  assert.equal(audit.status, 200);
  assert.ok(audit.body.items.length > 0);
  assert.ok(audit.body.items.some((row) => row.targetType === 'user'));
});

test('team leaders are restricted to their own team records', async () => {
  const alpha = ctx.teamByCode.ALPHA;
  const beta = ctx.teamByCode.BETA;
  const betaEmployee = ctx.userFor('sneha');

  const list = await ctx.as('lead').get('/api/employees?limit=100');
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length > 0);
  for (const employee of list.body.items) {
    assert.ok(employee.team, 'team-scoped employees should be populated');
    assert.equal(String(employee.team._id), String(alpha._id));
  }
  const ids = list.body.items.map((employee) => String(employee._id));
  assert.ok(!ids.includes(String(ctx.userFor('admin')._id)), 'admin must not leak into team scope');
  assert.ok(!ids.includes(String(betaEmployee._id)), 'other team must not leak into team scope');

  const forbidden = await ctx.as('lead').get(`/api/employees/${betaEmployee._id}`);
  assert.equal(forbidden.status, 403);

  const allowed = await ctx.as('lead').get(`/api/employees/${ctx.userFor('employee')._id}`);
  assert.equal(allowed.status, 200);

  const betaCandidate = await Candidate.findOne({ team: beta._id }).lean();
  if (betaCandidate) {
    const candidateForbidden = await ctx.as('lead').get(`/api/candidates/${betaCandidate._id}`);
    assert.equal(candidateForbidden.status, 403);
  }
});

test('employee scope is limited to own records', async () => {
  const employee = ctx.userFor('employee');
  const vikram = ctx.userFor('vikram');

  const ownDetail = await ctx.as('employee').get(`/api/employees/${employee._id}`);
  assert.equal(ownDetail.status, 200);
  const otherDetail = await ctx.as('employee').get(`/api/employees/${vikram._id}`);
  assert.equal(otherDetail.status, 403);

  const work = await ctx.as('employee').get('/api/daily-work?limit=100');
  assert.equal(work.status, 200);
  assert.ok(work.body.items.length > 0);
  for (const entry of work.body.items) {
    assert.equal(String(entry.employee._id), String(employee._id));
  }

  const vikramWork = await DailyWork.findOne({ employee: vikram._id }).lean();
  const otherWork = await ctx.as('employee').get(`/api/daily-work/${vikramWork._id}`);
  assert.equal(otherWork.status, 403);

  const vikramCandidate = await Candidate.findOne({ owner: vikram._id }).lean();
  const otherCandidate = await ctx.as('employee').get(`/api/candidates/${vikramCandidate._id}`);
  assert.equal(otherCandidate.status, 403);

  const createTarget = await ctx.as('employee').post('/api/targets').send({
    scope: 'employee',
    employee: employee._id,
    period: 'daily',
    companyTarget: 5,
    easyApplyTarget: 2,
    effectiveFrom: '2026-01-01',
  });
  assert.equal(createTarget.status, 403, 'employees must not create targets');

  const approve = await ctx.as('employee').post(`/api/reviews/${work.body.items[0]._id}/approve`).send({});
  assert.equal(approve.status, 403, 'employees must not approve work');
});

test('role permissions can be viewed by Admin and are not editable by HR', async () => {
  const matrix = await ctx.as('admin').get('/api/permissions/matrix');
  assert.equal(matrix.status, 200);
  assert.deepEqual(matrix.body.lockedRoles, ['admin']);
  assert.equal(matrix.body.roles.employee.reports.view, 'none');
  assert.equal(matrix.body.roles.employee.dailyWork.view, 'own');
  assert.equal(matrix.body.roles.team_leader.candidates.view, 'team');

  const hrAttempt = await ctx.as('hr').put('/api/permissions/roles/employee').send({
    grants: { ...matrix.body.roles.employee, reports: { view: 'all' } },
  });
  assert.equal(hrAttempt.status, 403);
});
});
