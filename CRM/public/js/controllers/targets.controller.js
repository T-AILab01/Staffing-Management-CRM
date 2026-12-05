angular.module('crmApp')

  .controller('TargetsController', ['api', 'auth', 'toast', 'modal', 'lookup', 'ui',
    function (api, auth, toast, modal, lookup, ui) {
      const vm = this;

      vm.viewScope = auth.scope('targets', 'view');
      vm.canCreate = auth.can('targets', 'create') && vm.viewScope !== 'own';
      vm.canEdit = auth.can('targets', 'edit') && vm.viewScope !== 'own';
      vm.canDelete = auth.can('targets', 'delete') && vm.viewScope !== 'own';
      vm.showEmployeeFilter = ['all', 'team'].includes(vm.viewScope);
      vm.showTeamFilter = vm.viewScope === 'all';
      vm.showSubjectFields = vm.viewScope !== 'own';

      vm.periods = [
        { value: 'daily', label: 'Daily' },
        { value: 'weekly', label: 'Weekly' },
        { value: 'monthly', label: 'Monthly' },
      ];

      vm.progress = {
        period: 'monthly',
        date: ui.inputDate(ui.todayInput()),
        employee: '',
        team: '',
        data: null,
        rows: [],
        range: null,
        loading: true,
        error: '',
      };
      vm.chartConfig = null;

      vm.filters = { period: '', scope: '', active: 'true', employee: '', team: '' };
      vm.items = [];
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 15 };
      vm.page = 1;
      vm.limit = 15;
      vm.pages = [];
      vm.loading = true;
      vm.error = '';

      vm.users = [];
      vm.teams = [];

      vm.formOpen = false;
      vm.editing = null;
      vm.form = {};
      vm.formError = '';
      vm.saving = false;

      const buildPages = () => {
        const total = vm.pagination.pages || 1;
        const current = vm.pagination.page || 1;
        const start = Math.max(1, Math.min(current - 2, total - 4));
        const end = Math.min(total, start + 4);
        vm.pages = [];
        for (let i = start; i <= end; i += 1) vm.pages.push(i);
      };

      const buildChart = () => {
        const rows = (vm.progress.rows || []).filter((row) => (row.target && row.target.totalTarget) || row.actual.total);
        if (!rows.length) { vm.chartConfig = null; return; }
        const labels = rows.map((row) => row.employee.name);
        vm.chartConfig = {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: 'Target',
                data: rows.map((row) => (row.target ? row.target.totalTarget : 0)),
                backgroundColor: 'rgba(148, 163, 184, .55)',
                borderRadius: 6,
                maxBarThickness: 34,
              },
              {
                label: 'Approved actual',
                data: rows.map((row) => row.actual.total),
                backgroundColor: ui.chartColors.brand,
                borderRadius: 6,
                maxBarThickness: 34,
              },
            ],
          },
          options: ui.baseChartOptions({
            plugins: { legend: { position: 'bottom', labels: { color: '#8fa0b5', usePointStyle: true, boxWidth: 8, padding: 14 } } },
          }),
        };
      };

      vm.loadProgress = () => {
        vm.progress.loading = true;
        vm.progress.error = '';
        const params = { period: vm.progress.period, date: vm.progress.date };
        if (vm.progress.employee) params.employee = vm.progress.employee;
        if (vm.progress.team) params.team = vm.progress.team;
        api.get('/targets/progress', params)
          .then((data) => {
            vm.progress.data = data;
            vm.progress.rows = data.rows || [];
            vm.progress.range = data.range;
            buildChart();
          })
          .catch((err) => { vm.progress.error = err.message || 'Could not load target progress.'; })
          .then(() => { vm.progress.loading = false; });
      };

      vm.loadList = () => {
        vm.loading = true;
        vm.error = '';
        const params = { page: vm.page, limit: vm.limit, sort: '-effectiveFrom' };
        Object.keys(vm.filters).forEach((key) => {
          if (vm.filters[key]) params[key] = vm.filters[key];
        });
        api.get('/targets', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.pagination = data.pagination || vm.pagination;
            buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load targets.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadOptions = () => {
        if (vm.showEmployeeFilter || vm.showSubjectFields) {
          lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
        }
        if (vm.showTeamFilter || vm.showSubjectFields) {
          lookup.options('teams').then((options) => { vm.teams = options; }).catch(angular.noop);
        }
      };

      vm.setPeriod = (period) => {
        vm.progress.period = period;
        vm.loadProgress();
      };

      vm.applyFilters = () => { vm.page = 1; vm.loadList(); };
      vm.clearFilters = () => {
        vm.filters = { period: '', scope: '', active: 'true', employee: '', team: '' };
        vm.page = 1;
        vm.loadList();
      };

      vm.applyProgress = () => { vm.loadProgress(); };
      vm.clearProgress = () => {
        vm.progress.employee = '';
        vm.progress.team = '';
        vm.loadProgress();
      };

      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.loadList();
      };

      const defaultForm = () => ({
        scope: 'employee',
        employee: '',
        team: '',
        period: 'monthly',
        companyTarget: 0,
        easyApplyTarget: 0,
        effectiveFrom: ui.inputDate(ui.todayInput()),
        effectiveTo: null,
        isActive: true,
        notes: '',
      });

      vm.openCreate = () => {
        if (!vm.canCreate) { toast.warning('You cannot create targets.'); return; }
        vm.editing = null;
        vm.form = defaultForm();
        vm.formError = '';
        vm.formOpen = true;
      };

      vm.openEdit = (target) => {
        if (!vm.canEdit) return;
        vm.editing = target;
        vm.form = {
          scope: target.scope,
          employee: target.employee && target.employee._id ? target.employee._id : target.employee || '',
          team: target.team && target.team._id ? target.team._id : target.team || '',
          period: target.period,
          companyTarget: target.companyTarget,
          easyApplyTarget: target.easyApplyTarget,
          effectiveFrom: ui.inputDate(target.effectiveFrom),
          effectiveTo: target.effectiveTo ? ui.inputDate(target.effectiveTo) : null,
          isActive: target.isActive !== false,
          notes: target.notes || '',
        };
        vm.formError = '';
        vm.formOpen = true;
      };

      vm.closeForm = () => { vm.formOpen = false; vm.editing = null; vm.form = {}; vm.formError = ''; };

      vm.formTotal = () => Number(vm.form.companyTarget || 0) + Number(vm.form.easyApplyTarget || 0);

      vm.save = () => {
        if (vm.saving) return;
        if (!vm.form.period) { vm.formError = 'Choose a target period.'; return; }
        if (!vm.form.effectiveFrom) { vm.formError = 'Choose an effective-from date.'; return; }
        if (vm.form.scope === 'employee' && !vm.form.employee) { vm.formError = 'Choose an employee.'; return; }
        if (vm.form.scope === 'team' && !vm.form.team) { vm.formError = 'Choose a team.'; return; }
        const payload = {
          scope: vm.form.scope,
          period: vm.form.period,
          companyTarget: Number(vm.form.companyTarget || 0),
          easyApplyTarget: Number(vm.form.easyApplyTarget || 0),
          effectiveFrom: ui.toDateInput(vm.form.effectiveFrom),
          effectiveTo: vm.form.effectiveTo ? ui.toDateInput(vm.form.effectiveTo) : null,
          isActive: Boolean(vm.form.isActive),
          notes: vm.form.notes,
          employee: vm.form.scope === 'employee' ? vm.form.employee : null,
          team: vm.form.scope === 'team' ? vm.form.team : null,
        };
        vm.formError = '';
        vm.saving = true;
        const request = vm.editing ? api.put(`/targets/${vm.editing._id}`, payload) : api.post('/targets', payload);
        request
          .then(() => {
            toast.success(vm.editing ? 'Target updated.' : 'Target created.');
            vm.closeForm();
            vm.loadList();
            vm.loadProgress();
          })
          .catch((err) => { vm.formError = err.message || 'Could not save the target.'; })
          .then(() => { vm.saving = false; });
      };

      vm.remove = (target) => {
        modal.confirm({
          title: 'Delete target',
          message: 'Delete this target? Attainment history for the period will no longer show it.',
          confirmText: 'Delete',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/targets/${target._id}`)
            .then(() => {
              toast.success('Target deleted.');
              vm.loadList();
              vm.loadProgress();
            })
            .catch(angular.noop);
        });
      };

      vm.periodLabel = ui.humanize;
      vm.scopeLabel = ui.humanize;
      vm.isExpired = (target) => Boolean(target.effectiveTo && new Date(target.effectiveTo) < new Date());
      vm.dateLabel = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Open-ended');
      vm.subjectLabel = (target) => {
        if (target.scope === 'team') return target.team ? target.team.name : 'Team';
        return target.employee ? target.employee.name : 'Employee';
      };
      vm.percent = ui.percentClass;

      vm.loadOptions();
      vm.loadProgress();
      vm.loadList();
    }]);
