import { h, seg, put, toast } from '../ui.js';
import { settings, saveSettings, sessionLog, saveLog } from '../store.js';
import { VEGAS_PRESETS, getProfile, evaluateGame } from '../engine/evcalc.js';
import {
  todayIso,
  activeSessions,
  normalizeSession,
  summarizeLog,
  varianceNote,
  toCsv,
  toJson,
  parseImport,
  mergeSessions,
  createPrivateGist,
  syncWithGist,
  encodePairPayload,
  decodePairPayload,
} from '../engine/log.js';

const fmtDollar = (n, signed = false) => {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const str = abs >= 1000
    ? `$${Math.round(abs).toLocaleString('en-US')}`
    : abs >= 100
      ? `$${abs.toFixed(0)}`
      : `$${abs.toFixed(2)}`;
  if (n < 0) return `−${str}`;
  return signed && n > 0 ? `+${str}` : str;
};

const fmtDollarCompact = (n) => {
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : n > 0 ? '+' : '';
  const abs = Math.abs(n);
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs)}`;
};

function currentEvSnapshot() {
  const st = settings.ev;
  const { profile } = getProfile(st.rules, st.deviations);
  const m = evaluateGame({
    profile,
    bets: st.bets,
    wongOutAt: st.wongOutAt,
    bankroll: st.bankroll,
    rph: st.rph,
  });
  const preset = VEGAS_PRESETS.find((p) => p.id === st.preset);
  const casino = preset
    ? preset.name
    : `${st.rules.decks}D ${st.rules.h17 ? 'H17' : 'S17'} ${Math.round(st.rules.penetration * 100)}%`;
  return {
    casino,
    evHr: Math.round(m.evHr * 100) / 100,
    sdHr: Math.round(m.sdHr * 100) / 100,
  };
}

// Inline SVG chart: Cumulative Actual P&L vs. Cumulative EV with ±1 SD & ±2 SD bands.
function actualVsEvSvg(summary) {
  const { series } = summary;
  const W = 520;
  const H = 190;
  const padL = 52;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const pw = W - padL - padR;
  const ph = H - padT - padB;

  const maxH = Math.max(1, series[series.length - 1].hours);
  let yMax = 200;
  let yMin = -200;
  for (const pt of series) {
    yMax = Math.max(yMax, pt.actual, pt.ev + 1.6 * pt.sd);
    yMin = Math.min(yMin, pt.actual, pt.ev - 1.6 * pt.sd);
  }
  const margin = Math.max(50, (yMax - yMin) * 0.1);
  yMax += margin;
  yMin -= margin;
  const span = Math.max(1, yMax - yMin);

  const px = (hr) => padL + (hr / maxH) * pw;
  const py = (val) => padT + ((yMax - val) / span) * ph;

  const bandPath = (mult) => {
    const up = series.map((pt) => `${px(pt.hours).toFixed(1)},${py(pt.ev + mult * pt.sd).toFixed(1)}`);
    const dn = [...series].reverse().map((pt) => `${px(pt.hours).toFixed(1)},${py(pt.ev - mult * pt.sd).toFixed(1)}`);
    return `M${up.join('L')}L${dn.join('L')}Z`;
  };

  const evPath = `M${series.map((pt) => `${px(pt.hours).toFixed(1)},${py(pt.ev).toFixed(1)}`).join('L')}`;
  const actPath = `M${series.map((pt) => `${px(pt.hours).toFixed(1)},${py(pt.actual).toFixed(1)}`).join('L')}`;
  const y0 = py(0);
  const last = series[series.length - 1];
  const actColor = last.actual >= 0 ? '#6fd09a' : '#ef7d86';

  const ticks = [yMax, 0, yMin].filter((v, i, arr) => i === 0 || Math.abs(py(v) - py(arr[i - 1])) > 22);
  const dots = series.slice(1).map((pt) =>
    `<circle cx="${px(pt.hours).toFixed(1)}" cy="${py(pt.actual).toFixed(1)}" r="3" fill="${actColor}" stroke="#101e1c" stroke-width="1" />`);

  const hasSd = last.sd > 0;
  const svg = [
    `<svg class="log-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Actual results versus expected value over ${maxH.toFixed(1)} hours">`,
    hasSd ? `<path d="${bandPath(2)}" fill="#e9c47e14" />` : '',
    hasSd ? `<path d="${bandPath(1)}" fill="#e9c47e24" />` : '',
    `<line x1="${padL}" y1="${y0.toFixed(1)}" x2="${W - padR}" y2="${y0.toFixed(1)}" stroke="#ffffff33" stroke-dasharray="3 3" stroke-width="1" />`,
    hasSd || last.ev !== 0
      ? `<path d="${evPath}" fill="none" stroke="#e9c47e" stroke-dasharray="5 3" stroke-width="1.8" />`
      : '',
    `<path d="${actPath}" fill="none" stroke="${actColor}" stroke-width="2.4" />`,
    ...dots,
    ...ticks.map((v) => `<text x="${padL - 6}" y="${(py(v) + 3).toFixed(1)}" text-anchor="end" fill="#a9bdb4" font-size="9.5">${fmtDollarCompact(v)}</text>`),
    `<text x="${padL}" y="${H - 6}" text-anchor="start" fill="#a9bdb4" font-size="9.5">0h</text>`,
    `<text x="${(padL + pw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#a9bdb4" font-size="9.5">${(maxH / 2).toFixed(1)}h</text>`,
    `<text x="${(W - padR).toFixed(1)}" y="${H - 6}" text-anchor="end" fill="#a9bdb4" font-size="9.5">${maxH.toFixed(1)}h</text>`,
    '</svg>',
  ].join('');

  return h('div', { html: svg });
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderLog(host, onChange = null) {
  let activeTrip = 'all';
  let editingId = null;
  let syncing = false;
  let pendingSync = false;
  let syncError = null;
  let alive = true;

  const snap0 = currentEvSnapshot();
  const lastTrip = [...activeSessions(sessionLog)].reverse().find((s) => s.trip)?.trip ?? '';
  let form = {
    date: todayIso(),
    casino: snap0.casino,
    trip: lastTrip,
    hours: '2',
    netNeg: false,
    netAbs: '',
    evHr: String(snap0.evHr),
    sdHr: String(snap0.sdHr),
    notes: '',
  };

  const kpiEl = h('div', { class: 'ev-sec ev-ord-kpi' });
  const formEl = h('div', { class: 'ev-sec ev-ord-ramp' });
  const syncEl = h('div', { class: 'ev-sec ev-ord-rules' });
  const chartEl = h('div', { class: 'ev-sec ev-ord-cone' });
  const histEl = h('div', { class: 'ev-sec ev-ord-wong' });
  const casinoEl = h('div', { class: 'ev-sec ev-ord-table' });

  const resetForm = () => {
    editingId = null;
    const snap = currentEvSnapshot();
    const recentTrip = [...activeSessions(sessionLog)].reverse().find((s) => s.trip)?.trip ?? form.trip;
    form = {
      date: todayIso(),
      casino: snap.casino,
      trip: recentTrip,
      hours: '2',
      netNeg: false,
      netAbs: '',
      evHr: String(snap.evHr),
      sdHr: String(snap.sdHr),
      notes: '',
    };
  };

  const isConnected = () => Boolean(settings.gist?.token?.trim() && settings.gist?.id?.trim());

  const runSync = async ({ silent = false, showError = !silent } = {}) => {
    const g = settings.gist;
    if (!g?.token?.trim() || !g?.id?.trim()) return;
    if (syncing) {
      pendingSync = true;
      return;
    }
    syncing = true;
    syncError = null;
    drawSync();
    try {
      const res = await syncWithGist({ token: g.token, id: g.id, localSessions: sessionLog });
      if (!alive) return;
      replaceLog(res.sessions);
      g.lastSync = Date.now();
      saveSettings();
      drawAll();
      if (!silent) {
        toast(`Synced with Gist (${res.added} added, ${res.updated} updated).`, true, 2400);
      } else if (res.added > 0 || res.updated > 0) {
        toast(`Synced ${res.added + res.updated} update${res.added + res.updated > 1 ? 's' : ''} from Gist.`, true, 2200);
      }
    } catch (err) {
      if (!alive) return;
      syncError = err.message;
      if (showError) toast(`Gist sync failed: ${err.message}`);
    } finally {
      syncing = false;
      if (alive) drawSync();
      if (pendingSync && alive) {
        pendingSync = false;
        runSync({ silent: true, showError: true });
      }
    }
  };

  // Always pull-merge-push on edits/deletes instead of blindly overwriting the remote Gist,
  // and surface errors so failed phone pushes don't go unnoticed.
  const backgroundPush = () => runSync({ silent: true, showError: true });

  const replaceLog = (nextList) => {
    sessionLog.splice(0, sessionLog.length, ...nextList);
    saveLog();
  };

  function submitSession(e) {
    e.preventDefault();
    const rawNet = Number(form.netAbs);
    if (form.netAbs === '' || !Number.isFinite(rawNet)) {
      toast('Enter your session net result ($).');
      return;
    }
    const signedNet = form.netNeg ? -Math.abs(rawNet) : rawNet;
    try {
      const rec = normalizeSession({
        id: editingId ?? undefined,
        date: form.date,
        casino: form.casino,
        trip: form.trip,
        hours: Number(form.hours),
        net: signedNet,
        evHr: Number(form.evHr) || 0,
        sdHr: Number(form.sdHr) || 0,
        notes: form.notes,
        updatedAt: Date.now(),
      });
      if (editingId) {
        const idx = sessionLog.findIndex((s) => s.id === editingId);
        if (idx >= 0) sessionLog[idx] = rec;
        else sessionLog.push(rec);
        toast('Updated session.', true, 2000);
      } else {
        sessionLog.push(rec);
        toast(`Logged ${fmtDollar(rec.net, true)} (${rec.hours}h at ${rec.casino}).`, true, 2400);
      }
      saveLog();
      resetForm();
      drawAll();
      backgroundPush();
    } catch (err) {
      toast(err.message);
    }
  }

  function startEdit(s) {
    editingId = s.id;
    form = {
      date: s.date,
      casino: s.casino,
      trip: s.trip,
      hours: String(s.hours),
      netNeg: s.net < 0,
      netAbs: String(Math.abs(s.net)),
      evHr: String(s.evHr),
      sdHr: String(s.sdHr),
      notes: s.notes,
    };
    drawForm();
    formEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function deleteSession(s) {
    if (!confirm(`Delete ${s.date} ${s.casino} (${fmtDollar(s.net, true)})?`)) return;
    const idx = sessionLog.findIndex((x) => x.id === s.id);
    if (idx >= 0) {
      // Keep a tombstone so deletions propagate across laptop <-> phone Gist sync.
      sessionLog[idx] = { ...sessionLog[idx], deleted: true, updatedAt: Date.now() };
    }
    if (editingId === s.id) resetForm();
    saveLog();
    drawAll();
    backgroundPush();
    toast('Session deleted.', false, 2000);
  }

  function drawForm() {
    const knownCasinos = [...new Set([
      ...VEGAS_PRESETS.map((p) => p.name),
      ...activeSessions(sessionLog).map((s) => s.casino),
    ])];

    const netSignBtn = h('button', {
      type: 'button',
      class: `btn ghost sm log-sign ${form.netNeg ? 'neg' : 'pos'}`,
      'aria-label': 'Toggle win or loss sign',
      onclick: () => {
        form.netNeg = !form.netNeg;
        drawForm();
      },
    }, form.netNeg ? '− Loss' : '+ Win');

    put(formEl,
      h('div', { class: 'section-title' }, editingId ? 'Edit session' : 'Log casino session'),
      h('form', { class: 'panel', onsubmit: submitSession },
        h('div', { class: 'log-grid-2' },
          h('label', { class: 'log-field' }, h('span', null, 'Date'),
            h('input', {
              type: 'date', value: form.date,
              onchange: (e) => { form.date = e.target.value; },
            })),
          h('label', { class: 'log-field' }, h('span', null, 'Trip (optional)'),
            h('input', {
              type: 'text', value: form.trip, placeholder: 'e.g. Vegas Dec 26',
              oninput: (e) => { form.trip = e.target.value; },
            }))),
        h('label', { class: 'log-field' }, h('span', null, 'Casino / Game'),
          h('input', {
            type: 'text', list: 'ev-casino-list', value: form.casino, placeholder: 'Treasure Island 6D ($15)',
            oninput: (e) => { form.casino = e.target.value; },
          }),
          h('datalist', { id: 'ev-casino-list' }, knownCasinos.map((c) => h('option', { value: c })))),
        h('div', { class: 'log-grid-net' },
          h('label', { class: 'log-field' }, h('span', null, 'Hours'),
            h('input', {
              type: 'number', inputmode: 'decimal', min: 0.05, step: 'any', value: form.hours, required: true,
              oninput: (e) => { form.hours = e.target.value; },
            })),
          h('div', { class: 'log-field' },
            h('span', null, 'Net result ($)'),
            h('div', { class: 'log-net-row' },
              netSignBtn,
              h('input', {
                type: 'number', inputmode: 'decimal', step: 'any', value: form.netAbs, placeholder: '0', required: true,
                oninput: (e) => {
                  const v = e.target.value;
                  if (v.startsWith('-')) { form.netNeg = true; form.netAbs = v.slice(1); drawForm(); }
                  else form.netAbs = v;
                },
              })))),
        h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { class: 'small muted' }, 'EV / SD snapshot (from Calculator)'),
          h('button', {
            type: 'button',
            class: 'tag log-snap-btn',
            onclick: () => {
              const snap = currentEvSnapshot();
              form.casino = snap.casino;
              form.evHr = String(snap.evHr);
              form.sdHr = String(snap.sdHr);
              drawForm();
              toast(`Filled ${fmtDollar(snap.evHr, true)}/hr EV & ±${fmtDollar(snap.sdHr)}/hr SD.`, true, 1800);
            },
          }, '↻ Sync from #ev')),
        h('div', { class: 'log-grid-2' },
          h('label', { class: 'log-field' }, h('span', null, 'Expected EV / hr ($)'),
            h('input', {
              type: 'number', inputmode: 'decimal', step: 'any', value: form.evHr,
              oninput: (e) => { form.evHr = e.target.value; },
            })),
          h('label', { class: 'log-field' }, h('span', null, 'Expected SD / hr ($)'),
            h('input', {
              type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: form.sdHr,
              oninput: (e) => { form.sdHr = e.target.value; },
            }))),
        h('label', { class: 'log-field' }, h('span', null, 'Notes (optional)'),
          h('input', {
            type: 'text', value: form.notes, placeholder: 'Penetration, table heat, dealer speed…',
            oninput: (e) => { form.notes = e.target.value; },
          })),
        h('div', { class: 'row' },
          editingId && h('button', {
            type: 'button', class: 'btn ghost sm',
            onclick: () => { resetForm(); drawForm(); },
          }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn primary sm' }, editingId ? 'Save changes' : 'Log session'))));
  }

  function drawSync() {
    const g = settings.gist ?? (settings.gist = { token: '', id: '', lastSync: null });
    const connected = isConnected();
    const wasOpen = syncEl.querySelector('details')?.open ?? !connected;
    const fileInput = h('input', {
      type: 'file', accept: '.json,.csv,application/json,text/csv', hidden: true,
      onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = parseImport(text);
          const { sessions: merged, added, updated } = mergeSessions(sessionLog, parsed);
          replaceLog(merged);
          drawAll();
          backgroundPush();
          toast(`Imported: ${added} added, ${updated} updated.`, true, 2600);
        } catch (err) {
          toast(`Import failed: ${err.message}`);
        }
        fileInput.value = '';
      },
    });

    const statusBadge = syncing
      ? h('span', { class: 'small', style: { color: 'var(--gold)' } }, '↻ Syncing…')
      : syncError
        ? h('span', { class: 'small', style: { color: 'var(--bad)' } }, '● Sync error')
        : connected
          ? h('span', { class: 'small', style: { color: 'var(--good)' } }, '● Auto-sync on')
          : h('span', { class: 'small muted' }, 'Not connected');

    const syncedText = syncError
      ? `Last error: ${syncError}`
      : g.lastSync
        ? `Last synced ${new Date(g.lastSync).toLocaleString()}`
        : 'Auto-syncs on open & after every edit once connected.';

    const createBtn = !g.id ? h('button', {
      type: 'button', class: 'btn primary sm', disabled: syncing || !g.token,
      onclick: async () => {
        syncing = true; syncError = null; drawSync();
        try {
          const created = await createPrivateGist(g.token, sessionLog);
          g.id = created.id;
          g.lastSync = Date.now();
          saveSettings();
          toast(`Private Gist created (${created.id.slice(0, 8)}…) — auto-sync active!`, true, 3200);
        } catch (err) {
          syncError = err.message;
          toast(err.message);
        } finally {
          syncing = false; drawSync();
        }
      },
    }, syncing ? 'Creating…' : 'Create private Gist') : null;

    const details = h('details', { class: 'log-gist-details' },
      h('summary', null,
        h('span', null, 'Laptop ↔ Phone Sync (Private GitHub Gist)'),
        statusBadge),
      h('div', { class: 'log-gist-body' },
        !connected && h('p', { class: 'small muted' },
          '1. ',
          h('a', {
            href: 'https://github.com/settings/tokens/new?scopes=gist&description=Blackjack+Trainer+Sync',
            target: '_blank', rel: 'noopener', style: { color: 'var(--gold)' },
          }, 'Create a GitHub token (gist scope)'),
          ' → 2. Paste it below & tap ', h('b', null, 'Create private Gist'),
          ' → 3. Tap ', h('b', null, 'Copy phone link'), ' and paste it in your iPhone Home Screen app via ',
          h('b', null, 'Paste setup link'), '.'),
        h('label', { class: 'log-field' }, h('span', null, 'GitHub Token (gist scope only)'),
          h('input', {
            type: 'password', autocomplete: 'off', value: g.token, placeholder: 'ghp_…',
            oninput: (e) => {
              g.token = e.target.value.trim();
              saveSettings();
              if (createBtn) createBtn.disabled = syncing || !g.token;
            },
            onchange: () => drawSync(),
          })),
        h('label', { class: 'log-field' }, h('span', null, 'Private Gist ID'),
          h('input', {
            type: 'text', value: g.id, placeholder: 'Auto-filled when you create one below',
            oninput: (e) => { g.id = e.target.value.trim(); saveSettings(); },
            onchange: () => drawSync(),
          })),
        h('div', { class: 'row' },
          createBtn,
          !connected && h('button', {
            type: 'button', class: 'btn ghost sm', disabled: syncing,
            onclick: async () => {
              let text = '';
              try { text = await navigator.clipboard.readText(); } catch { /* prompt fallback */ }
              if (!text || !text.includes('pair=')) {
                text = prompt('Paste the pairing link copied from your laptop or Safari:') ?? '';
              }
              if (!text.trim()) return;
              try {
                const { id, token } = decodePairPayload(text);
                g.id = id;
                g.token = token;
                saveSettings();
                drawSync();
                await runSync({ silent: false });
              } catch {
                toast('Invalid pairing link. Copy it using "Copy phone link" first.');
              }
            },
          }, 'Paste setup link'),
          connected && h('button', {
            type: 'button', class: 'btn primary sm', disabled: syncing,
            onclick: () => runSync({ silent: false }),
          }, syncing ? 'Syncing…' : 'Sync now'),
          connected && h('button', {
            type: 'button', class: 'btn ghost sm',
            onclick: async () => {
              const payload = encodePairPayload({ token: g.token, id: g.id });
              const link = `${location.origin}${location.pathname}#ev/log?pair=${encodeURIComponent(payload)}`;
              try {
                await navigator.clipboard.writeText(link);
                toast('Copied phone setup link! Open it on your iPhone to pair automatically.', true, 3400);
              } catch {
                prompt('Copy this private pairing link and open it on your phone:', link);
              }
            },
          }, 'Copy phone link')),
        connected && h('div', { class: 'row', style: { justifyContent: 'space-between' } },
          h('span', { class: 'small muted' }, syncedText),
          h('button', {
            type: 'button', class: 'small muted', style: { textDecoration: 'underline', flex: '0 0 auto' },
            onclick: () => {
              if (!confirm('Disconnect Gist sync on this device? (Your local sessions stay intact.)')) return;
              g.token = ''; g.id = ''; g.lastSync = null; syncError = null;
              saveSettings();
              drawSync();
              toast('Disconnected Gist sync on this device.', false, 2200);
            },
          }, 'Disconnect')),
        !connected && h('div', { class: 'small muted' }, syncedText)));
    details.open = wasOpen;

    put(syncEl,
      h('div', { class: 'section-title' }, 'Sync & backup'),
      h('div', { class: 'panel' },
        details,
        h('div', { class: 'divider', style: { width: '100%' } }),
        h('div', { class: 'log-backup-btns' },
          h('button', {
            type: 'button', class: 'btn ghost sm',
            onclick: () => {
              downloadText(`blackjack-sessions-${todayIso()}.json`, toJson(sessionLog), 'application/json');
              toast('Exported JSON backup.', true, 2000);
            },
          }, 'Export JSON'),
          h('button', {
            type: 'button', class: 'btn ghost sm',
            onclick: () => {
              downloadText(`blackjack-sessions-${todayIso()}.csv`, toCsv(sessionLog), 'text/csv');
              toast('Exported CSV spreadsheet.', true, 2000);
            },
          }, 'Export CSV'),
          h('button', {
            type: 'button', class: 'btn ghost sm',
            onclick: () => fileInput.click(),
          }, 'Import'),
          fileInput)));
  }

  function drawOutputs() {
    const summary = summarizeLog(sessionLog, { trip: activeTrip });
    if (activeTrip !== 'all' && !summary.trips.includes(activeTrip)) {
      activeTrip = 'all';
    }
    const s = activeTrip === 'all' ? summary : summarizeLog(sessionLog, { trip: activeTrip });

    // 1. KPI strip (6-up on desktop, 2 hero + 4 mini on mobile)
    const actTone = s.actual > 0 ? 'good' : s.actual < 0 ? 'bad' : '';
    const evTone = s.ev >= 0 ? 'good' : 'bad';
    const zTone = s.zScore >= 0.75 ? 'good' : s.zScore <= -1.25 ? 'bad' : 'warn';

    put(kpiEl,
      s.trips.length > 0 && h('div', { class: 'log-trips' },
        seg([['all', 'All trips'], ...s.trips.map((t) => [t, t])], activeTrip, (v) => {
          activeTrip = v; drawOutputs();
        }, 'Filter by trip')),
      h('div', { class: 'ev-kpi-bar' },
        h('div', { class: `ev-kpi ${actTone}` },
          h('span', { class: 'k' }, 'Actual P&L'),
          h('span', { class: 'v' }, fmtDollar(s.actual, true)),
          h('span', { class: 'sub' }, s.hours > 0 ? `${fmtDollar(s.actualHr, true)}/hr actual` : 'No sessions yet')),
        h('div', { class: `ev-kpi ${evTone}` },
          h('span', { class: 'k' }, 'Expected EV'),
          h('span', { class: 'v' }, fmtDollar(s.ev, true)),
          h('span', { class: 'sub' }, s.hours > 0 ? `${fmtDollar(s.evHr, true)}/hr expected` : 'Auto-captured from #ev')),
        h('div', { class: 'ev-subgrid' },
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Hours'), h('span', { class: 'v' }, `${s.hours.toFixed(1)}h`)),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Sessions'), h('span', { class: 'v' }, s.count ? `${s.count} (${Math.round(s.winRate * 100)}%W)` : '0')),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Variance'), h('span', { class: `v ${s.sd > 0 ? zTone : ''}` }, s.sd > 0 ? `${s.zScore >= 0 ? '+' : '−'}${Math.abs(s.zScore).toFixed(2)} SD` : '—')),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Percentile'), h('span', { class: 'v' }, s.sd > 0 ? `${Math.round(s.percentile * 100)}%` : '—')))));

    // 2. Actual vs EV Chart
    put(chartEl,
      h('div', { class: 'section-title' }, 'Actual results vs. expected value'),
      h('div', { class: 'panel' },
        s.count > 0
          ? [
            actualVsEvSvg(s),
            h('div', { class: 'statline' },
              h('span', null, h('i', { class: 'log-dot log-act' }), 'Actual ', h('b', null, fmtDollar(s.actual, true))),
              h('span', null, h('i', { class: 'log-dot log-ev' }), 'EV ', h('b', null, fmtDollar(s.ev, true))),
              h('span', null, varianceNote(s.zScore, s.count, s.sd))),
          ]
          : h('div', { class: 'log-empty' },
            h('b', null, 'No sessions logged yet'),
            h('p', { class: 'small muted' }, 'Log your first Vegas session to plot cumulative actual P&L against your expected EV and ±1 SD / ±2 SD variance bands.'))));

    // 3. By Casino Breakdown
    put(casinoEl,
      h('div', { class: 'section-title' }, 'Results by casino'),
      h('div', { class: 'panel', style: { padding: s.byCasino.length ? '0' : undefined, overflow: 'hidden' } },
        s.byCasino.length
          ? h('table', { class: 'ev-tbl' },
            h('thead', null, h('tr', null,
              h('th', { class: 'l' }, 'Casino'),
              h('th', null, 'Hrs'),
              h('th', null, 'Actual'),
              h('th', null, 'EV'),
              h('th', null, '$/hr'))),
            h('tbody', null, s.byCasino.map((c) => h('tr', null,
              h('td', { class: 'l' }, c.casino, h('span', { class: 'muted', style: { fontWeight: 400 } }, ` (${c.count})`)),
              h('td', { class: 'muted' }, `${c.hours.toFixed(1)}h`),
              h('td', { class: c.actual > 0 ? 'pos' : c.actual < 0 ? 'neg' : '' }, fmtDollar(c.actual, true)),
              h('td', { class: 'muted' }, fmtDollar(c.ev, true)),
              h('td', { class: c.actualHr > 0 ? 'pos' : c.actualHr < 0 ? 'neg' : '' }, fmtDollar(c.actualHr, true))))))
          : h('p', { class: 'small muted' }, 'Per-casino hours, actual profit, and EV will appear here once you log sessions.')));

    // 4. Session History Table (newest first)
    const newest = [...s.ordered].reverse();
    put(histEl,
      h('div', { class: 'section-title' }, `Session history (${newest.length})`),
      h('div', { class: 'panel', style: { padding: newest.length ? '0' : undefined, overflow: 'hidden' } },
        newest.length
          ? h('table', { class: 'ev-tbl' },
            h('thead', null, h('tr', null,
              h('th', { class: 'l' }, 'Session'),
              h('th', null, 'Hrs'),
              h('th', null, 'Net'),
              h('th', null, 'EV'),
              h('th', null, ''))),
            h('tbody', null, newest.map((item) => {
              const sessEv = (item.evHr || 0) * item.hours;
              const sub = [item.date, item.trip, item.notes].filter(Boolean).join(' · ');
              return h('tr', null,
                h('td', { class: 'l' }, item.casino, sub && h('div', { class: 'log-sub' }, sub)),
                h('td', { class: 'muted' }, `${item.hours}h`),
                h('td', { class: item.net > 0 ? 'pos' : item.net < 0 ? 'neg' : '' }, fmtDollar(item.net, true)),
                h('td', { class: 'muted' }, fmtDollar(sessEv, true)),
                h('td', { class: 'log-acts' },
                  h('button', { type: 'button', title: 'Edit session', 'aria-label': 'Edit session', onclick: () => startEdit(item) }, '✎'),
                  h('button', { type: 'button', title: 'Delete session', 'aria-label': 'Delete session', onclick: () => deleteSession(item) }, '×')));
            })))
          : h('p', { class: 'small muted' }, 'Sessions are saved on this device and can be exported as JSON/CSV or synced to a private GitHub Gist.')));
  }

  function drawAll() {
    drawForm();
    drawSync();
    drawOutputs();
    onChange?.();
  }

  const grid = h('div', { class: 'ev-grid' },
    h('div', { class: 'ev-col-left' }, formEl, syncEl),
    h('div', { class: 'ev-col-right' },
      kpiEl,
      h('div', { class: 'ev-right-split' }, chartEl, casinoEl),
      histEl));

  host.replaceChildren(grid);
  drawAll();

  // Auto-sync when opening Results Log, returning to the tab, focusing the window, or coming back online.
  if (isConnected()) runSync({ silent: true });
  const onVis = () => {
    if (document.visibilityState === 'visible' && isConnected()) runSync({ silent: true });
  };
  const onFocus = () => {
    if (isConnected()) runSync({ silent: true });
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onFocus);

  return () => {
    alive = false;
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onFocus);
  };
}
