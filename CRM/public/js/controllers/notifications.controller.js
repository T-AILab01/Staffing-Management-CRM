angular.module('crmApp')

  .controller('NotificationsController', ['$rootScope', '$location', 'api', 'auth', 'toast', 'modal', 'ui',
    function ($rootScope, $location, api, auth, toast, modal, ui) {
      const vm = this;

      vm.canEdit = auth.can('notifications', 'edit');
      vm.filter = 'all';
      vm.items = [];
      vm.unread = 0;
      vm.pagination = { page: 1, pages: 1, total: 0, limit: 20 };
      vm.page = 1;
      vm.limit = 20;
      vm.pages = [];
      vm.loading = true;
      vm.error = '';

      const buildPages = () => {
        const total = vm.pagination.pages || 1;
        const current = vm.pagination.page || 1;
        const start = Math.max(1, Math.min(current - 2, total - 4));
        const end = Math.min(total, start + 4);
        vm.pages = [];
        for (let i = start; i <= end; i += 1) vm.pages.push(i);
      };

      const broadcast = () => $rootScope.$broadcast('notifications:changed');

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        const params = { page: vm.page, limit: vm.limit };
        if (vm.filter === 'unread') params.unread = 'true';
        api.get('/notifications', params)
          .then((data) => {
            vm.items = data.items || [];
            vm.unread = data.unread || 0;
            vm.pagination = data.pagination || vm.pagination;
            buildPages();
          })
          .catch((err) => { vm.error = err.message || 'Could not load notifications.'; })
          .then(() => { vm.loading = false; });
      };

      vm.setFilter = (filter) => {
        vm.filter = filter;
        vm.page = 1;
        vm.load();
      };
      vm.goPage = (page) => {
        if (page < 1 || page > vm.pagination.pages || page === vm.page) return;
        vm.page = page;
        vm.load();
      };

      vm.markRead = (notification) => {
        if (!vm.canEdit || notification.readAt) return;
        api.put(`/notifications/${notification._id}/read`, {})
          .then(() => {
            notification.readAt = new Date().toISOString();
            vm.unread = Math.max(0, vm.unread - 1);
            broadcast();
          })
          .catch(angular.noop);
      };

      vm.markAllRead = () => {
        if (!vm.canEdit || !vm.unread) return;
        modal.confirm({
          title: 'Mark all as read',
          message: 'Clear the unread badge for every notification?',
          confirmText: 'Mark all read',
        }).then((confirmed) => {
          if (!confirmed) return;
          api.put('/notifications/read-all', {})
            .then(() => {
              toast.success('All notifications marked as read.');
              vm.load();
              broadcast();
            })
            .catch(angular.noop);
        });
      };

      vm.remove = (notification) => {
        if (!vm.canEdit) return;
        modal.confirm({
          title: 'Delete notification',
          message: 'Remove this notification from your inbox?',
          confirmText: 'Delete',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/notifications/${notification._id}`)
            .then(() => {
              toast.success('Notification deleted.');
              vm.load();
              broadcast();
            })
            .catch(angular.noop);
        });
      };

      vm.open = (notification) => {
        vm.markRead(notification);
        if (notification.link) {
          const path = String(notification.link).replace(/^#!/, '').replace(/^#/, '');
          $location.path(path.charAt(0) === '/' ? path : `/${path}`);
        }
      };

      vm.icon = (type) => {
        if (type === 'success') return 'bi-check-circle';
        if (type === 'warning') return 'bi-exclamation-triangle';
        if (type === 'error') return 'bi-x-octagon';
        return 'bi-info-circle';
      };

      vm.load();
    }]);
