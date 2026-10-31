// Pure helpers for the Google signup / missing-profile path (COH-017).
// Zero imports so functions/test/signup-state.test.mjs can load them in node.

// An auth account with no profile younger than this is a signup in progress
// (first Google sign-in, or the email-signup instant before the profile
// write) — not a stuck account.
export const NEW_ACCOUNT_GRACE_MS = 10 * 60 * 1000;

// Should the "no Firestore profile" Sentry warning fire for this account?
// Unknown/unparseable creation time → warn (fail loud, not silent).
export function shouldWarnMissingProfile(creationTime, nowMs) {
  const createdMs = Date.parse(creationTime || '');
  if (Number.isNaN(createdMs)) return true;
  return nowMs - createdMs > NEW_ACCOUNT_GRACE_MS;
}

export function accountAgeMinutes(creationTime, nowMs) {
  const createdMs = Date.parse(creationTime || '');
  return Number.isNaN(createdMs) ? null : Math.round((nowMs - createdMs) / 60000);
}

// signInWithPopup can throw AFTER Firebase has signed the user in (seen
// 2026-10-31: @firebase/auth 12.13.0 "INTERNAL ASSERTION FAILED: Pending
// promise was never set"). Treat the error as recovered ONLY when all hold:
//   - the popup call itself is what threw (not a later Firestore read/write),
//   - its message carries Firebase's INTERNAL ASSERTION text (a bare
//     auth/internal-error is NOT enough — Codex round 2: that code can wrap a
//     real credential failure), never a known failure like popup-blocked,
//   - a user is signed in now, and it is a DIFFERENT uid than before the call
//     (so a stale prior session can never mask a real failure).
// Codes that are always real failures, whatever their message says.
const KNOWN_POPUP_FAILURES = new Set([
  'auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request',
  'auth/network-request-failed', 'auth/unauthorized-domain', 'auth/user-disabled',
  'auth/account-exists-with-different-credential', 'auth/operation-not-allowed',
  'auth/too-many-requests', 'auth/user-cancelled',
]);

export function isPopupGlitchRecovery({ err, popupThrew, uidBefore, uidAfter }) {
  if (!popupThrew || !uidAfter || uidAfter === uidBefore) return false;
  if (KNOWN_POPUP_FAILURES.has(err?.code)) return false;
  return String(err?.message || '').includes('INTERNAL ASSERTION FAILED');
}

// The invite captured earlier this tab session (AuthScreen stores it in
// sessionStorage as { code, hubs }). Takes the raw stored string.
export function parseSavedInvite(raw) {
  if (!raw) return { code: '', hubs: null };
  try {
    const d = JSON.parse(raw);
    return { code: typeof d?.code === 'string' ? d.code : '', hubs: Array.isArray(d?.hubs) ? d.hubs : null };
  } catch {
    return { code: '', hubs: null };
  }
}
