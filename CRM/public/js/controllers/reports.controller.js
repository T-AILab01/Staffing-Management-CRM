angular.module('crmApp')

  .controller('ReportsController', ['api', 'auth', 'toast', 'lookup', 'ui',
    function (api, auth, toast, lookup, ui) {
      const vm = this;

      vm.viewScope = auth.scope('reports', 'view');
      vm.canExport = auth.can('reports', 'export');
      vm.canImport = auth.can('importExport', 'import');
      vm.showEmployeeFilter = vm.viewScope !== 'own';
      vm.showTeamFilter = vm.viewScope === 'all';

      vm.filters = {
        from: ui.inputDate(ui.addDaysInput(-29)),
        to: ui.inputDate(ui.todayInput()),
        groupBy: 'daily',
        period: 'monthly',
        status: '',
        employeeId: '',
        teamId: '',
      };
      vm.statuses = [
        { value: 'draft', label: 'Draft' },
        { value: 'submitted', label: 'Submitted' },
        { value: 'under_review', label: 'Under review' },
        { value: 'approved', label: 'Approved' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'correction_requested', label: 'Correction requested' },
      ];
      vm.overview = null;
      vm.loading = true;
      vm.error = '';
      vm.exporting = false;
      vm.users = [];
      vm.teams = [];
      vm.trendConfig = null;
      vm.employeeConfig = null;
      vm.statusRows = [];

      const buildCharts = () => {
        const data = vm.overview;
        if (!data) return;
        const series = data.timeseries || [];
        vm.trendConfig = series.length ? {
          type: 'line',
          data: {
            labels: series.map((row) => row.key),
            datasets: [
              { label: 'Company', data: series.map((row) => row.company), borderColor: ui.chartColors.brand, backgroundColor: 'rgba(99,102,241,.16)', fill: true, tension: 0.35, pointRadius: 2 },
              { label: 'Easy apply', data: series.map((row) => row.easyApply), borderColor: ui.chartColors.teal, backgroundColor: 'rgba(13,148,136,.14)', fill: true, tension: 0.35, pointRadius: 2 },
              { label: 'Approved', data: series.map((row) => row.approved), borderColor: ui.chartColors.green, tension: 0.35, pointRadius: 2, fill: false },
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
              { label: 'Total', data: employees.map((row) => row.total), backgroundColor: 'rgba(99,102,241,.75)', borderRadius: 6, maxBarThickness: 30 },
              { label: 'Approved', data: employees.map((row) => row.approvedTotal), backgroundColor: ui.chartColors.green, borderRadius: 6, maxBarThickness: 30 },
            ],
          },
          options: ui.baseChartOptions(),
        } : null;

        vm.statusRows = Object.keys(data.statusCounts || {}).map((status) => ({
          status,
          label: ui.humanize(status),
          count: data.statusCounts[status],
        }));
      };

      const params = () => {
        const query = { from: vm.filters.from, to: vm.filters.to, groupBy: vm.filters.groupBy, period: vm.filters.period };
        if (vm.filters.status) query.status = vm.filters.status;
        if (vm.filters.employeeId) query.employeeId = vm.filters.employeeId;
        if (vm.filters.teamId) query.teamId = vm.filters.teamId;
        return query;
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        api.get('/reports/summary', params())
          .then((data) => {
            vm.overview = data;
            buildCharts();
          })
          .catch((err) => { vm.error = err.message || 'Could not build the report.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadOptions = () => {
        if (vm.showEmployeeFilter) lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
        if (vm.showTeamFilter) lookup.options('teams').then((options) => { vm.teams = options; }).catch(angular.noop);
      };

      vm.applyFilters = () => { vm.load(); };
      vm.clearFilters = () => {
        vm.filters = { from: ui.inputDate(ui.addDaysInput(-29)), to: ui.inputDate(ui.todayInput()), groupBy: 'daily', period: 'monthly', status: '', employeeId: '', teamId: '' };
        vm.load();
      };
      vm.setGroupBy = (groupBy) => { vm.filters.groupBy = groupBy; vm.load(); };

      vm.exportReport = () => {
        if (!vm.canExport || vm.exporting) return;
        vm.exporting = true;
        api.download('/reports/export', params(), `productivity-report-${vm.filters.from}-${vm.filters.to}.xlsx`)
          .then(() => toast.success('Report exported to Excel.'))
          .catch((err) => toast.error(err.message || 'Export failed.'))
          .then(() => { vm.exporting = false; });
      };

      vm.percent = ui.percentClass;
      vm.statusTone = ui.statusTone;
      vm.statusLabel = ui.humanize;
      vm.dateLabel = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—');

      vm.loadOptions();
      vm.load();
    }]);
