// COH-017 (2026-10-31): Google signup / missing-profile helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEW_ACCOUNT_GRACE_MS, shouldWarnMissingProfile, accountAgeMinutes,
  isPopupGlitchRecovery, parseSavedInvite,
} from '../../src/lib/signupState.js';

const CREATED = 'Sat, 31 Oct 2026 10:29:59 GMT';
const createdMs = Date.parse(CREATED);

test('a brand-new account with no profile is a signup in progress, not stuck', () => {
  assert.equal(shouldWarnMissingProfile(CREATED, createdMs + 5_000), false);
  assert.equal(shouldWarnMissingProfile(CREATED, createdMs + NEW_ACCOUNT_GRACE_MS), false);
});

test('an account older than the grace period with no profile warns', () => {
  assert.equal(shouldWarnMissingProfile(CREATED, createdMs + NEW_ACCOUNT_GRACE_MS + 1), true);
  assert.equal(accountAgeMinutes(CREATED, createdMs + 60 * 60_000), 60);
});

test('unknown creation time warns (fail loud)', () => {
  assert.equal(shouldWarnMissingProfile(undefined, Date.now()), true);
  assert.equal(shouldWarnMissingProfile('not a date', Date.now()), true);
  assert.equal(accountAgeMinutes(undefined, Date.now()), null);
});

const ASSERT_ERR = { message: 'Firebase: Error (auth/internal-error). INTERNAL ASSERTION FAILED: Pending promise was never set', code: 'auth/internal-error' };

test('popup internal assertion with a NEW signed-in uid is recovered', () => {
  assert.equal(isPopupGlitchRecovery({ err: ASSERT_ERR, popupThrew: true, uidBefore: null, uidAfter: 'new' }), true);
  assert.equal(isPopupGlitchRecovery({ err: { message: 'INTERNAL ASSERTION FAILED: x' }, popupThrew: true, uidBefore: null, uidAfter: 'new' }), true);
});

test('a stale prior session never masks a real popup failure (Codex round 1)', () => {
  assert.equal(isPopupGlitchRecovery({ err: { code: 'auth/popup-blocked' }, popupThrew: true, uidBefore: 'old', uidAfter: 'old' }), false);
  assert.equal(isPopupGlitchRecovery({ err: ASSERT_ERR, popupThrew: true, uidBefore: 'old', uidAfter: 'old' }), false);
});

test('known popup failures are never recovered, even with a new uid', () => {
  for (const code of ['auth/popup-blocked', 'auth/network-request-failed', 'auth/unauthorized-domain']) {
    assert.equal(isPopupGlitchRecovery({ err: { code, message: code }, popupThrew: true, uidBefore: null, uidAfter: 'new' }), false, code);
  }
});

test('a Firestore error AFTER a successful popup is not a popup recovery (Gemini round 1)', () => {
  assert.equal(isPopupGlitchRecovery({ err: { code: 'unavailable', message: 'offline' }, popupThrew: false, uidBefore: null, uidAfter: 'new' }), false);
  assert.equal(isPopupGlitchRecovery({ err: ASSERT_ERR, popupThrew: false, uidBefore: null, uidAfter: 'new' }), false);
});

test('a known failure code is never recovered, even carrying the assertion text (Codex round 3)', () => {
  assert.equal(isPopupGlitchRecovery({ err: { code: 'auth/popup-blocked', message: 'INTERNAL ASSERTION FAILED: x' }, popupThrew: true, uidBefore: null, uidAfter: 'new' }), false);
});

test('a bare auth/internal-error without the assertion text is not recovered (Codex round 2)', () => {
  assert.equal(isPopupGlitchRecovery({ err: { code: 'auth/internal-error', message: 'credential rejected' }, popupThrew: true, uidBefore: 'old', uidAfter: 'new' }), false);
});

test('no signed-in user after the error → not recovered', () => {
  assert.equal(isPopupGlitchRecovery({ err: ASSERT_ERR, popupThrew: true, uidBefore: null, uidAfter: null }), false);
});

test('saved invite: code + hubs survive; junk is ignored', () => {
  assert.deepEqual(parseSavedInvite(JSON.stringify({ code: 'FXCC', hubs: ['jobs'] })), { code: 'FXCC', hubs: ['jobs'] });
  assert.deepEqual(parseSavedInvite(JSON.stringify({ code: 'FXCC', hubs: null })), { code: 'FXCC', hubs: null });
  assert.deepEqual(parseSavedInvite(null), { code: '', hubs: null });
  assert.deepEqual(parseSavedInvite('{not json'), { code: '', hubs: null });
  assert.deepEqual(parseSavedInvite(JSON.stringify({ code: 7 })), { code: '', hubs: null });
});
