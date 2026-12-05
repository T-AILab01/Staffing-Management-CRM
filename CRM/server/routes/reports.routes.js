const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { requirePermission } = require('../middleware/permissions');
const { formatDateOnly } = require('../utils/dates');
const { sendWorkbook } = require('../utils/excel');
const { buildProductivityOverview, fetchWork, sumDocuments } = require('../services/productivityService');
const { resolveRange } = require('./productivity.routes');
const { TARGET_PERIODS } = require('../config/constants');
const { audit } = require('../services/auditService');
const { badRequest } = require('../utils/errors');

const router = express.Router();

const buildParams = (req) => {
  const { from, to } = resolveRange(req.query, 30);
  const groupBy = ['daily', 'weekly', 'monthly'].includes(req.query.groupBy) ? req.query.groupBy : 'daily';
  const period = TARGET_PERIODS.includes(req.query.period) ? req.query.period : 'monthly';
  return {
    from,
    to,
    groupBy,
    period,
    employeeId: req.query.employeeId,
    teamId: req.query.teamId,
    status: req.query.status,
  };
};

router.get('/summary', requirePermission('reports', 'view'), asyncHandler(async (req, res) => {
  const params = buildParams(req);
  const overview = await buildProductivityOverview({
    req,
    from: params.from,
    to: params.to,
    groupBy: params.groupBy,
    employeeId: params.employeeId,
    teamId: params.teamId,
    date: params.to,
    period: params.period,
  });

  const documents = await fetchWork({
    req, from: params.from, to: params.to,
    employeeId: params.employeeId, teamId: params.teamId, status: params.status,
  });
  const totals = sumDocuments(documents);

  res.json({
    ...overview,
    totals,
    filters: {
      from: formatDateOnly(params.from),
      to: formatDateOnly(params.to),
      groupBy: params.groupBy,
      period: params.period,
      status: params.status || 'all',
      employeeId: params.employeeId || null,
      teamId: params.teamId || null,
    },
  });
}));

