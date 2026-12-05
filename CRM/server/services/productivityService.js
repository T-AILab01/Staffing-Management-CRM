const { DailyWork } = require('../models/DailyWork');
const { WorkTarget } = require('../models/WorkTarget');
const { User } = require('../models/User');
const { formatDateOnly, parseDateOnly, periodRange, startOfWeek, startOfMonth, enumerateDays } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

const round = (value, digits = 1) => Number(Number(value || 0).toFixed(digits));
const percent = (actual, target) => (target > 0 ? round((actual / target) * 100) : 0);

const getScopedEmployees = async (req) => {
  const filter = { isActive: true, role: { $ne: 'admin' } };
  if (req.permScope === 'own') filter._id = req.user._id;
  if (req.permScope === 'team') filter.team = { $in: req.teamIds || [] };
  return User.find(filter).select('name email role team').populate('team', 'name code').sort('name').lean();
};

const assertEmployeeInScope = (req, employeeId) => {
  if (req.permScope === 'all') return;
  if (req.permScope === 'own' && String(employeeId) !== String(req.user._id)) {
    throw badRequest('You can only access your own productivity');
  }
};

const workMatch = ({ req, from, to, employeeId, teamId, status }) => {
  const clauses = [{ workDate: { $gte: from, $lte: to } }];
  if (req.permScope === 'own') clauses.push({ employee: req.user._id });
  else if (req.permScope === 'team') clauses.push({ team: { $in: req.teamIds || [] } });
  if (employeeId) clauses.push({ employee: employeeId });
  if (teamId) clauses.push({ team: teamId });
  if (status) clauses.push({ status: Array.isArray(status) ? { $in: status } : status });
  return clauses.length === 1 ? clauses[0] : { $and: clauses };
};

const fetchWork = async (params) => DailyWork.find(workMatch(params))
  .select('employee team workDate companyApplications easyApplyApplications totalApplications status submittedAt reviewedAt')
  .populate('employee', 'name email team')
  .lean();

const bucketKey = (date, groupBy) => {
  const d = parseDateOnly(formatDateOnly(date));
  if (groupBy === 'monthly') return formatDateOnly(startOfMonth(d)).slice(0, 7);
  if (groupBy === 'weekly') return formatDateOnly(startOfWeek(d));
  return formatDateOnly(d);
};

const buildTimeseries = (documents, from, to, groupBy = 'daily') => {
  const buckets = new Map();
  const init = (key) => {
    if (!buckets.has(key)) {
      buckets.set(key, {
        key, company: 0, easyApply: 0, total: 0, approved: 0, submitted: 0, pending: 0, entries: 0,
      });
    }
    return buckets.get(key);
  };

  if (groupBy === 'daily') {
    enumerateDays(from, to).forEach((day) => init(formatDateOnly(day)));
  }

  documents.forEach((doc) => {
    const bucket = init(bucketKey(doc.workDate, groupBy));
    bucket.company += doc.companyApplications || 0;
    bucket.easyApply += doc.easyApplyApplications || 0;
    bucket.total += doc.totalApplications || 0;
    bucket.entries += 1;
    if (doc.status === 'approved') bucket.approved += doc.totalApplications || 0;
    else if (['submitted', 'under_review'].includes(doc.status)) bucket.submitted += doc.totalApplications || 0;
    else if (['draft', 'correction_requested'].includes(doc.status)) bucket.pending += doc.totalApplications || 0;
  });

  const series = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
  return series.map(({ entries, ...row }) => row);
};

const sumDocuments = (documents) => {
  const totals = {
    company: 0, easyApply: 0, total: 0, entries: documents.length,
    approvedCompany: 0, approvedEasyApply: 0, approvedTotal: 0,
    submittedCompany: 0, submittedEasyApply: 0, submittedTotal: 0,
    rejectedTotal: 0, pendingTotal: 0, draftTotal: 0,
  };
  documents.forEach((doc) => {
    const company = doc.companyApplications || 0;
    const easy = doc.easyApplyApplications || 0;
    const total = doc.totalApplications || company + easy;
    totals.company += company;
    totals.easyApply += easy;
    totals.total += total;
    if (doc.status === 'approved') {
      totals.approvedCompany += company;
      totals.approvedEasyApply += easy;
      totals.approvedTotal += total;
    } else if (['submitted', 'under_review'].includes(doc.status)) {
      totals.submittedCompany += company;
      totals.submittedEasyApply += easy;
      totals.submittedTotal += total;
    } else if (doc.status === 'rejected') {
      totals.rejectedTotal += total;
    } else if (doc.status === 'draft') {
      totals.draftTotal += total;
    } else if (doc.status === 'correction_requested') {
      totals.pendingTotal += total;
    }
  });
  return totals;
};

