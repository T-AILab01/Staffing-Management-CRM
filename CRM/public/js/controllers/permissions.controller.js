angular.module('crmApp')

  .controller('PermissionsController', ['api', 'auth', 'toast', 'modal', 'lookup', 'ui',
    function (api, auth, toast, modal, lookup, ui) {
      const vm = this;

      vm.canConfigure = auth.can('permissions', 'configure');
      vm.loading = true;
      vm.error = '';
      vm.matrix = null;
      vm.moduleList = [];
      vm.roles = [];
      vm.activeRole = 'hr';
      vm.drafts = {};
      vm.moduleFilter = '';
      vm.savingRole = false;

      vm.overrideUsers = [];
      vm.selectedUserId = '';
      vm.overrideUser = null;
      vm.overrideDraft = {};
      vm.roleGrants = null;
      vm.effective = null;
      vm.locked = false;
      vm.overrideLoading = false;
      vm.overrideSaving = false;
      vm.overrideNote = '';

      vm.audit = [];
      vm.auditLoading = true;
      vm.auditFilter = '';

      const clone = (value) => JSON.parse(JSON.stringify(value || {}));

      const buildDraft = (grants) => {
        const draft = {};
        vm.moduleList.forEach((module) => {
          draft[module.key] = {};
          (vm.matrix.actions || []).forEach((action) => {
            draft[module.key][action] = (grants && grants[module.key] && grants[module.key][action]) || 'none';
          });
        });
        return draft;
      };

      const ensureDrafts = () => {
        vm.roles.forEach((role) => {
          if (!vm.drafts[role]) vm.drafts[role] = buildDraft(vm.matrix.roles[role]);
        });
      };

      vm.loadMatrix = () => {
        vm.loading = true;
        vm.error = '';
        api.get('/permissions/matrix')
          .then((data) => {
            vm.matrix = data;
            vm.moduleList = Object.keys(data.modules || {}).map((key) => ({ key, label: data.modules[key] }));
            vm.roles = Object.keys(data.roles || {});
            vm.drafts = {};
            if (!vm.roles.includes(vm.activeRole)) {
              vm.activeRole = vm.roles.find((role) => !(data.lockedRoles || []).includes(role)) || vm.roles[0];
            }
            ensureDrafts();
          })
          .catch((err) => { vm.error = err.message || 'Could not load permissions.'; })
          .then(() => { vm.loading = false; });
      };

      vm.isLocked = (role) => Boolean(vm.matrix && (vm.matrix.lockedRoles || []).includes(role));
      vm.roleLabel = (role) => (vm.matrix && vm.matrix.roleLabels && vm.matrix.roleLabels[role]) || ui.roleLabel(role);
      vm.selectRole = (role) => { vm.activeRole = role; };

      vm.scopeOptions = () => (vm.matrix ? vm.matrix.scopes : ['none', 'own', 'team', 'all']);
      vm.actionLabel = ui.humanize;

      const countChanges = (draft, original) => {
        let count = 0;
        vm.moduleList.forEach((module) => {
          (vm.matrix.actions || []).forEach((action) => {
            const next = draft[module.key][action];
            const before = (original[module.key] && original[module.key][action]) || 'none';
            if (next !== before) count += 1;
          });
        });
        return count;
      };

      vm.changeCount = () => {
        if (!vm.matrix || !vm.drafts[vm.activeRole]) return 0;
        return countChanges(vm.drafts[vm.activeRole], vm.matrix.roles[vm.activeRole]);
      };

      vm.resetRole = () => {
        if (!vm.matrix) return;
        vm.drafts[vm.activeRole] = buildDraft(vm.matrix.roles[vm.activeRole]);
        toast.info('Unsaved changes discarded.');
      };

      vm.saveRole = () => {
        if (!vm.canConfigure) { toast.warning('You cannot configure permissions.'); return; }
        if (vm.isLocked(vm.activeRole) || vm.savingRole) return;
        if (!vm.changeCount()) { toast.info('There are no changes to save.'); return; }
        modal.prompt({
          title: `Save ${vm.roleLabel(vm.activeRole)} permissions`,
          message: `${vm.changeCount()} permission change(s) will take effect for every ${vm.roleLabel(vm.activeRole)} user within seconds.`,
          label: 'Change note (optional, stored in the permission audit)',
          confirmText: 'Save permissions',
        }).then((note) => {
          if (note === null) return;
          vm.savingRole = true;
          api.put(`/permissions/roles/${vm.activeRole}`, { grants: vm.drafts[vm.activeRole], note: String(note || '').trim() || undefined })
            .then((data) => {
              vm.matrix.roles[vm.activeRole] = data.grants;
              vm.drafts[vm.activeRole] = buildDraft(data.grants);
              toast.success(`${vm.roleLabel(vm.activeRole)} permissions updated (${(data.changes || []).length} changes).`);
              auth.refresh().catch(angular.noop);
              vm.loadAudit();
            })
            .catch(angular.noop)
            .then(() => { vm.savingRole = false; });
        });
      };

      vm.loadUsers = () => {
        lookup.options('users')
          .then((options) => { vm.overrideUsers = options; })
          .catch(angular.noop);
      };

      vm.loadOverrideUser = () => {
        if (!vm.selectedUserId) { vm.overrideUser = null; return; }
        vm.overrideLoading = true;
        api.get(`/permissions/users/${vm.selectedUserId}`)
          .then((data) => {
            vm.overrideUser = data.user;
            vm.roleGrants = data.roleGrants;
            vm.effective = data.effective;
            vm.locked = data.locked;
            vm.overrideNote = '';
            const draft = {};
            vm.moduleList.forEach((module) => {
              draft[module.key] = {};
              (vm.matrix.actions || []).forEach((action) => {
                draft[module.key][action] = (data.overrides && data.overrides[module.key] && data.overrides[module.key][action]) || '';
              });
            });
            vm.overrideDraft = draft;
          })
          .catch((err) => { vm.overrideUser = null; toast.error(err.message || 'Could not load the user permissions.'); })
          .then(() => { vm.overrideLoading = false; });
      };

      vm.roleScope = (moduleKey, action) => {
        const grants = vm.roleGrants || {};
        return (grants[moduleKey] && grants[moduleKey][action]) || 'none';
      };

      vm.effectiveScope = (moduleKey, action) => {
        const grants = vm.effective || {};
        return (grants[moduleKey] && grants[moduleKey][action]) || 'none';
      };

      vm.isOverridden = (moduleKey, action) => Boolean(
        vm.overrideDraft[moduleKey] && vm.overrideDraft[moduleKey][action],
      );

      vm.overrideChangeCount = () => {
        if (!vm.overrideDraft) return 0;
        let count = 0;
        vm.moduleList.forEach((module) => {
          (vm.matrix.actions || []).forEach((action) => {
            if (vm.overrideDraft[module.key][action]) count += 1;
          });
        });
        return count;
      };

      vm.saveOverrides = () => {
        if (!vm.overrideUser || vm.locked || !vm.canConfigure || vm.overrideSaving) return;
        const grants = {};
        vm.moduleList.forEach((module) => {
          (vm.matrix.actions || []).forEach((action) => {
            const scope = vm.overrideDraft[module.key][action];
            if (scope) {
              grants[module.key] = grants[module.key] || {};
              grants[module.key][action] = scope;
            }
          });
        });
        vm.overrideSaving = true;
        api.put(`/permissions/users/${vm.overrideUser._id}`, { grants, note: vm.overrideNote || undefined })
          .then((data) => {
            toast.success(`Overrides saved for ${vm.overrideUser.name} (${(data.changes || []).length} effective changes).`);
            vm.loadOverrideUser();
            vm.loadAudit();
            if (String(vm.overrideUser._id) === String(auth.user._id)) auth.refresh().catch(angular.noop);
          })
          .catch(angular.noop)
          .then(() => { vm.overrideSaving = false; });
      };

      vm.resetOverrides = () => {
        if (!vm.overrideUser || vm.locked) return;
        modal.confirm({
          title: 'Reset individual permissions',
          message: `Remove every override for ${vm.overrideUser.name}? They will fall back to their role permissions.`,
          confirmText: 'Reset overrides',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/permissions/users/${vm.overrideUser._id}`)
            .then(() => {
              toast.success('Overrides removed. Role permissions now apply.');
              vm.loadOverrideUser();
              vm.loadAudit();
            })
            .catch(angular.noop);
        });
      };

      vm.loadAudit = () => {
        vm.auditLoading = true;
        const params = { limit: 15 };
        if (vm.auditFilter) params.targetType = vm.auditFilter;
        api.get('/permissions/audit', params)
          .then((data) => { vm.audit = data.items || []; })
          .catch(() => { vm.audit = []; })
          .then(() => { vm.auditLoading = false; });
      };

      vm.dateTimeLabel = (value) => {
        if (!value) return '—';
        return new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      };
      vm.scopeClass = (scope) => (scope === 'all' ? 'scope-all' : scope === 'none' ? 'scope-none' : '');

      vm.loadUsers();
      vm.loadMatrix();
      vm.loadAudit();
    }]);
