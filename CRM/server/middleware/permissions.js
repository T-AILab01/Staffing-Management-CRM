const { forbidden, unauthorized } = require('../utils/errors');
const { effectivePermissions, getScope } = require('../services/permissionService');

const loadPermissions = async (req, res, next) => {
  try {
    if (!req.user) throw unauthorized();
    req.permissions = await effectivePermissions(req.user);
    next();
  } catch (err) {
    next(err);
  }
};

const requirePermission = (moduleKey, action) => async (req, res, next) => {
  try {
    if (!req.user) throw unauthorized();
    if (!req.permissions) req.permissions = await effectivePermissions(req.user);
    const scope = getScope(req.permissions, moduleKey, action);
    if (scope === 'none') {
      throw forbidden(`You do not have ${action} access to ${moduleKey}`);
    }
    req.permScope = scope;
    req.permModule = moduleKey;
    req.permAction = action;
    next();
  } catch (err) {
    next(err);
  }
};

const requireAnyPermission = (pairs) => async (req, res, next) => {
  try {
    if (!req.user) throw unauthorized();
    if (!req.permissions) req.permissions = await effectivePermissions(req.user);
    for (const [moduleKey, action] of pairs) {
      const scope = getScope(req.permissions, moduleKey, action);
      if (scope !== 'none') {
        req.permScope = scope;
        req.permModule = moduleKey;
        req.permAction = action;
        return next();
      }
    }
    throw forbidden();
  } catch (err) {
    next(err);
  }
};

module.exports = { loadPermissions, requirePermission, requireAnyPermission };
