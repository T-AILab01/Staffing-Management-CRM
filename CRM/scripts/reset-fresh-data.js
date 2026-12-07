/*
 * Fresh demo-data reset for the Staffing Management CRM (MongoDB Atlas).
 *
 * Modes:
 *   node scripts/reset-fresh-data.js inspect        -> list DB name, collections, counts (read-only)
 *   node scripts/reset-fresh-data.js backup         -> write a full JSON backup of every collection
 *   node scripts/reset-fresh-data.js reset --confirm-> backup, wipe all application data, seed fresh data
 *
 * This script never drops collections (schemas/indexes are preserved) and never touches
 * anything outside the single configured CRM database.
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const config = require('../server/config/env');
const { connect, disconnect, mongoose } = require('../server/config/db');
const { ensureRoleDefaults } = require('../server/services/permissionService');
const { ensureUploadDirs } = require('../server/middleware/upload');
const {
  formatDateOnly, parseDateOnly, addDays, startOfMonth,
} = require('../server/utils/dates');

const { User } = require('../server/models/User');
const { Team } = require('../server/models/Team');
const { Client } = require('../server/models/Client');
const { Job } = require('../server/models/Job');
const { Candidate } = require('../server/models/Candidate');
const { Application } = require('../server/models/Application');
const { Interview } = require('../server/models/Interview');
const { InterviewFeedback } = require('../server/models/InterviewFeedback');
const { Attendance } = require('../server/models/Attendance');
const { Leave } = require('../server/models/Leave');
const { DailyWork } = require('../server/models/DailyWork');
const { WorkTarget } = require('../server/models/WorkTarget');
const { MarketingActivity } = require('../server/models/MarketingActivity');
const { FollowUp } = require('../server/models/FollowUp');
const { SupportTicket } = require('../server/models/SupportTicket');
const { Notification } = require('../server/models/Notification');
const { Setting } = require('../server/models/Setting');
const { RolePermission, UserPermission, PermissionAudit } = require('../server/models/Permission');

const ACCOUNT_PASSWORD = 'Tirth@12345';
const ROOT = path.resolve(__dirname, '..');
const BACKUP_ROOT = path.join(ROOT, 'backups');

const listCollections = async () => {
  const db = mongoose.connection.db;
  const docs = await db.listCollections().toArray();
  const names = docs.map((c) => c.name).sort();
  const counts = {};
  for (const name of names) {
    counts[name] = await db.collection(name).countDocuments();
  }
  return { dbName: db.databaseName, names, counts };
};

const inspect = async () => {
  const { dbName, names, counts } = await listCollections();
  let total = 0;
  console.log(`DB_NAME=${dbName}`);
  console.log(`COLLECTIONS=${names.length}`);
  names.forEach((name) => {
    total += counts[name];
    console.log(`${name} = ${counts[name]}`);
  });
  console.log(`TOTAL_DOCS=${total}`);
  return { dbName, names, counts, total };
};

const backup = async () => {
  const db = mongoose.connection.db;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(BACKUP_ROOT, `db-backup-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });

  const docs = await db.listCollections().toArray();
  const names = docs.map((c) => c.name).sort();
  const manifest = { database: db.databaseName, createdAt: new Date().toISOString(), collections: {} };

  for (const name of names) {
    const rows = await db.collection(name).find({}).toArray();
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(rows, null, 2), 'utf8');
    manifest.collections[name] = rows.length;
  }
  fs.writeFileSync(path.join(dir, '_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`BACKUP_DIR=${dir}`);
  console.log(`BACKUP_COLLECTIONS=${names.length}`);
  return dir;
};

const wipe = async () => {
  const { names } = await listCollections();
  let removed = 0;
  for (const name of names) {
    const res = await mongoose.connection.db.collection(name).deleteMany({});
    removed += res.deletedCount || 0;
  }
  console.log(`WIPED_COLLECTIONS=${names.length}`);
  console.log(`WIPED_DOCUMENTS=${removed}`);
  return { collections: names, removed };
};

const recentWorkdays = (count) => {
  const today = parseDateOnly(formatDateOnly(new Date()));
  const days = [];
  let offset = 0;
  while (days.length < count) {
    const d = addDays(today, -offset);
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(d);
    offset += 1;
  }
  return days;
};

const reconcileIndexes = async () => {
  // The live Atlas database was created by an older build whose collections carry
  // stale indexes on legacy field names (e.g. candidateId/jobId, userId/date).
  // Those unique indexes reject new documents (all legacy fields are null), so we
  // reconcile every collection's indexes with the CURRENT code schema. This only
  // drops indexes that no longer exist in the models and (re)creates the ones the
  // application declares; collection structure and data are untouched.
  const models = [
    ['User', User], ['Team', Team], ['Client', Client], ['Job', Job],
    ['Candidate', Candidate], ['Application', Application], ['Interview', Interview],
    ['InterviewFeedback', InterviewFeedback], ['Attendance', Attendance], ['Leave', Leave],
    ['DailyWork', DailyWork], ['WorkTarget', WorkTarget], ['MarketingActivity', MarketingActivity],
    ['FollowUp', FollowUp], ['SupportTicket', SupportTicket], ['Notification', Notification],
    ['Setting', Setting], ['RolePermission', RolePermission], ['UserPermission', UserPermission],
    ['PermissionAudit', PermissionAudit],
  ];
  const summary = {};
  for (const [name, Model] of models) {
    summary[name] = await Model.syncIndexes();
    console.log(`INDEXES_SYNCED=${name}`);
  }
  return summary;
};

const seedFreshData = async () => {
  const today = parseDateOnly(formatDateOnly(new Date()));
  const monthStart = startOfMonth(today);
  const passwordHash = await bcrypt.hash(ACCOUNT_PASSWORD, 12);

  // --- Teams -------------------------------------------------------------
  const teams = await Team.create([
    { name: 'Alpha Recruitment', code: 'ALPHA', department: 'Recruitment', description: 'Core IT hiring delivery team' },
    { name: 'Beta Sourcing', code: 'BETA', department: 'Sourcing', description: 'Talent sourcing and outreach team' },
  ]);
  const [alpha, beta] = teams;

  // --- 8 user accounts ----------------------------------------------------
  const users = await User.create([
    { name: 'Tirth Patel', email: 'admin@gmail.com', passwordHash, role: 'admin', designation: 'System Administrator', phone: '+91 98250 10001', employeeCode: 'EMP-001', joinedAt: addDays(today, -400) },
    { name: 'Priya Sharma', email: 'hr@gmail.com', passwordHash, role: 'hr', designation: 'HR Manager', phone: '+91 98250 10002', employeeCode: 'EMP-002', joinedAt: addDays(today, -380) },
    { name: 'Rohan Verma', email: 'teamleader01@gmail.com', passwordHash, role: 'team_leader', team: alpha._id, designation: 'Team Leader', phone: '+91 98250 10003', employeeCode: 'EMP-003', joinedAt: addDays(today, -320) },
    { name: 'Kavya Iyer', email: 'teamleader02@gmail.com', passwordHash, role: 'team_leader', team: beta._id, designation: 'Team Leader', phone: '+91 98250 10004', employeeCode: 'EMP-004', joinedAt: addDays(today, -300) },
    { name: 'Ananya Rao', email: 'employee01@gmail.com', passwordHash, role: 'employee', team: alpha._id, designation: 'Senior Recruiter', phone: '+91 98250 10005', employeeCode: 'EMP-005', joinedAt: addDays(today, -220) },
    { name: 'Vikram Singh', email: 'employee02@gamil.com', passwordHash, role: 'employee', team: alpha._id, designation: 'Recruiter', phone: '+91 98250 10006', employeeCode: 'EMP-006', joinedAt: addDays(today, -200) },
    { name: 'Sneha Patel', email: 'employee03@gmail.com', passwordHash, role: 'employee', team: beta._id, designation: 'Sourcing Specialist', phone: '+91 98250 10007', employeeCode: 'EMP-007', joinedAt: addDays(today, -180) },
    { name: 'Arjun Nair', email: 'employee04@gamil.com', passwordHash, role: 'employee', team: beta._id, designation: 'Recruiter', phone: '+91 98250 10008', employeeCode: 'EMP-008', joinedAt: addDays(today, -160) },
  ]);
  const [, hr, lead1, lead2, emp1, emp2, emp3, emp4] = users;
  const admin = users[0];

  alpha.leader = lead1._id;
  beta.leader = lead2._id;
  await Promise.all([alpha.save(), beta.save()]);

  const staff = [
    { user: emp1, team: alpha, lead: lead1 },
    { user: emp2, team: alpha, lead: lead1 },
    { user: emp3, team: beta, lead: lead2 },
    { user: emp4, team: beta, lead: lead2 },
  ];

  // --- Clients (5) --------------------------------------------------------
  const clients = await Client.create([
    { name: 'TechNova Solutions', company: 'TechNova Solutions Pvt Ltd', email: 'talent@technova.example', phone: '+91 98100 11001', industry: 'Technology', location: 'Bengaluru', website: 'https://technova.example', team: alpha._id, owner: hr._id, createdBy: admin._id, notes: 'Long-standing enterprise client for product engineering roles.' },
    { name: 'BlueOrbit Systems', company: 'BlueOrbit Systems Pvt Ltd', email: 'hiring@blueorbit.example', phone: '+91 98100 11002', industry: 'FinTech', location: 'Pune', website: 'https://blueorbit.example', team: alpha._id, owner: emp1._id, createdBy: hr._id, notes: 'Lending platform; hires backend and QA talent.' },
    { name: 'GreenLeaf Retail', company: 'GreenLeaf Retail LLP', email: 'people@greenleaf.example', phone: '+91 98100 11003', industry: 'Retail', location: 'Mumbai', website: 'https://greenleaf.example', team: beta._id, owner: emp3._id, createdBy: hr._id, notes: 'Retail analytics and store operations hiring.' },
    { name: 'Apex Healthcare', company: 'Apex Healthcare Solutions Pvt Ltd', email: 'careers@apexhealth.example', phone: '+91 98100 11004', industry: 'Healthcare', location: 'Ahmedabad', website: 'https://apexhealth.example', team: beta._id, owner: emp4._id, createdBy: hr._id, notes: 'Healthcare SaaS; quality engineering focus.' },
    { name: 'Sunrise Logistics', company: 'Sunrise Logistics Pvt Ltd', email: 'hr@sunriselogistics.example', phone: '+91 98100 11005', industry: 'Logistics', location: 'Hyderabad', website: 'https://sunriselogistics.example', team: beta._id, owner: emp3._id, createdBy: hr._id, notes: 'Supply chain client for operations roles.' },
  ]);
  const [techNova, blueOrbit, greenLeaf, apex, sunrise] = clients;

  // --- Jobs (5) -----------------------------------------------------------
  const jobs = await Job.create([
    { title: 'Senior React Developer', client: techNova._id, location: 'Bengaluru (Hybrid)', employmentType: 'full_time', salaryMin: 1800000, salaryMax: 2600000, currency: 'INR', positions: 2, status: 'open', skills: ['React', 'TypeScript', 'Node.js'], recruiter: emp1._id, team: alpha._id, createdBy: hr._id, closingDate: addDays(today, 21), description: 'Build and maintain modern web applications using React and TypeScript.' },
    { title: 'Java Backend Engineer', client: blueOrbit._id, location: 'Pune', employmentType: 'full_time', salaryMin: 1500000, salaryMax: 2200000, currency: 'INR', positions: 3, status: 'open', skills: ['Java', 'Spring Boot', 'MongoDB'], recruiter: emp2._id, team: alpha._id, createdBy: hr._id, closingDate: addDays(today, 30), description: 'Design scalable backend services for lending products.' },
    { title: 'Data Analyst', client: greenLeaf._id, location: 'Remote', employmentType: 'remote', salaryMin: 900000, salaryMax: 1400000, currency: 'INR', positions: 1, status: 'open', skills: ['SQL', 'Python', 'Power BI'], recruiter: emp3._id, team: beta._id, createdBy: hr._id, closingDate: addDays(today, 14), description: 'Own retail analytics dashboards and reporting.' },
    { title: 'QA Automation Engineer', client: apex._id, location: 'Ahmedabad (Hybrid)', employmentType: 'contract', salaryMin: 1200000, salaryMax: 1600000, currency: 'INR', positions: 2, status: 'open', skills: ['Playwright', 'JavaScript', 'CI/CD'], recruiter: emp4._id, team: beta._id, createdBy: hr._id, closingDate: addDays(today, 25), description: 'Build end-to-end automated test suites for the healthcare platform.' },
    { title: 'Logistics Operations Executive', client: sunrise._id, location: 'Hyderabad', employmentType: 'full_time', salaryMin: 600000, salaryMax: 900000, currency: 'INR', positions: 1, status: 'on_hold', skills: ['MS Excel', 'Operations', 'Communication'], recruiter: emp3._id, team: beta._id, createdBy: hr._id, description: 'Coordinate dispatch and vendor operations for the supply chain.' },
  ]);
  const [reactJob, javaJob, analystJob, qaJob, opsJob] = jobs;

  // --- Candidates (5) -----------------------------------------------------
  const candidateSeed = [
    ['Isha', 'Kapoor', 'isha.kapoor@example.com', '+91 90000 20101', 'Bengaluru', 'Infosys', 6, ['React', 'TypeScript', 'Redux'], 'linkedin', emp1, alpha, 'active', 'Strong React developer with product company experience.'],
    ['Rahul', 'Deshmukh', 'rahul.deshmukh@example.com', '+91 90000 20102', 'Pune', 'Tata Consultancy Services', 5, ['Java', 'Spring Boot', 'AWS'], 'referral', emp2, alpha, 'active', 'Backend engineer focused on fintech platforms.'],
    ['Meera', 'Joshi', 'meera.joshi@example.com', '+91 90000 20103', 'Mumbai', 'Retail Corp', 4, ['SQL', 'Python', 'Tableau'], 'job_board', emp3, beta, 'active', 'Retail domain analyst with strong SQL.'],
    ['Karan', 'Malhotra', 'karan.malhotra@example.com', '+91 90000 20104', 'Delhi', 'StartupHub Technologies', 7, ['React', 'Node.js', 'MongoDB'], 'agency', emp1, alpha, 'active', 'Full stack developer, comfortable owning features end-to-end.'],
    ['Divya', 'Menon', 'divya.menon@example.com', '+91 90000 20105', 'Kochi', 'QualityWorks', 3, ['Playwright', 'Cypress', 'JavaScript'], 'linkedin', emp4, beta, 'active', 'QA engineer with automation focus.'],
  ];
  const candidates = await Candidate.create(candidateSeed.map(([firstName, lastName, email, phone, location, currentCompany, experienceYears, skills, source, owner, team, status, notes]) => ({
    firstName, lastName, email, phone, location, currentCompany, experienceYears, skills, source, status, notes,
    owner: owner._id, team: team._id, createdBy: owner._id,
  })));
  const [c1, c2, c3, c4, c5] = candidates;

  // --- Applications (5) ---------------------------------------------------
  const applicationSeed = [
    [c1, reactJob, 'interview', emp1, alpha, 'company', 18],
    [c2, javaJob, 'screening', emp2, alpha, 'company', 20],
    [c3, analystJob, 'offer', emp3, beta, 'easy_apply', 12],
    [c4, reactJob, 'applied', emp1, alpha, 'easy_apply', 15],
    [c5, qaJob, 'rejected', emp4, beta, 'company', 9],
  ];
  const applications = await Application.create(applicationSeed.map(([candidate, job, stage, assignedTo, team, source], i) => ({
    candidate: candidate._id,
    job: job._id,
    stage,
    source,
    appliedAt: addDays(today, -(18 - i * 3)),
    assignedTo: assignedTo._id,
    recruiter: assignedTo._id,
    team: team._id,
    createdBy: assignedTo._id,
    statusHistory: [
      { at: addDays(today, -(18 - i * 3)), by: assignedTo._id, to: 'applied', note: 'Application created' },
      { at: new Date(), by: assignedTo._id, from: 'applied', to: stage, note: 'Stage updated' },
    ],
  })));

  // --- Interviews (5) -----------------------------------------------------
  const interviews = await Interview.create([
    { candidate: c1._id, application: applications[0]._id, job: reactJob._id, round: 'Technical Round 1', interviewers: [lead1._id, emp1._id], scheduledAt: addDays(today, 1), durationMinutes: 60, mode: 'video', location: 'https://meet.example.com/react-round1', status: 'scheduled', team: alpha._id, createdBy: lead1._id, notes: 'Focus on React architecture and state management.' },
    { candidate: c3._id, application: applications[2]._id, job: analystJob._id, round: 'Client Round', interviewers: [lead2._id, emp3._id], scheduledAt: addDays(today, 2), durationMinutes: 45, mode: 'video', location: 'https://meet.example.com/analyst-client', status: 'scheduled', team: beta._id, createdBy: lead2._id },
    { candidate: c2._id, application: applications[1]._id, job: javaJob._id, round: 'Screening Call', interviewers: [emp2._id], scheduledAt: addDays(today, -2), durationMinutes: 30, mode: 'phone', location: '+91 90000 20102', status: 'completed', team: alpha._id, createdBy: emp2._id },
    { candidate: c5._id, application: applications[4]._id, job: qaJob._id, round: 'Technical Round', interviewers: [lead2._id], scheduledAt: addDays(today, -5), durationMinutes: 60, mode: 'onsite', location: 'Apex Healthcare, Ahmedabad', status: 'completed', team: beta._id, createdBy: lead2._id },
    { candidate: c4._id, application: applications[3]._id, job: reactJob._id, round: 'HR Round', interviewers: [hr._id], scheduledAt: addDays(today, 3), durationMinutes: 30, mode: 'video', location: 'https://meet.example.com/react-hr', status: 'scheduled', team: alpha._id, createdBy: hr._id },
  ]);

  // --- Interview feedback (2, for the completed interviews) --------------
  await InterviewFeedback.create([
    { interview: interviews[2]._id, candidate: c2._id, interviewer: emp2._id, rating: 3, technicalScore: 3, communicationScore: 4, recommendation: 'hold', strengths: 'Good fundamentals and clear communication.', weaknesses: 'Limited exposure to distributed systems.', comments: 'Recommend a deeper technical round.', team: alpha._id, createdBy: emp2._id },
    { interview: interviews[3]._id, candidate: c5._id, interviewer: lead2._id, rating: 2, technicalScore: 2, communicationScore: 3, recommendation: 'reject', strengths: 'Familiar with test tooling.', weaknesses: 'Automation depth below requirement for a senior role.', comments: 'Not a fit for this position.', team: beta._id, createdBy: lead2._id },
  ]);

  // --- Attendance (5 per employee = 20) ----------------------------------
  const workdays = recentWorkdays(5);
  const attendanceDocs = [];
  staff.forEach(({ user, team }, empIndex) => {
    workdays.forEach((date, dayIndex) => {
      const checkIn = new Date(date.getTime() + (9 * 60 + 10 + empIndex * 7) * 60000 - date.getTime() % 60000);
      const checkOut = new Date(date.getTime() + (18 * 60 + empIndex * 5 + dayIndex * 4) * 60000);
      let status = 'present';
      if (empIndex === 2 && dayIndex === 1) status = 'wfh';
      if (empIndex === 1 && dayIndex === 2) status = 'late';
      if (empIndex === 3 && dayIndex === 3) status = 'half_day';
      attendanceDocs.push({
        employee: user._id,
        workDate: date,
        checkIn,
        checkOut,
        status,
        workedMinutes: Math.max(0, Math.round((checkOut - checkIn) / 60000)),
        team: team._id,
        createdBy: user._id,
      });
    });
  });
  await Attendance.insertMany(attendanceDocs);

  // --- Daily work (5) -----------------------------------------------------
  const dailySeed = [
    [emp1, workdays[0], 5, 3, 'approved', 'Applied to 5 company postings and 3 easy-apply roles.'],
    [emp1, workdays[1], 4, 2, 'submitted', 'Sourced and applied for frontend roles shortlisted with the client.'],
    [emp2, workdays[0], 6, 4, 'approved', 'Backend roles applied along with two referrals.'],
    [emp3, workdays[0], 3, 5, 'submitted', 'Sourcing outreach for analytics and operations roles.'],
    [emp4, workdays[1], 4, 3, 'correction_requested', 'QA roles applied; evidence pending for two applications.'],
  ];
  const dailyDocs = dailySeed.map(([user, date, company, easy, status, notes], i) => {
    const lead = staff.find((s) => s.user._id.equals(user._id)).lead;
    const total = company + easy;
    const reviewed = ['approved', 'rejected', 'correction_requested'].includes(status);
    const history = [{
      at: new Date(date.getTime() + 19 * 3600000),
      by: user._id,
      byName: user.name,
      action: 'submitted',
      toStatus: 'submitted',
      comment: 'Daily work submitted',
    }];
    if (reviewed) {
      history.push({
        at: new Date(date.getTime() + 20 * 3600000),
        by: lead._id,
        byName: lead.name,
        action: status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'correction_requested',
        fromStatus: 'submitted',
        toStatus: status,
        comment: status === 'approved' ? 'Verified and approved.' : 'Please attach supporting evidence for two applications.',
      });
    }
    return {
      employee: user._id,
      workDate: date,
      companyApplications: company,
      easyApplyApplications: easy,
      totalApplications: total,
      notes,
      status,
      submittedAt: new Date(date.getTime() + 19 * 3600000),
      reviewedBy: reviewed ? lead._id : undefined,
      reviewedAt: reviewed ? new Date(date.getTime() + 20 * 3600000) : undefined,
      reviewComment: status === 'approved' ? 'Verified and approved.' : undefined,
      correctionReason: status === 'correction_requested' ? 'Please attach supporting evidence for two applications.' : undefined,
      evidence: i === 0 ? [{ kind: 'note', note: 'Screenshot batch stored in the shared drive.', uploadedBy: user._id }] : [],
      history,
      team: staff.find((s) => s.user._id.equals(user._id)).team._id,
    };
  });
  await DailyWork.insertMany(dailyDocs);

  // --- Leaves (5) ---------------------------------------------------------
  await Leave.create([
    { employee: emp1._id, type: 'casual', fromDate: addDays(today, 3), toDate: addDays(today, 4), days: 2, reason: 'Family function at hometown', status: 'pending', team: alpha._id, createdBy: emp1._id },
    { employee: emp3._id, type: 'sick', fromDate: addDays(today, -6), toDate: addDays(today, -6), days: 1, reason: 'Fever, doctor advised rest', status: 'approved', decidedBy: hr._id, decidedAt: addDays(today, -7), decisionNote: 'Approved with rest advice', team: beta._id, createdBy: emp3._id },
    { employee: emp4._id, type: 'earned', fromDate: addDays(today, 10), toDate: addDays(today, 12), days: 3, reason: 'Planned family vacation', status: 'pending', team: beta._id, createdBy: emp4._id },
    { employee: emp2._id, type: 'casual', fromDate: addDays(today, 7), toDate: addDays(today, 7), days: 1, reason: 'Personal errand', status: 'rejected', decidedBy: lead1._id, decidedAt: addDays(today, 6), decisionNote: 'Clashes with client interview schedule', team: alpha._id, createdBy: emp2._id },
    { employee: emp1._id, type: 'unpaid', fromDate: addDays(today, -14), toDate: addDays(today, -13), days: 2, reason: 'Relocation formalities', status: 'approved', decidedBy: hr._id, decidedAt: addDays(today, -16), decisionNote: 'Approved as unpaid leave', team: alpha._id, createdBy: emp1._id },
  ]);

  // --- Work targets (6: 4 employee + 2 team) -----------------------------
  await WorkTarget.create([
    { scope: 'employee', employee: emp1._id, team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 100, easyApplyTarget: 40, notes: 'Monthly delivery target', createdBy: admin._id },
    { scope: 'employee', employee: emp2._id, team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 90, easyApplyTarget: 35, notes: 'Monthly delivery target', createdBy: admin._id },
    { scope: 'employee', employee: emp3._id, team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 80, easyApplyTarget: 45, notes: 'Monthly sourcing target', createdBy: lead2._id },
    { scope: 'employee', employee: emp4._id, team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 85, easyApplyTarget: 30, notes: 'Monthly sourcing target', createdBy: lead2._id },
    { scope: 'team', team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 190, easyApplyTarget: 75, notes: 'Alpha team monthly target', createdBy: admin._id },
    { scope: 'team', team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 165, easyApplyTarget: 75, notes: 'Beta team monthly target', createdBy: admin._id },
  ]);

  // --- Marketing (5) ------------------------------------------------------
  await MarketingActivity.create([
    { title: 'LinkedIn hiring campaign — React roles', channel: 'linkedin', type: 'campaign', status: 'active', startDate: addDays(today, -10), endDate: addDays(today, 20), budget: 25000, leadsGenerated: 46, description: 'Sponsored posts targeting React developers in Bengaluru.', owner: emp1._id, team: alpha._id, createdBy: hr._id },
    { title: 'Campus outreach — Tier 2 colleges', channel: 'event', type: 'event', status: 'planned', startDate: addDays(today, 15), endDate: addDays(today, 16), budget: 60000, leadsGenerated: 0, description: 'Two-day hiring drive for analyst and QA roles.', owner: emp3._id, team: beta._id, createdBy: hr._id },
    { title: 'Referral push for backend roles', channel: 'email', type: 'outreach', status: 'completed', startDate: addDays(today, -25), endDate: addDays(today, -12), budget: 0, leadsGenerated: 18, description: 'Internal employee referral campaign for Java roles.', owner: emp2._id, team: alpha._id, createdBy: hr._id },
    { title: 'Facebook ad — QA talent pool', channel: 'facebook', type: 'lead_generation', status: 'active', startDate: addDays(today, -5), endDate: addDays(today, 25), budget: 15000, leadsGenerated: 27, description: 'Lead generation for automation testing profiles.', owner: emp4._id, team: beta._id, createdBy: hr._id },
    { title: 'WhatsApp outreach — Logistics ops', channel: 'whatsapp', type: 'outreach', status: 'planned', startDate: addDays(today, 8), endDate: addDays(today, 22), budget: 5000, leadsGenerated: 0, description: 'Outreach to operations executives in Hyderabad.', owner: emp3._id, team: beta._id, createdBy: hr._id },
  ]);

  // --- Follow-ups (5) -----------------------------------------------------
  await FollowUp.create([
    { leadName: 'Nandini Rao', company: 'TechNova Solutions', contactEmail: 'nandini.rao@technova.example', contactPhone: '+91 98100 12001', dueDate: addDays(today, 1), status: 'pending', priority: 'high', channel: 'call', notes: 'Confirm interview panel availability.', owner: emp1._id, team: alpha._id, createdBy: emp1._id },
    { leadName: 'Siddharth Jain', company: 'BlueOrbit Systems', contactEmail: 'sid.jain@blueorbit.example', contactPhone: '+91 98100 12002', dueDate: addDays(today, -1), status: 'pending', priority: 'medium', channel: 'email', notes: 'Share shortlisted backend profiles.', owner: emp2._id, team: alpha._id, createdBy: emp2._id },
    { leadName: 'Ritika Shah', company: 'GreenLeaf Retail', contactEmail: 'ritika@greenleaf.example', contactPhone: '+91 98100 12003', dueDate: addDays(today, 4), status: 'pending', priority: 'low', channel: 'linkedin', notes: 'Follow up on analyst offer status.', owner: emp3._id, team: beta._id, createdBy: emp3._id },
    { leadName: 'Manish Gupta', company: 'Apex Healthcare', contactEmail: 'manish@apexhealth.example', contactPhone: '+91 98100 12004', dueDate: addDays(today, -5), status: 'completed', priority: 'medium', channel: 'call', completedAt: addDays(today, -5), outcome: 'Panel confirmed for next week.', owner: emp4._id, team: beta._id, createdBy: emp4._id },
    { leadName: 'Deepa Krishnan', company: 'Sunrise Logistics', contactEmail: 'deepa@sunriselogistics.example', contactPhone: '+91 98100 12005', dueDate: addDays(today, 2), status: 'pending', priority: 'high', channel: 'meeting', notes: 'Discuss operations hiring plan for the quarter.', owner: emp3._id, team: beta._id, createdBy: emp3._id },
  ]);

  // --- Support tickets (5) ------------------------------------------------
  await SupportTicket.create([
    { subject: 'Unable to download candidate resume', description: 'The resume download shows access denied for a candidate in my team.', category: 'recruitment_tool', priority: 'high', status: 'open', requester: emp1._id, assignedTo: admin._id, team: alpha._id, createdBy: emp1._id },
    { subject: 'Laptop VPN disconnects frequently', description: 'VPN drops every 30 minutes while working remotely.', category: 'network', priority: 'medium', status: 'in_progress', requester: emp3._id, assignedTo: admin._id, team: beta._id, createdBy: emp3._id },
    { subject: 'Reset email signature template', description: 'Need the updated company signature with new branding.', category: 'software', priority: 'low', status: 'resolved', requester: hr._id, assignedTo: admin._id, resolution: 'Template updated and shared.', resolvedAt: addDays(today, -3), team: alpha._id, createdBy: hr._id },
    { subject: 'Excel export missing latest columns', description: 'The candidates export does not include the new source column.', category: 'recruitment_tool', priority: 'medium', status: 'open', requester: emp2._id, assignedTo: admin._id, team: alpha._id, createdBy: emp2._id },
    { subject: 'Request second monitor for workstation', description: 'Requesting an additional monitor for multi-tasking.', category: 'hardware', priority: 'low', status: 'closed', requester: emp4._id, assignedTo: admin._id, resolution: 'Monitor issued from inventory.', resolvedAt: addDays(today, -8), team: beta._id, createdBy: emp4._id },
  ]);

  // --- Settings -----------------------------------------------------------
  await Setting.findOneAndUpdate(
    { key: 'org' },
    {
      $set: {
        value: {
          companyName: 'Staffing Management CRM',
          defaultCurrency: 'INR',
          workWeek: 'mon-fri',
          timezone: 'Asia/Kolkata',
          notificationsEnabled: true,
          reviewSlaHours: 48,
          evidenceDisclaimer: 'Evidence is supporting information only and is not automatic proof of a successful application submission.',
        },
        updatedBy: admin._id,
      },
    },
    { upsert: true },
  );

  // --- Notifications ------------------------------------------------------
  await Notification.insertMany([
    { user: admin._id, title: 'Welcome to Staffing CRM', message: 'Your workspace is ready with fresh demo data.', type: 'success', link: '#/dashboard' },
    { user: hr._id, title: 'Candidates awaiting review', message: 'New candidate profiles were added for open positions.', type: 'info', link: '#/candidates' },
    { user: lead1._id, title: 'Team performance ready', message: 'Alpha Recruitment productivity data is available for this month.', type: 'info', link: '#/productivity' },
    { user: lead2._id, title: 'Daily work awaiting review', message: 'A team submission needs your review.', type: 'warning', link: '#/reviews' },
    { user: emp1._id, title: 'Daily work approved', message: 'Your previous submission was approved by your team leader.', type: 'success', link: '#/daily-work' },
    { user: emp4._id, title: 'Correction requested', message: 'Please attach supporting evidence for two applications.', type: 'warning', link: '#/daily-work' },
  ]);

  return {
    teams: teams.length,
    users: users.length,
    clients: clients.length,
    jobs: jobs.length,
    candidates: candidates.length,
    applications: applications.length,
    interviews: interviews.length,
    feedback: 2,
    attendance: attendanceDocs.length,
    dailyWork: dailyDocs.length,
    leaves: 5,
    targets: 6,
    marketing: 5,
    followups: 5,
    supportTickets: 5,
    notifications: 6,
    settings: 1,
  };
};

const main = async () => {
  const mode = (process.argv[2] || '').toLowerCase();
  ensureUploadDirs();
  await connect(config.mongoUri);

  try {
    if (mode === 'inspect') {
      await inspect();
    } else if (mode === 'backup') {
      await inspect();
      await backup();
    } else if (mode === 'reset') {
      if (!process.argv.includes('--confirm')) {
        console.error('Refusing to wipe data without --confirm. Run: node scripts/reset-fresh-data.js reset --confirm');
        process.exitCode = 1;
        return;
      }
      const info = await inspect();
      const backupDir = await backup();
      console.log(`SAFETY_BACKUP=${backupDir}`);
      await wipe();
      await reconcileIndexes();
      await ensureRoleDefaults();
      const summary = await seedFreshData();
      console.log('SEED_SUMMARY=' + JSON.stringify(summary));
      console.log(`DB=${info.dbName}`);
      console.log('RESET_DONE=1');
    } else {
      console.log('Usage: node scripts/reset-fresh-data.js [inspect|backup|reset --confirm]');
    }
  } finally {
    await disconnect();
  }
};

main().catch((err) => {
  console.error('FAILED:', err.message);
  process.exitCode = 1;
});
