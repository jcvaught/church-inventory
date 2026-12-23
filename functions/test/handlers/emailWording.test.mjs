// Wording of outbound email, asserted on the payload actually sent (2026-12-23
// review). Covers: names containing & in subjects and plain text (escapeHtml output
// belongs only in the HTML part), copy that is true for every recipient, dates.
process.env.BREVO_API_KEY = process.env.BREVO_API_KEY || 'test-brevo-key';

import test, { before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadFunctions, db, purgeChurch, installFetchStub, mockCallable } from './setup.mjs';

let funcs;
before(async () => { funcs = await loadFunctions(); });
let fetchStub;
beforeEach(() => { fetchStub = installFetchStub(); });
afterEach(() => { fetchStub.restore(); });

const CHURCH = 'Grace & Truth';
let n = 0;
const fresh = () => `wording-${Date.now()}-${n++}`;
const created = [];
test.after(async () => { for (const id of created) await purgeChurch(id); });

async function seedChurch() {
  const churchId = `${fresh()}-church`;
  created.push(churchId);
  await db().doc(`churches/${churchId}`).set({ churchName: CHURCH });
  await db().doc(`churches/${churchId}/config/subscription`).set({ grandfathered: true, plan: 'free', status: 'active' });
  return churchId;
}
async function seedUser(churchId, extra = {}) {
  const uid = fresh();
  await db().doc(`users/${uid}`).set({ name: "Pat O'Brien", email: `${uid}@test.com`, role: 'admin', churchId, active: true, ...extra });
  return uid;
}
async function seedJob(churchId, createdBy) {
  const jobDocId = fresh();
  await db().doc(`churches/${churchId}/jobListings/${jobDocId}`).set({
    title: 'Setup', status: 'cancelled', createdBy, scheduledDate: '2026-12-27', scheduledTime: '09:00', spotsTotal: 2, signupCount: 1,
  });
  return jobDocId;
}
const emails = () => fetchStub.calls.filter((c) => /brevo|smtp\/email/.test(c.url)).map((c) => JSON.parse(c.options.body));

test('mention email: plain text shows a raw &, HTML escapes it', async () => {
  const churchId = await seedChurch();
  const author = await seedUser(churchId);
  const mentioned = await seedUser(churchId);
  await funcs.sendTaskMentionEmail.run(mockCallable(author, {
    churchId, mentionedUids: [mentioned], taskNumber: 'T-1', taskName: 'Chairs', commentText: 'hi', commentAuthorName: 'Dana',
  }));
  const [b] = emails();
  assert.ok(b.textContent.includes(`— ${CHURCH}`));
  assert.ok(!b.htmlContent.includes(CHURCH), 'HTML part must stay escaped');
});

for (const event of ['cancellation', 'admin_removal']) {
  test(`poster email (${event}) is true for delegates: no "your job" / "you posted"`, async () => {
    const churchId = await seedChurch();
    const delegate = await seedUser(churchId);
    const poster = await seedUser(churchId, { jobPosterDelegates: [{ uid: delegate }] });
    const actor = await seedUser(churchId);
    const jobDocId = await seedJob(churchId, poster);
    const out = await funcs.sendJobPosterNotification.run(mockCallable(actor, {
      churchId, jobDocId, event, actorUid: actor, actorName: 'Dana', removedName: 'Sam',
    }));
    assert.equal(out.sent, 2);
    for (const b of emails()) {
      for (const part of [b.subject, b.htmlContent, b.textContent]) assert.doesNotMatch(part, /your job|you posted/i);
      assert.match(b.htmlContent, /Sunday, Dec 27 at 9:00 AM/);
    }
  });
}

test('job cancelled: waitlist copy and readable date in both parts', async () => {
  const churchId = await seedChurch();
  const admin = await seedUser(churchId);
  const waiter = await seedUser(churchId, { role: 'user' });
  const jobDocId = await seedJob(churchId, admin);
  await db().doc(`churches/${churchId}/jobListings/${jobDocId}/waitlist/${waiter}`).set({ uid: waiter, name: 'W' });
  await funcs.sendJobCancelledEmails.run(mockCallable(admin, { churchId, jobDocId }));
  const [b] = emails();
  for (const part of [b.htmlContent, b.textContent]) {
    assert.match(part, /on the waitlist for has been/);
    assert.match(part, /Sunday, Dec 27/);
    assert.doesNotMatch(part, /no spot was needed|2026-12-27/);
  }
});

test('assignment subject names the assigner and the work', async () => {
  const churchId = await seedChurch();
  const caller = await seedUser(churchId);
  const send = (kind) => funcs.sendTicketAssignedEmail.run(mockCallable(caller, {
    toEmail: `${fresh()}@test.com`, toName: 'Sam', churchName: CHURCH, ticketNumber: 'T-104', ticketName: 'Order chairs', assignedBy: 'Dana', kind,
  }));
  await send('task');
  await send('maintenance');
  assert.deepEqual(emails().map((b) => b.subject), [
    'Dana assigned you a task: Order chairs', 'Dana assigned you a maintenance ticket: Order chairs',
  ]);
});

