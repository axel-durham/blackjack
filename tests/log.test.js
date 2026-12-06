import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSession,
  activeSessions,
  summarizeLog,
  toCsv,
  toJson,
  parseImport,
  mergeSessions,
  syncWithGist,
  encodePairPayload,
  decodePairPayload,
  GIST_FILE,
} from '../engine/log.js';

test('summarizeLog computes cumulative Actual vs EV, variance, z-score, and casino breakdown', () => {
  const sessions = [
    normalizeSession({ id: 'a', date: '2026-12-01', casino: 'Treasure Island', trip: 'Dec Vegas', hours: 2, net: 200, evHr: 20, sdHr: 300 }),
    normalizeSession({ id: 'b', date: '2026-12-02', casino: 'South Point', trip: 'Dec Vegas', hours: 3, net: -100, evHr: 30, sdHr: 400 }),
    normalizeSession({ id: 'c', date: '2026-12-03', casino: 'Treasure Island', trip: 'Dec Vegas', hours: 1, net: 150, evHr: 20, sdHr: 300 }),
  ];
  const s = summarizeLog(sessions);
  assert.equal(s.count, 3);
  assert.equal(s.hours, 6);
  assert.equal(s.actual, 250);
  // EV = 2*20 + 3*30 + 1*20 = 150
  assert.equal(s.ev, 150);
  // Variance = 2*300^2 + 3*400^2 + 1*300^2 = 180000 + 480000 + 90000 = 750000
  const expectedSd = Math.sqrt(750000);
  assert.ok(Math.abs(s.sd - expectedSd) < 1e-6);
  assert.ok(Math.abs(s.zScore - (250 - 150) / expectedSd) < 1e-6);
  assert.equal(s.series.length, 4);
  assert.equal(s.series[3].actual, 250);
  assert.equal(s.series[3].ev, 150);
  assert.equal(s.byCasino.length, 2);
  assert.equal(s.byCasino[0].casino, 'Treasure Island');
  assert.equal(s.byCasino[0].hours, 3);
  assert.equal(s.byCasino[0].actual, 350);
  assert.deepEqual(s.trips, ['Dec Vegas']);

  // Trip filter
  const emptyTrip = summarizeLog(sessions, { trip: 'Other Trip' });
  assert.equal(emptyTrip.count, 0);
  assert.equal(emptyTrip.actual, 0);
});

test('JSON and CSV export/import round-trip cleanly including commas and quotes in notes', () => {
  const input = [
    normalizeSession({ id: 's1', date: '2026-12-05', casino: 'Ellis Island 6D ($10)', trip: 'Vegas', hours: 1.5, net: -75, evHr: 12.5, sdHr: 210, notes: 'Good 80% pen, "fast" dealer' }),
    normalizeSession({ id: 's2', date: '2026-12-06', casino: 'El Cortez 2D ($15)', trip: 'Vegas', hours: 2.25, net: 340, evHr: 18, sdHr: 310, notes: '' }),
  ];

  const jsonParsed = parseImport(toJson(input));
  assert.equal(jsonParsed.length, 2);
  assert.equal(jsonParsed[0].id, 's1');
  assert.equal(jsonParsed[0].notes, 'Good 80% pen, "fast" dealer');
  assert.equal(jsonParsed[1].net, 340);

  const csvParsed = parseImport(toCsv(input));
  assert.equal(csvParsed.length, 2);
  assert.equal(csvParsed[0].casino, 'Ellis Island 6D ($10)');
  assert.equal(csvParsed[0].net, -75);
  assert.equal(csvParsed[0].notes, 'Good 80% pen, "fast" dealer');
  assert.equal(csvParsed[1].hours, 2.25);
});

