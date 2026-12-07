const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');
const { Candidate } = require('../server/models/Candidate');

// Regression suite for three confirmed scope/validation fixes:
//  1. POST /api/interviews must verify the candidate is inside the caller's scope.
//  2. GET  /api/reviews/queue must coerce the status filter to a string (no filter injection).
//  3. DELETE /api/teams/:id must enforce the same record-scope check as GET/PUT.
describe('scope and filter-injection fixes', () => {
let ctx;

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('interviews: a team leader cannot schedule an interview for an out-of-scope candidate', async () => {
  const beta = ctx.teamByCode.BETA;
  const alpha = ctx.teamByCode.ALPHA;
  const betaCandidate = await Candidate.findOne({ team: beta._id }).lean();
  const alphaCandidate = await Candidate.findOne({ team: alpha._id, owner: ctx.userFor('vikram')._id }).lean();
  assert.ok(betaCandidate && alphaCandidate, 'seed candidates should exist in both teams');

  const scheduledAt = new Date(Date.now() + 3 * 86400000).toISOString();

  const blocked = await ctx.as('lead').post('/api/interviews').send({
    candidate: betaCandidate._id,
    scheduledAt,
  });
  assert.equal(blocked.status, 403, 'lead (team scope) must not reach a candidate outside their team');

  const allowed = await ctx.as('lead').post('/api/interviews').send({
    candidate: alphaCandidate._id,
    scheduledAt,
  });
  assert.equal(allowed.status, 201, 'lead may schedule for a candidate inside their team');
});

test('interviews: an employee cannot schedule for a candidate they do not own', async () => {
  const employee = ctx.userFor('employee');
  const ownCandidate = await Candidate.findOne({ owner: employee._id }).lean();
  const otherCandidate = await Candidate.findOne({ owner: ctx.userFor('sneha')._id }).lean();
  assert.ok(ownCandidate && otherCandidate, 'employee-owned and foreign candidates should exist');

  const scheduledAt = new Date(Date.now() + 4 * 86400000).toISOString();

  const blocked = await ctx.as('employee').post('/api/interviews').send({
    candidate: otherCandidate._id,
    scheduledAt,
  });
  assert.equal(blocked.status, 403, 'employee (own scope) must not reach another owner\'s candidate');

  const allowed = await ctx.as('employee').post('/api/interviews').send({
    candidate: ownCandidate._id,
    scheduledAt,
  });
  assert.equal(allowed.status, 201, 'employee may schedule for their own candidate');
});

test('reviews queue: a raw object status filter cannot bypass the reviewable filter', async () => {
  const injected = await ctx.as('lead').get('/api/reviews/queue?status[$ne]=__none__&limit=200');
  assert.equal(injected.status, 200);
  for (const row of injected.body.items) {
    assert.ok(
      ['submitted', 'under_review'].includes(row.status),
      `status injection must not leak "${row.status}" entries into the review queue`,
    );
  }
});

test('reviews queue: a valid status string still filters normally', async () => {
  const approved = await ctx.as('lead').get('/api/reviews/queue?status=approved&limit=200');
  assert.equal(approved.status, 200);
  assert.ok(approved.body.items.length > 0, 'team leader should see approved entries for their team');
  for (const row of approved.body.items) {
    assert.equal(row.status, 'approved');
  }
});

test('team delete: a team-scoped operator cannot delete a team outside their scope', async () => {
  const leadId = ctx.userFor('lead')._id;

  // Grant the Alpha team leader a team-scoped delete on teams so the guard is reachable.
  const grant = await ctx.as('admin').put(`/api/permissions/users/${leadId}`)
    .send({ grants: { teams: { view: 'team', edit: 'team', delete: 'team' } } });
  assert.equal(grant.status, 200);
  assert.equal(grant.body.effective.teams.delete, 'team');

  const alpha = ctx.teamByCode.ALPHA;
  const beta = ctx.teamByCode.BETA;

  const betaAttempt = await ctx.as('lead').delete(`/api/teams/${beta._id}`);
  assert.equal(betaAttempt.status, 403, 'team-scoped operator must not delete a team outside scope');

  const alphaAttempt = await ctx.as('lead').delete(`/api/teams/${alpha._id}`);
  assert.equal(alphaAttempt.status, 400, 'in-scope team is still protected by the active-member guard');

  // Admin can still delete an empty team (normal path unaffected).
  const ghost = await ctx.as('admin').post('/api/teams').send({ name: 'Ghost Team', code: 'GHOST' });
  assert.equal(ghost.status, 201);
  const ghostDelete = await ctx.as('admin').delete(`/api/teams/${ghost.body.item._id}`);
  assert.equal(ghostDelete.status, 200);
});
});
