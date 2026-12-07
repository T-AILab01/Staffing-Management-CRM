angular.module('crmApp')

  .controller('AttendanceController', ['api', 'auth', 'toast', 'modal', 'lookup', 'ui', '$window',
    function (api, auth, toast, modal, lookup, ui, $window) {
      const vm = this;

      vm.loading = true;
      vm.error = '';
      vm.items = [];
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 20 };
      vm.page = 1;
      vm.limit = 20;
      vm.pages = [];
      vm.today = null;
      vm.todayLoading = true;

      vm.filters = {
        from: ui.inputDate(ui.addDaysInput(-30)),
        to: ui.inputDate(ui.todayInput()),
        status: '',
        employee: '',
        team: '',
      };

      vm.createScope = auth.scope('attendance', 'create');
      vm.editScope = auth.scope('attendance', 'edit');
      vm.canCreate = auth.can('attendance', 'create');
      vm.canEdit = auth.can('attendance', 'edit');
      vm.canDelete = auth.can('attendance', 'delete');
      vm.canCheckIn = ['own', 'all'].includes(vm.createScope);
      vm.canCheckOut = ['own', 'all'].includes(vm.editScope);
      vm.showEmployeeField = ['all', 'team'].includes(vm.createScope);
      vm.showEmployeeFilter = ['all', 'team'].includes(auth.scope('attendance', 'view'));
      vm.showTeamFilter = auth.scope('attendance', 'view') === 'all';

      vm.users = [];
      vm.teams = [];
      vm.statuses = [
        { value: 'present', label: 'Present' },
        { value: 'absent', label: 'Absent' },
        { value: 'half_day', label: 'Half day' },
        { value: 'late', label: 'Late' },
        { value: 'wfh', label: 'Work from home' },
        { value: 'leave', label: 'Leave' },
      ];

      vm.formOpen = false;
      vm.form = {};
      vm.editing = null;
      vm.formError = '';
      vm.saving = false;

      vm.buildPages = () => {
        const total = vm.pagination.pages || 1;
        const current = vm.pagination.page || 1;
        const start = Math.max(1, Math.min(current - 2, total - 4));
        const end = Math.min(total, start + 4);
        vm.pages = [];
        for (let i = start; i <= end; i += 1) vm.pages.push(i);
      };

      vm.loadList = () => {
        vm.loading = true;
        vm.error = '';
        const params = { page: vm.page, limit: vm.limit, sort: '-workDate' };
        Object.keys(vm.filters).forEach((filterKey) => {
          if (vm.filters[filterKey]) params[filterKey] = vm.filters[filterKey];
        });
        api.get('/attendance', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.pagination = data.pagination || vm.pagination;
            vm.buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load attendance.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadToday = () => {
        vm.todayLoading = true;
        api.get('/attendance/me/today', null, { silent: true })
          .then((data) => { vm.today = data.item; })
          .catch(angular.noop)
          .then(() => { vm.todayLoading = false; });
      };

      vm.loadOptions = () => {
        if (vm.showEmployeeField || vm.showEmployeeFilter) {
          lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
        }
        if (vm.showTeamFilter) {
          lookup.options('teams').then((options) => { vm.teams = options; }).catch(angular.noop);
        }
      };

      vm.applyFilters = () => { vm.page = 1; vm.loadList(); };
      vm.clearFilters = () => {
        vm.filters = { from: ui.inputDate(ui.addDaysInput(-30)), to: ui.inputDate(ui.todayInput()), status: '', employee: '', team: '' };
        vm.page = 1;
        vm.loadList();
      };
      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.loadList();
      };

      vm.checkIn = () => {
        api.post('/attendance/check-in')
          .then(() => { toast.success('Checked in successfully.'); vm.loadToday(); vm.loadList(); })
          .catch(angular.noop);
      };

      vm.checkOut = () => {
        api.post('/attendance/check-out')
          .then(() => { toast.success('Checked out successfully.'); vm.loadToday(); vm.loadList(); })
          .catch(angular.noop);
      };

      const timeValue = (date) => {
        if (!date) return '';
        const d = new Date(date);
        if (Number.isNaN(d.getTime())) return '';
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      };

      const combine = (date, time) => {
        if (!date || !time) return null;
        // AngularJS binds <input type="time"> to a Date object, while the model
        // is initialized with an 'HH:MM' string. Normalise both to 'HH:MM'.
        const hhmm = time instanceof Date
          ? `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`
          : String(time);
        const parsed = new Date(`${date}T${hhmm}:00`);
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
      };

      vm.openCreate = () => {
        vm.editing = null;
        vm.form = {
          employee: '',
          workDate: ui.inputDate(ui.todayInput()),
          status: 'present',
          checkInTime: '',
          checkOutTime: '',
          notes: '',
        };
        vm.formError = '';
        vm.formOpen = true;
      };

      vm.openEdit = (item) => {
        vm.editing = item;
        vm.form = {
          employee: item.employee && item.employee._id ? item.employee._id : item.employee,
          workDate: ui.inputDate(item.workDate),
          status: item.status,
          checkInTime: timeValue(item.checkIn),
          checkOutTime: timeValue(item.checkOut),
          notes: item.notes || '',
        };
        vm.formError = '';
        vm.formOpen = true;
      };

      vm.closeForm = () => { vm.formOpen = false; vm.editing = null; vm.form = {}; vm.formError = ''; };

      vm.save = () => {
        if (vm.saving) return;
        if (!vm.form.workDate) { vm.formError = 'Select the work date.'; return; }
        const workDate = ui.toDateInput(vm.form.workDate);
        const checkIn = combine(workDate, vm.form.checkInTime);
        const checkOut = combine(workDate, vm.form.checkOutTime);
        if (checkIn && checkOut && new Date(checkOut) <= new Date(checkIn)) {
          vm.formError = 'Check-out must be after check-in.';
          return;
        }
        vm.formError = '';
        vm.saving = true;
        const request = vm.editing
          ? api.put(`/attendance/${vm.editing._id}`, {
            status: vm.form.status,
            notes: vm.form.notes,
            checkIn,
            checkOut,
          })
          : api.post('/attendance', {
            employee: vm.form.employee || undefined,
            workDate,
            status: vm.form.status,
            notes: vm.form.notes,
            checkIn,
            checkOut,
          });
        request
          .then(() => {
            toast.success(vm.editing ? 'Attendance updated.' : 'Attendance recorded.');
            vm.closeForm();
            vm.loadList();
            vm.loadToday();
          })
          .catch((err) => { vm.formError = err.message || 'Could not save attendance.'; })
          .then(() => { vm.saving = false; });
      };

      vm.remove = (item) => {
        modal.confirm({
          title: 'Delete attendance record',
          message: `Delete attendance for ${vm.formatDate(item.workDate)}?`,
          confirmText: 'Delete',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/attendance/${item._id}`)
            .then(() => { toast.success('Attendance deleted.'); vm.loadList(); vm.loadToday(); })
            .catch(angular.noop);
        });
      };

      vm.formatDate = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      };
      vm.formatTime = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      };
      vm.workedLabel = (minutes) => {
        const value = Number(minutes || 0);
        if (!value) return '—';
        return `${Math.floor(value / 60)}h ${value % 60}m`;
      };
      vm.statusLabel = ui.humanize;

      vm.loadOptions();
      vm.loadToday();
      vm.loadList();
    }]);
