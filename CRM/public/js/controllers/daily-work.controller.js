angular.module('crmApp')

  .controller('DailyWorkController', ['api', 'auth', 'toast', 'modal', 'lookup', 'ui',
    function (api, auth, toast, modal, lookup, ui) {
      const vm = this;

      vm.viewScope = auth.scope('dailyWork', 'view');
      vm.createScope = auth.scope('dailyWork', 'create');
      vm.canCreate = auth.can('dailyWork', 'create');
      vm.canEdit = auth.can('dailyWork', 'edit');
      vm.canDelete = auth.can('dailyWork', 'delete');
      vm.canUpload = auth.can('dailyWork', 'upload');
      vm.canDownload = auth.can('dailyWork', 'download');
      vm.showEmployeeField = vm.createScope === 'all';
      vm.showEmployeeFilter = ['all', 'team'].includes(vm.viewScope);
      vm.showTeamFilter = vm.viewScope === 'all';

      vm.statuses = [
        { value: 'draft', label: 'Draft' },
        { value: 'submitted', label: 'Submitted' },
        { value: 'under_review', label: 'Under review' },
        { value: 'approved', label: 'Approved' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'correction_requested', label: 'Correction requested' },
      ];

      vm.periods = [
        { value: 'daily', label: 'Daily' },
        { value: 'weekly', label: 'Weekly' },
        { value: 'monthly', label: 'Monthly' },
      ];

      vm.filters = {
        from: ui.inputDate(ui.addDaysInput(-30)),
        to: ui.inputDate(ui.todayInput()),
        status: '',
        employee: '',
        team: '',
      };
      vm.summary = { period: 'monthly', date: ui.inputDate(ui.todayInput()), data: null, loading: false };
      vm.summaryCounts = [];
      vm.items = [];
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 20 };
      vm.page = 1;
      vm.limit = 20;
      vm.pages = [];
      vm.loading = true;
      vm.error = '';

      vm.todayEntry = null;
      vm.todayLoading = true;

      vm.detail = null;
      vm.detailLoading = false;

      vm.formOpen = false;
      vm.editing = null;
      vm.form = {};
      vm.formError = '';
      vm.saving = false;

      vm.users = [];
      vm.teams = [];

      vm.evidenceKind = 'file';
      vm.evidenceFile = null;
      vm.evidenceNote = '';
      vm.evidenceUrl = '';
      vm.uploading = false;

      const buildPages = () => {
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
        api.get('/daily-work', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.pagination = data.pagination || vm.pagination;
            buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load daily work.'; })
          .then(() => { vm.loading = false; });
      };

      vm.loadSummary = () => {
        vm.summary.loading = true;
        const params = { period: vm.summary.period, date: vm.summary.date };
        if (vm.filters.employee) params.employee = vm.filters.employee;
        api.get('/daily-work/summary', params)
          .then((data) => {
            vm.summary.data = data;
            vm.summaryCounts = Object.keys(data.counts || {})
              .map((status) => ({ status, label: ui.humanize(status), count: data.counts[status] }));
          })
          .catch(() => { vm.summary.data = null; })
          .then(() => { vm.summary.loading = false; });
      };

      vm.loadToday = () => {
        vm.todayLoading = true;
        api.get('/daily-work/my-history', { from: ui.todayInput(), to: ui.todayInput(), limit: 1 }, { silent: true })
          .then((data) => { vm.todayEntry = (data.items || [])[0] || null; })
          .catch(() => { vm.todayEntry = null; })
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

      vm.setPeriod = (period) => {
        vm.summary.period = period;
        vm.loadSummary();
      };

      vm.applyFilters = () => { vm.page = 1; vm.loadList(); vm.loadSummary(); };
      vm.clearFilters = () => {
        vm.filters = { from: ui.inputDate(ui.addDaysInput(-30)), to: ui.inputDate(ui.todayInput()), status: '', employee: '', team: '' };
        vm.page = 1;
        vm.loadList();
        vm.loadSummary();
      };
      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.loadList();
      };

      vm.openDetail = (item) => {
        vm.detailLoading = true;
        api.get(`/daily-work/${item._id}`)
          .then((data) => {
            vm.detail = data.item;
            vm.evidenceKind = 'file';
            vm.evidenceFile = null;
            vm.evidenceNote = '';
            vm.evidenceUrl = '';
          })
          .catch(angular.noop)
          .then(() => { vm.detailLoading = false; });
      };

      vm.closeDetail = () => { vm.detail = null; };

      vm.formTotal = () => Number(vm.form.companyApplications || 0) + Number(vm.form.easyApplyApplications || 0);

      vm.openCreate = (forDate) => {
        if (!vm.canCreate) { toast.warning('You cannot create daily work entries.'); return; }
        vm.editing = null;
        vm.form = {
          workDate: ui.inputDate(forDate || ui.todayInput()),
          employee: '',
          companyApplications: 0,
          easyApplyApplications: 0,
          notes: '',
          submit: false,
        };
        vm.formError = '';
        vm.formOpen = true;
      };

      const openEditEntry = (doc) => {
        vm.editing = doc;
        vm.form = {
          workDate: ui.inputDate(doc.workDate),
          employee: doc.employee && doc.employee._id ? doc.employee._id : doc.employee,
          companyApplications: doc.companyApplications,
          easyApplyApplications: doc.easyApplyApplications,
          notes: doc.notes || '',
          submit: false,
        };
        vm.formError = '';
        vm.formOpen = true;
      };
      vm.openEdit = openEditEntry;

      vm.closeForm = () => { vm.formOpen = false; vm.editing = null; vm.form = {}; vm.formError = ''; };

      vm.save = () => {
        if (vm.saving) return;
        if (!vm.form.workDate) { vm.formError = 'Choose the work date.'; return; }
        const payload = {
          workDate: ui.toDateInput(vm.form.workDate),
          companyApplications: Number(vm.form.companyApplications || 0),
          easyApplyApplications: Number(vm.form.easyApplyApplications || 0),
          notes: vm.form.notes,
        };
        if (vm.editing) {
          payload.changeNote = 'Updated daily counts';
        } else {
          payload.submit = Boolean(vm.form.submit);
          if (vm.showEmployeeField && vm.form.employee) payload.employee = vm.form.employee;
        }
        vm.formError = '';
        vm.saving = true;
        const request = vm.editing
          ? api.put(`/daily-work/${vm.editing._id}`, payload)
          : api.post('/daily-work', payload);
        request
          .then((data) => {
            toast.success(vm.editing ? 'Daily work updated.' : 'Daily work saved.');
            vm.closeForm();
            vm.loadList();
            vm.loadSummary();
            vm.loadToday();
            if (data && data.item) vm.openDetail(data.item);
          })
          .catch((err) => { vm.formError = err.message || 'Could not save daily work.'; })
          .then(() => { vm.saving = false; });
      };

      vm.submitEntry = (doc) => {
        const target = doc || vm.detail;
        if (!target) return;
        modal.confirm({
          title: 'Submit for review',
          message: 'Your team leader or Admin will review these numbers. You cannot edit the entry while it is under review.',
          confirmText: 'Submit',
        }).then((confirmed) => {
          if (!confirmed) return;
          api.post(`/daily-work/${target._id}/submit`, {})
            .then(() => {
              toast.success('Submitted for review.');
              vm.loadList();
              vm.loadSummary();
              vm.loadToday();
              vm.openDetail(target);
            })
            .catch(angular.noop);
        });
      };

      vm.removeEntry = (doc) => {
        const target = doc || vm.detail;
        if (!target) return;
        modal.confirm({
          title: 'Delete daily work',
          message: 'Delete this entry and all attached evidence? This cannot be undone.',
          confirmText: 'Delete',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/daily-work/${target._id}`)
            .then(() => {
              toast.success('Entry deleted.');
              if (vm.detail && vm.detail._id === target._id) vm.detail = null;
              vm.loadList();
              vm.loadSummary();
              vm.loadToday();
            })
            .catch(angular.noop);
        });
      };

      vm.canEditEntry = (doc) => {
        if (!doc) return false;
        if (vm.viewScope === 'all') return true;
        const owner = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
        return String(owner) === String(auth.user._id) && ['draft', 'correction_requested'].includes(doc.status);
      };

      vm.canSubmitEntry = (doc) => {
        if (!doc) return false;
        const owner = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
        const isOwner = String(owner) === String(auth.user._id);
        return (isOwner || vm.viewScope === 'all') && ['draft', 'correction_requested'].includes(doc.status) && vm.canEdit;
      };

      vm.canDeleteEntry = (doc) => {
        if (!doc) return false;
        if (!vm.canDelete) return false;
        if (vm.viewScope === 'all') return true;
        const owner = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
        return String(owner) === String(auth.user._id) && ['draft', 'correction_requested'].includes(doc.status);
      };

      vm.canAddEvidence = () => {
        const doc = vm.detail;
        if (!doc || !vm.canUpload) return false;
        const owner = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
        const isOwner = String(owner) === String(auth.user._id);
        if (vm.viewScope === 'all') return true;
        return isOwner && ['draft', 'submitted', 'under_review', 'correction_requested', 'rejected'].includes(doc.status);
      };

      vm.canRemoveEvidence = (evidence) => {
        if (!vm.detail || !vm.canEdit) return false;
        const owner = vm.detail.employee && vm.detail.employee._id ? vm.detail.employee._id : vm.detail.employee;
        const isOwner = String(owner) === String(auth.user._id);
        if (vm.viewScope === 'all') return true;
        return isOwner && vm.canAddEvidence() && evidence;
      };

      const reloadAll = () => {
        vm.loadList();
        vm.loadSummary();
        vm.loadToday();
        if (vm.detail) vm.openDetail(vm.detail);
      };

      vm.uploadEvidence = () => {
        if (!vm.detail) return;
        if (vm.evidenceKind === 'file' && !vm.evidenceFile) { toast.warning('Choose a file to upload.'); return; }
        if (vm.evidenceKind === 'note' && !String(vm.evidenceNote || '').trim()) { toast.warning('Write a note before attaching it.'); return; }
        if (vm.evidenceKind === 'url' && !/^https?:\/\//i.test(vm.evidenceUrl || '')) { toast.warning('Reference URL must start with http:// or https://'); return; }
        const data = new FormData();
        if (vm.evidenceKind === 'file') data.append('evidence', vm.evidenceFile);
        if (vm.evidenceKind === 'note') data.append('note', vm.evidenceNote);
        if (vm.evidenceKind === 'url') data.append('url', vm.evidenceUrl);
        vm.uploading = true;
        api.upload(`/daily-work/${vm.detail._id}/evidence`, data)
          .then((response) => {
            toast.success('Evidence attached.');
            vm.evidenceFile = null;
            vm.evidenceNote = '';
            vm.evidenceUrl = '';
            vm.detail = response.item || vm.detail;
            vm.openDetail(vm.detail);
            vm.loadList();
          })
          .catch(angular.noop)
          .then(() => { vm.uploading = false; });
      };

      vm.downloadEvidence = (evidence) => {
        if (!vm.detail || !evidence.storedName) return;
        api.download(`/daily-work/${vm.detail._id}/evidence/${evidence._id}/download`, null, evidence.originalName || 'evidence')
          .catch((err) => toast.error(err.message || 'Download failed.'));
      };

      vm.removeEvidence = (evidence) => {
        modal.confirm({
          title: 'Remove evidence',
          message: 'Delete this evidence item from the entry?',
          confirmText: 'Remove',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/daily-work/${vm.detail._id}/evidence/${evidence._id}`)
            .then(() => { toast.success('Evidence removed.'); vm.openDetail(vm.detail); })
            .catch(angular.noop);
        });
      };

      vm.evidenceIcon = (evidence) => {
        if (evidence.kind === 'note') return 'bi-journal-text';
        if (evidence.kind === 'url') return 'bi-link-45deg';
        if ((evidence.mimeType || '').indexOf('image/') === 0) return 'bi-file-earmark-image';
        return 'bi-file-earmark-pdf';
      };

      vm.statusLabel = ui.humanize;
      vm.dateLabel = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      };
      vm.dateTimeLabel = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      };
      vm.statusTone = ui.statusTone;
      vm.dotClass = (status) => ({ success: 'green', warning: 'amber', danger: 'red' }[ui.statusTone(status)] || 'gray');
      vm.percent = ui.percentClass;

      vm.loadOptions();
      vm.loadList();
      vm.loadSummary();
      vm.loadToday();
    }]);