router.get('/export', requirePermission('reports', 'export'), asyncHandler(async (req, res) => {
  const params = buildParams(req);
  if (params.status && !['draft', 'submitted', 'under_review', 'approved', 'rejected', 'correction_requested'].includes(params.status)) {
    throw badRequest('Invalid status filter');
  }

  const overview = await buildProductivityOverview({
    req,
    from: params.from,
    to: params.to,
    groupBy: params.groupBy,
    employeeId: params.employeeId,
    teamId: params.teamId,
    date: params.to,
    period: params.period,
  });
  const documents = await fetchWork({
    req, from: params.from, to: params.to,
    employeeId: params.employeeId, teamId: params.teamId, status: params.status,
  });
  const totals = sumDocuments(documents);
  const targetMap = new Map(overview.targetAttainment.map((row) => [String(row.employee._id), row]));

  const employeeRows = overview.employees.map((row) => {
    const target = targetMap.get(String(row.employee._id));
    return {
      Employee: row.employee.name,
      Email: row.employee.email,
      Team: row.employee.team && row.employee.team.name ? row.employee.team.name : 'Unassigned',
      Company: row.company,
      'Easy Apply': row.easyApply,
      Total: row.total,
      Approved: row.approvedTotal,
      'Pending Review': row.pendingReview,
      'Target Attainment %': target ? target.percent.total : 0,
    };
  });

  const detailRows = documents
    .sort((a, b) => new Date(b.workDate) - new Date(a.workDate))
    .map((doc) => ({
      Date: formatDateOnly(doc.workDate),
      Employee: doc.employee && doc.employee.name ? doc.employee.name : '',
      Company: doc.companyApplications || 0,
      'Easy Apply': doc.easyApplyApplications || 0,
      Total: doc.totalApplications || 0,
      Status: doc.status,
    }));

  const trendRows = overview.timeseries.map((row) => ({
    Period: row.key,
    Company: row.company,
    'Easy Apply': row.easyApply,
    Total: row.total,
    Approved: row.approved,
    Submitted: row.submitted,
  }));

  const targetRows = overview.targetAttainment.map((row) => ({
    Employee: row.employee.name,
    Period: row.period,
    'Company Target': row.target ? row.target.companyTarget : 0,
    'Easy Apply Target': row.target ? row.target.easyApplyTarget : 0,
    'Total Target': row.target ? row.target.totalTarget : 0,
    'Company Actual': row.actual.company,
    'Easy Apply Actual': row.actual.easyApply,
    'Total Actual': row.actual.total,
    Remaining: row.remaining.total,
    'Attainment %': row.percent.total,
  }));

  const statusRows = Object.entries(overview.statusCounts).map(([status, count]) => ({ Status: status, Entries: count }));

  await audit(req, {
    action: 'export', module: 'reports', entityId: 'productivity',
    description: `Exported productivity report ${formatDateOnly(params.from)} to ${formatDateOnly(params.to)}`,
    meta: { filters: params },
  });

  await sendWorkbook(res, `productivity-report-${formatDateOnly(params.from)}-${formatDateOnly(params.to)}.xlsx`, [
    {
      name: 'Summary',
      columns: [
        { header: 'Metric', key: 'metric', width: 30 },
        { header: 'Value', key: 'value', width: 25 },
      ],
      rows: [
        { metric: 'Report from', value: formatDateOnly(params.from) },
        { metric: 'Report to', value: formatDateOnly(params.to) },
        { metric: 'Company applications', value: totals.company },
        { metric: 'Easy Apply applications', value: totals.easyApply },
        { metric: 'Total applications (all statuses)', value: totals.total },
        { metric: 'Approved applications', value: totals.approvedTotal },
        { metric: 'Submitted / under review', value: totals.submittedTotal },
        { metric: 'Rejected applications', value: totals.rejectedTotal },
        { metric: 'Entries', value: documents.length },
        { metric: 'Active employees', value: overview.activeEmployees },
      ],
    },
    {
      name: 'Employees',
      columns: [
        { header: 'Employee', key: 'Employee', width: 24 },
        { header: 'Email', key: 'Email', width: 28 },
        { header: 'Team', key: 'Team', width: 20 },
        { header: 'Company', key: 'Company', width: 14 },
        { header: 'Easy Apply', key: 'Easy Apply', width: 14 },
        { header: 'Total', key: 'Total', width: 12 },
        { header: 'Approved', key: 'Approved', width: 12 },
        { header: 'Pending Review', key: 'Pending Review', width: 16 },
        { header: 'Target Attainment %', key: 'Target Attainment %', width: 20 },
      ],
      rows: employeeRows,
    },
    {
      name: 'Target vs Actual',
      columns: [
        { header: 'Employee', key: 'Employee', width: 24 },
        { header: 'Period', key: 'Period', width: 12 },
        { header: 'Company Target', key: 'Company Target', width: 16 },
        { header: 'Easy Apply Target', key: 'Easy Apply Target', width: 18 },
        { header: 'Total Target', key: 'Total Target', width: 14 },
        { header: 'Company Actual', key: 'Company Actual', width: 16 },
        { header: 'Easy Apply Actual', key: 'Easy Apply Actual', width: 18 },
        { header: 'Total Actual', key: 'Total Actual', width: 14 },
        { header: 'Remaining', key: 'Remaining', width: 12 },
        { header: 'Attainment %', key: 'Attainment %', width: 14 },
      ],
      rows: targetRows,
    },
    {
      name: 'Trend',
      columns: [
        { header: 'Period', key: 'Period', width: 14 },
        { header: 'Company', key: 'Company', width: 12 },
        { header: 'Easy Apply', key: 'Easy Apply', width: 12 },
        { header: 'Total', key: 'Total', width: 12 },
        { header: 'Approved', key: 'Approved', width: 12 },
        { header: 'Submitted', key: 'Submitted', width: 12 },
      ],
      rows: trendRows,
    },
    {
      name: 'Status',
      columns: [
        { header: 'Status', key: 'Status', width: 24 },
        { header: 'Entries', key: 'Entries', width: 12 },
      ],
      rows: statusRows,
    },
    {
      name: 'Daily Entries',
      columns: [
        { header: 'Date', key: 'Date', width: 14 },
        { header: 'Employee', key: 'Employee', width: 24 },
        { header: 'Company', key: 'Company', width: 12 },
        { header: 'Easy Apply', key: 'Easy Apply', width: 12 },
        { header: 'Total', key: 'Total', width: 12 },
        { header: 'Status', key: 'Status', width: 22 },
      ],
      rows: detailRows,
    },
  ]);
}));

module.exports = router;
