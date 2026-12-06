// Real-world blackjack session log: Actual vs. Expected Value math, variance z-score,
// CSV/JSON backup & import, merge logic, and optional private GitHub Gist sync.

import { normCdf } from './evcalc.js';

export const GIST_FILE = 'blackjack-sessions.json';

export function makeSessionId() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeSession(raw) {
  const hours = Number(raw.hours);
  const net = Number(raw.net);
  if (!Number.isFinite(hours) || hours <= 0) throw new Error('Hours must be greater than 0');
  if (!Number.isFinite(net)) throw new Error('Net result must be a number');
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim())
    ? raw.date.trim()
    : todayIso();
  const evHr = Number.isFinite(Number(raw.evHr)) ? Number(raw.evHr) : 0;
  const sdHr = Number.isFinite(Number(raw.sdHr)) && Number(raw.sdHr) >= 0 ? Number(raw.sdHr) : 0;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeSessionId(),
    date,
    casino: String(raw.casino ?? '').trim() || 'Las Vegas',
    trip: String(raw.trip ?? '').trim(),
    hours: Math.round(hours * 100) / 100,
    net: Math.round(net * 100) / 100,
    evHr: Math.round(evHr * 100) / 100,
    sdHr: Math.round(sdHr * 100) / 100,
    notes: String(raw.notes ?? '').trim(),
    deleted: !!raw.deleted,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
  };
}

export const activeSessions = (list) => list.filter((s) => !s.deleted);

export function sortSessions(list) {
  return [...list].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.updatedAt - b.updatedAt) || a.id.localeCompare(b.id));
}

export function summarizeLog(sessions, { trip = 'all' } = {}) {
  const live = activeSessions(sessions);
  const allTrips = [...new Set(live.map((s) => s.trip).filter(Boolean))].sort();
  const filtered = trip && trip !== 'all' ? live.filter((s) => s.trip === trip) : live;
  const ordered = sortSessions(filtered);

  let hours = 0;
  let actual = 0;
  let ev = 0;
  let variance = 0;
  let wins = 0;
  let best = -Infinity;
  let worst = Infinity;
  const casinoMap = new Map();
  const series = [{ hours: 0, actual: 0, ev: 0, sd: 0, label: 'Start' }];

  for (const s of ordered) {
    hours += s.hours;
    actual += s.net;
    const sEv = (s.evHr || 0) * s.hours;
    const sVar = (s.sdHr || 0) * (s.sdHr || 0) * s.hours;
    ev += sEv;
    variance += sVar;
    if (s.net > 0) wins++;
    if (s.net > best) best = s.net;
    if (s.net < worst) worst = s.net;

    const sd = Math.sqrt(variance);
    series.push({ hours, actual, ev, sd, date: s.date, casino: s.casino, net: s.net, id: s.id });

    const c = casinoMap.get(s.casino) ?? { casino: s.casino, count: 0, hours: 0, actual: 0, ev: 0 };
    c.count++;
    c.hours += s.hours;
    c.actual += s.net;
    c.ev += sEv;
    casinoMap.set(s.casino, c);
  }

  const sd = Math.sqrt(variance);
  const actualHr = hours > 0 ? actual / hours : 0;
  const evHr = hours > 0 ? ev / hours : 0;
  const zScore = sd > 0 ? (actual - ev) / sd : 0;
  const percentile = sd > 0 ? normCdf(zScore) : 0.5;
  const byCasino = [...casinoMap.values()]
    .map((c) => ({ ...c, actualHr: c.hours > 0 ? c.actual / c.hours : 0 }))
    .sort((a, b) => b.hours - a.hours);

  return {
    count: ordered.length,
    ordered,
    hours,
    actual,
    ev,
    sd,
    actualHr,
    evHr,
    zScore,
    percentile,
    winRate: ordered.length ? wins / ordered.length : 0,
    best: ordered.length ? best : 0,
    worst: ordered.length ? worst : 0,
    series,
    byCasino,
    trips: allTrips,
  };
}

export function varianceNote(z, count, sd) {
  if (!count || sd <= 0) return 'Log sessions with EV to track variance';
  const s = `${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(2)} SD`;
  if (Math.abs(z) < 0.75) return `${s} · right on expectation`;
  if (z >= 2) return `${s} · running very hot`;
  if (z >= 0.75) return `${s} · running above EV`;
  if (z <= -2) return `${s} · rough downswing (still normal long-term)`;
  return `${s} · normal negative variance`;
}

// ---------- Export & Import ----------

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(sessions) {
  const head = ['date', 'casino', 'trip', 'hours', 'net', 'ev_hr', 'sd_hr', 'notes'];
  const rows = sortSessions(activeSessions(sessions)).map((s) =>
    [s.date, s.casino, s.trip, s.hours, s.net, s.evHr, s.sdHr, s.notes].map(csvCell).join(','));
  return [head.join(','), ...rows].join('\n') + '\n';
}

export function toJson(sessions) {
  return JSON.stringify({
    version: 1,
    exportedAt: new Date().toISOString(),
    sessions: sortSessions(sessions),
  }, null, 2);
}

// Minimal RFC-4180 CSV line parser.
function parseCsvLines(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some((x) => x.trim() !== '')) rows.push(row);
  }
  return rows;
}

