import { useState } from 'react';
import { B, f1, f2 } from './brand/tokens.js';

// Privacy Policy promises notice of material changes. 2026-12-23: the policy now
// names Anthropic. Shown to admins until dismissed (per account, per browser).
const NOTICE_DATE = '2026-12-24';

export function AiPrivacyNotice({ userProfile, summariesOn }) {
  const key = `ai_privacy_notice_${userProfile?.id || userProfile?.uid || ''}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  });
  // Accounts created later agreed to the updated policy at signup.
  const createdAt = userProfile?.createdAt;
  if (dismissed || (typeof createdAt === 'string' && createdAt >= NOTICE_DATE)) return null;

  function dismiss() {
    try { localStorage.setItem(key, '1'); } catch { /* storage blocked — hide for this visit */ }
    setDismissed(true);
  }
  return (
    <div role="status" style={{ background: B.goldLight, border: '1px solid ' + B.gold, borderRadius: 14, padding: '16px 20px', marginBottom: 20 }}>
      <div style={{ fontFamily: f1, fontSize: 15, fontWeight: 700, color: B.navy, marginBottom: 6 }}>We updated our Privacy Policy</div>
      <p style={{ fontFamily: f2, fontSize: 14, color: B.textDark, lineHeight: 1.5, margin: '0 0 12px' }}>
        It now names Anthropic, the company behind the Claude AI that writes the weekly &ldquo;what needs attention&rdquo; summary and identifies items from photos.
        {summariesOn
          ? ' AI summaries are on for your church, so flagged records are sent to Anthropic to write them. You can turn this off in Settings → Church Settings.'
          : ' AI summaries are now off for your church unless you turn them on.'}
      </p>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <button onClick={dismiss} style={{ background: B.navy, color: B.white, border: 'none', borderRadius: 8, padding: '8px 16px', fontFamily: f1, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Got it</button>
        <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: B.navy, fontFamily: f1, fontSize: 13, fontWeight: 600 }}>Read the policy</a>
      </div>
    </div>
  );
}
