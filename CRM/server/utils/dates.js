const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (value) => String(value).padStart(2, '0');

const formatDateOnly = (date) => {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

const parseDateOnly = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
};

const todayDateOnly = () => parseDateOnly(new Date().toISOString().slice(0, 10));

const addDays = (date, days) => new Date(new Date(date).getTime() + days * DAY_MS);

const startOfWeek = (date) => {
  const d = parseDateOnly(formatDateOnly(date));
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  return addDays(d, -diff);
};

const endOfWeek = (date) => addDays(startOfWeek(date), 6);

const startOfMonth = (date) => {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

const endOfMonth = (date) => {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
};

const periodRange = (period, date = new Date()) => {
  const d = parseDateOnly(formatDateOnly(date));
  if (period === 'weekly') return { from: startOfWeek(d), to: endOfWeek(d) };
  if (period === 'monthly') return { from: startOfMonth(d), to: endOfMonth(d) };
  return { from: d, to: d };
};

const dateRangeQuery = (field, from, to) => {
  if (!from && !to) return {};
  const range = {};
  if (from) range.$gte = from;
  if (to) range.$lte = new Date(addDays(to, 1).getTime() - 1);
  return { [field]: range };
};

const enumerateDays = (from, to) => {
  const days = [];
  let cursor = parseDateOnly(formatDateOnly(from));
  const last = parseDateOnly(formatDateOnly(to));
  while (cursor <= last) {
    days.push(new Date(cursor));
    cursor = addDays(cursor, 1);
  }
  return days;
};

const overlap = (aStart, aEnd, bStart, bEnd) => aStart <= bEnd && bStart <= aEnd;

module.exports = {
  DAY_MS,
  formatDateOnly,
  parseDateOnly,
  todayDateOnly,
  addDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  periodRange,
  dateRangeQuery,
  enumerateDays,
  overlap,
};
