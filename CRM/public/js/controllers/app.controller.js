angular.module('crmApp')

  .controller('AppController', ['$scope', '$rootScope', '$route', '$location', '$window', 'auth', 'nav', 'api', 'toast', 'modal', 'loading', 'ui',
    function ($scope, $rootScope, $route, $location, $window, auth, nav, api, toast, modal, loading, ui) {
      const vm = this;
      const THEME_KEY = 'crm.theme';
      const SIDEBAR_KEY = 'crm.sidebar';

      $scope.auth = auth;
      $scope.loading = loading;
      $scope.modal = modal;
      $scope.nav = nav;
      $scope.page = { title: 'Dashboard', eyebrow: '' };
      $scope.toasts = toast.toasts;

      $scope.shell = {
        collapsed: $window.localStorage.getItem(SIDEBAR_KEY) === 'collapsed',
        mobileOpen: false,
        notifOpen: false,
        userMenu: false,
        unread: 0,
        notifications: [],
        quickSearch: '',
      };

      const storedTheme = $window.localStorage.getItem(THEME_KEY);
      $scope.theme = storedTheme || (auth.user && auth.user.settings && auth.user.settings.theme) || 'light';

      const applyTheme = (theme) => {
        $scope.theme = theme === 'dark' ? 'dark' : 'light';
        $window.document.documentElement.setAttribute('data-theme', $scope.theme);
        $window.localStorage.setItem(THEME_KEY, $scope.theme);
        $rootScope.$broadcast('theme:changed');
      };
      applyTheme($scope.theme);

      $scope.$on('theme:set', (event, theme) => applyTheme(theme));

      $scope.toggleTheme = () => {
        const next = $scope.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        auth.patchUser({ settings: angular.extend({}, auth.user && auth.user.settings, { theme: next }) });
        api.put('/profile/preferences', { theme: next }, { silent: true, noLoader: true, noToast: true }).catch(angular.noop);
      };

      $scope.can = auth.can;
      $scope.hasAny = auth.hasAny;
      $scope.initials = ui.initials;
      $scope.dismissToast = toast.dismiss;

      $scope.toggleCollapse = () => {
        $scope.shell.collapsed = !$scope.shell.collapsed;
        $window.localStorage.setItem(SIDEBAR_KEY, $scope.shell.collapsed ? 'collapsed' : 'open');
      };

      $scope.isActive = (path) => {
        if (!path) return false;
        const current = $location.path();
        if (path === '/dashboard') return current === '/dashboard' || current === '/';
        return current === path || current.indexOf(`${path}/`) === 0;
      };

      const loadUnread = () => {
        if (!auth.isAuthenticated()) { $scope.shell.unread = 0; return; }
        api.get('/notifications/unread-count', null, { silent: true, noLoader: true })
          .then((data) => { $scope.shell.unread = data.unread || 0; })
          .catch(angular.noop);
      };

      const loadNotifications = () => {
        api.get('/notifications', { limit: 8 }, { silent: true, noLoader: true })
          .then((data) => {
            $scope.shell.notifications = data.items || [];
            $scope.shell.unread = data.unread || 0;
          })
          .catch(angular.noop);
      };

      $scope.toggleNotifications = () => {
        $scope.shell.notifOpen = !$scope.shell.notifOpen;
        $scope.shell.userMenu = false;
        if ($scope.shell.notifOpen) loadNotifications();
      };

      $scope.markAllRead = () => {
        api.put('/notifications/read-all', {}, { silent: true, noLoader: true })
          .then(() => {
            $scope.shell.unread = 0;
            const now = new Date().toISOString();
            $scope.shell.notifications.forEach((item) => { item.readAt = item.readAt || now; });
          })
          .catch(() => toast.error('Could not mark notifications as read.'));
      };

      $scope.openNotification = (notification) => {
        const go = () => {
          $scope.shell.notifOpen = false;
          if (notification.link) $location.url(String(notification.link).replace(/^#/, ''));
        };
        if (!notification.readAt) {
          api.put(`/notifications/${notification._id}/read`, {}, { silent: true, noLoader: true })
            .then(() => {
              notification.readAt = new Date().toISOString();
              $scope.shell.unread = Math.max(0, $scope.shell.unread - 1);
            })
            .catch(angular.noop)
            .then(go);
        } else {
          go();
        }
      };

      $scope.quickNav = (event) => {
        if (!event || event.keyCode !== 13) return;
        const term = String($scope.shell.quickSearch || '').trim();
        if (!term) return;
        const target = auth.can('candidates', 'view') ? '/candidates'
          : auth.can('employees', 'view') ? '/employees'
            : auth.can('jobs', 'view') ? '/jobs' : null;
        if (!target) { toast.warning('Search is not available for your role.'); return; }
        $location.path(target).search({ q: term });
        $scope.shell.quickSearch = '';
      };

      $scope.logout = () => {
        $scope.shell.userMenu = false;
        $scope.shell.notifOpen = false;
        auth.logout();
      };

      const rebuildNav = () => { nav.build(); };

      $scope.$on('$routeChangeSuccess', () => {
        const route = $route.current && $route.current.$$route;
        $scope.page = (route && route.page) || { title: '', eyebrow: '' };
        $scope.shell.notifOpen = false;
        $scope.shell.userMenu = false;
        $window.scrollTo(0, 0);
      });

      $scope.$on('auth:changed', (event, payload) => {
        rebuildNav();
        if (payload && payload.login) {
          loadUnread();
        } else {
          $scope.shell.unread = 0;
          $scope.shell.notifications = [];
          loading.reset();
        }
      });

      $scope.$on('auth:refreshed', () => {
        rebuildNav();
        if (auth.user && auth.user.settings && auth.user.settings.theme) applyTheme(auth.user.settings.theme);
      });

      $scope.$on('auth:user', () => {
        rebuildNav();
      });

      $scope.$on('notifications:changed', () => {
        loadUnread();
        if ($scope.shell.notifOpen) loadNotifications();
      });

      if (auth.isAuthenticated()) {
        auth.refresh().catch(angular.noop);
        loadUnread();
      }
    }]);
