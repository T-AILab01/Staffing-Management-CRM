angular.module('crmApp')

  .controller('DashboardController', ['api', 'auth', 'toast', 'ui', function (api, auth, toast, ui) {
    const vm = this;

    vm.loading = true;
    vm.error = '';
    vm.data = null;
    vm.cards = [];
    vm.pipeline = [];
    vm.charts = { pipeline: null, productivity: null };

    const CARD_DEFS = [
      { key: 'employees', label: 'Active employees', icon: 'bi-people', tone: '', link: '/employees' },
      { key: 'teams', label: 'Teams', icon: 'bi-diagram-3', tone: 'teal', link: '/teams' },
      { key: 'clients', label: 'Clients', icon: 'bi-building', tone: 'blue', link: '/clients' },
      { key: 'openJobs', label: 'Open jobs', icon: 'bi-briefcase', tone: 'amber', link: '/jobs' },
      { key: 'candidates', label: 'Candidates', icon: 'bi-person-vcard', tone: '', link: '/candidates' },
      { key: 'applications', label: 'Applications', icon: 'bi-file-earmark-person', tone: 'green', link: '/applications' },
      { key: 'interviewsThisWeek', label: 'Interviews this week', icon: 'bi-camera-video', tone: 'blue', link: '/interviews' },
      { key: 'pendingLeaves', label: 'Pending leaves', icon: 'bi-calendar2-x', tone: 'amber', link: '/leaves' },
      { key: 'openTickets', label: 'Open tickets', icon: 'bi-life-preserver', tone: 'red', link: '/support' },
      { key: 'dueFollowUps', label: 'Follow-ups due', icon: 'bi-telephone-forward', tone: 'teal', link: '/followups' },
      { key: 'pendingReviews', label: 'Pending reviews', icon: 'bi-check2-square', tone: 'amber', link: '/reviews' },
      { key: 'approvedThisMonth', label: 'Approved this month', icon: 'bi-graph-up-arrow', tone: 'green', link: '/productivity', suffix: 'apps' },
    ];

    const STAGE_COLORS = {
      applied: '#0284c7',
      screening: '#f59e0b',
      interview: '#6366f1',
      offer: '#16a34a',
      hired: '#059669',
      rejected: '#ef4444',
      withdrawn: '#94a3b8',
    };

    vm.greeting = () => {
      const hour = new Date().getHours();
      if (hour < 12) return 'Good morning';
      if (hour < 18) return 'Good afternoon';
      return 'Good evening';
    };

    vm.today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

    vm.roleLabel = auth.user ? ui.roleLabel(auth.user.role) : '';

    const buildCards = () => {
      vm.cards = CARD_DEFS
        .filter((def) => vm.data.cards[def.key] !== null && vm.data.cards[def.key] !== undefined)
        .map((def) => ({ ...def, value: vm.data.cards[def.key] }));
    };

    const buildCharts = () => {
      const pipeline = vm.data.pipeline || {};
      vm.pipeline = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn']
        .filter((stage) => pipeline[stage])
        .map((stage) => ({
          key: stage,
          label: ui.humanize(stage),
          count: pipeline[stage],
          color: STAGE_COLORS[stage],
        }));

      if (vm.pipeline.length) {
        vm.charts.pipeline = {
          type: 'doughnut',
          data: {
            labels: vm.pipeline.map((row) => row.label),
            datasets: [{
              data: vm.pipeline.map((row) => row.count),
              backgroundColor: vm.pipeline.map((row) => row.color),
              borderWidth: 0,
              hoverOffset: 6,
            }],
          },
          options: ui.baseChartOptions({
            cutout: '66%',
            scales: {},
            plugins: { legend: { display: false } },
          }),
        };
      } else {
        vm.charts.pipeline = null;
      }

      const productivity = vm.data.productivity;
      if (productivity && productivity.timeseries && productivity.timeseries.length) {
        const series = productivity.timeseries;
        vm.charts.productivity = {
          type: 'line',
          data: {
            labels: series.map((row) => (row.key || '').slice(-5)),
            datasets: [
              {
                label: 'Company applications',
                data: series.map((row) => row.company),
                borderColor: ui.chartColors.brand,
                backgroundColor: 'rgba(99, 102, 241, .14)',
                fill: true,
                tension: .35,
                pointRadius: 2,
                borderWidth: 2,
              },
              {
                label: 'Easy apply',
                data: series.map((row) => row.easyApply),
                borderColor: ui.chartColors.teal,
                backgroundColor: 'rgba(13, 148, 136, .12)',
                fill: true,
                tension: .35,
                pointRadius: 2,
                borderWidth: 2,
              },
            ],
          },
          options: ui.baseChartOptions(),
        };
      } else {
        vm.charts.productivity = null;
      }
    };

    vm.load = () => {
      vm.loading = true;
      vm.error = '';
      api.get('/dashboard')
        .then((data) => {
          vm.data = data;
          buildCards();
          buildCharts();
        })
        .catch((err) => {
          vm.error = err.message || 'Could not load the dashboard.';
        })
        .then(() => { vm.loading = false; });
    };

    vm.canCheckIn = ['own', 'all'].includes(auth.scope('attendance', 'create'));
    vm.canCheckOut = ['own', 'all'].includes(auth.scope('attendance', 'edit'));

    vm.checkIn = () => {
      api.post('/attendance/check-in')
        .then(() => { toast.success('Checked in. Have a productive day.'); vm.load(); })
        .catch(angular.noop);
    };

    vm.checkOut = () => {
      api.post('/attendance/check-out')
        .then(() => { toast.success('Checked out. See you tomorrow.'); vm.load(); })
        .catch(angular.noop);
    };

    vm.statusClass = (value) => ui.statusTone(value);

    vm.load();
  }]);
