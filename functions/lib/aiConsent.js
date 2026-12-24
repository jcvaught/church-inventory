// Server twin of src/lib/aiConsent.js (functions/ deploys alone, CommonJS).
// Nothing may be sent to Anthropic for a summary unless this returns true.
function aiSummaryAllowed(settings) {
  const s = settings || {};
  if (typeof s.aiSummaryEnabled === 'boolean') return s.aiSummaryEnabled;
  return s.attentionDigestEnabled === true;
}
module.exports = { aiSummaryAllowed };
