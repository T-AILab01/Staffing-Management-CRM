const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers');
const { User } = require('../server/models/User');

// Focused regression suite for the reported issue:
// "Admin creates Employees / Team Leaders but the new accounts cannot log in."
// Every assertion below drives the real HTTP API against a throwaway database.
describe('account creation, login and edit safety', () => {
let ctx;

const login = (email, password) => ctx.request(ctx.app).post('/api/auth/login').send({ email, password });

before(async () => {
  ctx = await start();
});

after(async () => {
  await ctx.close();
});

test('Admin can create an Employee and that new account can log in', async () => {
  const create = await ctx.as('admin').post('/api/employees').send({
    name: 'Rahul Patel',
    email: 'rahul.test@example.com',
    password: 'Rahul@12345',
    role: 'employee',
    designation: 'Software Developer',
    phone: '+91 90000 31001',
    employeeCode: 'EMP-T01',
  });
  assert.equal(create.status, 201, 'employee creation should succeed');
  assert.ok(create.body.item._id);
  assert.equal(create.body.item.email, 'rahul.test@example.com');
  assert.equal(create.body.item.role, 'employee');

  const dbUser = await User.findOne({ email: 'rahul.test@example.com' }).select('+passwordHash');
  assert.ok(dbUser, 'employee should be persisted to the database');
  assert.notEqual(dbUser.passwordHash, 'Rahul@12345', 'password must never be stored in plain text');

  const signIn = await login('rahul.test@example.com', 'Rahul@12345');
  assert.equal(signIn.status, 200, 'newly created employee should be able to log in');
  assert.equal(signIn.body.user.role, 'employee');
  assert.ok(signIn.body.token);
  assert.ok(signIn.body.permissionList.length > 0);

  const dashboard = await ctx.request(ctx.app).get('/api/dashboard')
    .set('Authorization', `Bearer ${signIn.body.token}`);
  assert.equal(dashboard.status, 200, 'new employee should reach their dashboard');
});

test('Admin can create a Team Leader and that new account can log in with team scope', async () => {
  const alpha = ctx.teamByCode.ALPHA;
  const create = await ctx.as('admin').post('/api/employees').send({
    name: 'Amit Shah',
    email: 'amit.test@example.com',
    password: 'Amit@12345',
    role: 'team_leader',
    team: alpha._id,
    designation: 'Team Leader',
    employeeCode: 'EMP-T02',
  });
  assert.equal(create.status, 201);
  assert.equal(create.body.item.role, 'team_leader');

  const signIn = await login('amit.test@example.com', 'Amit@12345');
  assert.equal(signIn.status, 200, 'newly created team leader should be able to log in');
  assert.equal(signIn.body.user.role, 'team_leader');

  const employees = await ctx.request(ctx.app).get('/api/employees?limit=100')
    .set('Authorization', `Bearer ${signIn.body.token}`);
  assert.equal(employees.status, 200);
  assert.ok(employees.body.items.every((row) => row.team && String(row.team._id) === String(alpha._id)),
    'team leader should only see their own team');
});

test('Admin can create an HR account that can log in; HR can create an Employee', async () => {
  const createHr = await ctx.as('admin').post('/api/employees').send({
    name: 'Neha Mehta',
    email: 'neha.test@example.com',
    password: 'Neha@12345',
    role: 'hr',
    designation: 'HR Executive',
    employeeCode: 'EMP-T03',
  });
  assert.equal(createHr.status, 201);

  const hrSignIn = await login('neha.test@example.com', 'Neha@12345');
  assert.equal(hrSignIn.status, 200, 'newly created HR account should be able to log in');
  assert.equal(hrSignIn.body.user.role, 'hr');

  const hrCreatesEmployee = await ctx.as('hr').post('/api/employees').send({
    name: 'Priya Nair',
    email: 'priya.hrcreated@example.com',
    password: 'Priya@12345',
    designation: 'Recruiter',
  });
  assert.equal(hrCreatesEmployee.status, 201, 'HR should be allowed to create employees');
  const loginCreated = await login('priya.hrcreated@example.com', 'Priya@12345');
  assert.equal(loginCreated.status, 200);
  assert.equal(loginCreated.body.user.role, 'employee');
});

test('HR cannot create Team Leader or Admin accounts', async () => {
  const attemptLeader = await ctx.as('hr').post('/api/employees').send({
    name: 'Bad Leader', email: 'bad.leader@example.com', password: 'Leader@12345', role: 'team_leader',
  });
  assert.equal(attemptLeader.status, 403);

  const attemptAdmin = await ctx.as('hr').post('/api/employees').send({
    name: 'Bad Admin', email: 'bad.admin@example.com', password: 'Admin@12345', role: 'admin',
  });
  assert.equal(attemptAdmin.status, 403);
});

test('account creation rejects duplicates and weak passwords', async () => {
  const duplicate = await ctx.as('admin').post('/api/employees').send({
    name: 'Duplicate', email: 'rahul.test@example.com', password: 'Whatever@123',
  });
  assert.equal(duplicate.status, 409);

  const shortPassword = await ctx.as('admin').post('/api/employees').send({
    name: 'Short Pw', email: 'short.pw@example.com', password: 'abc',
  });
  assert.equal(shortPassword.status, 400);

  const invalidEmail = await ctx.as('admin').post('/api/employees').send({
    name: 'Bad Email', email: 'not-an-email', password: 'Valid@12345',
  });
  assert.equal(invalidEmail.status, 400);
});

test('editing an employee updates only that account and keeps login working', async () => {
  const before = await ctx.as('admin').post('/api/employees').send({
    name: 'Edit Target', email: 'edit.target@example.com', password: 'Target@12345',
    designation: 'Junior Recruiter', phone: '+91 90000 31009', employeeCode: 'EMP-T09',
  });
  assert.equal(before.status, 201);
  const id = before.body.item._id;

  const adminBefore = await ctx.userFor('admin');
  const vikramBefore = await ctx.userFor('vikram');

  const update = await ctx.as('admin').put(`/api/employees/${id}`).send({
    designation: 'Senior Recruiter',
    phone: '+91 90000 31999',
  });
  assert.equal(update.status, 200);
  assert.equal(update.body.item.designation, 'Senior Recruiter');
  assert.equal(update.body.item.phone, '+91 90000 31999');

  // No other account changed.
  const adminAfter = await User.findById(adminBefore._id).lean();
  const vikramAfter = await User.findById(vikramBefore._id).lean();
  assert.equal(adminAfter.designation, adminBefore.designation);
  assert.equal(vikramAfter.email, vikramBefore.email);

  // Editing did not create a duplicate.
  const count = await User.countDocuments({ email: 'edit.target@example.com' });
  assert.equal(count, 1);

  // The original credentials still work after a profile-only edit.
  const stillWorks = await login('edit.target@example.com', 'Target@12345');
  assert.equal(stillWorks.status, 200);
});

test('admin password reset on an employee takes effect for login', async () => {
  const created = await ctx.as('admin').post('/api/employees').send({
    name: 'Reset Target', email: 'reset.target@example.com', password: 'OldPass@12345',
  });
  assert.equal(created.status, 201);
  const id = created.body.item._id;

  const oldWorks = await login('reset.target@example.com', 'OldPass@12345');
  assert.equal(oldWorks.status, 200);

  const reset = await ctx.as('admin').put(`/api/employees/${id}`).send({ password: 'NewPass@12345' });
  assert.equal(reset.status, 200);

  const oldFails = await login('reset.target@example.com', 'OldPass@12345');
  assert.equal(oldFails.status, 401, 'old password must stop working');
  const newWorks = await login('reset.target@example.com', 'NewPass@12345');
  assert.equal(newWorks.status, 200, 'new password must work');
});

test('deactivated accounts cannot log in', async () => {
  const created = await ctx.as('admin').post('/api/employees').send({
    name: 'Deactivate Me', email: 'deactivate.me@example.com', password: 'Deact@12345',
  });
  assert.equal(created.status, 201);
  const id = created.body.item._id;

  const works = await login('deactivate.me@example.com', 'Deact@12345');
  assert.equal(works.status, 200);

  const deactivate = await ctx.as('admin').delete(`/api/employees/${id}`);
  assert.equal(deactivate.status, 200);

  const blocked = await login('deactivate.me@example.com', 'Deact@12345');
  assert.equal(blocked.status, 401, 'deactivated account must not log in');
});

test('login is case-insensitive on email and trims whitespace', async () => {
  const created = await ctx.as('admin').post('/api/employees').send({
    name: 'Case Test', email: 'Case.Test@Example.com', password: 'Case@12345',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.item.email, 'case.test@example.com', 'email should be normalised to lower case');

  const upper = await login('CASE.TEST@EXAMPLE.COM', 'Case@12345');
  assert.equal(upper.status, 200);
  const spaced = await login('  case.test@example.com  ', 'Case@12345');
  assert.equal(spaced.status, 200);
});
});
