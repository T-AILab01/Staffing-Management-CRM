angular.module('crmApp')

  .factory('nav', ['auth', function (auth) {
    const groups = [
      {
        label: 'Overview',
        items: [
          { label: 'Dashboard', path: '/dashboard', icon: 'bi-grid-1x2-fill', module: 'dashboard', action: 'view' },
          { label: 'Daily work', path: '/daily-work', icon: 'bi-clipboard2-check', module: 'dailyWork', action: 'view' },
          { label: 'Targets', path: '/targets', icon: 'bi-bullseye', module: 'targets', action: 'view' },
          { label: 'Work review', path: '/reviews', icon: 'bi-check2-square', module: 'reviews', action: 'view' },
          { label: 'Productivity', path: '/productivity', icon: 'bi-graph-up-arrow', module: 'productivity', action: 'view' },
        ],
      },
      {
        label: 'Recruitment',
        items: [
          { label: 'Clients', path: '/clients', icon: 'bi-building', module: 'clients', action: 'view' },
          { label: 'Jobs', path: '/jobs', icon: 'bi-briefcase', module: 'jobs', action: 'view' },
          { label: 'Candidates', path: '/candidates', icon: 'bi-person-vcard', module: 'candidates', action: 'view' },
          { label: 'Applications', path: '/applications', icon: 'bi-file-earmark-person', module: 'applications', action: 'view' },
          { label: 'Interviews', path: '/interviews', icon: 'bi-camera-video', module: 'interviews', action: 'view' },
          { label: 'Interview feedback', path: '/feedback', icon: 'bi-clipboard-check', module: 'feedback', action: 'view' },
        ],
      },
      {
        label: 'People',
        items: [
          { label: 'Employees', path: '/employees', icon: 'bi-people', module: 'employees', action: 'view' },
          { label: 'Teams', path: '/teams', icon: 'bi-diagram-3', module: 'teams', action: 'view' },
          { label: 'Attendance', path: '/attendance', icon: 'bi-calendar-check', module: 'attendance', action: 'view' },
          { label: 'Leaves', path: '/leaves', icon: 'bi-calendar2-x', module: 'leaves', action: 'view' },
        ],
      },
      {
        label: 'Growth',
        items: [
          { label: 'Marketing', path: '/marketing', icon: 'bi-megaphone', module: 'marketing', action: 'view' },
          { label: 'Follow-ups', path: '/followups', icon: 'bi-telephone-forward', module: 'followups', action: 'view' },
        ],
      },
      {
        label: 'Operations',
        items: [
          { label: 'Technical support', path: '/support', icon: 'bi-life-preserver', module: 'support', action: 'view' },
          { label: 'Calendar', path: '/calendar', icon: 'bi-calendar3', module: 'calendar', action: 'view' },
          { label: 'Reports', path: '/reports', icon: 'bi-file-earmark-bar-graph', module: 'reports', action: 'view' },
        ],
      },
      {
        label: 'Workspace',
        items: [
          { label: 'Notifications', path: '/notifications', icon: 'bi-bell', module: 'notifications', action: 'view' },
          { label: 'My profile', path: '/profile', icon: 'bi-person-circle' },
        ],
      },
      {
        label: 'Administration',
        items: [
          {
            label: 'Excel import / export',
            path: '/import-export',
            icon: 'bi-file-earmark-spreadsheet',
            visible: () => auth.can('importExport', 'import') || auth.can('importExport', 'export'),
          },
          { label: 'Permissions', path: '/permissions', icon: 'bi-shield-lock', module: 'permissions', action: 'view' },
          { label: 'Audit logs', path: '/audit-logs', icon: 'bi-journal-text', module: 'auditLogs', action: 'view' },
          { label: 'Settings', path: '/settings', icon: 'bi-sliders', module: 'settings', action: 'view' },
        ],
      },
    ];

    const canSee = (item) => {
      if (typeof item.visible === 'function') return item.visible();
      if (!item.module) return true;
      return auth.can(item.module, item.action || 'view');
    };

    const service = {
      groups: [],
      build() {
        service.groups = groups
          .map((group) => ({ label: group.label, items: group.items.filter(canSee) }))
          .filter((group) => group.items.length);
        return service.groups;
      },
    };

    service.build();
    return service;
  }]);