test('reservation decision: no emoji, link in both parts', async () => {
  const churchId = await seedChurch();
  const caller = await seedUser(churchId);
  await funcs.sendReservationEmail.run(mockCallable(caller, {
    toEmail: `${fresh()}@test.com`, toName: 'Sam', churchName: CHURCH, eventName: 'Retreat', resourceDesc: 'Van', eventDate: 'Dec 27', actionBy: 'Dana', status: 'approved',
  }));
  const [b] = emails();
  assert.doesNotMatch(b.htmlContent, /✅|❌/);
  for (const part of [b.htmlContent, b.textContent]) assert.match(part, /churchopshub\.com/);
});

test('new-member subject shows a raw &', async () => {
  const churchId = await seedChurch();
  await seedUser(churchId);
  const uid = await seedUser(churchId, { role: 'user' });
  const data = (await db().doc(`users/${uid}`).get()).data();
  await funcs.notifyAdminsOfNewMember.run({ data: { data: () => data, ref: db().doc(`users/${uid}`) }, params: { uid } });
  assert.equal(emails()[0].subject, `[ChurchOpsHub] Pat O'Brien just joined ${CHURCH}`);
});

test('waitlist promotion: says signed up, how to withdraw, readable date', async () => {
  const churchId = await seedChurch();
  const admin = await seedUser(churchId);
  const waiter = await seedUser(churchId, { role: 'user' });
  const jobDocId = await seedJob(churchId, admin);
  const jobRef = db().doc(`churches/${churchId}/jobListings/${jobDocId}`);
  await jobRef.update({ status: 'open', waitlistCount: 1 });
  await jobRef.collection('waitlist').doc(waiter).set({ uid: waiter, name: 'W', addedAt: '2026-12-01T00:00:00Z' });
  await funcs.promoteFromWaitlist.run(mockCallable(admin, { churchId, jobDocId }));
  const [b] = emails();
  for (const part of [b.htmlContent, b.textContent]) {
    assert.match(part, /now signed up for/);
    assert.match(part, /withdraw/);
    assert.match(part, /Sunday, Dec 27/);
    assert.doesNotMatch(part, /Great news/);
  }
});

// Scheduled sends scan every church, so assertions pick out this test's recipient.
async function runAt(iso, name, uid) {
  funcs._setClock(() => new Date(iso));
  try { await funcs[name].run(); } finally { funcs._resetClock(); }
  return emails().find((b) => b.to.some((t) => t.email === `${uid}@test.com`));
}

test('weekly task email covers overdue tasks in its wording', async () => {
  const churchId = await seedChurch();
  await db().doc(`churches/${churchId}/config/settings`).set({ timeZone: 'UTC' });
  const uid = await seedUser(churchId);
  await db().doc(`churches/${churchId}/workItems/task_${fresh()}`).set({
    type: 'task', name: 'Chairs', taskNumber: 'T-1', dueDate: '2026-12-01', status: 'Backlog', assignees: [{ uid }],
  });
  const b = await runAt('2026-12-28T08:00:00Z', 'sendTaskDueReminders', uid);
  for (const part of [b.htmlContent, b.textContent]) assert.match(part, /Your task due this week or overdue:/);
});

test('compliance digest: plain text names the certification; dates carry the year', async () => {
  const churchId = await seedChurch();
  await db().doc(`churches/${churchId}/config/settings`).set({ timeZone: 'UTC', complianceDigestEnabled: true });
  const uid = await seedUser(churchId);
  await db().doc(`churches/${churchId}/accessRecords/r1`).set({
    type: 'certification', certType: 'CPR', personId: 'p1', personName: 'Sam', expiryDate: '2027-01-05',
  });
  const b = await runAt('2026-12-28T08:00:00Z', 'sendWeeklyComplianceDigest', uid);
  for (const part of [b.htmlContent, b.textContent]) {
    assert.match(part, /\(CPR\)/);
    assert.match(part, /Jan 5, 2027/);
  }
});

test('job reminder: plain text has pay and how to withdraw', async () => {
  const churchId = await seedChurch();
  await db().doc(`churches/${churchId}/config/settings`).set({ timeZone: 'UTC' });
  const uid = await seedUser(churchId, { role: 'user' });
  const jobDocId = await seedJob(churchId, uid);
  const jobRef = db().doc(`churches/${churchId}/jobListings/${jobDocId}`);
  await jobRef.update({ status: 'open', pay: 25 });
  await jobRef.collection('signups').doc(uid).set({ uid, name: 'W' });
  const b = await runAt('2026-12-27T08:00:00Z', 'sendJobReminders', uid);
  assert.match(b.textContent, /\$25\.00 per person/);
  assert.match(b.textContent, /withdraw/);
});
