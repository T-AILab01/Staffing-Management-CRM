angular.module('crmApp')

  .factory('toast', ['$timeout', function ($timeout) {
    let counter = 0;
    const toasts = [];

    const dismiss = (item) => {
      const index = toasts.indexOf(item);
      if (index >= 0) toasts.splice(index, 1);
    };

    const push = (type, message, title) => {
      if (!message) return null;
      const item = { id: ++counter, type, message, title: title || '' };
      toasts.push(item);
      if (toasts.length > 5) toasts.shift();
      $timeout(() => dismiss(item), type === 'error' ? 8000 : 5200);
      return item;
    };

    return {
      toasts,
      dismiss,
      success(message, title) { return push('success', message, title); },
      error(message, title) { return push('error', message, title); },
      warning(message, title) { return push('warning', message, title); },
      info(message, title) { return push('info', message, title); },
      clear() { toasts.length = 0; },
    };
  }]);
