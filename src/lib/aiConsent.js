// Whether a church has agreed to AI summaries (records sent to Anthropic).
// `aiSummaryEnabled` is the master switch. Churches that turned on the weekly
// email before the switch existed count as on until someone sets the switch.
// ⚠️ Server twin: functions/lib/aiConsent.js — pinned by functions/test/ai-consent.test.mjs.
export function aiSummaryAllowed(settings) {
  const s = settings || {};
  if (typeof s.aiSummaryEnabled === 'boolean') return s.aiSummaryEnabled;
  return s.attentionDigestEnabled === true;
}