const buildEmployeeComparison = (documents, employees) => {
  const map = new Map();
  employees.forEach((emp) => {
    map.set(String(emp._id), {
      employee: { _id: emp._id, name: emp.name, email: emp.email, team: emp.team },
      company: 0, easyApply: 0, total: 0, approvedTotal: 0, pendingTotal: 0,
      approvedCompany: 0, approvedEasyApply: 0, entries: 0, lastWorkDate: null, pendingReview: 0,
    });
  });
  documents.forEach((doc) => {
    const key = String(doc.employee && doc.employee._id ? doc.employee._id : doc.employee);
    if (!map.has(key)) {
      const name = doc.employee && doc.employee.name ? doc.employee.name : 'Unknown employee';
      map.set(key, {
        employee: { _id: key, name, email: doc.employee && doc.employee.email, team: doc.team },
        company: 0, easyApply: 0, total: 0, approvedTotal: 0, pendingTotal: 0,
        approvedCompany: 0, approvedEasyApply: 0, entries: 0, lastWorkDate: null, pendingReview: 0,
      });
    }
    const row = map.get(key);
    row.company += doc.companyApplications || 0;
    row.easyApply += doc.easyApplyApplications || 0;
    row.total += doc.totalApplications || 0;
    row.entries += 1;
    const dateKey = formatDateOnly(doc.workDate);
    if (!row.lastWorkDate || dateKey > row.lastWorkDate) row.lastWorkDate = dateKey;
    if (doc.status === 'approved') {
      row.approvedTotal += doc.totalApplications || 0;
      row.approvedCompany += doc.companyApplications || 0;
      row.approvedEasyApply += doc.easyApplyApplications || 0;
    } else if (['submitted', 'under_review'].includes(doc.status)) {
      row.pendingReview += doc.totalApplications || 0;
    } else if (['draft', 'correction_requested'].includes(doc.status)) {
      row.pendingTotal += doc.totalApplications || 0;
    }
  });
  return [...map.values()].sort((a, b) => b.approvedTotal - a.approvedTotal);
};

const buildTeamComparison = (employeeRows, teams) => {
  const map = new Map();
  teams.forEach((team) => {
    map.set(String(team._id), {
      team: { _id: team._id, name: team.name, code: team.code },
      company: 0, easyApply: 0, total: 0, approvedTotal: 0, pendingReview: 0, members: 0,
    });
  });
  employeeRows.forEach((row) => {
    const teamId = row.employee.team && (row.employee.team._id || row.employee.team);
    if (!teamId) return;
    const key = String(teamId);
    if (!map.has(key)) {
      map.set(key, { team: { _id: key, name: 'Unassigned' }, company: 0, easyApply: 0, total: 0, approvedTotal: 0, pendingReview: 0, members: 0 });
    }
    const teamRow = map.get(key);
    teamRow.company += row.company;
    teamRow.easyApply += row.easyApply;
    teamRow.total += row.total;
    teamRow.approvedTotal += row.approvedTotal;
    teamRow.pendingReview += row.pendingReview;
    teamRow.members += 1;
  });
  return [...map.values()];
};

const findTargetFor = (targets, employeeId, teamId, date) => {
  const day = parseDateOnly(formatDateOnly(date)).getTime();
  const active = targets.filter((target) => {
    const from = new Date(target.effectiveFrom).getTime();
    const to = target.effectiveTo ? new Date(target.effectiveTo).getTime() : Number.MAX_SAFE_INTEGER;
    const inRange = from <= day && day <= to;
    if (!inRange) return false;
    if (target.scope === 'employee') return String(target.employee) === String(employeeId);
    if (target.scope === 'team') return teamId && String(target.team) === String(teamId);
    return false;
  });
  active.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'employee' ? -1 : 1;
    return new Date(b.effectiveFrom) - new Date(a.effectiveFrom);
  });
  return active[0] || null;
};

