const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { notFound, badRequest, forbidden } = require('../utils/errors');
const { parsePagination, paginationMeta, sanitizeSort, pick, escapeRegex } = require('../utils/helpers');
const { scopeFilter, assertRecordScope } = require('../middleware/scope');
const { requirePermission } = require('../middleware/permissions');
const { audit } = require('../services/auditService');

const isValidObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value || ''));

const buildFilter = (query, filterFields) => {
  const filter = {};
  Object.entries(filterFields || {}).forEach(([field, type]) => {
    const value = query[field];
    if (value === undefined || value === '') return;
    if (type === 'id') {
      if (isValidObjectId(value)) filter[field] = value;
    } else if (type === 'bool') {
      filter[field] = String(value) === 'true';
    } else if (type === 'number') {
      const num = Number(value);
      if (Number.isFinite(num)) filter[field] = num;
    } else {
      filter[field] = String(value);
    }
  });
  return filter;
};

const createCrudRouter = ({
  model,
  moduleKey,
  label,
  searchFields = [],
  sortFields = ['createdAt'],
  filterFields = {},
  ownerFields = ['createdBy'],
  teamField = 'team',
  populate = [],
  createFields = [],
  updateFields = [],
  onCreate,
  onUpdate,
  beforeDelete,
  allowDelete = true,
  defaultSort = '-createdAt',
}) => {
  const router = express.Router();
  const hasPath = (name) => Boolean(model.schema.path(name));

  router.get('/', requirePermission(moduleKey, 'view'), asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { ...buildFilter(req.query, filterFields) };
    const scopeClause = scopeFilter(req, req.permScope, { ownerFields, teamField });
    if (scopeClause.$or) {
      const existingOr = filter.$or;
      filter.$or = existingOr ? [{ $and: [{ $or: existingOr }, scopeClause] }] : scopeClause.$or;
    } else {
      Object.assign(filter, scopeClause);
    }

    if (req.query.q && searchFields.length) {
      const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
      filter.$and = (filter.$and || []).concat([{ $or: searchFields.map((field) => ({ [field]: rx })) }]);
    }

    const sort = sanitizeSort(req.query.sort, sortFields, defaultSort);
    let query = model.find(filter).sort(sort).skip(skip).limit(limit);
    populate.forEach((item) => {
      query = typeof item === 'string' ? query.populate(item) : query.populate(item.path, item.select);
    });

    const [items, total] = await Promise.all([query.lean(), model.countDocuments(filter)]);
    res.json({ items, pagination: paginationMeta({ page, limit, total }) });
  }));

  router.get('/:id', requirePermission(moduleKey, 'view'), asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw notFound(`${label} not found`);
    let query = model.findById(req.params.id);
    populate.forEach((item) => {
      query = typeof item === 'string' ? query.populate(item) : query.populate(item.path, item.select);
    });
    const doc = await query.lean();
    if (!doc) throw notFound(`${label} not found`);
    assertRecordScope(req, doc, req.permScope, { ownerFields, teamField });
    res.json({ item: doc });
  }));

  router.post('/', requirePermission(moduleKey, 'create'), asyncHandler(async (req, res) => {
    const payload = pick(req.body, createFields);
    if (hasPath('createdBy')) payload.createdBy = req.user._id;
    if (hasPath('owner') && !payload.owner) payload.owner = req.user._id;

    if (req.permScope !== 'all' && hasPath(teamField)) {
      payload[teamField] = req.user.team || (req.teamIds && req.teamIds[0]) || null;
    }
    if (req.permScope === 'own' && hasPath('assignedTo') && !payload.assignedTo) {
      payload.assignedTo = req.user._id;
    }

    if (onCreate) {
      const result = await onCreate({ req, payload, scope: req.permScope });
      if (result) Object.assign(payload, result);
    }

    const doc = await model.create(payload);
    await audit(req, {
      action: 'create',
      module: moduleKey,
      entityId: doc._id,
      description: `Created ${label}${doc.name ? `: ${doc.name}` : doc.title ? `: ${doc.title}` : ''}`,
    });
    res.status(201).json({ item: doc });
  }));

  router.put('/:id', requirePermission(moduleKey, 'edit'), asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw notFound(`${label} not found`);
    const doc = await model.findById(req.params.id);
    if (!doc) throw notFound(`${label} not found`);
    assertRecordScope(req, doc, req.permScope, { ownerFields, teamField });

    const payload = pick(req.body, updateFields);
    if (req.permScope !== 'all') delete payload[teamField];
    if (onUpdate) await onUpdate({ req, doc, payload, scope: req.permScope });
    Object.assign(doc, payload);
    await doc.save();

    await audit(req, {
      action: 'update',
      module: moduleKey,
      entityId: doc._id,
      description: `Updated ${label}${doc.name ? `: ${doc.name}` : doc.title ? `: ${doc.title}` : ''}`,
    });
    res.json({ item: doc });
  }));

  if (allowDelete) {
    router.delete('/:id', requirePermission(moduleKey, 'delete'), asyncHandler(async (req, res) => {
      if (!isValidObjectId(req.params.id)) throw notFound(`${label} not found`);
      if (req.permModule !== moduleKey) throw forbidden();
      const doc = await model.findById(req.params.id);
      if (!doc) throw notFound(`${label} not found`);
      assertRecordScope(req, doc, req.permScope, { ownerFields, teamField });
      if (beforeDelete) await beforeDelete({ req, doc });
      await doc.deleteOne();
      await audit(req, {
        action: 'delete',
        module: moduleKey,
        entityId: doc._id,
        description: `Deleted ${label}`,
      });
      res.json({ ok: true });
    }));
  }

  router.use((err, req, res, next) => next(err));

  router.isValidObjectId = isValidObjectId;
  return router;
};

module.exports = { createCrudRouter, isValidObjectId, buildFilter, badRequest };
