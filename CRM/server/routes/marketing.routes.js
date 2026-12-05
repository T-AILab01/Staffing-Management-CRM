const express = require('express');
const { MarketingActivity } = require('../models/MarketingActivity');
const { createCrudRouter } = require('../utils/crudFactory');

const router = express.Router();

router.use('/', createCrudRouter({
  model: MarketingActivity,
  moduleKey: 'marketing',
  label: 'marketing activity',
  searchFields: ['title', 'description'],
  sortFields: ['title', 'channel', 'status', 'startDate', 'createdAt'],
  filterFields: { channel: 'string', status: 'string', type: 'string', team: 'id' },
  ownerFields: ['owner', 'createdBy'],
  populate: [
    { path: 'owner', select: 'name email' },
    { path: 'team', select: 'name code' },
  ],
  createFields: ['title', 'channel', 'type', 'status', 'startDate', 'endDate', 'budget', 'leadsGenerated', 'description', 'team', 'owner'],
  updateFields: ['title', 'channel', 'type', 'status', 'startDate', 'endDate', 'budget', 'leadsGenerated', 'description', 'team', 'owner'],
}));

module.exports = router;
