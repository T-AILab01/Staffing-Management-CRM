angular.module('crmApp')

  .factory('loading', function () {
    const state = { count: 0, active: false };
    const sync = () => { state.active = state.count > 0; };
    return {
      state,
      start() { state.count += 1; sync(); },
      done() { state.count = Math.max(0, state.count - 1); sync(); },
      reset() { state.count = 0; sync(); },
    };
  })

  .factory('authInterceptor', ['$q', '$injector', function ($q, $injector) {
    return {
      request(config) {
        const auth = $injector.get('auth');
        if (auth.token()) {
          config.headers = config.headers || {};
          config.headers.Authorization = `Bearer ${auth.token()}`;
        }
        if (!config.noLoader) $injector.get('loading').start();
        return config;
      },
      response(response) {
        if (!response.config.noLoader) $injector.get('loading').done();
        return response;
      },
      responseError(rejection) {
        if (!rejection.config || !rejection.config.noLoader) $injector.get('loading').done();
        const config = rejection.config || {};
        const status = rejection.status;
        const data = rejection.data || {};
        const message = data.error || data.message || (status === -1 ? 'Cannot reach the server. Check your connection.' : 'Request failed');

        if (status === 401) {
          const auth = $injector.get('auth');
          const wasAuthed = auth.isAuthenticated();
          auth.clearSession();
          if (wasAuthed && !config.silent) {
            const toast = $injector.get('toast');
            const $location = $injector.get('$location');
            toast.warning('Your session has expired. Please sign in again.');
            if ($location.path() !== '/login') $location.path('/login');
          }
        } else if (!config.silent && !config.noToast) {
          $injector.get('toast').error(message);
        }

        return $q.reject({ status, message, data, config });
      },
    };
  }])

  .factory('api', ['$http', '$window', function ($http, $window) {
    const base = '/api';
    const url = (path) => `${base}${path}`;
    const pad = (value) => String(value).padStart(2, '0');

    // AngularJS date inputs store Date objects; the API expects plain YYYY-MM-DD filters.
    const cleanParams = (params) => {
      const out = {};
      Object.keys(params || {}).forEach((key) => {
        const value = params[key];
        if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
          out[key] = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
        } else {
          out[key] = value;
        }
      });
      return out;
    };

    const normalize = (rejection) => {
      const data = rejection && rejection.data;
      return {
        status: rejection && rejection.status,
        message: (data && (data.error || data.message)) || (rejection && rejection.message) || 'Request failed',
        data,
      };
    };

    const wrap = (promise) => promise
      .then((response) => response.data)
      .catch((rejection) => { throw normalize(rejection); });

    const api = {
      get(path, params, config) {
        return wrap($http.get(url(path), angular.extend({}, config, { params: cleanParams(params) })));
      },
      post(path, body, config) {
        return wrap($http.post(url(path), body || {}, config));
      },
      put(path, body, config) {
        return wrap($http.put(url(path), body || {}, config));
      },
      delete(path, config) {
        return wrap($http.delete(url(path), config));
      },
      upload(path, formData, config) {
        return wrap($http.post(url(path), formData, angular.extend({
          headers: { 'Content-Type': undefined },
          transformRequest: angular.identity,
        }, config)));
      },
      download(path, params, fallbackName) {
        return $http.get(url(path), { params: cleanParams(params), responseType: 'blob' })
          .then((response) => {
            const disposition = response.headers('content-disposition') || '';
            const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
            let name = fallbackName || 'download';
            if (match && match[1]) {
              try { name = decodeURIComponent(match[1]); } catch (err) { name = match[1]; }
            }
            const blob = new $window.Blob([response.data], {
              type: response.headers('content-type') || 'application/octet-stream',
            });
            const objectUrl = $window.URL.createObjectURL(blob);
            const anchor = $window.document.createElement('a');
            anchor.href = objectUrl;
            anchor.download = name;
            $window.document.body.appendChild(anchor);
            anchor.click();
            $window.document.body.removeChild(anchor);
            $window.setTimeout(() => $window.URL.revokeObjectURL(objectUrl), 2000);
            return { filename: name };
          })
          .catch((rejection) => {
            if (rejection && rejection.data instanceof $window.Blob) {
              return rejection.data.text().then((text) => {
                let parsed = {};
                try { parsed = JSON.parse(text); } catch (err) { parsed = {}; }
                throw { status: rejection.status, message: parsed.error || 'Download failed' };
              });
            }
            throw normalize(rejection);
          });
      },
    };

    return api;
  }]);