test('mergeSessions deduplicates and keeps newer updates', () => {
  const local = [
    normalizeSession({ id: 's1', date: '2026-12-01', casino: 'TI', hours: 2, net: 100, updatedAt: 1000 }),
  ];
  const incoming = [
    normalizeSession({ id: 's1', date: '2026-12-01', casino: 'TI', hours: 2, net: 120, updatedAt: 2000 }),
    normalizeSession({ id: 's2', date: '2026-12-02', casino: 'SP', hours: 1.5, net: -50, updatedAt: 1500 }),
    // CSV-style duplicate without matching id
    normalizeSession({ id: 's_csv_dup', date: '2026-12-01', casino: 'TI', hours: 2, net: 100, updatedAt: 500 }),
  ];
  const { sessions, added, updated } = mergeSessions(local, incoming);
  assert.equal(sessions.length, 2);
  assert.equal(updated, 1);
  assert.equal(added, 1);
  assert.equal(sessions[0].net, 120);
  assert.equal(sessions[1].net, -50);
});

test('syncWithGist merges remote and local sessions and pushes merged state', async () => {
  const remoteList = [
    normalizeSession({ id: 'r1', date: '2026-12-01', casino: 'South Point', hours: 2, net: 180, evHr: 22, sdHr: 320, updatedAt: 1000 }),
  ];
  const localList = [
    normalizeSession({ id: 'l1', date: '2026-12-02', casino: 'Treasure Island', hours: 1.5, net: -60, evHr: 16, sdHr: 280, updatedAt: 2000 }),
  ];
  let patchedBody = null;
  let getCache = null;
  const fakeFetch = async (url, init = {}) => {
    if (!init.method || init.method === 'GET') {
      getCache = init.cache;
      return {
        ok: true,
        json: async () => ({ files: { [GIST_FILE]: { content: toJson(remoteList) } } }),
      };
    }
    if (init.method === 'PATCH') {
      patchedBody = JSON.parse(init.body);
      return { ok: true, json: async () => ({}) };
    }
    throw new Error('Unexpected method');
  };

  const res = await syncWithGist({ token: 'ghp_test', id: 'abc123', localSessions: localList, fetchImpl: fakeFetch });
  assert.equal(getCache, 'no-store');
  assert.equal(res.sessions.length, 2);
  assert.equal(res.added, 1);
  assert.equal(res.pushed, true);
  assert.ok(patchedBody);
  const pushed = parseImport(patchedBody.files[GIST_FILE].content);
  assert.equal(pushed.length, 2);

  // When already in sync, syncWithGist should NOT fire a redundant PATCH.
  patchedBody = null;
  const noopRes = await syncWithGist({
    token: 'ghp_test',
    id: 'abc123',
    localSessions: res.sessions,
    fetchImpl: async (url, init = {}) => {
      if (!init.method || init.method === 'GET') {
        return { ok: true, json: async () => ({ files: { [GIST_FILE]: { content: toJson(res.sessions) } } }) };
      }
      patchedBody = init.body;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.equal(noopRes.pushed, false);
  assert.equal(patchedBody, null);
});

test('tombstone deletions sync across devices without resurrecting and pair payload round-trips', () => {
  const laptop = [
    normalizeSession({ id: 's1', date: '2026-12-01', casino: 'TI', hours: 2, net: 100, updatedAt: 1000 }),
    normalizeSession({ id: 's2', date: '2026-12-02', casino: 'SP', hours: 1, net: 50, updatedAt: 1000 }),
  ];
  const phone = [
    normalizeSession({ id: 's1', date: '2026-12-01', casino: 'TI', hours: 2, net: 100, deleted: true, updatedAt: 3000 }),
    normalizeSession({ id: 's2', date: '2026-12-02', casino: 'SP', hours: 1, net: 50, updatedAt: 1000 }),
  ];
  const { sessions } = mergeSessions(laptop, phone);
  assert.equal(activeSessions(sessions).length, 1);
  assert.equal(activeSessions(sessions)[0].id, 's2');
  assert.equal(summarizeLog(sessions).actual, 50);
  assert.ok(!toCsv(sessions).includes('TI'));

  const encoded = encodePairPayload({ id: 'gist123', token: 'ghp_secret' });
  assert.deepEqual(decodePairPayload(encoded), { id: 'gist123', token: 'ghp_secret' });
  assert.deepEqual(
    decodePairPayload(`https://blackjack.axeldurham.com/#ev/log?pair=${encodeURIComponent(encoded)}`),
    { id: 'gist123', token: 'ghp_secret' },
  );
});
