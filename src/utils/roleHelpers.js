// Role helpers for UI-level access control.
// Admin = system owner (full access).
// Manager = operational lead (every item and supply, tickets, vendors, audits, bundles,
//           dropdown lists; managedMinistries[] scopes reservation approvals only —
//           DEC-2026-026). Deleting items/supplies and correcting stock counts stay admin.
// User = day-to-day use only.

const isAdminOrManager = (userProfile) => userProfile?.role === 'admin' || userProfile?.role === 'manager';

export function canManageItem(userProfile) { return isAdminOrManager(userProfile); }

export function canManageSupply(userProfile) { return isAdminOrManager(userProfile); }

// Volunteer-only = a 'user' role whose only allowedHub is 'jobs'.
// Used by the app shell to swap to a jobs-first mobile layout (4-tab nav,
// VolunteerHome landing, Calendar-first JobsPage default). Deliberately
// narrow: allowedHubs:null (full access) and ['jobs','tasks'] both fall
// back to the standard admin-shaped shell.
export function isVolunteerOnly(userProfile) {
  return userProfile?.role === 'user'
    && Array.isArray(userProfile?.allowedHubs)
    && userProfile.allowedHubs.length === 1
    && userProfile.allowedHubs[0] === 'jobs';
}
