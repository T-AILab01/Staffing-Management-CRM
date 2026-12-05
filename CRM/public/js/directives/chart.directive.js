angular.module('crmApp')

  .directive('crmChart', ['$window', function ($window) {
    return {
      restrict: 'A',
      scope: { config: '<crmChart' },
      link(scope, element) {
        let chart = null;
        const canvas = element[0];

        const destroy = () => {
          if (chart) {
            chart.destroy();
            chart = null;
          }
        };

        const render = () => {
          destroy();
          const config = scope.config;
          if (!config || !config.data || !$window.Chart) return;
          const ctx = canvas.getContext('2d');
          chart = new $window.Chart(ctx, config);
        };

        scope.$watch('config', render);
        scope.$on('theme:changed', render);
        scope.$on('$destroy', destroy);
      },
    };
  }])

  .directive('fileModel', [function () {
    return {
      restrict: 'A',
      link(scope, element, attrs) {
        element.on('change', () => {
          const value = element[0].files && element[0].files[0] ? element[0].files[0] : null;
          scope.$evalAsync(() => {
            scope.$eval(`${attrs.fileModel} = file`, { file: value });
          });
        });
      },
    };
  }]);