export function parseImport(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('Import file is empty');
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed);
    const arr = Array.isArray(data) ? data : data.sessions;
    if (!Array.isArray(arr)) throw new Error('JSON must contain a sessions array');
    return arr.map((r) => normalizeSession(r));
  }
  // CSV import
  const rows = parseCsvLines(trimmed);
  if (rows.length < 2) throw new Error('CSV must include a header row and at least one session');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (name) => head.indexOf(name);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (name, alt) => {
      const k = idx(name) >= 0 ? idx(name) : (alt ? idx(alt) : -1);
      return k >= 0 ? r[k] : undefined;
    };
    out.push(normalizeSession({
      date: get('date'),
      casino: get('casino'),
      trip: get('trip') ?? '',
      hours: get('hours'),
      net: get('net'),
      evHr: get('ev_hr', 'evhr') ?? 0,
      sdHr: get('sd_hr', 'sdhr') ?? 0,
      notes: get('notes') ?? '',
    }));
  }
  return out;
}

// Merge incoming sessions into local list without duplicates.
// - Matching id keeps the newer updatedAt (including deletion tombstones).
// - `dedupeFingerprint` (true for CSV imports without ids, false for Gist sync) prevents
//   re-importing identical CSV rows while allowing two distinct real sessions with the same stats.
export function mergeSessions(local, incoming, { dedupeFingerprint = true } = {}) {
  const byId = new Map(local.map((s) => [s.id, s]));
  const fp = (s) => `${s.date}|${s.casino}|${s.hours}|${s.net}`;
  const fps = new Set(local.map(fp));
  let added = 0;
  let updated = 0;

  for (const raw of incoming) {
    const s = normalizeSession(raw);
    const prev = byId.get(s.id);
    if (prev) {
      if ((s.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        byId.set(s.id, s);
        updated++;
      }
    } else if (s.deleted) {
      byId.set(s.id, s);
    } else if (!dedupeFingerprint || !fps.has(fp(s))) {
      byId.set(s.id, s);
      fps.add(fp(s));
      added++;
    }
  }
  return { sessions: sortSessions([...byId.values()]), added, updated };
}

// ---------- Optional Private GitHub Gist Sync ----------

function gistHeaders(token) {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };
}

export async function createPrivateGist(token, sessions, fetchImpl = fetch) {
  if (!token?.trim()) throw new Error('Enter a GitHub Personal Access Token (gist scope)');
  const res = await fetchImpl('https://api.github.com/gists', {
    method: 'POST',
    headers: gistHeaders(token),
    body: JSON.stringify({
      description: 'Blackjack Trainer — Session Results Log',
      public: false,
      files: { [GIST_FILE]: { content: toJson(sessions) } },
    }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const data = await res.json();
  return { id: data.id, url: data.html_url };
}

export async function syncWithGist({ token, id, localSessions, fetchImpl = fetch }) {
  if (!token?.trim()) throw new Error('Enter a GitHub token');
  if (!id?.trim()) throw new Error('Enter a Gist ID (or create a new private Gist)');
  // GitHub API sets Cache-Control: max-age=60 on GET /gists/:id; bypass HTTP cache so
  // sessions logged on another device appear immediately instead of returning a stale copy.
  const getRes = await fetchImpl(`https://api.github.com/gists/${encodeURIComponent(id.trim())}`, {
    headers: gistHeaders(token),
    cache: 'no-store',
  });
  if (!getRes.ok) throw new Error(`Pull failed (${getRes.status})`);
  const gist = await getRes.json();
  const content = gist.files?.[GIST_FILE]?.content;
  const remote = content ? parseImport(content) : [];
  const { sessions: merged, added, updated } = mergeSessions(localSessions, remote, { dedupeFingerprint: false });

  // Only PATCH if the actual session records differ (ignore exportedAt timestamp differences).
  const remoteOrdered = sortSessions(remote);
  const needsPush = !content || JSON.stringify(remoteOrdered) !== JSON.stringify(merged);
  if (needsPush) {
    const patchRes = await fetchImpl(`https://api.github.com/gists/${encodeURIComponent(id.trim())}`, {
      method: 'PATCH',
      headers: gistHeaders(token),
      cache: 'no-store',
      body: JSON.stringify({ files: { [GIST_FILE]: { content: toJson(merged) } } }),
    });
    if (!patchRes.ok) throw new Error(`Push failed (${patchRes.status})`);
  }
  return { sessions: merged, added, updated, pulled: remote.length, pushed: needsPush };
}

// Encode/decode fragment-only pairing payload for 1-tap laptop -> phone setup.
export function encodePairPayload({ token, id }) {
  return btoa(JSON.stringify({ id: String(id ?? '').trim(), token: String(token ?? '').trim() }));
}

export function decodePairPayload(encoded) {
  let raw = String(encoded ?? '').trim();
  const m = raw.match(/pair=([^&#\s]+)/);
  if (m) raw = decodeURIComponent(m[1]);
  const data = JSON.parse(atob(raw));
  if (!data?.id || !data?.token) throw new Error('Invalid pairing link');
  return { id: String(data.id).trim(), token: String(data.token).trim() };
}

export async function pushToGist({ token, id, sessions, fetchImpl = fetch }) {
  if (!token?.trim() || !id?.trim()) return null;
  const res = await fetchImpl(`https://api.github.com/gists/${encodeURIComponent(id.trim())}`, {
    method: 'PATCH',
    headers: gistHeaders(token),
    body: JSON.stringify({ files: { [GIST_FILE]: { content: toJson(sessions) } } }),
  });
  if (!res.ok) throw new Error(`Gist push failed (${res.status})`);
  return true;
}
