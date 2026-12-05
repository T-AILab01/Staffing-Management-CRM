const bcrypt = require('bcryptjs');
const config = require('./config/env');
const { connect, disconnect, mongoose } = require('./config/db');
const { ensureRoleDefaults } = require('./services/permissionService');
const { ensureUploadDirs } = require('./middleware/upload');
const { User } = require('./models/User');
const { Team } = require('./models/Team');
const { Client } = require('./models/Client');
const { Job } = require('./models/Job');
const { Candidate } = require('./models/Candidate');
const { Application } = require('./models/Application');
const { Interview } = require('./models/Interview');
const { InterviewFeedback } = require('./models/InterviewFeedback');
const { Attendance } = require('./models/Attendance');
const { Leave } = require('./models/Leave');
const { MarketingActivity } = require('./models/MarketingActivity');
const { FollowUp } = require('./models/FollowUp');
const { SupportTicket } = require('./models/SupportTicket');
const { Notification } = require('./models/Notification');
const { DailyWork } = require('./models/DailyWork');
const { WorkTarget } = require('./models/WorkTarget');
const { Setting } = require('./models/Setting');
const { formatDateOnly, addDays, parseDateOnly, startOfMonth } = require('./utils/dates');

const DEMO_PASSWORD = 'Admin@12345';

