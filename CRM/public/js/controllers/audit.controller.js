angular.module('crmApp')

  .controller('AuditController', ['api', 'lookup', 'ui',
    function (api, lookup, ui) {
      const vm = this;

      vm.actions = ['login', 'logout', 'create', 'update', 'delete', 'assign', 'approve', 'reject', 'import', 'export', 'upload', 'download', 'configure', 'request_correction'];
      vm.moduleOptions = [
        { value: 'dashboard', label: 'Dashboard' },
        { value: 'employees', label: 'Employees' },
        { value: 'teams', label: 'Teams' },
        { value: 'clients', label: 'Clients' },
        { value: 'jobs', label: 'Jobs' },
        { value: 'candidates', label: 'Candidates' },
        { value: 'applications', label: 'Applications' },
        { value: 'interviews', label: 'Interviews' },
        { value: 'feedback', label: 'Interview feedback' },
        { value: 'attendance', label: 'Attendance' },
        { value: 'leaves', label: 'Leaves' },
        { value: 'marketing', label: 'Marketing' },
        { value: 'followups', label: 'Follow-ups' },
        { value: 'support', label: 'Technical support' },
        { value: 'dailyWork', label: 'Daily work' },
        { value: 'targets', label: 'Targets' },
        { value: 'reviews', label: 'Work review' },
        { value: 'productivity', label: 'Productivity' },
        { value: 'reports', label: 'Reports' },
        { value: 'importExport', label: 'Excel import / export' },
        { value: 'permissions', label: 'Permissions' },
        { value: 'settings', label: 'Settings' },
        { value: 'profile', label: 'Profile' },
        { value: 'auditLogs', label: 'Audit logs' },
      ];

      vm.filters = { module: '', action: '', actor: '', from: '', to: '', q: '' };
      vm.items = [];
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 25 };
      vm.page = 1;
      vm.limit = 25;
      vm.pages = [];
      vm.loading = true;
      vm.error = '';
      vm.users = [];
      vm.expanded = {};

      const buildPages = () => {
        const total = vm.pagination.pages || 1;
        const current = vm.pagination.page || 1;
        const start = Math.max(1, Math.min(current - 2, total - 4));
        const end = Math.min(total, start + 4);
        vm.pages = [];
        for (let i = start; i <= end; i += 1) vm.pages.push(i);
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        const params = { page: vm.page, limit: vm.limit };
        Object.keys(vm.filters).forEach((key) => {
          if (vm.filters[key]) params[key] = vm.filters[key];
        });
        api.get('/audit', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.pagination = data.pagination || vm.pagination;
            buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load audit logs.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadUsers = () => {
        lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
      };

      vm.applyFilters = () => { vm.page = 1; vm.load(); };
      vm.clearFilters = () => {
        vm.filters = { module: '', action: '', actor: '', from: '', to: '', q: '' };
        vm.page = 1;
        vm.load();
      };
      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.load();
      };

      vm.toggle = (item) => { vm.expanded[item._id] = !vm.expanded[item._id]; };

      vm.actionTone = (action) => {
        if (['delete', 'reject'].includes(action)) return 'danger';
        if (['approve', 'login'].includes(action)) return 'success';
        if (['create', 'update', 'configure', 'assign'].includes(action)) return 'warning';
        return 'info';
      };
      vm.dateTimeLabel = (value) => {
        if (!value) return '—';
        return new Date(value).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
      };
      vm.actionLabel = ui.humanize;

      vm.loadUsers();
      vm.load();
    }]);
