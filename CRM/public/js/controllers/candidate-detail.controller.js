angular.module('crmApp')

  .controller('CandidateDetailController', ['$routeParams', '$location', 'api', 'auth', 'toast', 'modal', 'lookup', 'ui',
    function ($routeParams, $location, api, auth, toast, modal, lookup, ui) {
      const vm = this;
      const candidateId = $routeParams.id;

      vm.candidate = null;
      vm.loading = true;
      vm.error = '';
      vm.canEdit = auth.can('candidates', 'edit');
      vm.canUpload = auth.can('candidates', 'upload');
      vm.canDownload = auth.can('candidates', 'download');
      vm.canApply = auth.can('applications', 'create');
      vm.canInterview = auth.can('interviews', 'create');

      vm.editOpen = false;
      vm.form = {};
      vm.formError = '';
      vm.saving = false;

      vm.resumeFile = null;
      vm.uploading = false;

      vm.appOpen = false;
      vm.app = {};
      vm.appSaving = false;
      vm.jobs = [];
      vm.users = [];

      vm.interviewOpen = false;
      vm.interview = {};
      vm.interviewSaving = false;

      vm.humanize = ui.humanize;
      vm.displayDate = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      };
      vm.displayDateTime = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      };

      vm.load = () => {
        vm.loading = true;
        vm.error = '';
        return api.get(`/candidates/${candidateId}/details`)
          .then((data) => {
            vm.candidate = data.item;
            vm.applications = data.item.applications || [];
            vm.interviews = data.item.interviews || [];
            vm.feedback = data.item.feedback || [];
          })
          .catch((err) => { vm.error = err.message || 'Could not load candidate.'; })
          .then(() => { vm.loading = false; });
      };

      vm.back = () => $location.path('/candidates');

      const loadOptions = () => {
        lookup.options('jobs').then((options) => { vm.jobs = options; }).catch(angular.noop);
        lookup.options('users').then((options) => { vm.users = options; }).catch(angular.noop);
      };

      vm.openEdit = () => {
        const c = vm.candidate;
        vm.form = {
          firstName: c.firstName,
          lastName: c.lastName,
          email: c.email,
          phone: c.phone || '',
          location: c.location || '',
          currentCompany: c.currentCompany || '',
          experienceYears: c.experienceYears || 0,
          source: c.source,
          status: c.status,
          skills: (c.skills || []).join(', '),
          notes: c.notes || '',
        };
        vm.formError = '';
        vm.editOpen = true;
      };

      vm.saveCandidate = () => {
        if (vm.saving) return;
        const payload = angular.extend({}, vm.form, {
          skills: String(vm.form.skills || '').split(',').map((part) => part.trim()).filter(Boolean),
          experienceYears: Number(vm.form.experienceYears || 0),
        });
        vm.saving = true;
        api.put(`/candidates/${candidateId}`, payload)
          .then(() => {
            toast.success('Candidate updated.');
            lookup.invalidate('candidates');
            vm.editOpen = false;
            vm.load();
          })
          .catch((err) => { vm.formError = err.message || 'Could not update candidate.'; })
          .then(() => { vm.saving = false; });
      };

      vm.uploadResume = () => {
        if (!vm.resumeFile) { toast.warning('Choose a PDF or Word document first.'); return; }
        const data = new FormData();
        data.append('resume', vm.resumeFile);
        vm.uploading = true;
        api.upload(`/candidates/${candidateId}/resume`, data)
          .then(() => {
            toast.success('Resume uploaded securely.');
            vm.resumeFile = null;
            vm.load();
          })
          .catch(angular.noop)
          .then(() => { vm.uploading = false; });
      };

      vm.downloadResume = () => {
        const resume = vm.candidate && vm.candidate.resume;
        if (!resume) return;
        api.download(`/candidates/${candidateId}/resume`, null, resume.originalName || 'resume')
          .catch((err) => toast.error(err.message || 'Download failed.'));
      };

      vm.removeResume = () => {
        modal.confirm({
          title: 'Remove resume',
          message: 'This deletes the stored resume file for this candidate.',
          confirmText: 'Remove',
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) return;
          api.delete(`/candidates/${candidateId}/resume`)
            .then(() => { toast.success('Resume removed.'); vm.load(); })
            .catch(angular.noop);
        });
      };

      vm.openApplication = () => {
        const now = new Date();
        vm.app = {
          job: '',
          stage: 'applied',
          source: 'company',
          appliedAt: ui.inputDateTime(now),
          assignedTo: '',
          expectedSalary: '',
          notes: '',
        };
        vm.appOpen = true;
        loadOptions();
      };

      vm.saveApplication = () => {
        if (!vm.app.job) { toast.warning('Select a job for this application.'); return; }
        const payload = {
          candidate: candidateId,
          job: vm.app.job,
          stage: vm.app.stage,
          source: vm.app.source,
          appliedAt: vm.app.appliedAt ? ui.fromDateTimeInput(vm.app.appliedAt) : undefined,
          assignedTo: vm.app.assignedTo || undefined,
          expectedSalary: vm.app.expectedSalary === '' ? undefined : Number(vm.app.expectedSalary),
          notes: vm.app.notes,
        };
        vm.appSaving = true;
        api.post('/applications', payload)
          .then(() => {
            toast.success('Application created.');
            vm.appOpen = false;
            vm.load();
          })
          .catch(angular.noop)
          .then(() => { vm.appSaving = false; });
      };

      vm.openInterview = () => {
        const date = new Date();
        date.setDate(date.getDate() + 1);
        date.setHours(10, 0, 0, 0);
        vm.interview = {
          job: '',
          round: 'Round 1',
          scheduledAt: ui.inputDateTime(date),
          durationMinutes: 45,
          mode: 'video',
          location: '',
          interviewers: [],
          notes: '',
        };
        vm.interviewOpen = true;
        loadOptions();
      };

      vm.saveInterview = () => {
        if (!vm.interview.scheduledAt) { toast.warning('Choose the interview date and time.'); return; }
        const payload = {
          candidate: candidateId,
          job: vm.interview.job || undefined,
          round: vm.interview.round,
          scheduledAt: ui.fromDateTimeInput(vm.interview.scheduledAt),
          durationMinutes: Number(vm.interview.durationMinutes || 45),
          mode: vm.interview.mode,
          location: vm.interview.location,
          interviewers: vm.interview.interviewers || [],
          notes: vm.interview.notes,
        };
        vm.interviewSaving = true;
        api.post('/interviews', payload)
          .then(() => {
            toast.success('Interview scheduled.');
            vm.interviewOpen = false;
            vm.load();
          })
          .catch(angular.noop)
          .then(() => { vm.interviewSaving = false; });
      };

      vm.stageTone = ui.statusTone;
      vm.load();
    }]);
