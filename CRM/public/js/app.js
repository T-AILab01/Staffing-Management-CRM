angular.module('crmApp', ['ngRoute', 'ngSanitize'])

  .constant('APP_META', {
    name: 'Staffing CRM',
    version: '2.0.0',
  })

  .config(['$routeProvider', '$httpProvider', function ($routeProvider, $httpProvider) {
    $httpProvider.interceptors.push('authInterceptor');

    const crud = (path, moduleKey, title, eyebrow, accessModule, accessAction) => ({
      path,
      moduleKey,
      templateUrl: '/partials/crud.html',
      page: { title, eyebrow },
      controller: 'CrudController',
      controllerAs: 'vm',
      access: [{ module: accessModule || moduleKey, action: accessAction || 'view' }],
    });

    const pages = [
      { path: '/login', templateUrl: '/partials/login.html', page: { title: 'Sign in', eyebrow: 'Welcome back' }, controller: 'LoginController' },
      { path: '/dashboard', templateUrl: '/partials/dashboard.html', page: { title: 'Dashboard', eyebrow: 'Workspace overview' }, controller: 'DashboardController', access: [{ module: 'dashboard', action: 'view' }] },
      { path: '/daily-work', templateUrl: '/partials/daily-work.html', page: { title: 'Daily work', eyebrow: 'Productivity tracking' }, controller: 'DailyWorkController', access: [{ module: 'dailyWork', action: 'view' }] },
      { path: '/targets', templateUrl: '/partials/targets.html', page: { title: 'Targets', eyebrow: 'Goals & attainment' }, controller: 'TargetsController', access: [{ module: 'targets', action: 'view' }] },
      { path: '/reviews', templateUrl: '/partials/reviews.html', page: { title: 'Work review', eyebrow: 'Approval workflow' }, controller: 'ReviewsController', access: [{ module: 'reviews', action: 'view' }] },
      { path: '/productivity', templateUrl: '/partials/productivity.html', page: { title: 'Productivity', eyebrow: 'Performance analytics' }, controller: 'ProductivityController', access: [{ module: 'productivity', action: 'view' }] },
      crud('/employees', 'employees', 'Employees', 'People'),
      { path: '/employees/:id', redirectTo: '/employees' },
      crud('/teams', 'teams', 'Teams', 'People'),
      crud('/clients', 'clients', 'Clients', 'Recruitment'),
      crud('/jobs', 'jobs', 'Jobs', 'Recruitment'),
      crud('/candidates', 'candidates', 'Candidates', 'Recruitment'),
      { path: '/candidates/:id', templateUrl: '/partials/candidate-detail.html', page: { title: 'Candidate details', eyebrow: 'Recruitment' }, controller: 'CandidateDetailController', access: [{ module: 'candidates', action: 'view' }], moduleKey: 'candidates' },
      crud('/applications', 'applications', 'Applications', 'Recruitment'),
      crud('/interviews', 'interviews', 'Interviews', 'Recruitment'),
      crud('/feedback', 'feedback', 'Interview feedback', 'Recruitment'),
      { path: '/attendance', templateUrl: '/partials/attendance.html', page: { title: 'Attendance', eyebrow: 'People' }, controller: 'AttendanceController', access: [{ module: 'attendance', action: 'view' }] },
      crud('/leaves', 'leaves', 'Leaves', 'People'),
      crud('/marketing', 'marketing', 'Marketing', 'Growth'),
      crud('/followups', 'followups', 'Follow-ups', 'Growth'),
      crud('/support', 'support', 'Technical support', 'Operations'),
      { path: '/reports', templateUrl: '/partials/reports.html', page: { title: 'Reports', eyebrow: 'Analytics & export' }, controller: 'ReportsController', access: [{ module: 'reports', action: 'view' }] },
      { path: '/import-export', templateUrl: '/partials/import-export.html', page: { title: 'Excel import / export', eyebrow: 'Data tools' }, controller: 'ImportExportController', access: [{ module: 'importExport', action: 'import' }, { module: 'importExport', action: 'export' }] },
      { path: '/calendar', templateUrl: '/partials/calendar.html', page: { title: 'Calendar', eyebrow: 'Schedule' }, controller: 'CalendarController', access: [{ module: 'calendar', action: 'view' }] },
      { path: '/notifications', templateUrl: '/partials/notifications.html', page: { title: 'Notifications', eyebrow: 'Inbox' }, controller: 'NotificationsController', access: [{ module: 'notifications', action: 'view' }] },
      { path: '/audit-logs', templateUrl: '/partials/audit.html', page: { title: 'Audit logs', eyebrow: 'Security & compliance' }, controller: 'AuditController', access: [{ module: 'auditLogs', action: 'view' }] },
      { path: '/profile', templateUrl: '/partials/profile.html', page: { title: 'My profile', eyebrow: 'Account' }, controller: 'ProfileController' },
      { path: '/settings', templateUrl: '/partials/settings.html', page: { title: 'Settings', eyebrow: 'Organisation' }, controller: 'SettingsController', access: [{ module: 'settings', action: 'view' }] },
      { path: '/permissions', templateUrl: '/partials/permissions.html', page: { title: 'Permissions', eyebrow: 'Access control' }, controller: 'PermissionsController', access: [{ module: 'permissions', action: 'view' }] },
    ];

    pages.forEach((page) => {
      const route = {
        templateUrl: page.templateUrl,
        page: page.page,
        access: page.access || null,
        moduleKey: page.moduleKey || null,
        controller: page.controller,
        controllerAs: 'vm',
      };
      if (page.redirectTo) route.redirectTo = page.redirectTo;
      $routeProvider.when(page.path, route);
    });

    $routeProvider.otherwise({ redirectTo: '/dashboard' });
  }])

  .run(['$rootScope', '$location', '$route', 'auth', 'toast', function ($rootScope, $location, $route, auth, toast) {
    $rootScope.$on('$routeChangeStart', function (event, next) {
      const route = next && next.$$route;
      if (!route) return;
      const authed = auth.isAuthenticated();
      if (route.originalPath === '/login') {
        if (authed) {
          event.preventDefault();
          $location.path('/dashboard');
        }
        return;
      }
      if (!authed) {
        event.preventDefault();
        $location.path('/login');
        return;
      }
      const access = route.access;
      if (access && !access.some((item) => auth.can(item.module, item.action))) {
        event.preventDefault();
        toast.error('You do not have access to that page.');
        if ($location.path() !== '/dashboard') $location.path('/dashboard');
      }
    });
  }])

  .factory('ui', function () {
    const roleLabels = {
      admin: 'Admin',
      hr: 'HR',
      team_leader: 'Team Leader',
      employee: 'Employee',
    };

    const pad = (n) => String(n).padStart(2, '0');

    const toDateInput = (value) => {
      if (!value) return '';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    const toDateTimeInput = (value) => {
      if (!value) return '';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const fromDateTimeInput = (value) => {
      if (!value) return null;
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    };

    const inputDate = (value) => {
      const iso = toDateInput(value);
      if (!iso) return null;
      const parts = iso.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    };

    const inputDateTime = (value) => {
      if (!value) return null;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return null;
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
    };

    const todayInput = () => toDateInput(new Date());

    const addDaysInput = (days) => {
      const d = new Date();
      d.setDate(d.getDate() + days);
      return toDateInput(d);
    };

    const dateOffsetInput = (days) => addDaysInput(days);

    const humanize = (value) => String(value === undefined || value === null ? '' : value)
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const roleLabel = (value) => roleLabels[value] || humanize(value);

    const initials = (name) => String(name || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || '?';

    const timeAgo = (value) => {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      const seconds = Math.round((Date.now() - date.getTime()) / 1000);
      if (seconds < 45) return 'just now';
      if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
      if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
      if (seconds < 604800) return `${Math.round(seconds / 86400)}d ago`;
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const fileSize = (bytes) => {
      const n = Number(bytes || 0);
      if (n < 1024) return `${n} B`;
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
      return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    };

    const percentClass = (value) => {
      const n = Number(value || 0);
      if (n >= 100) return 'good';
      if (n >= 60) return 'warn';
      return 'bad';
    };

    const statusTone = (status) => {
      if (['approved', 'active', 'present', 'completed', 'hired', 'offer', 'resolved'].includes(status)) return 'success';
      if (['submitted', 'under_review', 'screening', 'interview', 'pending', 'in_progress', 'planned', 'on_hold', 'correction_requested'].includes(status)) return 'warning';
      if (['rejected', 'inactive', 'absent', 'cancelled', 'closed', 'withdrawn', 'no_show'].includes(status)) return 'danger';
      return 'info';
    };

    const shortDate = (value) => {
      if (!value) return '';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    };

    const chartColors = {
      brand: '#6366f1',
      teal: '#0d9488',
      green: '#16a34a',
      amber: '#f59e0b',
      red: '#ef4444',
      blue: '#0284c7',
      slate: '#94a3b8',
      violet: '#8b5cf6',
    };

    const baseChartOptions = (overrides) => {
      const base = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#8fa0b5', usePointStyle: true, boxWidth: 8, padding: 14 },
          },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, .92)',
            padding: 10,
            cornerRadius: 8,
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#8fa0b5', maxRotation: 0, autoSkip: true },
          },
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(148, 163, 184, .16)' },
            ticks: { color: '#8fa0b5', precision: 0 },
          },
        },
      };
      return angular.merge(base, overrides || {});
    };

    return {
      roleLabels,
      toDateInput,
      toDateTimeInput,
      fromDateTimeInput,
      inputDate,
      inputDateTime,
      todayInput,
      addDaysInput,
      dateOffsetInput,
      humanize,
      roleLabel,
      initials,
      timeAgo,
      fileSize,
      percentClass,
      statusTone,
      shortDate,
      chartColors,
      baseChartOptions,
    };
  })

  .filter('roleLabel', function () {
    const map = { admin: 'Admin', hr: 'HR', team_leader: 'Team Leader', employee: 'Employee' };
    return (input) => map[input] || input || '';
  })

  .filter('humanize', function () {
    return (input) => String(input === undefined || input === null ? '' : input)
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  })

  .filter('timeAgo', ['ui', function (ui) {
    return (input) => ui.timeAgo(input);
  }])

  .filter('fileSize', ['ui', function (ui) {
    return (input) => ui.fileSize(input);
  }]);
