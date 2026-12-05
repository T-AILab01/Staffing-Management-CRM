angular.module('crmApp')

  .controller('ReviewsController', ['api', 'auth', 'toast', 'modal', 'ui',
    function (api, auth, toast, modal, ui) {
      const vm = this;

      vm.canView = auth.can('reviews', 'view');
      vm.canApprove = auth.can('reviews', 'approve');
      vm.canReject = auth.can('reviews', 'reject');
      vm.canDownload = auth.can('dailyWork', 'download');
      vm.ownScope = auth.scope('reviews', 'view') === 'own';

      vm.filters = {
        status: '',
        employee: '',
        team: '',
        from: ui.inputDate(ui.addDaysInput(-30)),
        to: ui.inputDate(ui.todayInput()),
      };
      vm.items = [];
      vm.statusCounts = {};
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 20 };
      vm.page = 1;
      vm.limit = 20;
      vm.pages = [];
      vm.loading = true;
      vm.error = '';

      vm.detail = null;
      vm.detailLoading = false;
      vm.actionBusy = false;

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
        api.get('/reviews/queue', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.statusCounts = data.statusCounts || {};
            vm.pagination = data.pagination || vm.pagination;
            buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load the review queue.'; })
          .then(() => { vm.loading = false; });
      };

      vm.applyFilters = () => { vm.page = 1; vm.load(); };
      vm.clearFilters = () => {
        vm.filters = { status: '', employee: '', team: '', from: ui.inputDate(ui.addDaysInput(-30)), to: ui.inputDate(ui.todayInput()) };
        vm.page = 1;
        vm.load();
      };
      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.load();
      };
      vm.setStatus = (status) => {
        vm.filters.status = status || '';
        vm.applyFilters();
      };

      vm.openDetail = (item) => {
        vm.detailLoading = true;
        const base = item && item._id ? item : vm.detail;
        api.get(`/reviews/${item._id}/history`)
          .then((data) => {
            const detail = angular.extend({}, base || {}, data.item || {});
            ['employee', 'team'].forEach((key) => {
              if (detail[key] && !detail[key].name && base && base[key] && base[key].name) {
                detail[key] = base[key];
              }
            });
            vm.detail = detail;
          })
          .catch(angular.noop)
          .then(() => { vm.detailLoading = false; });
      };

      vm.closeDetail = () => { vm.detail = null; };

      const refreshAfterAction = (message) => {
        toast.success(message);
        vm.load();
        if (vm.detail) vm.openDetail(vm.detail);
      };

      vm.startReview = () => {
        if (!vm.detail || vm.actionBusy) return;
        vm.actionBusy = true;
        api.post(`/reviews/${vm.detail._id}/start`, {})
          .then(() => refreshAfterAction('Review started. The entry is now under review.'))
          .catch(angular.noop)
          .then(() => { vm.actionBusy = false; });
      };

      vm.approve = () => {
        if (!vm.detail || vm.actionBusy) return;
        modal.prompt({
          title: 'Approve daily work',
          message: 'Approve the submitted application counts? The employee will be notified.',
          label: 'Review comment (optional)',
          confirmText: 'Approve',
        }).then((comment) => {
          if (comment === null) return;
          vm.actionBusy = true;
          api.post(`/reviews/${vm.detail._id}/approve`, { comment })
            .then(() => refreshAfterAction('Daily work approved.'))
            .catch(angular.noop)
            .then(() => { vm.actionBusy = false; });
        });
      };

      const reasonAction = (kind) => {
        if (!vm.detail || vm.actionBusy) return;
        modal.confirm({
          title: kind === 'reject' ? 'Reject daily work' : 'Request correction',
          message: kind === 'reject'
            ? 'The employee will be notified with your reason. Rejected entries can be corrected and resubmitted.'
            : 'Ask the employee to fix their submission. The entry returns to their editable state.',
          label: 'Reason (required)',
          kind: 'textarea',
          placeholder: kind === 'reject' ? 'Why is this submission rejected?' : 'What needs to be corrected?',
          confirmText: kind === 'reject' ? 'Reject' : 'Request correction',
          danger: kind === 'reject',
        }).then((reason) => {
          if (!reason) return;
          if (!String(reason).trim()) { toast.warning('A reason is required.'); return; }
          vm.actionBusy = true;
          const path = kind === 'reject' ? 'reject' : 'request-correction';
          api.post(`/reviews/${vm.detail._id}/${path}`, { reason: String(reason).trim() })
            .then(() => refreshAfterAction(kind === 'reject' ? 'Daily work rejected.' : 'Correction requested.'))
            .catch(angular.noop)
            .then(() => { vm.actionBusy = false; });
        });
      };

      vm.reject = () => reasonAction('reject');
      vm.requestCorrection = () => reasonAction('correction');

      vm.downloadEvidence = (evidence) => {
        if (!vm.detail || !evidence.storedName) return;
        api.download(`/daily-work/${vm.detail._id}/evidence/${evidence._id}/download`, null, evidence.originalName || 'evidence')
          .catch((err) => toast.error(err.message || 'Download failed.'));
      };

      vm.evidenceIcon = (evidence) => {
        if (evidence.kind === 'note') return 'bi-journal-text';
        if (evidence.kind === 'url') return 'bi-link-45deg';
        if ((evidence.mimeType || '').indexOf('image/') === 0) return 'bi-file-earmark-image';
        return 'bi-file-earmark-pdf';
      };

      vm.isOwnReview = (entry) => entry && entry.employee && String(entry.employee._id) === String(auth.user._id) && auth.user.role !== 'admin';
      vm.canAct = () => vm.detail && !vm.isOwnReview(vm.detail);
      vm.statusLabel = ui.humanize;
      vm.statusTone = ui.statusTone;
      vm.dateLabel = (value) => {
        if (!value) return '—';
        return new Date(value).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      };
      vm.dateTimeLabel = (value) => {
        if (!value) return '—';
        return new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      };

      vm.statusTabs = [
        { value: '', label: 'Pending review (submitted + under review)' },
        { value: 'submitted', label: 'Submitted' },
        { value: 'under_review', label: 'Under review' },
        { value: 'approved', label: 'Approved' },
        { value: 'rejected', label: 'Rejected' },
        { value: 'correction_requested', label: 'Correction requested' },
      ];

      vm.load();
    }]);
