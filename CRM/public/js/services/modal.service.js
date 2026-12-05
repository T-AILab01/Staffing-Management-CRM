angular.module('crmApp')

  .factory('modal', ['$q', function ($q) {
    let deferred = null;

    const state = {
      open: false,
      options: {},
      value: '',
      selectedId: '',
    };

    const finish = (result) => {
      const pending = deferred;
      deferred = null;
      state.open = false;
      state.options = {};
      state.value = '';
      state.selectedId = '';
      if (pending) pending.resolve(result);
    };

    const open = (options) => {
      if (deferred) finish(null);
      state.open = true;
      state.options = options || {};
      state.value = options && options.value !== undefined ? options.value : '';
      state.selectedId = (options && options.selectedId) || '';
      deferred = $q.defer();
      return deferred.promise;
    };

    return {
      state,
      confirm(options) {
        return open(angular.extend({ kind: 'confirm', confirmText: 'Confirm' }, options));
      },
      prompt(options) {
        return open(angular.extend({ kind: 'text' }, options));
      },
      cancel() {
        finish(null);
      },
      confirmAction() {
        const kind = state.options.kind;
        let result = true;
        if (kind === 'text' || kind === 'textarea') result = state.value;
        else if (kind === 'select') result = state.selectedId;
        finish(result);
      },
    };
  }]);
