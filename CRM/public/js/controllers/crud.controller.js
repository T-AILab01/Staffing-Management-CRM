angular.module('crmApp')

  .controller('CrudController', ['$route', '$location', '$timeout', '$window', 'api', 'auth', 'toast', 'modal', 'lookup', 'moduleConfig', 'ui',
    function ($route, $location, $timeout, $window, api, auth, toast, modal, lookup, moduleConfig, ui) {
      const vm = this;
      const route = $route.current && $route.current.$$route;
      const key = route && route.moduleKey;

      vm.config = moduleConfig.get(key);
      vm.moduleKey = key;
      vm.singular = vm.config ? vm.config.title.replace(/s$/, '') : 'Record';
      vm.items = [];
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 20 };
      vm.pageList = [];
      vm.page = 1;
      vm.limit = 20;
      vm.q = $location.search().q || '';
      vm.filters = {};
      vm.loading = false;
      vm.error = '';
      vm.formOpen = false;
      vm.form = {};
      vm.editing = null;
      vm.formError = '';
      vm.saving = false;

      if (!vm.config) {
        vm.error = 'This module is not configured.';
        return;
      }

      vm.moduleKey = vm.config.moduleKey;
      vm.sort = vm.config.defaultSort || '-createdAt';
      vm.canCreate = auth.can(key, 'create');
      vm.canEdit = auth.can(key, 'edit');
      vm.canDelete = auth.can(key, 'delete');
      vm.scope = { view: auth.scope(key, 'view'), create: auth.scope(key, 'create'), edit: auth.scope(key, 'edit') };

      const notifyLookupChange = () => {
        const map = { candidates: 'candidates', jobs: 'jobs', clients: 'clients', teams: 'teams', employees: 'users', interviews: 'interviews' };
        if (map[key]) lookup.invalidate(map[key]);
        if (key === 'candidates' || key === 'jobs') lookup.invalidate('candidates');
      };

      const buildPages = () => {
        const total = vm.pagination.pages || 1;
        const current = vm.pagination.page || 1;
        const start = Math.max(1, Math.min(current - 2, total - 4));
        const end = Math.min(total, start + 4);
        const list = [];
        for (let i = start; i <= end; i += 1) list.push(i);
        vm.pageList = list;
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        const params = { page: vm.page, limit: vm.limit, sort: vm.sort };
        if (vm.q) params.q = vm.q;
        Object.keys(vm.filters).forEach((filterKey) => {
          if (vm.filters[filterKey]) params[filterKey] = vm.filters[filterKey];
        });
        api.get(vm.config.endpoint, params)
          .then((data) => {
            vm.items = data.items || [];
            vm.pagination = data.pagination || { page: 1, pages: 1, total: vm.items.length, limit: vm.limit };
            buildPages();
          })
          .catch((err) => {
            vm.error = err.message || 'Could not load records.';
            vm.items = [];
          })
          .then(() => { vm.loading = false; });
      };

      let searchTimer = null;
      vm.onSearchChange = () => {
        $timeout.cancel(searchTimer);
        searchTimer = $timeout(() => {
          vm.page = 1;
          vm.load();
        }, 320);
      };

      vm.applyFilters = () => {
        vm.page = 1;
        vm.load();
      };

      vm.clearFilters = () => {
        vm.filters = {};
        vm.q = '';
        vm.page = 1;
        vm.load();
      };

      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.load();
      };

      vm.sortBy = (column) => {
        if (!column.sort) return;
        vm.sort = vm.sort === `-${column.sort}` ? column.sort : `-${column.sort}`;
        vm.page = 1;
        vm.load();
      };

      vm.sortIcon = (column) => {
        if (!column.sort) return '';
        if (vm.sort === `-${column.sort}`) return 'bi-sort-down-alt';
        if (vm.sort === column.sort) return 'bi-sort-up-alt';
        return 'bi-arrow-down-up';
      };

      vm.cellValue = (column, item) => {
        if (column.value) {
          const value = column.value(item);
          return value === undefined || value === null || value === '' ? '—' : value;
        }
        const value = item[column.key];
        return value === undefined || value === null || value === '' ? '—' : value;
      };

      vm.cellSub = (column, item) => (column.sub ? column.sub(item) : '');
      vm.cellHref = (column, item) => (column.href ? column.href(item) : '');
      vm.cellBadge = (column, item) => (column.badgeClass ? column.badgeClass(item) : '');

      vm.displayDate = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      };

      vm.displayDateTime = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      };

      vm.formatCell = (column, item) => {
        if (column.type === 'date') return vm.displayDate(item[column.key]);
        if (column.type === 'datetime') return vm.displayDateTime(item[column.key]);
        if (column.type === 'number') {
          const value = item[column.key];
          return value === undefined || value === null ? '—' : Number(value).toLocaleString();
        }
        return vm.cellValue(column, item);
      };

      // Maps a lookup option source to the module whose view permission gates it.
      // Prevents firing requests (e.g. /clients) for a user who cannot view that
      // module — which would otherwise return 403 on pages like Jobs.
      const OPTION_MODULE = {
        users: 'employees',
        teamLeaders: 'employees',
        teams: 'teams',
        clients: 'clients',
        jobs: 'jobs',
        candidates: 'candidates',
        interviews: 'interviews',
      };
      const canLoadOption = (optionKey) => {
        const moduleKeyForOption = OPTION_MODULE[optionKey];
        return !moduleKeyForOption || auth.isAdmin() || auth.can(moduleKeyForOption, 'view');
      };

      const loadOptions = () => {
        const pending = {};
        const ensure = (optionKey) => {
          if (!canLoadOption(optionKey)) return Promise.resolve([]);
          if (!pending[optionKey]) {
            pending[optionKey] = lookup.options(optionKey).catch(() => []);
          }
          return pending[optionKey];
        };
        (vm.config.filters || []).forEach((filter) => {
          if (filter.optionsKey) ensure(filter.optionsKey).then((options) => { filter.options = options; });
        });
        (vm.config.fields || []).forEach((field) => {
          if (field.optionsKey) ensure(field.optionsKey).then((options) => { field.options = options; });
        });
      };

      const fieldVisible = (field) => {
        const action = vm.editing ? 'edit' : 'create';
        if (field.visibleIf && field.visibleIf !== action) return false;
        if (field.adminOnly && !auth.isAdmin()) return false;
        if (field.editAdminOnly && action === 'edit' && !auth.isAdmin()) return false;
        const scope = auth.scope(key, action === 'edit' ? 'edit' : 'create');
        if (field.allScopeOnly && scope !== 'all' && !auth.isAdmin()) return false;
        if (field.hideUnlessScope && !field.hideUnlessScope.includes(scope) && !auth.isAdmin()) return false;
        return true;
      };
      vm.fieldVisible = fieldVisible;

      vm.visibleFields = () => (vm.config.fields || []).filter(fieldVisible);

      const defaults = () => {
        const form = {};
        (vm.config.fields || []).forEach((field) => {
          form[field.key] = field.type === 'checkbox' ? false : field.type === 'multiselect' ? [] : '';
        });
        Object.keys(vm.config.defaults || {}).forEach((fieldKey) => {
          const value = vm.config.defaults[fieldKey];
          form[fieldKey] = typeof value === 'function' ? value() : value;
        });
        (vm.config.fields || []).forEach((field) => {
          if (field.type === 'date' && form[field.key]) form[field.key] = ui.inputDate(form[field.key]);
          if (field.type === 'datetime' && form[field.key]) form[field.key] = ui.inputDateTime(form[field.key]);
        });
        return form;
      };

      const toFormValue = (field, item) => {
        const raw = item[field.key];
        if (field.type === 'date') return ui.inputDate(raw);
        if (field.type === 'datetime') return ui.inputDateTime(raw);
        if (field.type === 'tags') return (raw || []).join(', ');
        if (field.type === 'multiselect') return (raw || []).map((entry) => (entry && entry._id ? entry._id : entry));
        if (field.type === 'checkbox') return Boolean(raw);
        if (raw && typeof raw === 'object' && raw._id) return raw._id;
        return raw === undefined || raw === null ? '' : raw;
      };

      vm.openCreate = () => {
        if (!vm.canCreate) { toast.warning('You do not have permission to create records here.'); return; }
        vm.editing = null;
        vm.form = defaults();
        vm.formError = '';
        vm.formOpen = true;
        $window.scrollTo(0, 0);
      };

      vm.openEdit = (item) => {
        if (!vm.canEdit) { toast.warning('You do not have permission to edit records here.'); return; }
        vm.editing = item;
        const form = defaults();
        (vm.config.fields || []).forEach((field) => {
          form[field.key] = toFormValue(field, item);
        });
        vm.form = form;
        vm.formError = '';
        vm.formOpen = true;
        $window.scrollTo(0, 0);
      };

      vm.closeForm = () => {
        vm.formOpen = false;
        vm.editing = null;
        vm.form = {};
        vm.formError = '';
      };

      const buildPayload = () => {
        const payload = {};
        const editing = Boolean(vm.editing);
        vm.visibleFields().forEach((field) => {
          const value = vm.form[field.key];
          if (field.type === 'password' && editing && !value) return;
          if (field.type === 'datetime') { payload[field.key] = value ? ui.fromDateTimeInput(value) : null; return; }
          if (field.type === 'date') { payload[field.key] = value ? ui.toDateInput(value) : null; return; }
          if (field.type === 'tags') {
            payload[field.key] = String(value || '').split(',').map((part) => part.trim()).filter(Boolean);
            return;
          }
          if (field.type === 'multiselect') { payload[field.key] = value || []; return; }
          if (field.type === 'number') {
            payload[field.key] = value === '' || value === null || value === undefined ? null : Number(value);
            return;
          }
          if (field.type === 'checkbox') { payload[field.key] = Boolean(value); return; }
          if (field.type === 'select') { payload[field.key] = value || null; return; }
          payload[field.key] = value === undefined ? null : value;
        });
        return payload;
      };

      vm.save = () => {
        if (vm.saving) return;
        vm.formError = '';
        const editing = Boolean(vm.editing);
        const missing = vm.visibleFields().filter((field) => {
          const required = field.required || (!editing && field.requiredOnCreate);
          if (!required) return false;
          const value = vm.form[field.key];
          return value === undefined || value === null || value === '';
        });
        if (missing.length) {
          vm.formError = `Please fill in: ${missing.map((field) => field.label).join(', ')}.`;
          return;
        }

        const payload = buildPayload();
        vm.saving = true;
        const request = editing
          ? api.put(`${vm.config.endpoint}/${vm.editing._id}`, payload)
          : api.post(vm.config.endpoint, payload);

        request
          .then(() => {
            toast.success(`${vm.config.title} ${editing ? 'updated' : 'created'} successfully.`);
            notifyLookupChange();
            vm.closeForm();
            vm.load();
          })
          .catch((err) => {
            vm.formError = err.message || 'Could not save this record.';
          })
          .then(() => { vm.saving = false; });
      };

      vm.remove = (item) => {
        if (!vm.canDelete) { toast.warning('You do not have permission to delete records here.'); return; }
        const message = vm.config.deleteMessage ? vm.config.deleteMessage(item) : 'This action cannot be undone.';
        modal.confirm({
          title: `Delete ${vm.config.title.replace(/s$/, '')}`,
          message,
          confirmText: 'Delete',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`${vm.config.endpoint}/${item._id}`)
            .then(() => {
              toast.success('Record removed.');
              notifyLookupChange();
              if (vm.items.length === 1 && vm.page > 1) vm.page -= 1;
              vm.load();
            })
            .catch(angular.noop);
        });
      };

      vm.actionVisible = (action, item) => {
        if (action.permission && !auth.can(key, action.permission)) return false;
        if (action.show && !action.show(item)) return false;
        return true;
      };

      const assign = (item) => {
        lookup.options('users').then((options) => modal.confirm({
          title: 'Assign record',
          subtitle: 'Choose the person responsible for this record.',
          kind: 'select',
          label: 'Assign to',
          options: options.map((option) => ({ _id: option.value, label: option.label })),
          confirmText: 'Assign',
        })).then((userId) => {
          if (!userId) return;
          api.post(`${vm.config.endpoint}/${item._id}/assign`, { assignedTo: userId })
            .then(() => { toast.success('Assigned successfully.'); vm.load(); })
            .catch(angular.noop);
        }).catch(angular.noop);
      };

      const approve = (item) => {
        modal.confirm({
          title: 'Approve request',
          subtitle: 'Optional remarks are recorded with the approval.',
          kind: 'textarea',
          label: 'Comment (optional)',
          confirmText: 'Approve',
        }).then((comment) => {
          if (comment === null) return;
          api.post(`${vm.config.endpoint}/${item._id}/approve`, { comment: comment || undefined })
            .then(() => { toast.success('Request approved.'); vm.load(); })
            .catch(angular.noop);
        });
      };

      const reasonAction = (item, path, title, confirmText) => {
        modal.confirm({
          title,
          subtitle: 'A reason is required and will be shared with the employee.',
          kind: 'textarea',
          label: 'Reason',
          confirmText,
          danger: true,
        }).then((reason) => {
          if (reason === null) return;
          if (!String(reason).trim()) { toast.warning('A reason is required.'); return; }
          api.post(`${vm.config.endpoint}/${item._id}/${path}`, { reason: String(reason).trim() })
            .then(() => { toast.success('Decision recorded.'); vm.load(); })
            .catch(angular.noop);
        });
      };

      const confirmAction = (item, path, title, message, confirmText) => {
        modal.confirm({ title, message, confirmText }).then((confirmed) => {
          if (!confirmed) return;
          api.post(`${vm.config.endpoint}/${item._id}/${path}`)
            .then(() => { toast.success('Done.'); vm.load(); })
            .catch(angular.noop);
        });
      };

      vm.runAction = (action, item) => {
        switch (action.key) {
          case 'view':
            $location.path(`/candidates/${item._id}`);
            break;
          case 'assign':
            assign(item);
            break;
          case 'approve':
            approve(item);
            break;
          case 'reject':
            reasonAction(item, 'reject', 'Reject request', 'Reject');
            break;
          case 'cancel':
            confirmAction(item, 'cancel', 'Cancel leave', 'Cancel this leave request?', 'Cancel leave');
            break;
          case 'complete':
            confirmAction(item, 'complete', 'Complete follow-up', 'Mark this follow-up as completed?', 'Complete');
            break;
          default:
            break;
        }
      };

      loadOptions();
      vm.load();
    }]);
