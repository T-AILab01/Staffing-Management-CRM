angular.module('crmApp')

  .controller('ProductivityController', ['api', 'auth', 'toast', 'lookup', 'ui',
    function (api, auth, toast, lookup, ui) {
      const vm = this;

      vm.viewScope = auth.scope('productivity', 'view');
      vm.isOwnScope = vm.viewScope === 'own';
      vm.showEmployeeFilter = !vm.isOwnScope;
      vm.showTeamFilter = vm.viewScope === 'all';

      vm.filters = {
        from: ui.inputDate(ui.addDaysInput(-29)),
        to: ui.inputDate(ui.todayInput()),
        groupBy: 'daily',
        period: 'monthly',
        employeeId: '',
        teamId: '',
      };
      vm.overview = null;
      vm.loading = true;
      vm.error = '';
      vm.users = [];
      vm.teams = [];
      vm.trendConfig = null;
      vm.employeeConfig = null;
      vm.teamConfig = null;
      vm.statusConfig = null;
      vm.statusRows = [];

      const chartTickColor = '#8fa0b5';

      const buildCharts = () => {
        const data = vm.overview;
        if (!data) return;

        const series = data.timeseries || [];
        vm.trendConfig = series.length ? {
          type: 'line',
          data: {
            labels: series.map((row) => row.key),
            datasets: [
              {
                label: 'Company applications',
                data: series.map((row) => row.company),
                borderColor: ui.chartColors.brand,
                backgroundColor: 'rgba(99, 102, 241, .16)',
                fill: true,
                tension: 0.35,
                pointRadius: 2,
              },
              {
                label: 'Easy apply',
                data: series.map((row) => row.easyApply),
                borderColor: ui.chartColors.teal,
                backgroundColor: 'rgba(13, 148, 136, .14)',
                fill: true,
                tension: 0.35,
                pointRadius: 2,
              },
              {
                label: 'Approved',
                data: series.map((row) => row.approved),
                borderColor: ui.chartColors.green,
                borderDash: [5, 4],
                tension: 0.35,
                pointRadius: 2,
                fill: false,
              },
            ],
          },
          options: ui.baseChartOptions(),
        } : null;

        const employees = (data.employees || []).slice(0, 12);
        vm.employeeConfig = employees.length ? {
          type: 'bar',
          data: {
            labels: employees.map((row) => row.employee.name),
            datasets: [
              {
                label: 'Approved',
                data: employees.map((row) => row.approvedTotal),
                backgroundColor: ui.chartColors.green,
                borderRadius: 6,
                maxBarThickness: 28,
              },
              {
                label: 'Awaiting review',
                data: employees.map((row) => row.pendingReview),
                backgroundColor: 'rgba(245, 158, 11, .8)',
                borderRadius: 6,
                maxBarThickness: 28,
              },
            ],
          },
          options: ui.baseChartOptions({ indexAxis: 'y' }),
        } : null;

        const teams = data.teams || [];
        vm.teamConfig = teams.length > 1 ? {
          type: 'bar',
          data: {
            labels: teams.map((row) => row.team.name),
            datasets: [
              {
                label: 'Approved total',
                data: teams.map((row) => row.approvedTotal),
                backgroundColor: ui.chartColors.violet,
                borderRadius: 6,
                maxBarThickness: 42,
              },
            ],
          },
          options: ui.baseChartOptions(),
        } : null;

        const statusEntries = Object.keys(data.statusCounts || {});
        vm.statusRows = statusEntries.map((status) => ({ status, label: ui.humanize(status), count: data.statusCounts[status] }));
        const statusColors = {
          approved: '#16a34a',
          submitted: '#f59e0b',
          under_review: '#f59e0b',
          rejected: '#ef4444',
          correction_requested: '#0284c7',
          draft: '#94a3b8',
        };
        vm.statusConfig = statusEntries.length ? {
          type: 'doughnut',
          data: {
            labels: statusEntries.map((status) => ui.humanize(status)),
            datasets: [{
              data: statusEntries.map((status) => data.statusCounts[status]),
              backgroundColor: statusEntries.map((status) => statusColors[status] || '#818cf8'),
              borderWidth: 0,
              hoverOffset: 6,
            }],
          },
          options: ui.baseChartOptions({
            cutout: '64%',
            scales: {},
            plugins: { legend: { position: 'bottom', labels: { color: chartTickColor, usePointStyle: true, boxWidth: 8, padding: 12 } } },
          }),
        } : null;
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        const params = { from: vm.filters.from, to: vm.filters.to, groupBy: vm.filters.groupBy, period: vm.filters.period };
        if (vm.filters.employeeId) params.employeeId = vm.filters.employeeId;
        if (vm.filters.teamId) params.teamId = vm.filters.teamId;
        const path = vm.isOwnScope ? '/productivity/me' : '/productivity/overview';
        api.get(path, params)
          .then((data) => {
            vm.overview = data;
            buildCharts();
          })
          .catch((err) => { vm.error = err.message || 'Could not load productivity analytics.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadOptions = () => {
        if (vm.showEmployeeFilter) lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
        if (vm.showTeamFilter) lookup.options('teams').then((options) => { vm.teams = options; }).catch(angular.noop);
      };

      vm.applyFilters = () => { vm.load(); };
      vm.clearFilters = () => {
        vm.filters = { from: ui.inputDate(ui.addDaysInput(-29)), to: ui.inputDate(ui.todayInput()), groupBy: 'daily', period: 'monthly', employeeId: '', teamId: '' };
        vm.load();
      };
      vm.setGroupBy = (groupBy) => { vm.filters.groupBy = groupBy; vm.load(); };

      vm.percent = ui.percentClass;
      vm.statusTone = ui.statusTone;
      vm.statusLabel = ui.humanize;
      vm.dateLabel = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—');
      vm.rangeLabel = () => (vm.overview && vm.overview.range ? `${vm.overview.range.from} → ${vm.overview.range.to}` : '');

      vm.loadOptions();
      vm.load();
    }]);
