angular.module('crmApp')

  .controller('ProfileController', ['$rootScope', 'api', 'auth', 'toast', 'ui',
    function ($rootScope, api, auth, toast, ui) {
      const vm = this;

      vm.loading = true;
      vm.error = '';
      vm.profile = null;
      vm.teamDetails = null;
      vm.form = { name: '', phone: '', designation: '', theme: 'light', emailNotifications: true, dashboardDensity: 'comfortable' };
      vm.saving = false;

      vm.password = { currentPassword: '', newPassword: '', confirmPassword: '' };
      vm.passwordSaving = false;
      vm.passwordError = '';
      vm.showPassword = false;

      vm.permissionGroups = [];
      vm.directory = [];
      vm.canViewDirectory = auth.can('employees', 'view');

      const buildPermissionGroups = (list) => {
        const map = {};
        (list || []).forEach((entry) => {
          const match = /^(.+)\.([a-z]+):(.+)$/.exec(entry);
          if (!match) return;
          const [, moduleKey, action, scope] = match;
          map[moduleKey] = map[moduleKey] || [];
          map[moduleKey].push({ action, scope });
        });
        vm.permissionGroups = Object.keys(map).map((moduleKey) => ({
          moduleKey,
          label: ui.humanize(moduleKey),
          grants: map[moduleKey],
        }));
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        api.get('/profile')
          .then((data) => {
            vm.profile = data.user;
            vm.teamDetails = data.user.teamDetails;
            const settings = data.user.settings || {};
            vm.form = {
              name: data.user.name || '',
              phone: data.user.phone || '',
              designation: data.user.designation || '',
              theme: settings.theme || 'light',
              emailNotifications: settings.emailNotifications !== false,
              dashboardDensity: settings.dashboardDensity || 'comfortable',
            };
            buildPermissionGroups(data.permissionList);
            if (vm.canViewDirectory) {
              api.get('/profile/directory', null, { silent: true })
                .then((directory) => { vm.directory = directory.items || []; })
                .catch(angular.noop);
            }
          })
          .catch((err) => { vm.error = err.message || 'Could not load your profile.'; })
          .then(() => { vm.loading = false; });
      };

      vm.saveProfile = () => {
        if (vm.saving) return;
        if (!String(vm.form.name || '').trim()) { toast.warning('Name cannot be empty.'); return; }
        vm.saving = true;
        api.put('/profile', {
          name: vm.form.name,
          phone: vm.form.phone,
          designation: vm.form.designation,
          settings: {
            theme: vm.form.theme,
            emailNotifications: vm.form.emailNotifications,
            dashboardDensity: vm.form.dashboardDensity,
          },
        })
          .then((data) => {
            toast.success('Profile updated.');
            vm.profile = data.user;
            auth.patchUser(data.user);
            $rootScope.$broadcast('theme:set', (data.user.settings && data.user.settings.theme) || vm.form.theme);
          })
          .catch(angular.noop)
          .then(() => { vm.saving = false; });
      };

      vm.savePassword = () => {
        if (vm.passwordSaving) return;
        vm.passwordError = '';
        if (!vm.password.currentPassword) { vm.passwordError = 'Enter your current password.'; return; }
        if (String(vm.password.newPassword || '').length < 8) { vm.passwordError = 'The new password must be at least 8 characters.'; return; }
        if (vm.password.newPassword !== vm.password.confirmPassword) { vm.passwordError = 'The new passwords do not match.'; return; }
        vm.passwordSaving = true;
        api.put('/auth/password', { currentPassword: vm.password.currentPassword, newPassword: vm.password.newPassword })
          .then(() => {
            toast.success('Password changed.');
            vm.password = { currentPassword: '', newPassword: '', confirmPassword: '' };
          })
          .catch((err) => { vm.passwordError = err.message || 'Could not change your password.'; })
          .then(() => { vm.passwordSaving = false; });
      };

      vm.scopeLabel = (scope) => (scope === 'all' ? 'All' : scope === 'team' ? 'Team' : scope === 'own' ? 'Own' : 'None');
      vm.dateLabel = (value) => (value ? new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—');
      vm.roleLabel = ui.roleLabel;

      vm.load();
    }]);
