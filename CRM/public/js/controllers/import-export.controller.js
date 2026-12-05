angular.module('crmApp')

  .controller('ImportExportController', ['api', 'auth', 'toast', 'ui',
    function (api, auth, toast, ui) {
      const vm = this;

      vm.canImport = auth.can('importExport', 'import');
      vm.canExport = auth.can('importExport', 'export');

      vm.entities = [
        { key: 'employees', label: 'Employees', icon: 'bi-people', hint: 'Name, email, password, role, team code.' },
        { key: 'candidates', label: 'Candidates', icon: 'bi-person-vcard', hint: 'Talent pool with skills, source and status.' },
        { key: 'clients', label: 'Clients', icon: 'bi-building', hint: 'Client contacts and companies.' },
        { key: 'jobs', label: 'Jobs', icon: 'bi-briefcase', hint: 'Open roles, client name, salary and closing date.' },
        { key: 'attendance', label: 'Attendance', icon: 'bi-calendar-check', hint: 'Employee email, date, status and check-in/out.' },
        { key: 'dailyWork', label: 'Daily work', icon: 'bi-clipboard-data', hint: 'Employee email, date and application counts.' },
      ];

      vm.files = {};
      vm.busy = {};
      vm.results = {};
      vm.downloading = {};

      vm.pickFile = (entity, files) => {
        vm.files[entity] = (files && files[0]) || null;
        vm.results[entity] = null;
      };

      vm.downloadTemplate = (entity) => {
        if (!vm.canImport) return;
        vm.downloading[entity] = true;
        api.download(`/import-export/templates/${entity}`, null, `${entity}-import-template.xlsx`)
          .catch((err) => toast.error(err.message || 'Could not download the template.'))
          .then(() => { vm.downloading[entity] = false; });
      };

      vm.exportEntity = (entity) => {
        if (!vm.canExport) return;
        vm.downloading[entity] = true;
        const stamp = ui.todayInput();
        api.download(`/import-export/export/${entity}`, null, `${entity}-export-${stamp}.xlsx`)
          .catch((err) => toast.error(err.message || 'Could not export that data.'))
          .then(() => { vm.downloading[entity] = false; });
      };

      vm.importEntity = (entity) => {
        if (!vm.canImport) return;
        const file = vm.files[entity];
        if (!file) { toast.warning('Choose an Excel (.xlsx) file first.'); return; }
        if (!/\.xlsx$/i.test(file.name)) { toast.warning('Only .xlsx Excel workbooks are supported.'); return; }
        const data = new FormData();
        data.append('file', file);
        vm.busy[entity] = true;
        vm.results[entity] = null;
        api.upload(`/import-export/import/${entity}`, data)
          .then((result) => {
            vm.results[entity] = result;
            vm.files[entity] = null;
            if (result.skipped) toast.warning(`${result.imported} imported, ${result.skipped} skipped. Review the row errors.`);
            else toast.success(`${result.imported} row(s) imported.`);
          })
          .catch(angular.noop)
          .then(() => { vm.busy[entity] = false; });
      };

      vm.clearResult = (entity) => { vm.results[entity] = null; };
    }]);
