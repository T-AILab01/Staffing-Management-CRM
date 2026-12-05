const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

describe('daily work and review workflow', () => {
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

test('employee can draft, edit and submit daily work; duplicates are blocked', async () => {
  const workDate = dateOffset(1);
  const created = await ctx.as('employee').post('/api/daily-work').send({
    workDate,
    companyApplications: 7,
    easyApplyApplications: 3,
    notes: 'Initial submission',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.item.status, 'draft');
  assert.equal(created.body.item.totalApplications, 10);
  assert.equal(String(created.body.item.employee), String(ctx.userFor('employee')._id));

  const duplicate = await ctx.as('employee').post('/api/daily-work').send({
    workDate,
    companyApplications: 1,
    easyApplyApplications: 1,
  });
  assert.equal(duplicate.status, 409);

  const updated = await ctx.as('employee').put(`/api/daily-work/${created.body.item._id}`)
    .send({ companyApplications: 9, easyApplyApplications: 4 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.item.totalApplications, 13);

  const submitted = await ctx.as('employee').post(`/api/daily-work/${created.body.item._id}/submit`).send({});
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.item.status, 'submitted');
  assert.ok(submitted.body.item.submittedAt);
});

test('team leader can review and approve team submissions but not their own', async () => {
  const queue = await ctx.as('lead').get('/api/reviews/queue?limit=100');
  assert.equal(queue.status, 200);
  const pending = queue.body.items.find(
    (item) => String(item.employee._id) === String(ctx.userFor('employee')._id) && item.status === 'submitted',
  );
  assert.ok(pending, 'submitted employee work should appear in the leader queue');

  const employeeApprove = await ctx.as('employee').post(`/api/reviews/${pending._id}/approve`).send({});
  assert.equal(employeeApprove.status, 403);

  const approved = await ctx.as('lead').post(`/api/reviews/${pending._id}/approve`)
    .send({ comment: 'Verified against tracker' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.item.status, 'approved');
  assert.equal(approved.body.item.reviewComment, 'Verified against tracker');
  assert.ok(approved.body.item.history.some((entry) => entry.action === 'approved'));

  const editApproved = await ctx.as('employee').put(`/api/daily-work/${pending._id}`).send({ companyApplications: 20 });
  assert.equal(editApproved.status, 400);

  const notifications = await ctx.as('employee').get('/api/notifications?limit=50');
  assert.equal(notifications.status, 200);
  assert.ok(notifications.body.items.some((item) => item.title === 'Daily work approved'));

  const ownEntry = await ctx.as('lead').post('/api/daily-work').send({
    workDate: dateOffset(2),
    companyApplications: 2,
    easyApplyApplications: 1,
    status: 'submitted',
  });
  assert.equal(ownEntry.status, 201, 'leader can submit their own work');
  const selfApprove = await ctx.as('lead').post(`/api/reviews/${ownEntry.body.item._id}/approve`).send({});
  assert.equal(selfApprove.status, 403, 'leaders cannot approve their own submission');
});

test('correction requests allow resubmission and rejection requires a reason', async () => {
  const created = await ctx.as('employee').post('/api/daily-work').send({
    workDate: dateOffset(4),
    companyApplications: 3,
    easyApplyApplications: 2,
    status: 'submitted',
  });
  assert.equal(created.status, 201);
  const id = created.body.item._id;

  const correction = await ctx.as('lead').post(`/api/reviews/${id}/request-correction`)
    .send({ reason: 'Attach evidence for two applications' });
  assert.equal(correction.status, 200);
  assert.equal(correction.body.item.status, 'correction_requested');
  assert.equal(correction.body.item.correctionReason, 'Attach evidence for two applications');

  const edited = await ctx.as('employee').put(`/api/daily-work/${id}`)
    .send({ companyApplications: 4, notes: 'Evidence attached' });
  assert.equal(edited.status, 200);

  const resubmitted = await ctx.as('employee').post(`/api/daily-work/${id}/submit`).send({ comment: 'Fixed counts' });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.body.item.status, 'submitted');

  const noReason = await ctx.as('lead').post(`/api/reviews/${id}/reject`).send({});
  assert.equal(noReason.status, 400);

  const rejected = await ctx.as('lead').post(`/api/reviews/${id}/reject`)
    .send({ reason: 'Counts still do not match' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.item.status, 'rejected');
  assert.equal(rejected.body.item.rejectionReason, 'Counts still do not match');

  const editRejected = await ctx.as('employee').put(`/api/daily-work/${id}`).send({ companyApplications: 1 });
  assert.equal(editRejected.status, 400);
});

test('evidence files are stored privately and downloads are scope protected', async () => {
  const created = await ctx.as('employee').post('/api/daily-work').send({
    workDate: dateOffset(5),
    companyApplications: 1,
    easyApplyApplications: 0,
  });
  assert.equal(created.status, 201);
  const id = created.body.item._id;

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const upload = await ctx.as('employee').post(`/api/daily-work/${id}/evidence`)
    .attach('evidence', png, { filename: 'proof.png', contentType: 'image/png' });
  assert.equal(upload.status, 201);
  const fileEvidence = upload.body.item.evidence.find((item) => item.kind === 'file');
  assert.ok(fileEvidence);
  assert.equal(fileEvidence.originalName, 'proof.png');
  assert.ok(fileEvidence.storedName);
  assert.ok(!fileEvidence.storedName.includes('proof.png'), 'stored filename must be randomized');

  const ownDownload = await ctx.as('employee').get(`/api/daily-work/${id}/evidence/${fileEvidence._id}/download`);
  assert.equal(ownDownload.status, 200);
  assert.equal(ownDownload.headers['content-type'], 'image/png');
  assert.match(ownDownload.headers['content-disposition'], /attachment/);
  assert.equal(ownDownload.body.length, png.length);

  const otherDownload = await ctx.as('vikram').get(`/api/daily-work/${id}/evidence/${fileEvidence._id}/download`);
  assert.equal(otherDownload.status, 403);

  const adminDownload = await ctx.as('admin').get(`/api/daily-work/${id}/evidence/${fileEvidence._id}/download`);
  assert.equal(adminDownload.status, 200);

  const unauthenticated = await ctx.request(ctx.app).get(`/api/daily-work/${id}/evidence/${fileEvidence._id}/download`);
  assert.equal(unauthenticated.status, 401);

  const badType = await ctx.as('employee').post(`/api/daily-work/${id}/evidence`)
    .attach('evidence', Buffer.from('plain text'), { filename: 'notes.txt', contentType: 'text/plain' });
  assert.equal(badType.status, 400);

  const invalidUrl = await ctx.as('employee').post(`/api/daily-work/${id}/evidence`)
    .field('url', 'javascript:alert(1)');
  assert.equal(invalidUrl.status, 400);

  const note = await ctx.as('employee').post(`/api/daily-work/${id}/evidence`)
    .field('note', 'Screenshots stored in the shared drive');
  assert.equal(note.status, 201);
  assert.ok(note.body.item.evidence.some((item) => item.kind === 'note'));
});

test('other teams cannot read or review this team work', async () => {
  const work = await ctx.as('employee').get('/api/daily-work?limit=20');
  assert.equal(work.status, 200);
  const id = work.body.items[0]._id;

  const otherDetail = await ctx.as('lead2').get(`/api/daily-work/${id}`);
  assert.equal(otherDetail.status, 403);

  const betaQueue = await ctx.as('lead2').get('/api/reviews/queue?limit=100');
  assert.equal(betaQueue.status, 200);
  for (const item of betaQueue.body.items) {
    assert.equal(String(item.team._id), String(ctx.teamByCode.BETA._id));
  }
});
});
