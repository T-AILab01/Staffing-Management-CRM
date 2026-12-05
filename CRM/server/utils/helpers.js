const { badRequest } = require('./errors');

const parsePagination = (query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const paginationMeta = ({ page, limit, total }) => ({
  page,
  limit,
  total,
  pages: Math.max(1, Math.ceil(total / limit)),
  hasNext: page * limit < total,
  hasPrev: page > 1,
});

const sanitizeSort = (sort, allowed, fallback = '-createdAt') => {
  if (!sort) return fallback;
  const raw = String(sort).split(',').map((s) => s.trim()).filter(Boolean);
  const fields = [];
  for (const item of raw) {
    const desc = item.startsWith('-');
    const field = desc ? item.slice(1) : item;
    if (allowed.includes(field)) fields.push(`${desc ? '-' : ''}${field}`);
  }
  return fields.length ? fields.join(' ') : fallback;
};

const parseIdList = (value) => {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((item) => String(item).trim()).filter(Boolean);
};

const requireFields = (body, fields) => {
  const missing = fields.filter((field) => {
    const value = body[field];
    return value === undefined || value === null || value === '';
  });
  if (missing.length) throw badRequest(`Missing required field(s): ${missing.join(', ')}`);
};

const toInt = (value, fieldName, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw badRequest(`${fieldName} must be an integer between ${min} and ${max}`);
  }
  return num;
};

const pick = (source, fields) => fields.reduce((acc, field) => {
  if (source[field] !== undefined) acc[field] = source[field];
  return acc;
}, {});

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = {
  parsePagination,
  paginationMeta,
  sanitizeSort,
  parseIdList,
  requireFields,
  toInt,
  pick,
  escapeRegex,
};
