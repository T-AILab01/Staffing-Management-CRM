const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

describe('crud, workflow and scoping', () => {
let ctx;

const dateOffset = (days) => {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('admin can load every module landing endpoint', async () => {
  const endpoints = [
    '/api/dashboard',
    '/api/employees?limit=5',
    '/api/teams',
    '/api/clients',
    '/api/jobs',
    '/api/candidates?limit=5',
    '/api/applications?limit=5',
    '/api/interviews?limit=5',
    '/api/feedback?limit=5',
    '/api/attendance?limit=5',
    '/api/leaves?limit=5',
    '/api/marketing?limit=5',
    '/api/followups?limit=5',
    '/api/support?limit=5',
    '/api/reports/summary',
    '/api/import-export/templates/candidates',
    '/api/notifications?limit=5',
    '/api/calendar',
    '/api/audit?limit=5',
    '/api/settings',
    '/api/profile',
    '/api/daily-work?limit=5',
    '/api/targets?limit=5',
    '/api/productivity/overview',
    '/api/reviews/queue?limit=5',
    '/api/permissions/matrix',
  ];
  for (const endpoint of endpoints) {
    const res = await ctx.as('admin').get(endpoint);
    assert.equal(res.status, 200, `${endpoint} should load for Admin`);
  }
});

test('dashboard and profile remain available to every role', async () => {
  for (const who of ['hr', 'lead', 'employee']) {
    const dashboard = await ctx.as(who).get('/api/dashboard');
    assert.equal(dashboard.status, 200, `${who} dashboard`);
    const profile = await ctx.as(who).get('/api/profile');
    assert.equal(profile.status, 200, `${who} profile`);
    const notifications = await ctx.as(who).get('/api/notifications/unread-count');
    assert.equal(notifications.status, 200, `${who} notifications`);
  }
});

test('staffing workflow creates team, client, job, candidate, application and interview', async () => {
  const team = await ctx.as('admin').post('/api/teams').send({
    name: 'Gamma QA', code: 'GAMMA', department: 'Quality',
  });
  assert.equal(team.status, 201);

  const client = await ctx.as('admin').post('/api/clients').send({
    name: 'Test Client', company: 'Test Client LLC', email: 'contact@testclient.example',
  });
  assert.equal(client.status, 201);

  const job = await ctx.as('admin').post('/api/jobs').send({
    title: 'Test Engineer', client: client.body.item._id, location: 'Remote', employmentType: 'remote',
  });
  assert.equal(job.status, 201);

  const candidate = await ctx.as('admin').post('/api/candidates').send({
    firstName: 'Test',
    lastName: 'Candidate',
    email: 'test.candidate@example.com',
    owner: ctx.userFor('vikram')._id,
    team: ctx.teamByCode.ALPHA._id,
    skills: ['Testing', 'Automation'],
  });
  assert.equal(candidate.status, 201);
  assert.equal(String(candidate.body.item.owner), String(ctx.userFor('vikram')._id));

  const duplicateCandidate = await ctx.as('admin').post('/api/candidates').send({
    firstName: 'Test', lastName: 'Candidate', email: 'TEST.CANDIDATE@example.com',
  });
  assert.equal(duplicateCandidate.status, 409);

  const updated = await ctx.as('admin').put(`/api/candidates/${candidate.body.item._id}`)
    .send({ location: 'Bengaluru', status: 'active' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.item.location, 'Bengaluru');

  const application = await ctx.as('admin').post('/api/applications').send({
    candidate: candidate.body.item._id,
    job: job.body.item._id,
  });
  assert.equal(application.status, 201);

  const duplicateApplication = await ctx.as('admin').post('/api/applications').send({
    candidate: candidate.body.item._id,
    job: job.body.item._id,
  });
  assert.equal(duplicateApplication.status, 409);

  const interview = await ctx.as('admin').post('/api/interviews').send({
    candidate: candidate.body.item._id,
    job: job.body.item._id,
    scheduledAt: new Date(Date.now() + 86400000).toISOString(),
    interviewers: [ctx.userFor('lead')._id],
  });
  assert.equal(interview.status, 201);
  assert.equal(interview.body.item.status, 'scheduled');

  const feedback = await ctx.as('admin').post('/api/feedback').send({
    interview: interview.body.item._id,
    rating: 4,
    recommendation: 'hire',
    comments: 'Strong fundamentals',
  });
  assert.equal(feedback.status, 201);

  const duplicateFeedback = await ctx.as('admin').post('/api/feedback').send({
    interview: interview.body.item._id,
    rating: 3,
    recommendation: 'hold',
  });
  assert.equal(duplicateFeedback.status, 409);

  const details = await ctx.as('admin').get(`/api/candidates/${candidate.body.item._id}/details`);
  assert.equal(details.status, 200);
  assert.ok(details.body.item.applications.some((row) => String(row._id) === String(application.body.item._id)));
  assert.ok(details.body.item.interviews.some((row) => String(row._id) === String(interview.body.item._id)));
  assert.ok(details.body.item.feedback.length >= 1);
});

test('resume upload and download are protected', async () => {
  const candidate = await ctx.as('hr').post('/api/candidates').send({
    firstName: 'Resume', lastName: 'Tester', email: 'resume.tester@example.com',
  });
  assert.equal(candidate.status, 201);
  const id = candidate.body.item._id;

  const pdf = Buffer.from('%PDF-1.4 test resume content');
  const upload = await ctx.as('hr').post(`/api/candidates/${id}/resume`)
    .attach('resume', pdf, { filename: 'resume.pdf', contentType: 'application/pdf' });
  assert.equal(upload.status, 200);
  assert.ok(upload.body.resume.storedName);
  assert.equal(upload.body.resume.originalName, 'resume.pdf');

  const download = await ctx.as('hr').get(`/api/candidates/${id}/resume`);
  assert.equal(download.status, 200);
  assert.equal(download.headers['content-type'], 'application/pdf');
  assert.equal(download.body.length, pdf.length);

  const otherEmployee = await ctx.as('vikram').get(`/api/candidates/${id}/resume`);
  assert.equal(otherEmployee.status, 403);

  const unauthenticated = await ctx.request(ctx.app).get(`/api/candidates/${id}/resume`);
  assert.equal(unauthenticated.status, 401);

  const badType = await ctx.as('hr').post(`/api/candidates/${id}/resume`)
    .attach('resume', Buffer.from('plain'), { filename: 'resume.txt', contentType: 'text/plain' });
  assert.equal(badType.status, 400);
});

test('leave requests support approval and block overlapping dates', async () => {
  const created = await ctx.as('employee').post('/api/leaves').send({
    type: 'casual',
    fromDate: dateOffset(30),
    toDate: dateOffset(31),
    reason: 'Family event',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.item.status, 'pending');
  assert.equal(created.body.item.days, 2);

  const overlap = await ctx.as('employee').post('/api/leaves').send({
    type: 'casual',
    fromDate: dateOffset(31),
    toDate: dateOffset(32),
    reason: 'Second request',
  });
  assert.equal(overlap.status, 409);

  const approved = await ctx.as('hr').post(`/api/leaves/${created.body.item._id}/approve`)
    .send({ comment: 'Approved by HR' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.item.status, 'approved');

  const ownLeaves = await ctx.as('employee').get('/api/leaves?limit=50');
  assert.equal(ownLeaves.status, 200);
  assert.ok(ownLeaves.body.items.every((row) => {
    const employeeId = row.employee && row.employee._id ? row.employee._id : row.employee;
    return String(employeeId) === String(ctx.userFor('employee')._id);
  }));

  const employeeApprove = await ctx.as('employee').post(`/api/leaves/${created.body.item._id}/approve`).send({});
  assert.equal(employeeApprove.status, 403);
});

test('attendance supports creation, duplicate prevention and own-scope reads', async () => {
  const workDate = dateOffset(28);
  const created = await ctx.as('employee').post('/api/attendance').send({
    workDate,
    status: 'present',
    checkIn: `${workDate}T09:15:00.000Z`,
    checkOut: `${workDate}T18:00:00.000Z`,
  });
  assert.equal(created.status, 201);
  assert.ok(created.body.item.checkIn);

  const duplicate = await ctx.as('employee').post('/api/attendance').send({ workDate });
  assert.equal(duplicate.status, 409);

  const updated = await ctx.as('employee').put(`/api/attendance/${created.body.item._id}`).send({ status: 'wfh' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.item.status, 'wfh');

  const list = await ctx.as('employee').get('/api/attendance?limit=100');
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length > 0);
  for (const row of list.body.items) {
    assert.equal(String(row.employee._id), String(ctx.userFor('employee')._id));
  }

  const teamList = await ctx.as('lead').get('/api/attendance?limit=100');
  assert.equal(teamList.status, 200);
  for (const row of teamList.body.items) {
    assert.equal(String(row.team), String(ctx.teamByCode.ALPHA._id));
  }
});

test('audit log records changes across modules', async () => {
  const audit = await ctx.as('admin').get('/api/audit?limit=100');
  assert.equal(audit.status, 200);
  const modules = new Set(audit.body.items.map((row) => row.module));
  for (const moduleKey of ['leaves', 'attendance', 'candidates', 'applications', 'interviews']) {
    assert.ok(modules.has(moduleKey), `audit log should include ${moduleKey}`);
  }
});
});
