angular.module('crmApp')

  .controller('SettingsController', ['api', 'auth', 'toast',
    function (api, auth, toast) {
      const vm = this;

      vm.canConfigure = auth.can('settings', 'configure');
      vm.loading = true;
      vm.error = '';
      vm.saving = false;
      vm.form = {};
      vm.saved = null;

      vm.workWeeks = [
        { value: 'mon-fri', label: 'Monday to Friday' },
        { value: 'mon-sat', label: 'Monday to Saturday' },
        { value: 'all', label: 'Every day' },
      ];

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        api.get('/settings')
          .then((data) => {
            vm.form = angular.copy(data.settings || {});
            vm.saved = angular.copy(data.settings || {});
          })
          .catch((err) => { vm.error = err.message || 'Could not load organisation settings.'; })
          .then(() => { vm.loading = false; });
      };

      vm.save = () => {
        if (!vm.canConfigure || vm.saving) return;
        if (!String(vm.form.companyName || '').trim()) { toast.warning('Company name is required.'); return; }
        vm.saving = true;
        api.put('/settings', {
          companyName: vm.form.companyName,
          defaultCurrency: vm.form.defaultCurrency,
          workWeek: vm.form.workWeek,
          timezone: vm.form.timezone,
          notificationsEnabled: Boolean(vm.form.notificationsEnabled),
          reviewSlaHours: Number(vm.form.reviewSlaHours || 48),
          evidenceDisclaimer: vm.form.evidenceDisclaimer,
        })
          .then((data) => {
            vm.form = angular.copy(data.settings);
            vm.saved = angular.copy(data.settings);
            toast.success('Organisation settings saved.');
          })
          .catch(angular.noop)
          .then(() => { vm.saving = false; });
      };

      vm.reset = () => {
        if (!vm.saved) return;
        vm.form = angular.copy(vm.saved);
        toast.info('Unsaved changes discarded.');
      };

      vm.load();
    }]);
