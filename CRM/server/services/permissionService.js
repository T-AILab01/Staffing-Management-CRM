const { RolePermission, UserPermission } = require('../models/Permission');
const {
  ACTIONS, MODULE_KEYS, ROLE_DEFAULTS, ROLES, SCOPES, emptyModules,
} = require('../config/constants');

const CACHE_TTL_MS = 5000;
const cache = new Map();
let permissionEpoch = 0;

const sanitizeOverrides = (grants) => {
  const clean = {};
  if (!grants || typeof grants !== 'object') return clean;
  const source = typeof grants.toObject === 'function' ? grants.toObject() : grants;
  Object.keys(source).forEach((moduleKey) => {
    if (!MODULE_KEYS.includes(moduleKey) || !source[moduleKey] || typeof source[moduleKey] !== 'object') return;
    ACTIONS.forEach((action) => {
      const scope = source[moduleKey][action];
      if (!SCOPES.includes(scope)) return;
      clean[moduleKey] = clean[moduleKey] || {};
      clean[moduleKey][action] = scope;
    });
  });
  return clean;
};

const sanitizeGrants = (grants) => {
  const clean = emptyModules();
  if (!grants) return clean;
  const source = typeof grants.toObject === 'function' ? grants.toObject() : grants;
  MODULE_KEYS.forEach((moduleKey) => {
    const moduleGrants = source[moduleKey];
    if (!moduleGrants || typeof moduleGrants !== 'object') return;
    ACTIONS.forEach((action) => {
      const scope = moduleGrants[action];
      if (SCOPES.includes(scope)) clean[moduleKey][action] = scope;
    });
  });
  return clean;
};

const mergeGrants = (...sources) => {
  const result = emptyModules();
  sources.forEach((source) => {
    if (!source) return;
    MODULE_KEYS.forEach((moduleKey) => {
      ACTIONS.forEach((action) => {
        const value = source[moduleKey] && source[moduleKey][action];
        if (SCOPES.includes(value)) result[moduleKey][action] = value;
      });
    });
  });
  return result;
};

const clearCache = () => {
  cache.clear();
  permissionEpoch += 1;
};

const ensureRoleDefaults = async () => {
  const roles = Object.values(ROLES).filter((role) => role !== ROLES.ADMIN);
  const existing = await RolePermission.find({ role: { $in: roles } }).select('role').lean();
  const existingRoles = new Set(existing.map((doc) => doc.role));
  const missing = roles.filter((role) => !existingRoles.has(role));
  if (!missing.length) return;
  await Promise.all(missing.map((role) => RolePermission.updateOne(
    { role },
    { $setOnInsert: { role, grants: ROLE_DEFAULTS[role], version: 1 } },
    { upsert: true },
  )));
  clearCache();
};

const getRoleGrants = async (role) => {
  if (role === ROLES.ADMIN) return ROLE_DEFAULTS[ROLES.ADMIN];
  const doc = await RolePermission.findOne({ role }).lean();
  const base = ROLE_DEFAULTS[role] || emptyModules();
  return sanitizeGrants(mergeGrants(base, doc && doc.grants));
};

const getUserOverrides = async (userId) => {
  const doc = await UserPermission.findOne({ user: userId }).lean();
  return doc ? sanitizeOverrides(doc.grants) : null;
};

const fullAccess = () => {
  const grants = emptyModules();
  MODULE_KEYS.forEach((moduleKey) => {
    ACTIONS.forEach((action) => { grants[moduleKey][action] = 'all'; });
  });
  return grants;
};

const effectivePermissions = async (user) => {
  if (!user) return emptyModules();
  if (user.role === ROLES.ADMIN) return fullAccess();

  const stamp = `${user._id}:${user.permissionsUpdatedAt ? new Date(user.permissionsUpdatedAt).getTime() : 0}:${permissionEpoch}`;
  const key = String(user._id);
  const cached = cache.get(key);
  if (cached && cached.stamp === stamp && cached.expires > Date.now()) {
    return cached.grants;
  }

  const [roleGrants, overrides] = await Promise.all([
    getRoleGrants(user.role),
    getUserOverrides(user._id),
  ]);
  const grants = overrides ? mergeGrants(roleGrants, overrides) : roleGrants;

  cache.set(key, { stamp, grants, expires: Date.now() + CACHE_TTL_MS });
  return grants;
};

const getScope = (grants, moduleKey, action) => {
  if (!grants || !grants[moduleKey]) return 'none';
  const scope = grants[moduleKey][action];
  return SCOPES.includes(scope) ? scope : 'none';
};

const flattenPermissions = (grants) => {
  const list = [];
  MODULE_KEYS.forEach((moduleKey) => {
    ACTIONS.forEach((action) => {
      const scope = getScope(grants, moduleKey, action);
      if (scope !== 'none') list.push(`${moduleKey}.${action}:${scope}`);
    });
  });
  return list;
};

const diffGrants = (before, after) => {
  const changes = [];
  MODULE_KEYS.forEach((moduleKey) => {
    ACTIONS.forEach((action) => {
      const from = getScope(before, moduleKey, action);
      const to = getScope(after, moduleKey, action);
      if (from !== to) changes.push({ module: moduleKey, action, from, to });
    });
  });
  return changes;
};

module.exports = {
  sanitizeGrants,
  sanitizeOverrides,
  mergeGrants,
  clearCache,
  ensureRoleDefaults,
  getRoleGrants,
  getUserOverrides,
  effectivePermissions,
  getScope,
  fullAccess,
  flattenPermissions,
  diffGrants,
};
