const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');

// Evidence that malformed input is rejected with the correct 4xx status
// (not a generic 500) across representative modules.
describe('input validation and error handling', () => {
let ctx;

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('malformed ObjectId values return 400 instead of 500', async () => {
  const badId = 'not-a-valid-objectid';
  const urls = [
    `/api/attendance/${badId}`,
    `/api/candidates/${badId}`,
    `/api/interviews/${badId}`,
    `/api/employees/${badId}`,
  ];
  for (const url of urls) {
    const res = await ctx.as('admin').get(url);
    assert.equal(res.status, 400, `${url} should return 400 for a malformed id`);
  }
});

test('unknown API routes are reported honestly', async () => {
  const authed = await ctx.as('admin').get('/api/this-route-does-not-exist');
  assert.equal(authed.status, 404);

  const anon = await ctx.request(ctx.app).get('/api/this-route-does-not-exist');
  assert.equal(anon.status, 401, 'unauthenticated requests are rejected before routing');
});

test('invalid feedback enum and out-of-range rating are rejected with 400', async () => {
  const list = await ctx.as('admin').get('/api/feedback?limit=5');
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length > 0, 'seeded feedback should exist');
  const feedbackId = list.body.items[0]._id;

  const badEnum = await ctx.as('admin').put(`/api/feedback/${feedbackId}`).send({ recommendation: 'super_hire' });
  assert.equal(badEnum.status, 400, 'invalid recommendation enum must be rejected');

  const badRating = await ctx.as('admin').put(`/api/feedback/${feedbackId}`).send({ rating: 9 });
  assert.equal(badRating.status, 400, 'rating above 5 must be rejected');
});

test('attendance rejects a malformed employee reference with 400', async () => {
  const res = await ctx.as('admin').post('/api/attendance').send({
    employee: 'not-an-id',
    workDate: '2026-01-05',
  });
  assert.equal(res.status, 400);
});

test('malformed JSON payloads are rejected with 400', async () => {
  const res = await ctx.request(ctx.app)
    .post('/api/leaves')
    .set('Authorization', `Bearer ${ctx.tokenFor('admin')}`)
    .set('Content-Type', 'application/json')
    .send('{ "type": ');
  assert.equal(res.status, 400);
});
});
