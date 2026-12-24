// No church's records reach Anthropic until it turns AI summaries on.
process.env.BREVO_API_KEY = process.env.BREVO_API_KEY || 'test-brevo-key';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-anthropic-key';

import test, { before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadFunctions, db, purgeChurch, installFetchStub, mockCallable } from './setup.mjs';

let funcs;
before(async () => { funcs = await loadFunctions(); });
let stub;
const reply = { content: [{ text: '{"summary":"One item.","items":[{"priority":"high","text":"Fix it"}]}' }] };
beforeEach(() => { stub = installFetchStub((url) => (url.includes('api.anthropic.com') ? { ok: true, status: 200, json: reply } : {})); });
afterEach(() => { stub.restore(); funcs._resetClock(); });
const aiCalls = () => stub.calls.filter((c) => c.url.includes('api.anthropic.com')).length;

let n = 0;
const created = [];
test.after(async () => { for (const id of created) await purgeChurch(id); });
async function seed(settings) {
  const id = `aic-${Date.now()}-${n++}`;
  const churchId = `${id}-church`;
  created.push(churchId);
  await db().doc(`churches/${churchId}`).set({ churchName: 'C' });
  await db().doc(`churches/${churchId}/config/subscription`).set({ grandfathered: true });
  await db().doc(`churches/${churchId}/config/settings`).set({ timeZone: 'UTC', ...settings });
  await db().doc(`users/${id}`).set({ name: 'A', email: `${id}@test.com`, role: 'admin', churchId, active: true });
  await db().doc(`churches/${churchId}/workItems/mnt_1`).set({ type: 'maintenance', name: 'Boiler', status: 'Open', dueDate: '2020-01-01' });
  return { uid: id };
}
const open = (uid, data = {}) => funcs.getAttentionDigest.run(mockCallable(uid, data));

test('not opted in: dashboard load and forced refresh send nothing', async () => {
  const { uid } = await seed({});
  assert.equal((await open(uid)).disabled, true);
  assert.equal((await open(uid, { refresh: true })).disabled, true);
  assert.equal(aiCalls(), 0);
});

for (const settings of [{ aiSummaryEnabled: true }, { attentionDigestEnabled: true }]) {
  test(`opted in via ${Object.keys(settings)[0]}: summary is written`, async () => {
    const { uid } = await seed(settings);
    assert.equal((await open(uid)).summary, 'One item.');
    assert.equal(aiCalls(), 1);
  });
}

test('weekly email: the switch off beats the email setting on', async () => {
  await seed({ attentionDigestEnabled: true, aiSummaryEnabled: false });
  const before = created.slice(0, -1);
  for (const id of before) await purgeChurch(id); // only this church may be eligible
  funcs._setClock(() => new Date('2026-12-28T08:00:00Z'));
  await funcs.sendWeeklyAttentionDigest.run();
  assert.equal(aiCalls(), 0);
});
