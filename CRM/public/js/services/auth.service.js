angular.module('crmApp')

  .factory('auth', ['$http', '$rootScope', '$location', function ($http, $rootScope, $location) {
    const KEYS = {
      token: 'crm.token',
      user: 'crm.user',
      permissions: 'crm.permissions',
      list: 'crm.permissionList',
    };

    const read = (key, fallback) => {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (err) {
        return fallback;
      }
    };

    let token = window.localStorage.getItem(KEYS.token) || null;

    const svc = {
      user: read(KEYS.user, null),
      permissions: read(KEYS.permissions, {}),
      permissionList: read(KEYS.list, []),
      ready: false,
    };

    if (!token || !svc.user) {
      token = null;
      window.localStorage.removeItem(KEYS.token);
      window.localStorage.removeItem(KEYS.user);
      window.localStorage.removeItem(KEYS.permissions);
      window.localStorage.removeItem(KEYS.list);
    }

    const persist = () => {
      if (token) window.localStorage.setItem(KEYS.token, token);
      else window.localStorage.removeItem(KEYS.token);
      if (svc.user) window.localStorage.setItem(KEYS.user, JSON.stringify(svc.user));
      else window.localStorage.removeItem(KEYS.user);
      window.localStorage.setItem(KEYS.permissions, JSON.stringify(svc.permissions || {}));
      window.localStorage.setItem(KEYS.list, JSON.stringify(svc.permissionList || []));
    };

    const applyPayload = (payload, nextToken) => {
      if (nextToken) token = nextToken;
      svc.user = payload.user;
      svc.permissions = payload.permissions || {};
      svc.permissionList = payload.permissionList || [];
      persist();
    };

    svc.token = () => token;

    svc.isAuthenticated = () => Boolean(token && svc.user);

    svc.isAdmin = () => Boolean(svc.user && svc.user.role === 'admin');

    svc.scope = (moduleKey, action) => {
      if (!svc.user) return 'none';
      if (svc.user.role === 'admin') return 'all';
      const moduleGrants = svc.permissions && svc.permissions[moduleKey];
      const scope = moduleGrants && moduleGrants[action];
      return scope && scope !== 'none' ? scope : 'none';
    };

    svc.can = (moduleKey, action) => svc.scope(moduleKey, action) !== 'none';

    svc.hasAny = (action) => {
      if (!svc.user) return false;
      if (svc.user.role === 'admin') return true;
      const permissions = svc.permissions || {};
      return Object.keys(permissions).some((moduleKey) => {
        const grants = permissions[moduleKey] || {};
        if (action === 'search') return Object.keys(grants).some((key) => grants[key] !== 'none' && key === 'view');
        return grants[action] && grants[action] !== 'none';
      });
    };

    svc.login = (email, password) => $http
      .post('/api/auth/login', { email, password }, { silent: true, noLoader: false })
      .then((response) => {
        applyPayload(response.data, response.data.token);
        svc.ready = true;
        $rootScope.$broadcast('auth:changed', { login: true });
        return response.data;
      })
      .catch((rejection) => {
        const message = (rejection.data && (rejection.data.error || rejection.data.message))
          || (rejection.status === -1 ? 'Cannot reach the server. Please try again.' : 'Sign in failed');
        throw { status: rejection.status, message };
      });

    svc.refresh = () => {
      if (!token) return Promise.resolve(null);
      return $http.get('/api/auth/me', { silent: true, noLoader: true })
        .then((response) => {
          applyPayload(response.data);
          svc.ready = true;
          $rootScope.$broadcast('auth:refreshed');
          return response.data;
        })
        .catch((rejection) => {
          if (rejection.status === 401) svc.clearSession();
          throw rejection;
        });
    };

    svc.clearSession = () => {
      token = null;
      svc.user = null;
      svc.permissions = {};
      svc.permissionList = [];
      persist();
      $rootScope.$broadcast('auth:changed', { login: false });
    };

    svc.logout = () => {
      const done = () => {
        svc.clearSession();
        $location.path('/login');
      };
      if (!token) { done(); return; }
      $http.post('/api/auth/logout', {}, { silent: true, noLoader: true })
        .catch(angular.noop)
        .then(done);
    };

    svc.patchUser = (partial) => {
      svc.user = angular.extend({}, svc.user, partial || {});
      persist();
      $rootScope.$broadcast('auth:user', svc.user);
    };

    svc.setPermissions = (permissions, list) => {
      svc.permissions = permissions || {};
      if (list) svc.permissionList = list;
      persist();
    };

    return svc;
  }]);
