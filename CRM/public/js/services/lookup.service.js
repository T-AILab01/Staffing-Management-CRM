angular.module('crmApp')

  .factory('lookup', ['$q', 'api', 'ui', function ($q, api, ui) {
    const cache = {};

    const fetchKey = (key, loader) => {
      if (!cache[key]) {
        cache[key] = loader().catch((err) => {
          delete cache[key];
          throw err;
        });
      }
      return cache[key];
    };

    const users = () => fetchKey('users', () => api.get('/employees/options').then((data) => data.items || []));
    const teams = () => fetchKey('teams', () => api.get('/teams/options').then((data) => data.items || []));
    const clients = () => fetchKey('clients', () => api.get('/clients', { limit: 200 }).then((data) => data.items || []));
    const jobs = () => fetchKey('jobs', () => api.get('/jobs', { limit: 200 }).then((data) => data.items || []));
    const candidates = () => fetchKey('candidates', () => api.get('/candidates', { limit: 200 }).then((data) => data.items || []));
    const interviews = () => fetchKey('interviews', () => api.get('/interviews', { limit: 200 }).then((data) => data.items || []));

    const mapUsers = (items) => items.map((user) => ({
      value: user._id,
      label: `${user.name} · ${ui.roleLabel(user.role)}`,
      raw: user,
    }));

    const optionLoaders = {
      users: () => users().then(mapUsers),
      teamLeaders: () => users().then((items) => mapUsers(items.filter((user) => user.role === 'team_leader'))),
      teams: () => teams().then((items) => items.map((team) => ({ value: team._id, label: `${team.name} (${team.code})`, raw: team }))),
      clients: () => clients().then((items) => items.map((client) => ({ value: client._id, label: client.name + (client.company ? ` · ${client.company}` : ''), raw: client }))),
      jobs: () => jobs().then((items) => items.map((job) => ({ value: job._id, label: job.title + (job.client ? ` · ${job.client.name}` : ''), raw: job }))),
      candidates: () => candidates().then((items) => items.map((candidate) => ({ value: candidate._id, label: `${candidate.firstName} ${candidate.lastName} · ${candidate.email}`, raw: candidate }))),
      interviews: () => interviews().then((items) => items.map((interview) => {
        const name = interview.candidate ? `${interview.candidate.firstName} ${interview.candidate.lastName}` : 'Interview';
        return { value: interview._id, label: `${name} · ${interview.round} · ${ui.shortDate(interview.scheduledAt)}`, raw: interview };
      })),
    };

    return {
      users,
      teams,
      clients,
      jobs,
      candidates,
      interviews,
      options(key) {
        const loader = optionLoaders[key];
        return loader ? loader() : $q.when([]);
      },
      invalidate(key) {
        if (key) delete cache[key];
        else Object.keys(cache).forEach((name) => delete cache[name]);
      },
    };
  }]);
