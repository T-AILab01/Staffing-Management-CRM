const ROLES = Object.freeze({
  ADMIN: 'admin',
  HR: 'hr',
  TEAM_LEADER: 'team_leader',
  EMPLOYEE: 'employee',
});

const ROLE_LABELS = Object.freeze({
  admin: 'Admin',
  hr: 'HR',
  team_leader: 'Team Leader',
  employee: 'Employee',
});

const ACTIONS = Object.freeze([
  'view', 'create', 'edit', 'delete', 'assign', 'approve', 'reject',
  'import', 'export', 'upload', 'download', 'configure',
]);

const SCOPES = Object.freeze(['none', 'own', 'team', 'all']);

const SCOPE_RANK = Object.freeze({ none: 0, own: 1, team: 2, all: 3 });

const MODULES = Object.freeze({
  dashboard: 'Dashboard',
  employees: 'Employees',
  teams: 'Teams',
  clients: 'Clients',
  jobs: 'Jobs',
  candidates: 'Candidates',
  applications: 'Applications',
  interviews: 'Interviews',
  feedback: 'Interview Feedback',
  attendance: 'Attendance',
  leaves: 'Leaves',
  marketing: 'Marketing',
  followups: 'Follow-ups',
  support: 'Technical Support',
  reports: 'Reports',
  importExport: 'Excel Import / Export',
  notifications: 'Notifications',
  calendar: 'Calendar',
  auditLogs: 'Audit Logs',
  profile: 'User Profile',
  settings: 'Settings',
  permissions: 'Permissions',
  dailyWork: 'Daily Work',
  targets: 'Targets',
  productivity: 'Productivity',
  reviews: 'Work Review',
});

const MODULE_KEYS = Object.freeze(Object.keys(MODULES));

const SENSITIVE_ACTIONS = Object.freeze(['delete', 'assign', 'approve', 'reject', 'import', 'export', 'configure']);

const DAILY_WORK_STATUSES = Object.freeze([
  'draft', 'submitted', 'under_review', 'approved', 'rejected', 'correction_requested',
]);

const TARGET_PERIODS = Object.freeze(['daily', 'weekly', 'monthly']);

const EVIDENCE_MIME_TYPES = Object.freeze([
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
]);

