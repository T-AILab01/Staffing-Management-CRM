angular.module('crmApp')

  .directive('hasPerm', ['auth', function (auth) {
    return {
      restrict: 'A',
      link(scope, element, attrs) {
        const [moduleKey, action] = String(attrs.hasPerm || '').split(':');
        if (!auth.can(moduleKey, action || 'view')) element.remove();
      },
    };
  }]);
