import test from 'node:test';
import assert from 'node:assert/strict';
import { aiSummaryAllowed as client } from '../../src/lib/aiConsent.js';
import server from '../lib/aiConsent.js';

test('AI summaries are off unless a church turned them on; client and server agree', () => {
  for (const [settings, want] of [
    [undefined, false], [null, false], [{}, false],
    [{ attentionDigestEnabled: false }, false],
    [{ attentionDigestEnabled: true }, true],                           // opted in by email before the switch
    [{ attentionDigestEnabled: true, aiSummaryEnabled: false }, false], // the switch wins
    [{ aiSummaryEnabled: true }, true],
    [{ aiSummaryEnabled: 'yes' }, false],
  ]) {
    assert.equal(client(settings), want, JSON.stringify(settings));
    assert.equal(server.aiSummaryAllowed(settings), want, JSON.stringify(settings));
  }
});
