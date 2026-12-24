// COH-018 — what a person sees when a save is refused. Firestore's own text
// ("Missing or insufficient permissions.", "No document to update: projects/…")
// never reaches the screen; Sentry still gets the original error.
// PURE + dependency-free.

const SENTENCES = {
  'permission-denied': "You don't have permission to do that. If that seems wrong, ask a church admin.",
  'unauthenticated': "You've been signed out. Sign in again to continue.",
  'unavailable': "Couldn't reach ChurchOpsHub. Check your internet connection and try again.",
  'deadline-exceeded': 'That took too long and may not have been saved. Check before trying again.',
  'not-found': 'That record no longer exists. Someone may have deleted it.',
  'aborted': 'Someone else was changing this at the same time. Please try again.',
  'resource-exhausted': 'ChurchOpsHub is busy right now. Please try again in a few minutes.',
};
const GENERIC = "Something went wrong and that didn't go through. Please try again.";

export function describeError(err, { listener = false } = {}) {
  if (listener) return 'Some information could not be loaded. Reload the page; if it keeps happening, contact your church admin.';
  const code = typeof err?.code === 'string' ? err.code : '';
  // Our own thrown errors and Cloud Function refusals ("This job is full") are already
  // written for people. Firestore codes are the ones with no "service/" prefix.
  if (!code || code.includes('/')) {
    const message = err?.message;
    return !message || /^internal$/i.test(message) ? GENERIC : message;
  }
  return SENTENCES[code] || GENERIC;
}
