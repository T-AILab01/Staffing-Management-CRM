angular.module('crmApp')

  .controller('LoginController', ['$location', 'auth', 'toast', function ($location, auth, toast) {
    const vm = this;

    vm.email = '';
    vm.password = '';
    vm.error = '';
    vm.submitting = false;
    vm.showPassword = false;

    vm.demos = [
      { label: 'Admin', email: 'admin@staffingcrm.local', password: 'Admin@12345' },
      { label: 'HR', email: 'hr@staffingcrm.local', password: 'Admin@12345' },
      { label: 'Team Leader', email: 'lead@staffingcrm.local', password: 'Admin@12345' },
      { label: 'Employee', email: 'employee@staffingcrm.local', password: 'Employee@12345' },
    ];

    vm.useDemo = (demo) => {
      vm.email = demo.email;
      vm.password = demo.password;
      vm.error = '';
    };

    vm.submit = () => {
      if (vm.submitting) return;
      vm.error = '';
      if (!vm.email || !vm.password) {
        vm.error = 'Enter your email and password to continue.';
        return;
      }
      vm.submitting = true;
      auth.login(vm.email, vm.password)
        .then((payload) => {
          toast.success(`Welcome back, ${payload.user.name.split(' ')[0]}.`);
          $location.path('/dashboard');
        })
        .catch((err) => {
          vm.error = (err && err.message) || 'Sign in failed. Please try again.';
        })
        .then(() => { vm.submitting = false; });
    };
  }]);
