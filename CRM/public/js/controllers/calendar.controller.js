angular.module('crmApp')

  .controller('CalendarController', ['api', 'toast', 'ui',
    function (api, toast, ui) {
      const vm = this;

      const pad = (n) => String(n).padStart(2, '0');
      const keyOfDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
      const parseKey = (key) => {
        const [year, month, day] = String(key).split('-').map(Number);
        return new Date(year, month - 1, day);
      };
      const keyOfValue = (value, allDay) => {
        if (!value) return '';
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
        if (allDay && typeof value === 'string') {
          const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
          if (match) return match[1];
        }
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '' : keyOfDate(date);
      };

      const today = new Date();
      vm.cursor = new Date(today.getFullYear(), today.getMonth(), 1);
      vm.todayKey = keyOfDate(today);
      vm.dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      vm.cells = [];
      vm.events = [];
      vm.loading = true;
      vm.error = '';
      vm.selectedKey = '';
      vm.selectedEvents = [];

      vm.types = [
        { key: 'interview', label: 'Interviews', enabled: true },
        { key: 'leave', label: 'Leaves', enabled: true },
        { key: 'followup', label: 'Follow-ups', enabled: true },
        { key: 'job', label: 'Job closings', enabled: true },
      ];

      vm.monthLabel = () => vm.cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      vm.typeEnabled = (type) => {
        const entry = vm.types.find((item) => item.key === type);
        return !entry || entry.enabled;
      };

      const expandEvents = () => {
        const map = {};
        const add = (key, event) => {
          if (!key) return;
          map[key] = map[key] || [];
          map[key].push(event);
        };
        (vm.events || []).forEach((event) => {
          if (!vm.typeEnabled(event.type)) return;
          if (event.allDay) {
            const startKey = keyOfValue(event.start, true);
            const endKey = event.end ? keyOfValue(event.end, true) : startKey;
            if (!startKey) return;
            let cursor = parseKey(startKey);
            const end = parseKey(endKey);
            let guard = 0;
            if (end <= cursor) { add(startKey, event); return; }
            while (cursor < end && guard < 130) {
              add(keyOfDate(cursor), event);
              cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
              guard += 1;
            }
          } else {
            add(keyOfValue(event.start, false), event);
          }
        });
        Object.keys(map).forEach((key) => {
          map[key].sort((a, b) => new Date(a.start) - new Date(b.start));
        });
        return map;
      };

      const buildGrid = () => {
        const map = expandEvents();
        const year = vm.cursor.getFullYear();
        const month = vm.cursor.getMonth();
        const firstDow = new Date(year, month, 1).getDay();
        const start = new Date(year, month, 1 - firstDow);
        const cells = [];
        for (let i = 0; i < 42; i += 1) {
          const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
          const key = keyOfDate(date);
          const events = map[key] || [];
          cells.push({
            key,
            date,
            day: date.getDate(),
            inMonth: date.getMonth() === month,
            isToday: key === vm.todayKey,
            events,
            visible: events.slice(0, 3),
            more: Math.max(0, events.length - 3),
          });
        }
        vm.cells = cells;
        if (vm.selectedKey) {
          const cell = cells.find((item) => item.key === vm.selectedKey);
          vm.selectedEvents = cell ? cell.events : [];
        }
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        const from = keyOfDate(new Date(vm.cursor.getFullYear(), vm.cursor.getMonth(), 1));
        const to = keyOfDate(new Date(vm.cursor.getFullYear(), vm.cursor.getMonth() + 1, 0));
        api.get('/calendar', { from, to })
          .then((data) => {
            vm.events = data.events || [];
            buildGrid();
          })
          .catch((err) => { vm.error = err.message || 'Could not load the calendar.'; vm.events = []; buildGrid(); })
          .then(() => { vm.loading = false; });
      };

      vm.prevMonth = () => {
        vm.cursor = new Date(vm.cursor.getFullYear(), vm.cursor.getMonth() - 1, 1);
        vm.selectedKey = '';
        vm.selectedEvents = [];
        vm.load();
      };
      vm.nextMonth = () => {
        vm.cursor = new Date(vm.cursor.getFullYear(), vm.cursor.getMonth() + 1, 1);
        vm.selectedKey = '';
        vm.selectedEvents = [];
        vm.load();
      };
      vm.goToday = () => {
        vm.cursor = new Date(today.getFullYear(), today.getMonth(), 1);
        vm.selectedKey = vm.todayKey;
        vm.load();
      };
      vm.toggleType = (type) => {
        type.enabled = !type.enabled;
        buildGrid();
      };

      vm.selectDay = (cell) => {
        vm.selectedKey = cell.key;
        vm.selectedEvents = cell.events;
      };
      vm.closeDay = () => { vm.selectedKey = ''; vm.selectedEvents = []; };

      vm.dayLabel = (key) => {
        if (!key) return '';
        return parseKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      };
      vm.timeLabel = (event) => {
        if (!event || event.allDay) return 'All day';
        const date = new Date(event.start);
        return Number.isNaN(date.getTime()) ? 'All day' : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      };
      vm.statusLabel = ui.humanize;
      vm.eventLink = (link) => (link ? String(link).replace(/^#(?!\!)/, '#!') : link);

      vm.load();
    }]);