const seedDemoData = async ({ quiet = false } = {}) => {
  const log = (...args) => { if (!quiet) console.log(...args); };
  const today = parseDateOnly(formatDateOnly(new Date()));
  const monthStart = startOfMonth(today);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const employeeHash = await bcrypt.hash('Employee@12345', 12);

  const teams = await Team.create([
    { name: 'Alpha Recruitment', code: 'ALPHA', department: 'Recruitment', description: 'Core hiring delivery team' },
    { name: 'Beta Sourcing', code: 'BETA', department: 'Sourcing', description: 'Talent sourcing and outreach team' },
  ]);
  const [alpha, beta] = teams;

  const users = await User.create([
    { name: 'Aarav Mehta', email: 'admin@staffingcrm.local', passwordHash, role: 'admin', designation: 'System Administrator', employeeCode: 'EMP-001' },
    { name: 'Neha Sharma', email: 'hr@staffingcrm.local', passwordHash, role: 'hr', designation: 'HR Manager', employeeCode: 'EMP-002' },
    { name: 'Rohan Verma', email: 'lead@staffingcrm.local', passwordHash, role: 'team_leader', team: alpha._id, designation: 'Team Leader', employeeCode: 'EMP-003' },
    { name: 'Kavya Iyer', email: 'lead2@staffingcrm.local', passwordHash, role: 'team_leader', team: beta._id, designation: 'Team Leader', employeeCode: 'EMP-004' },
    { name: 'Ananya Rao', email: 'employee@staffingcrm.local', passwordHash: employeeHash, role: 'employee', team: alpha._id, designation: 'Recruiter', employeeCode: 'EMP-005' },
    { name: 'Vikram Singh', email: 'vikram@staffingcrm.local', passwordHash: employeeHash, role: 'employee', team: alpha._id, designation: 'Recruiter', employeeCode: 'EMP-006' },
    { name: 'Sneha Patel', email: 'sneha@staffingcrm.local', passwordHash: employeeHash, role: 'employee', team: beta._id, designation: 'Sourcing Specialist', employeeCode: 'EMP-007' },
    { name: 'Arjun Nair', email: 'arjun@staffingcrm.local', passwordHash: employeeHash, role: 'employee', team: beta._id, designation: 'Recruiter', employeeCode: 'EMP-008' },
  ]);
  const [admin, hr, leadAlpha, leadBeta, emp1, emp2, emp3, emp4] = users;

  alpha.leader = leadAlpha._id;
  beta.leader = leadBeta._id;
  await Promise.all([alpha.save(), beta.save()]);

  const clients = await Client.create([
    { name: 'TechNova Solutions', company: 'TechNova Solutions Pvt Ltd', email: 'talent@technova.example', phone: '+91 98100 11001', industry: 'Technology', location: 'Bengaluru', website: 'https://technova.example', team: alpha._id, owner: hr._id, createdBy: admin._id },
    { name: 'BlueOrbit Systems', company: 'BlueOrbit Systems Inc', email: 'hiring@blueorbit.example', phone: '+91 98100 11002', industry: 'FinTech', location: 'Pune', website: 'https://blueorbit.example', team: alpha._id, owner: emp1._id, createdBy: hr._id },
    { name: 'GreenLeaf Retail', company: 'GreenLeaf Retail LLP', email: 'people@greenleaf.example', phone: '+91 98100 11003', industry: 'Retail', location: 'Mumbai', website: 'https://greenleaf.example', team: beta._id, owner: emp3._id, createdBy: hr._id },
  ]);
  const [techNova, blueOrbit, greenLeaf] = clients;

  const jobs = await Job.create([
    { title: 'Senior React Developer', client: techNova._id, location: 'Bengaluru (Hybrid)', employmentType: 'full_time', salaryMin: 1800000, salaryMax: 2600000, currency: 'INR', positions: 2, status: 'open', skills: ['React', 'TypeScript', 'Node.js'], recruiter: emp1._id, team: alpha._id, createdBy: hr._id, closingDate: addDays(today, 21), description: 'Build and maintain modern web applications using React and TypeScript.' },
    { title: 'Java Backend Engineer', client: blueOrbit._id, location: 'Pune', employmentType: 'full_time', salaryMin: 1500000, salaryMax: 2200000, currency: 'INR', positions: 3, status: 'open', skills: ['Java', 'Spring Boot', 'MongoDB'], recruiter: emp2._id, team: alpha._id, createdBy: hr._id, closingDate: addDays(today, 30), description: 'Design scalable backend services for lending products.' },
    { title: 'Data Analyst', client: greenLeaf._id, location: 'Remote', employmentType: 'remote', salaryMin: 900000, salaryMax: 1400000, currency: 'INR', positions: 1, status: 'open', skills: ['SQL', 'Python', 'Power BI'], recruiter: emp3._id, team: beta._id, createdBy: hr._id, closingDate: addDays(today, 14), description: 'Own retail analytics dashboards and reporting.' },
    { title: 'HR Coordinator', client: techNova._id, location: 'Bengaluru', employmentType: 'full_time', salaryMin: 500000, salaryMax: 800000, currency: 'INR', positions: 1, status: 'on_hold', skills: ['HR operations', 'Communication'], recruiter: emp4._id, team: beta._id, createdBy: hr._id, description: 'Coordinate onboarding and employee engagement.' },
    { title: 'QA Automation Engineer', client: blueOrbit._id, location: 'Pune (Hybrid)', employmentType: 'contract', salaryMin: 1200000, salaryMax: 1600000, currency: 'INR', positions: 2, status: 'open', skills: ['Playwright', 'JavaScript', 'CI/CD'], recruiter: emp2._id, team: alpha._id, createdBy: hr._id, closingDate: addDays(today, 25), description: 'Build end-to-end automated test suites.' },
  ]);
  const [reactJob, javaJob, analystJob, hrJob, qaJob] = jobs;

  const candidateData = [
    ['Isha', 'Kapoor', 'isha.kapoor@example.com', 'React developer with 6 years experience', 6, ['React', 'TypeScript', 'Redux'], 'linkedin', emp1._id, alpha._id, 'active'],
    ['Rahul', 'Deshmukh', 'rahul.deshmukh@example.com', 'Backend engineer focused on fintech', 5, ['Java', 'Spring Boot', 'AWS'], 'referral', emp2._id, alpha._id, 'active'],
    ['Meera', 'Joshi', 'meera.joshi@example.com', 'Analyst with retail domain expertise', 4, ['SQL', 'Python', 'Tableau'], 'job_board', emp3._id, beta._id, 'active'],
    ['Karan', 'Malhotra', 'karan.malhotra@example.com', 'Full stack developer', 7, ['React', 'Node.js', 'MongoDB'], 'agency', emp1._id, alpha._id, 'active'],
    ['Divya', 'Menon', 'divya.menon@example.com', 'QA engineer with automation focus', 3, ['Playwright', 'Cypress'], 'linkedin', emp4._id, beta._id, 'active'],
    ['Aditya', 'Bose', 'aditya.bose@example.com', 'HR generalist', 4, ['HR operations', 'Recruitment'], 'walk_in', emp4._id, beta._id, 'inactive'],
  ];
  const candidates = await Candidate.create(candidateData.map(([firstName, lastName, email, notes, experienceYears, skills, source, owner, team, status], i) => ({
    firstName, lastName, email, phone: `+91 90000 20${String(i + 1).padStart(3, '0')}`,
    location: ['Bengaluru', 'Pune', 'Mumbai', 'Delhi'][i % 4],
    currentCompany: ['Infosys', 'Tata Consultancy', 'Retail Corp', 'StartupHub'][i % 4],
    experienceYears, skills, source, owner, team, status, notes,
    createdBy: owner,
  })));
  const [c1, c2, c3, c4, c5, c6] = candidates;

  const applicationData = [
    [c1, reactJob, 'interview', emp1, alpha, 'company'],
    [c2, javaJob, 'screening', emp2, alpha, 'company'],
    [c3, analystJob, 'offer', emp3, beta, 'easy_apply'],
    [c4, reactJob, 'applied', emp1, alpha, 'easy_apply'],
    [c5, qaJob, 'rejected', emp4, beta, 'company'],
    [c6, hrJob, 'applied', emp4, beta, 'company'],
  ];
  const applications = await Application.create(applicationData.map(([candidate, job, stage, assignedTo, team, source], i) => ({
    candidate: candidate._id,
    job: job._id,
    stage,
    source,
    appliedAt: addDays(today, -(20 - i * 2)),
    assignedTo: assignedTo._id,
    recruiter: assignedTo._id,
    team: team._id,
    createdBy: assignedTo._id,
    statusHistory: [{ at: addDays(today, -(20 - i * 2)), by: assignedTo._id, to: 'applied', note: 'Application created' }, { at: new Date(), by: assignedTo._id, from: 'applied', to: stage, note: 'Stage updated' }],
  })));

  const interviews = await Interview.create([
    { candidate: c1._id, application: applications[0]._id, job: reactJob._id, round: 'Technical Round 1', interviewers: [leadAlpha._id, emp1._id], scheduledAt: addDays(today, 1), durationMinutes: 60, mode: 'video', location: 'https://meet.example.com/react-round1', status: 'scheduled', team: alpha._id, createdBy: leadAlpha._id, notes: 'Focus on React architecture and state management.' },
    { candidate: c3._id, application: applications[2]._id, job: analystJob._id, round: 'Client Round', interviewers: [leadBeta._id, emp3._id], scheduledAt: addDays(today, 2), durationMinutes: 45, mode: 'video', location: 'https://meet.example.com/analyst-client', status: 'scheduled', team: beta._id, createdBy: leadBeta._id },
    { candidate: c2._id, application: applications[1]._id, job: javaJob._id, round: 'Screening Call', interviewers: [emp2._id], scheduledAt: addDays(today, -2), durationMinutes: 30, mode: 'phone', location: '+91 90000 20002', status: 'completed', team: alpha._id, createdBy: emp2._id },
    { candidate: c5._id, application: applications[4]._id, job: qaJob._id, round: 'Technical Round', interviewers: [leadBeta._id], scheduledAt: addDays(today, -5), durationMinutes: 60, mode: 'onsite', location: 'BlueOrbit Pune office', status: 'completed', team: beta._id, createdBy: leadBeta._id },
  ]);

  await InterviewFeedback.create([
    { interview: interviews[2]._id, candidate: c2._id, interviewer: emp2._id, rating: 3, technicalScore: 3, communicationScore: 4, recommendation: 'hold', strengths: 'Good fundamentals and clear communication.', weaknesses: 'Limited exposure to distributed systems.', comments: 'Recommend a deeper technical round.', team: alpha._id, createdBy: emp2._id },
    { interview: interviews[3]._id, candidate: c5._id, interviewer: leadBeta._id, rating: 2, technicalScore: 2, communicationScore: 3, recommendation: 'reject', strengths: 'Familiar with test tooling.', weaknesses: 'Automation depth below requirement.', comments: 'Not a fit for the senior QA role.', team: beta._id, createdBy: leadBeta._id },
  ]);

  const attendanceDocs = [];
  const dailyDocs = [];
  const employees = [
    { user: emp1, team: alpha, lead: leadAlpha },
    { user: emp2, team: alpha, lead: leadAlpha },
    { user: emp3, team: beta, lead: leadBeta },
    { user: emp4, team: beta, lead: leadBeta },
  ];

  let workDayIndex = 0;
  for (let offset = 20; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;

    employees.forEach(({ user, team, lead }, empIndex) => {
      const checkIn = new Date(date.getTime() + (9 * 60 + 15 + empIndex * 5) * 60000);
      const checkOut = new Date(date.getTime() + (18 * 60 + empIndex * 7) * 60000);
      attendanceDocs.push({
        employee: user._id,
        workDate: date,
        checkIn,
        checkOut,
        status: empIndex === 2 && workDayIndex % 4 === 0 ? 'wfh' : 'present',
        team: team._id,
        createdBy: user._id,
      });

      const company = 4 + ((workDayIndex + empIndex * 2) % 6);
      const easy = 2 + ((workDayIndex + empIndex) % 4);
      let status = 'approved';
      if (workDayIndex === 0 && empIndex === 0) status = 'submitted';
      if (workDayIndex === 2 && empIndex === 1) status = 'submitted';
      if (workDayIndex === 5 && empIndex === 2) status = 'correction_requested';
      if (workDayIndex === 8 && empIndex === 3) status = 'rejected';

      const history = [{
        at: new Date(date.getTime() + 19 * 3600000),
        by: user._id,
        byName: user.name,
        action: 'submitted',
        toStatus: 'submitted',
        comment: 'Daily work submitted',
      }];
      if (['approved', 'rejected', 'correction_requested'].includes(status)) {
        history.push({
          at: new Date(date.getTime() + 20 * 3600000),
          by: lead._id,
          byName: lead.name,
          action: status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'correction_requested',
          fromStatus: 'submitted',
          toStatus: status,
          comment: status === 'approved' ? 'Verified and approved.' : status === 'rejected' ? 'Counts do not match the tracking sheet.' : 'Please attach supporting evidence for two applications.',
        });
      }

      dailyDocs.push({
        employee: user._id,
        workDate: date,
        companyApplications: company,
        easyApplyApplications: easy,
        totalApplications: company + easy,
        notes: `Applied to ${company} company postings and ${easy} easy-apply roles.`,
        status,
        submittedAt: new Date(date.getTime() + 19 * 3600000),
        reviewedBy: ['approved', 'rejected', 'correction_requested'].includes(status) ? lead._id : undefined,
        reviewedAt: ['approved', 'rejected', 'correction_requested'].includes(status) ? new Date(date.getTime() + 20 * 3600000) : undefined,
        reviewComment: status === 'approved' ? 'Verified and approved.' : undefined,
        rejectionReason: status === 'rejected' ? 'Counts do not match the tracking sheet.' : undefined,
        correctionReason: status === 'correction_requested' ? 'Please attach supporting evidence for two applications.' : undefined,
        evidence: workDayIndex === 1 && empIndex === 0
          ? [{ kind: 'note', note: 'Screenshot batch stored in the shared drive under November applications.', uploadedBy: user._id }]
          : [],
        history,
        team: team._id,
      });
    });
    workDayIndex += 1;
  }
  await Attendance.insertMany(attendanceDocs);
  await DailyWork.insertMany(dailyDocs);

  await Leave.create([
    { employee: emp1._id, type: 'casual', fromDate: addDays(today, 3), toDate: addDays(today, 4), days: 2, reason: 'Family function', status: 'pending', team: alpha._id, createdBy: emp1._id },
    { employee: emp3._id, type: 'sick', fromDate: addDays(today, -6), toDate: addDays(today, -6), days: 1, reason: 'Fever and rest advised', status: 'approved', decidedBy: hr._id, decidedAt: addDays(today, -7), decisionNote: 'Approved with rest advice', team: beta._id, createdBy: emp3._id },
    { employee: emp4._id, type: 'earned', fromDate: addDays(today, 10), toDate: addDays(today, 12), days: 3, reason: 'Planned vacation', status: 'pending', team: beta._id, createdBy: emp4._id },
  ]);

  await MarketingActivity.create([
    { title: 'LinkedIn hiring campaign — React roles', channel: 'linkedin', type: 'campaign', status: 'active', startDate: addDays(today, -10), endDate: addDays(today, 20), budget: 25000, leadsGenerated: 46, description: 'Sponsored posts targeting React developers in Bengaluru.', owner: emp1._id, team: alpha._id, createdBy: hr._id },
    { title: 'Campus outreach — Tier 2 colleges', channel: 'event', type: 'event', status: 'planned', startDate: addDays(today, 15), endDate: addDays(today, 16), budget: 60000, leadsGenerated: 0, description: 'Two-day hiring drive for analyst and QA roles.', owner: emp3._id, team: beta._id, createdBy: hr._id },
    { title: 'Referral push for backend roles', channel: 'email', type: 'outreach', status: 'completed', startDate: addDays(today, -25), endDate: addDays(today, -12), budget: 0, leadsGenerated: 18, description: 'Internal referral campaign.', owner: emp2._id, team: alpha._id, createdBy: hr._id },
  ]);

  await FollowUp.create([
    { leadName: 'Nandini Rao', company: 'TechNova Solutions', contactEmail: 'nandini.rao@technova.example', contactPhone: '+91 98100 12001', dueDate: addDays(today, 1), status: 'pending', priority: 'high', channel: 'call', notes: 'Confirm interview panel availability.', owner: emp1._id, team: alpha._id, createdBy: emp1._id },
    { leadName: 'Siddharth Jain', company: 'BlueOrbit Systems', contactEmail: 'sid.jain@blueorbit.example', dueDate: addDays(today, -1), status: 'pending', priority: 'medium', channel: 'email', notes: 'Share shortlisted profiles.', owner: emp2._id, team: alpha._id, createdBy: emp2._id },
    { leadName: 'Ritika Shah', company: 'GreenLeaf Retail', contactEmail: 'ritika@greenleaf.example', dueDate: addDays(today, 4), status: 'pending', priority: 'low', channel: 'linkedin', notes: 'Follow up on analyst offer status.', owner: emp3._id, team: beta._id, createdBy: emp3._id },
    { leadName: 'Manish Gupta', company: 'TechNova Solutions', contactEmail: 'manish@technova.example', dueDate: addDays(today, -5), status: 'completed', priority: 'medium', channel: 'call', completedAt: addDays(today, -5), outcome: 'Panel confirmed for next week.', owner: emp1._id, team: alpha._id, createdBy: emp1._id },
  ]);

  await SupportTicket.create([
    { subject: 'Unable to download candidate resume', description: 'The resume download shows access denied for a candidate in my team.', category: 'recruitment_tool', priority: 'high', status: 'open', requester: emp1._id, assignedTo: admin._id, team: alpha._id, createdBy: emp1._id },
    { subject: 'Laptop VPN intermittent', description: 'VPN disconnects every 30 minutes while working remotely.', category: 'network', priority: 'medium', status: 'in_progress', requester: emp3._id, assignedTo: admin._id, team: beta._id, createdBy: emp3._id },
    { subject: 'Reset email signature template', description: 'Need updated company signature with new branding.', category: 'software', priority: 'low', status: 'resolved', requester: hr._id, assignedTo: admin._id, resolution: 'Template updated and shared.', resolvedAt: addDays(today, -3), team: alpha._id, createdBy: hr._id },
  ]);

  await WorkTarget.create([
    { scope: 'employee', employee: emp1._id, team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 100, easyApplyTarget: 40, totalTarget: 140, notes: 'Monthly delivery target', createdBy: admin._id },
    { scope: 'employee', employee: emp2._id, team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 90, easyApplyTarget: 35, totalTarget: 125, notes: 'Monthly delivery target', createdBy: admin._id },
    { scope: 'employee', employee: emp3._id, team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 80, easyApplyTarget: 45, totalTarget: 125, notes: 'Monthly sourcing target', createdBy: leadBeta._id },
    { scope: 'employee', employee: emp4._id, team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 85, easyApplyTarget: 30, totalTarget: 115, notes: 'Monthly sourcing target', createdBy: leadBeta._id },
    { scope: 'team', team: alpha._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 190, easyApplyTarget: 75, totalTarget: 265, notes: 'Alpha team monthly target', createdBy: admin._id },
    { scope: 'team', team: beta._id, period: 'monthly', effectiveFrom: monthStart, companyTarget: 165, easyApplyTarget: 75, totalTarget: 240, notes: 'Beta team monthly target', createdBy: admin._id },
  ]);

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
      },
    },
    { upsert: true },
  );

  await Notification.insertMany([
    { user: admin._id, title: 'Welcome to Staffing CRM', message: 'Your workspace is ready. Review permissions and demo data from the dashboard.', type: 'success', link: '#/dashboard' },
    { user: admin._id, title: 'Daily work awaiting review', message: 'Some employee submissions are pending review.', type: 'warning', link: '#/reviews' },
    { user: leadAlpha._id, title: 'Team performance ready', message: 'Alpha Recruitment productivity data is available for this month.', type: 'info', link: '#/productivity' },
    { user: emp1._id, title: 'Daily work approved', message: 'Your previous submission was approved by your team leader.', type: 'success', link: '#/daily-work' },
  ]);

  log('Demo data seeded successfully.');
  log('Accounts (all demo users share appropriate passwords):');
  log(`  Admin:       admin@staffingcrm.local / Admin@12345`);
  log(`  HR:          hr@staffingcrm.local / Admin@12345`);
  log(`  Team Leader: lead@staffingcrm.local / Admin@12345`);
  log(`  Employee:    employee@staffingcrm.local / Employee@12345`);
  log(`  Additional:  vikram@ / sneha@ / arjun@staffingcrm.local / Employee@12345`);

  return { users: users.length, teams: teams.length, candidates: candidates.length, jobs: jobs.length, dailyWork: dailyDocs.length };
};

const autoSeedIfEmpty = async () => {
  const count = await User.countDocuments();
  if (count > 0) return false;
  console.log('Empty database detected — seeding demo workspace...');
  await seedDemoData({ quiet: false });
  return true;
};

module.exports = { seedDemoData, autoSeedIfEmpty };

if (require.main === module) {
  (async () => {
    try {
      ensureUploadDirs();
      await connect(config.mongoUri);
      await ensureRoleDefaults();
      const count = await User.countDocuments();
      if (count > 0) {
        console.log(`Database already contains ${count} users. Seed skipped to protect existing records.`);
        console.log('Drop the database manually if you intentionally want a fresh demo workspace.');
        await disconnect();
        process.exit(0);
      }
      const summary = await seedDemoData();
      if (process.argv.includes('--json')) console.log(JSON.stringify(summary));
      await disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Seeding failed:', err);
      process.exit(1);
    }
  })();
}
