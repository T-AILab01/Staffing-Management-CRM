const express = require('express');
const { Client } = require('../models/Client');
const { createCrudRouter } = require('../utils/crudFactory');

const router = express.Router();

router.use('/', createCrudRouter({
  model: Client,
  moduleKey: 'clients',
  label: 'client',
  searchFields: ['name', 'company', 'email', 'industry', 'location'],
  sortFields: ['name', 'company', 'industry', 'status', 'createdAt'],
  filterFields: { status: 'string', industry: 'string', team: 'id', owner: 'id' },
  ownerFields: ['owner', 'createdBy'],
  populate: [
    { path: 'owner', select: 'name email' },
    { path: 'team', select: 'name code' },
  ],
  createFields: ['name', 'company', 'email', 'phone', 'industry', 'location', 'website', 'status', 'notes', 'team', 'owner'],
  updateFields: ['name', 'company', 'email', 'phone', 'industry', 'location', 'website', 'status', 'notes', 'team', 'owner'],
}));

module.exports = router;