const computeTargetAttainment = ({ req, employees, targets, documents, date, period }) => {
  const range = periodRange(period, date);
  return employees.map((employee) => {
    const teamId = employee.team && (employee.team._id || employee.team);
    const target = findTargetFor(targets, employee._id, teamId, date);
    const empDocs = documents.filter((doc) => {
      const empId = doc.employee && doc.employee._id ? doc.employee._id : doc.employee;
      const d = new Date(doc.workDate);
      return String(empId) === String(employee._id) && d >= range.from && d <= range.to;
    });
    const approved = empDocs.filter((doc) => doc.status === 'approved');
    const companyActual = approved.reduce((sum, doc) => sum + (doc.companyApplications || 0), 0);
    const easyActual = approved.reduce((sum, doc) => sum + (doc.easyApplyApplications || 0), 0);
    const totalActual = companyActual + easyActual;
    const companyTarget = target ? target.companyTarget : 0;
    const easyApplyTarget = target ? target.easyApplyTarget : 0;
    const totalTarget = target ? target.totalTarget || companyTarget + easyApplyTarget : 0;
    return {
      employee: { _id: employee._id, name: employee.name, email: employee.email, team: employee.team },
      period,
      periodFrom: range.from,
      periodTo: range.to,
      target: target ? {
        _id: target._id,
        scope: target.scope,
        companyTarget,
        easyApplyTarget,
        totalTarget,
        effectiveFrom: target.effectiveFrom,
        effectiveTo: target.effectiveTo,
      } : null,
      actual: { company: companyActual, easyApply: easyActual, total: totalActual },
      remaining: {
        company: Math.max(0, companyTarget - companyActual),
        easyApply: Math.max(0, easyApplyTarget - easyActual),
        total: Math.max(0, totalTarget - totalActual),
      },
      percent: {
        company: percent(companyActual, companyTarget),
        easyApply: percent(easyActual, easyApplyTarget),
        total: percent(totalActual, totalTarget),
      },
    };
  });
};

const buildProductivityOverview = async ({
  req, from, to, groupBy = 'daily', employeeId, teamId, date = new Date(), period = 'monthly',
}) => {
  const employees = await getScopedEmployees(req);
  let scopedEmployees = employees;
  if (employeeId) {
    scopedEmployees = employees.filter((emp) => String(emp._id) === String(employeeId));
    if (!scopedEmployees.length && req.permScope !== 'all') {
      throw badRequest('That employee is outside your permitted scope');
    }
    if (!scopedEmployees.length) {
      const single = await User.findById(employeeId).select('name email role team').populate('team', 'name code').lean();
      if (single) scopedEmployees = [single];
    }
  }
  if (teamId) scopedEmployees = scopedEmployees.filter((emp) => String(emp.team && (emp.team._id || emp.team)) === String(teamId));

  const documents = await fetchWork({ req, from, to, employeeId, teamId });
  const employeeRows = buildEmployeeComparison(documents, scopedEmployees);

  const teamIds = [...new Set(scopedEmployees.map((emp) => emp.team && (emp.team._id || emp.team)).filter(Boolean).map(String))];
  const targetFilter = { $or: [{ employee: { $in: scopedEmployees.map((e) => e._id) } }, { team: { $in: teamIds } }], isActive: true };
  const targets = await WorkTarget.find(targetFilter).lean();

  const { Team } = require('../models/Team');
  const teams = teamIds.length ? await Team.find({ _id: { $in: teamIds } }).select('name code').lean() : [];

  const statusCounts = documents.reduce((acc, doc) => {
    acc[doc.status] = (acc[doc.status] || 0) + 1;
    return acc;
  }, {});

  const totals = sumDocuments(documents);
  const targetRange = periodRange(period, date);
  const targetDocuments = await fetchWork({ req, from: targetRange.from, to: targetRange.to, employeeId, teamId });
  const targetAttainment = computeTargetAttainment({
    req, employees: scopedEmployees, targets, documents: targetDocuments, date: parseDateOnly(formatDateOnly(date)), period,
  });

  const pendingDocs = documents.filter((doc) => ['submitted', 'under_review'].includes(doc.status));

  return {
    range: { from: formatDateOnly(from), to: formatDateOnly(to), groupBy },
    totals,
    statusCounts,
    timeseries: buildTimeseries(documents, from, to, groupBy),
    employees: employeeRows,
    teams: buildTeamComparison(employeeRows, teams),
    targetAttainment,
    pending: {
      count: pendingDocs.length,
      applications: pendingDocs.reduce((sum, doc) => sum + (doc.totalApplications || 0), 0),
      items: pendingDocs
        .sort((a, b) => new Date(b.workDate) - new Date(a.workDate))
        .slice(0, 8)
        .map((doc) => ({
          _id: doc._id,
          workDate: doc.workDate,
          employee: doc.employee,
          totalApplications: doc.totalApplications,
          status: doc.status,
        })),
    },
    activeEmployees: new Set(documents.map((doc) => String(doc.employee && doc.employee._id ? doc.employee._id : doc.employee))).size,
  };
};

module.exports = {
  getScopedEmployees,
  assertEmployeeInScope,
  workMatch,
  fetchWork,
  buildTimeseries,
  sumDocuments,
  buildEmployeeComparison,
  buildTeamComparison,
  findTargetFor,
  computeTargetAttainment,
  buildProductivityOverview,
  bucketKey,
};
