const express = require('express');
const { Job } = require('../models/Job');
const { createCrudRouter } = require('../utils/crudFactory');
const { parseDateCell } = require('../utils/excel');

const router = express.Router();

router.use('/', createCrudRouter({
  model: Job,
  moduleKey: 'jobs',
  label: 'job',
  searchFields: ['title', 'description', 'location'],
  sortFields: ['title', 'status', 'createdAt', 'postedDate', 'closingDate'],
  filterFields: { status: 'string', client: 'id', team: 'id', employmentType: 'string' },
  ownerFields: ['recruiter', 'createdBy'],
  populate: [
    { path: 'client', select: 'name company' },
    { path: 'recruiter', select: 'name email' },
    { path: 'team', select: 'name code' },
  ],
  createFields: [
    'title', 'client', 'description', 'location', 'employmentType', 'salaryMin', 'salaryMax',
    'currency', 'positions', 'skills', 'status', 'postedDate', 'closingDate', 'recruiter', 'team',
  ],
  updateFields: [
    'title', 'client', 'description', 'location', 'employmentType', 'salaryMin', 'salaryMax',
    'currency', 'positions', 'skills', 'status', 'postedDate', 'closingDate', 'recruiter', 'team',
  ],
  onCreate: async ({ payload }) => {
    payload.postedDate = parseDateCell(payload.postedDate) || new Date();
    if (payload.closingDate) payload.closingDate = parseDateCell(payload.closingDate);
    if (payload.salaryMin !== undefined && payload.salaryMax !== undefined
      && Number(payload.salaryMin) > Number(payload.salaryMax)) {
      const { badRequest } = require('../utils/errors');
      throw badRequest('Minimum salary cannot exceed maximum salary');
    }
  },
  onUpdate: async ({ payload }) => {
    if (payload.closingDate) payload.closingDate = parseDateCell(payload.closingDate);
    if (payload.postedDate) payload.postedDate = parseDateCell(payload.postedDate);
  },
}));

module.exports = router;
