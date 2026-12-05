# Staffing Management CRM

Recruitment, workforce productivity and role-based access management for staffing teams.

Stack: AngularJS 1.8 SPA, Node.js + Express REST API, MongoDB + Mongoose, JWT authentication, bcrypt password hashing, Bootstrap 5, Chart.js, ExcelJS.

## Requirements

- Node.js 18 or newer (tested on Node 24)
- MongoDB 6+ locally, or a MongoDB Atlas cluster
- Windows, macOS or Linux

## Install

```bash
npm install
```

## Configure

Copy the example file once and edit the copy:

```bash
copy .env.example .env
```

On macOS/Linux use `cp .env.example .env`.

Important:

- Do not overwrite an existing `.env` or commit credentials to source control.
- `MONGODB_URI` must point at your local MongoDB or Atlas cluster. For Atlas, URL-encode the password and allowlist your current IP address.
- `JWT_SECRET` must be a long random string in production. The server refuses to start in production when the default development secret is used.
- `UPLOAD_DIR` defaults to `uploads`. Resumes and evidence are stored outside the public folder and are only served through permission-checked API routes.

Typical Atlas URI:

```text
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/staffing_crm?retryWrites=true&w=majority
```

## Seed demo data

```bash
npm run seed
```

The seed command is safe to re-run: if the database already contains users it prints a message and exits without changing records. Take a backup before any major change (see below).

## Run

```bash
npm start
```

Open <http://localhost:4000>.

For development with automatic restart:

```bash
npm run dev
```

### Run without a local MongoDB

The project includes an in-memory MongoDB fallback for demos and offline checks:

```bash
npm run dev:memory
```

This starts an ephemeral MongoDB instance and auto-seeds it when empty. Data is lost when the process stops. On Windows PowerShell, set a different port with:

```powershell
$env:PORT=4100; npm run dev:memory
```

## Demo credentials

All seeded accounts use the passwords below.

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@staffingcrm.local | Admin@12345 |
| HR | hr@staffingcrm.local | Admin@12345 |
| Team Leader (Alpha) | lead@staffingcrm.local | Admin@12345 |
| Team Leader (Beta) | lead2@staffingcrm.local | Admin@12345 |
| Employee (Alpha) | employee@staffingcrm.local | Employee@12345 |
| Employee (Alpha) | vikram@staffingcrm.local | Employee@12345 |
| Employee (Beta) | sneha@staffingcrm.local | Employee@12345 |
| Employee (Beta) | arjun@staffingcrm.local | Employee@12345 |

Change demo passwords before using a shared deployment.

## Roles and permissions

Permissions are evaluated per module and action with a scope:

- `none` - denied
- `own` - records the user owns or is assigned to
- `team` - records belonging to the user's team(s)
- `all` - every record

Rules enforced by the backend:

- Admin always has full access and cannot be reduced or overridden.
- Each non-admin role has defaults stored in `RolePermission`.
- Individual overrides in `UserPermission` take priority over role defaults.
- Sensitive actions that are not explicitly granted default to `none`.
- Permission changes invalidate the permission cache immediately and are written to the permission audit history.
- Record-level checks run on list, detail, update and delete endpoints, including populated references.

Manage permissions as Admin under **Permissions** in the sidebar. Role changes apply to everyone with that role; individual overrides apply to one user and can be reset to role defaults.

## Modules

Dashboard, Employees, Teams, Clients, Jobs, Candidates and Candidate Details, Resume Management, Applications, Interviews, Interview Feedback, Attendance, Leaves, Marketing, Follow-ups, Technical Support, Reports, Excel Import/Export, Daily Work, Targets, Work Review, Productivity, Notifications, Calendar, Audit Logs, User Profile, Settings and Permissions.

Daily work supports company and easy-apply counts, an automatic total, notes, evidence, duplicate prevention per employee/date and a review workflow: draft, submitted, under review, approved, rejected and correction requested. Evidence is supporting information only and is not treated as automatic proof of a submission.

## Tests

```bash
npm test
```

The suite uses `node:test`, Supertest and `mongodb-memory-server`. It creates an isolated database per test file and does not touch development or production data. The first run may download a MongoDB binary.

Coverage includes:

- Login for all four roles, invalid credentials and token enforcement
- Admin immutability, deny-by-default permissions and role matrix access
- Individual overrides, priority over role defaults and immediate revocation
- Own/team/all record scopes across employees, candidates, daily work, targets, interviews and feedback
- Daily work drafts, duplicates, submission, approval, rejection, correction and resubmission
- Evidence and resume upload/download security, MIME validation and unauthenticated access rejection
- Targets, overlap prevention, progress calculations and team-scoped progress
- Reports, Excel export permissions and import template permissions
- CRUD regression for teams, clients, jobs, candidates, applications, interviews, feedback, attendance, leaves and audit logs

Current result: 24 tests passing (4 suites: crud, rbac, dailyWork, targetsReports).

Note: run the suite on Node.js 18.16+ or newer. The tests nest their hooks inside `describe` blocks so they run on both Node 18 and Node 20+.

## Backup before major changes

MongoDB dump:

```bash
mongodump --uri="mongodb://127.0.0.1:27017/staffing_crm" --out="backup-2026-11-17"
```

Atlas: take an on-demand cluster snapshot or use `mongodump` with the Atlas connection string.

Also copy the `uploads/` directory so resumes and evidence files stay with their database records. Restore with `mongorestore`.

## Project layout

```text
server/
  app.js                 Express app and route mounting
  server.js              HTTP listener
  seed.js                Idempotent demo seed
  config/                Environment, database, constants
  middleware/            Auth, permissions, scopes, uploads, errors
  models/                Mongoose schemas
  routes/                REST endpoints per module
  services/              Permission, audit, notification, productivity logic
  utils/                 Helpers, dates, Excel, errors
public/
  index.html             AngularJS SPA shell
  js/                    Controllers, services, directives, routes
  partials/              Screen templates
  css/                   Theme, layout, components
tests/                   node:test suites and helper harness
scripts/dev-memory.js    In-memory MongoDB development runner
```

## Production notes

- Set `NODE_ENV=production`, a strong `JWT_SECRET` and your Atlas `MONGODB_URI`.
- Serve behind HTTPS so bearer tokens are not exposed in transit.
- Keep `.env` and `uploads/` out of version control.
- Review the permission matrix after adding new modules or actions; ungranted sensitive actions remain denied.
