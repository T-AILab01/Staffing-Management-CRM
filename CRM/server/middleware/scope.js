const { forbidden } = require('../utils/errors');

// Documents are often populated before the scope check, so compare the referenced
// id rather than the populated object when one is supplied.
const refId = (value) => (value && value._id ? value._id : value);

const recordMatchesScope = (req, doc, scope, { ownerFields = [], teamField = 'team' } = {}) => {
  if (scope === 'all') return true;
  if (scope === 'team') {
    const teamId = doc && refId(doc[teamField]);
    if (!teamId) return false;
    return (req.teamIds || []).some((id) => String(id) === String(teamId));
  }
  if (scope === 'own') {
    if (!doc) return false;
    return ownerFields.some((field) => {
      const ownerId = refId(doc[field]);
      return Boolean(ownerId) && String(ownerId) === String(req.user._id);
    });
  }
  return false;
};

const scopeFilter = (req, scope, { ownerFields = ['createdBy'], teamField = 'team' } = {}) => {
  if (scope === 'all') return {};
  if (scope === 'team') return { [teamField]: { $in: req.teamIds || [] } };
  return { $or: ownerFields.map((field) => ({ [field]: req.user._id })) };
};

const assertRecordScope = (req, doc, scope, options = {}) => {
  if (!recordMatchesScope(req, doc, scope, options)) {
    throw forbidden('This record is outside your permitted scope');
  }
  return doc;
};

module.exports = { refId, recordMatchesScope, scopeFilter, assertRecordScope };