const RESUME_MIME_TYPES = Object.freeze([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const emptyActions = () => ACTIONS.reduce((acc, action) => {
  acc[action] = 'none';
  return acc;
}, {});

const emptyModules = () => MODULE_KEYS.reduce((acc, moduleKey) => {
  acc[moduleKey] = emptyActions();
  return acc;
}, {});

const buildGrants = (definition) => {
  const grants = emptyModules();
  Object.entries(definition).forEach(([moduleKey, actions]) => {
    if (!grants[moduleKey]) return;
    Object.entries(actions).forEach(([action, scope]) => {
      if (SCOPES.includes(scope)) grants[moduleKey][action] = scope;
    });
  });
  return grants;
};

const allowAll = () => ACTIONS.reduce((acc, action) => {
  acc[action] = 'all';
  return acc;
}, {});

const fullGrants = () => MODULE_KEYS.reduce((acc, key) => {
  acc[key] = allowAll();
  return acc;
}, {});

// Role defaults. Anything not listed stays denied, so newly introduced
// sensitive permissions start from "denied" for every non-admin role.
const ROLE_DEFAULTS = {
  [ROLES.ADMIN]: fullGrants(),
  [ROLES.HR]: buildGrants({
    dashboard: { view: 'all' },
    employees: { view: 'all', create: 'all', edit: 'all' },
    teams: { view: 'all', edit: 'all' },
    clients: { view: 'all', create: 'all', edit: 'all' },
    jobs: { view: 'all', create: 'all', edit: 'all' },
    candidates: { view: 'all', create: 'all', edit: 'all', assign: 'all', upload: 'all', download: 'all' },
    applications: { view: 'all', create: 'all', edit: 'all', assign: 'all' },
    interviews: { view: 'all', create: 'all', edit: 'all' },
    feedback: { view: 'all', create: 'all', edit: 'all' },
    attendance: { view: 'all', edit: 'all' },
    leaves: { view: 'all', create: 'all', edit: 'all', approve: 'all', reject: 'all' },
    marketing: { view: 'all', create: 'all', edit: 'all' },
    followups: { view: 'all', create: 'all', edit: 'all' },
    support: { view: 'all', create: 'all', edit: 'all' },
    reports: { view: 'all', export: 'all' },
    importExport: { import: 'all', export: 'all' },
    notifications: { view: 'all', edit: 'own' },
    calendar: { view: 'all' },
    profile: { view: 'own', edit: 'own' },
    dailyWork: { view: 'all' },
    targets: { view: 'all' },
  }),
  [ROLES.TEAM_LEADER]: buildGrants({
    dashboard: { view: 'team' },
    employees: { view: 'team' },
    teams: { view: 'team', edit: 'team' },
    clients: { view: 'team' },
    jobs: { view: 'team' },
    candidates: { view: 'team', create: 'team', edit: 'team', assign: 'team', upload: 'team', download: 'team' },
    applications: { view: 'team', create: 'team', edit: 'team', assign: 'team' },
    interviews: { view: 'team', create: 'team', edit: 'team' },
    feedback: { view: 'team', create: 'team', edit: 'team' },
    attendance: { view: 'team' },
    leaves: { view: 'team', approve: 'team', reject: 'team' },
    marketing: { view: 'team', create: 'team', edit: 'team' },
    followups: { view: 'team', create: 'team', edit: 'team' },
    support: { view: 'team', create: 'team', edit: 'team' },
    reports: { view: 'team', export: 'team' },
    notifications: { view: 'all', edit: 'own' },
    calendar: { view: 'team' },
    profile: { view: 'own', edit: 'own' },
    dailyWork: { view: 'team', create: 'own', edit: 'own', approve: 'team', reject: 'team', upload: 'own', download: 'team' },
    targets: { view: 'team', create: 'team', edit: 'team' },
    productivity: { view: 'team' },
    reviews: { view: 'team', approve: 'team', reject: 'team' },
  }),
  [ROLES.EMPLOYEE]: buildGrants({
    dashboard: { view: 'own' },
    employees: { view: 'own' },
    teams: { view: 'own' },
    jobs: { view: 'all' },
    candidates: { view: 'own', create: 'own', edit: 'own', upload: 'own', download: 'own' },
    applications: { view: 'own', create: 'own', edit: 'own' },
    interviews: { view: 'own', create: 'own', edit: 'own' },
    feedback: { view: 'own', create: 'own', edit: 'own' },
    attendance: { view: 'own', create: 'own', edit: 'own' },
    leaves: { view: 'own', create: 'own', edit: 'own' },
    marketing: { view: 'own', create: 'own', edit: 'own' },
    followups: { view: 'own', create: 'own', edit: 'own' },
    support: { view: 'own', create: 'own', edit: 'own' },
    notifications: { view: 'own', edit: 'own' },
    calendar: { view: 'own' },
    profile: { view: 'own', edit: 'own' },
    dailyWork: { view: 'own', create: 'own', edit: 'own', upload: 'own', download: 'own' },
    targets: { view: 'own' },
    productivity: { view: 'own' },
    reviews: { view: 'own' },
  }),
};

module.exports = {
  ROLES,
  ROLE_LABELS,
  ACTIONS,
  SCOPES,
  SCOPE_RANK,
  MODULES,
  MODULE_KEYS,
  SENSITIVE_ACTIONS,
  DAILY_WORK_STATUSES,
  TARGET_PERIODS,
  EVIDENCE_MIME_TYPES,
  RESUME_MIME_TYPES,
  ROLE_DEFAULTS,
  emptyActions,
  emptyModules,
  fullGrants,
  allowAll,
};
