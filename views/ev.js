import { h, seg, put, toast } from '../ui.js';
import { settings, saveSettings, sessionLog } from '../store.js';
import { activeSessions, decodePairPayload } from '../engine/log.js';
import { renderLog } from './log.js';
import {
  VEGAS_PRESETS,
  PENETRATIONS,
  SIM_ROUNDS,
  TC_MIN,
  normalizeVegasRules,
  getProfile,
  evaluateGame,
  compareWongOut,
  optimalRamp,
  fromTrainerRamp,
  toTrainerRamp,
} from '../engine/evcalc.js';

const RAMP_LABELS = ['≤ 0', '+1', '+2', '+3', '+4', '+5', '≥ +6'];

const PEN_CUT_LABEL = {
  6: { 0.67: '4.0 / 6 decks dealt (2.0 cut)', 0.75: '4.5 / 6 decks dealt (1.5 cut)', 0.80: '4.8 / 6 decks dealt (1.2 cut)', 0.85: '5.1 / 6 decks dealt (0.9 cut)' },
  2: { 0.50: '1.0 / 2 decks dealt (1.0 cut)', 0.60: '1.2 / 2 decks dealt (0.8 cut)', 0.65: '1.3 / 2 decks dealt (0.7 cut)', 0.75: '1.5 / 2 decks dealt (0.5 cut)' },
};

const fmtWholeDollar = (n) => {
  if (!Number.isFinite(n)) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
};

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

const fmtPct = (x, decimals = 2, signed = false) => {
  if (!Number.isFinite(x)) return '—';
  const val = x * 100;
  const s = `${Math.abs(val).toFixed(decimals)}%`;
  if (val < -1e-9) return `−${s}`;
  return signed && val > 1e-9 ? `+${s}` : s;
};

const fmtRoR = (r) => {
  if (!Number.isFinite(r)) return '—';
  if (r >= 0.9995) return '100%';
  if (r < 0.0005) return '<0.1%';
  if (r < 0.1) return `${(r * 100).toFixed(1)}%`;
  return `${Math.round(r * 100)}%`;
};

const fmtN0 = (hrs, rds) => {
  if (!Number.isFinite(hrs)) return '∞';
  const hStr = hrs >= 1000 ? `${(hrs / 1000).toFixed(1)}k hrs` : `${Math.round(hrs)} hrs`;
  const rStr = rds >= 1000 ? `${(rds / 1000).toFixed(1)}k rds` : `${Math.round(rds)} rds`;
  return `${hStr} (${rStr})`;
};

function rorTone(r) {
  if (r <= 0.02) return 'good';
  if (r <= 0.10) return 'warn';
  return 'bad';
}

function kellyLabel(kr) {
  if (!Number.isFinite(kr)) return 'Negative EV';
  if (kr <= 0.3) return `${kr.toFixed(2)}× Kelly (conservative)`;
  if (kr <= 0.6) return `${kr.toFixed(2)}× Kelly (~half)`;
  if (kr <= 1.05) return `${kr.toFixed(2)}× Kelly (aggressive)`;
  return `${kr.toFixed(2)}× Kelly (overbetting!)`;
}

// Inline SVG variance cone: EV line + ±1 SD and ±2 SD bands over 0..hours.
function coneSvg(evHr, sdHr, hours) {
  const W = 340;
  const H = 165;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const steps = 40;

  const evEnd = evHr * hours;
  const sdEnd = sdHr * Math.sqrt(hours);
  const yMax = Math.max(evEnd + 2 * sdEnd, 500);
  const yMin = Math.min(evEnd - 2 * sdEnd, -500);
  const span = Math.max(1, yMax - yMin);

  const px = (t) => padL + (t / hours) * pw;
  const py = (y) => padT + ((yMax - y) / span) * ph;

  const pts = (fn) => {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = (hours * i) / steps;
      out.push(`${px(t).toFixed(1)},${py(fn(t)).toFixed(1)}`);
    }
    return out;
  };

  const bandPath = (mult) => {
    const upper = pts((t) => evHr * t + mult * sdHr * Math.sqrt(t));
    const lower = pts((t) => evHr * t - mult * sdHr * Math.sqrt(t)).reverse();
    return `M${upper.join('L')}L${lower.join('L')}Z`;
  };

  const evPath = `M${pts((t) => evHr * t).join('L')}`;
  const y0 = py(0);

  const ticks = [yMax, 0, yMin].filter((v, i, arr) => i === 0 || Math.abs(py(v) - py(arr[i - 1])) > 20);
  const svg = [
    `<svg class="ev-cone" viewBox="0 0 ${W} ${H}" role="img" aria-label="Expected value and standard deviation cone over ${hours} hours">`,
    `<path d="${bandPath(2)}" fill="#e9c47e18" />`,
    `<path d="${bandPath(1)}" fill="#6fd09a26" />`,
    `<line x1="${padL}" y1="${y0.toFixed(1)}" x2="${W - padR}" y2="${y0.toFixed(1)}" stroke="#ffffff33" stroke-dasharray="4 3" stroke-width="1" />`,
    `<path d="${evPath}" fill="none" stroke="${evHr >= 0 ? '#e9c47e' : '#ef7d86'}" stroke-width="2.2" />`,
    // Y axis labels
    ...ticks.map((v) => `<text x="${padL - 6}" y="${(py(v) + 3).toFixed(1)}" text-anchor="end" fill="#a9bdb4" font-size="9">${fmtDollarCompact(v)}</text>`),
    // End markers (+1 SD, EV, -1 SD)
    `<circle cx="${px(hours).toFixed(1)}" cy="${py(evEnd).toFixed(1)}" r="3" fill="${evHr >= 0 ? '#e9c47e' : '#ef7d86'}" />`,
    // X axis labels
    `<text x="${padL}" y="${H - 6}" text-anchor="start" fill="#a9bdb4" font-size="9">0h</text>`,
    `<text x="${(padL + pw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#a9bdb4" font-size="9">${Math.round(hours / 2)}h</text>`,
    `<text x="${(W - padR).toFixed(1)}" y="${H - 6}" text-anchor="end" fill="#a9bdb4" font-size="9">${hours}h</text>`,
    '</svg>',
  ].join('');

  return h('div', { html: svg });
}

export function render(root) {
  root.classList.add('view-wide', 'ev-view');
  const st = settings.ev;
  // Ensure normalized rules on load
  st.rules = normalizeVegasRules(st.rules);
  if (!Array.isArray(st.bets) || st.bets.length !== 7) {
    st.bets = [15, 15, 30, 60, 90, 120, 150];
  }

  const body = h('div', { class: 'view-body ev-body' });
  const headEl = h('div', { class: 'ev-head' });
  const calcWrap = h('div', { class: 'ev-mode-wrap' });
  const logWrap = h('div', { class: 'ev-mode-wrap' });
  let mode = location.hash.startsWith('#ev/log') ? 'log' : 'calc';
  let logCleanup = null;

  // Check for 1-tap fragment-only phone pairing link (#ev/log?pair=...)
  function consumePairHash() {
    const m = location.hash.match(/^#ev\/log\?pair=([^&]+)/);
    if (!m) return false;
    try {
      const { id, token } = decodePairPayload(decodeURIComponent(m[1]));
      settings.gist = { ...(settings.gist ?? {}), id, token };
      saveSettings();
      history.replaceState(null, '', '#ev/log');
      toast('Paired with your private Gist — syncing…', true, 2800);
      return true;
    } catch {
      history.replaceState(null, '', '#ev/log');
      toast('Invalid pairing link.');
      return false;
    }
  }
  consumePairHash();

  const presetsEl = h('div', { class: 'ev-presets' });
  const kpiEl = h('div', { class: 'ev-sec ev-ord-kpi' });
  const rampEl = h('div', { class: 'ev-sec ev-ord-ramp' });
  const rulesEl = h('div', { class: 'ev-sec ev-ord-rules' });
  const coneEl = h('div', { class: 'ev-sec ev-ord-cone' });
  const wongEl = h('div', { class: 'ev-sec ev-ord-wong' });
  const tableEl = h('div', { class: 'ev-sec ev-ord-table' });
  const noteEl = h('div', { class: 'ev-ord-note' });

  const save = () => saveSettings();

  function applyPreset(p) {
    st.preset = p.id;
    st.rules = { ...p.rules };
    st.tableMin = p.tableMin;
    st.tableMax = p.tableMax;
    st.chipStep = p.chipStep;
    st.rph = p.rph;
    // Scale existing ramp proportionally to the new table minimum, capped at tableMax.
    const curMin = Math.max(1, st.bets[0] || p.tableMin);
    const mult = p.tableMin / curMin;
    st.bets = st.bets.map((b) => Math.min(p.tableMax, Math.max(p.tableMin, Math.round((b * mult) / st.chipStep) * st.chipStep)));
    save();
    drawAll();
  }

  function runKelly(targetRoR, label) {
    const { profile } = getProfile(st.rules, st.deviations);
    const res = optimalRamp({
      profile,
      bankroll: st.bankroll,
      targetRoR,
      tableMin: st.tableMin,
      tableMax: st.tableMax,
      chipStep: st.chipStep,
      wongOutAt: st.wongOutAt,
    });
    st.bets = res.bets;
    save();
    drawAll();
    if (!res.feasible) {
      toast(`${label} isn’t reachable at $${st.tableMin} min with a $${st.bankroll.toLocaleString('en-US')} bankroll — set lowest achievable RoR (${fmtRoR(res.minAchievableRoR)}).`);
    } else {
      toast(`Applied Kelly-optimal ramp for ${label}.`, true, 2400);
    }
  }

  // Recompute and redraw all output sections without losing focus on active number inputs.
  function drawOutputs() {
    const { profile, rules } = getProfile(st.rules, st.deviations);
    const m = evaluateGame({
      profile,
      bets: st.bets,
      wongOutAt: st.wongOutAt,
      bankroll: st.bankroll,
      rph: st.rph,
      tripBankroll: st.tripBankroll,
      tripHours: st.tripHours,
    });

    // 1. KPI Summary (6-up bar on desktop, 2 hero + 4 mini on mobile)
    const evTone = m.evHr > 0 ? 'good' : 'bad';
    const rTone = rorTone(m.ror);
    put(kpiEl,
      h('div', { class: 'ev-kpi-bar' },
        h('div', { class: `ev-kpi ${evTone}` },
          h('span', { class: 'k' }, 'Expected Value / hr'),
          h('span', { class: 'v' }, fmtDollar(m.evHr, true)),
          h('span', { class: 'sub' }, `IBA ${fmtPct(m.iba, 2, true)} · Avg ${fmtDollar(m.avgBetPlayed)}`)),
        h('div', { class: `ev-kpi ${rTone}` },
          h('span', { class: 'k' }, 'Risk of Ruin'),
          h('span', { class: 'v' }, fmtRoR(m.ror)),
          h('span', { class: 'sub' }, kellyLabel(m.kellyRatio))),
        h('div', { class: 'ev-subgrid' },
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'SD / hr'), h('span', { class: 'v' }, `±${fmtDollar(m.sdHr)}`)),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'SCORE'), h('span', { class: 'v' }, m.score > 0 ? m.score.toFixed(1) : '0')),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'N0 (1 SD)'), h('span', { class: 'v' }, Number.isFinite(m.n0Hours) ? `${Math.round(m.n0Hours)}h` : '∞')),
          h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'CE / hr'), h('span', { class: 'v' }, fmtDollar(m.ceHr, true))))),
      m.evHr <= 0 && h('div', { class: 'feedback bad' },
        h('div', { class: 'fb-head' }, 'House has the edge'),
        h('div', { class: 'fb-body' },
          `Flat house edge is ${fmtPct(m.flatEv, 2)}. Widen your bet spread, sit out negative counts (e.g. ≤ −2), or pick deeper penetration / better rules.`)));

    // Update per-slot edge hints inside the ramp grid if mounted
    for (let s = 0; s < 7; s++) {
      const hint = rampEl.querySelector(`[data-edge-slot="${s}"]`);
      if (hint) {
        const lo = s === 0 ? TC_MIN : s;
        const hi = s === 0 ? 0 : s === 6 ? 8 : s;
        let w = 0, ev = 0;
        for (let tc = lo; tc <= hi; tc++) {
          const i = tc - TC_MIN;
          w += profile.f[i];
          ev += profile.f[i] * profile.e[i];
        }
        const edge = w > 0 ? ev / w : 0;
        hint.textContent = fmtPct(edge, 1, true);
        hint.className = `ev-edge ${edge > 0.0005 ? 'pos' : edge < -0.0005 ? 'neg' : ''}`;
      }
    }
    const spreadBadge = rampEl.querySelector('[data-spread-badge]');
    if (spreadBadge) {
      spreadBadge.textContent = m.minBet > 0
        ? `1–${Math.round(m.spread * 10) / 10} · ${fmtWholeDollar(m.minBet)}–${fmtWholeDollar(m.maxBet)}`
        : 'All bets $0';
    }

    // 2. Variance Cone & Trip Simulator
    const endEv = m.evHr * st.coneHours;
    const endSd = m.sdHr * Math.sqrt(st.coneHours);
    put(coneEl,
      h('div', { class: 'section-title' }, 'Variance cone & Vegas trip check'),
      h('div', { class: 'panel' },
        h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
          h('span', { class: 'small muted' }, `EV ± 1 SD / ± 2 SD over ${st.coneHours} hrs`),
          seg([[20, '20h'], [50, '50h'], [100, '100h'], [250, '250h'], [500, '500h']], st.coneHours, (v) => {
            st.coneHours = v; save(); drawOutputs();
          }, 'Cone horizon')),
        coneSvg(m.evHr, m.sdHr, st.coneHours),
        h('div', { class: 'statline' },
          h('span', null, `At ${st.coneHours}h: EV `, h('b', null, fmtDollar(endEv, true))),
          h('span', null, '±1 SD ', h('b', null, `${fmtDollar(endEv - endSd, true)} to ${fmtDollar(endEv + endSd, true)}`))),
        h('div', { class: 'divider', style: { width: '100%' } }),
        h('div', { class: 'ev-trip-inputs' },
          h('label', { class: 'field' }, h('span', null, 'Trip ($)'),
            h('input', {
              type: 'number', inputmode: 'numeric', min: 100, step: 250, value: st.tripBankroll,
              style: { width: '92px' },
              oninput: (e) => { st.tripBankroll = Math.max(100, Number(e.target.value) || 0); save(); drawTripOnly(); },
            })),
          h('label', { class: 'field' }, h('span', null, 'Hours'),
            h('input', {
              type: 'number', inputmode: 'numeric', min: 1, max: 200, step: 1, value: st.tripHours,
              style: { width: '68px' },
              oninput: (e) => { st.tripHours = Math.max(1, Number(e.target.value) || 1); save(); drawTripOnly(); },
            }))),
        h('div', { class: 'ev-trip-out', 'data-trip-out': '' })));
    drawTripOnly();

    // 3. Wong-Out Comparison (directly compares Play all, -4, -3, -2, -1)
    const wongRows = compareWongOut({ profile, bets: st.bets, bankroll: st.bankroll, rph: st.rph });
    put(wongEl,
      h('div', { class: 'section-title' }, 'Wong-out comparison (tap a row to apply)'),
      h('div', { class: 'panel', style: { padding: '0', overflow: 'hidden' } },
        h('table', { class: 'ev-tbl clickable' },
          h('thead', null, h('tr', null,
            h('th', { class: 'l' }, 'Strategy'),
            h('th', null, 'EV/hr'),
            h('th', null, 'RoR'),
            h('th', null, 'N0'),
            h('th', null, 'Hands/h'))),
          h('tbody', null, wongRows.map((r) => {
            const active = r.wongOutAt === st.wongOutAt;
            return h('tr', {
              class: active ? 'active' : '',
              onclick: () => { st.wongOutAt = r.wongOutAt; save(); drawRamp(); drawOutputs(); },
            },
            h('td', { class: 'l' }, r.label),
            h('td', { class: r.evHr > 0 ? 'pos' : 'neg' }, fmtDollar(r.evHr, true)),
            h('td', { class: rorTone(r.ror) }, fmtRoR(r.ror)),
            h('td', null, Number.isFinite(r.n0Hours) ? `${Math.round(r.n0Hours)}h` : '∞'),
            h('td', { class: 'muted' }, `${Math.round(r.handsPerHr)}`));
          })))));

    // 4. Per-TC Breakdown
    put(tableEl,
      h('div', { class: 'section-title' }, 'True count breakdown'),
      h('div', { class: 'panel', style: { padding: '0', overflow: 'hidden' } },
        h('table', { class: 'ev-tbl' },
          h('thead', null, h('tr', null,
            h('th', { class: 'l' }, 'TC'),
            h('th', null, 'Freq'),
            h('th', null, 'Edge'),
            h('th', null, 'Bet'),
            h('th', null, 'EV/hr'))),
          h('tbody', null, m.rows.map((r) => h('tr', { class: r.played ? '' : 'dim' },
            h('td', { class: 'l' }, r.label),
            h('td', { class: 'muted' }, fmtPct(r.freq, 1)),
            h('td', { class: r.edge > 0.0005 ? 'pos' : r.edge < -0.0005 ? 'neg' : '' }, fmtPct(r.edge, 2, true)),
            h('td', null, r.played ? fmtDollar(r.bet) : 'sit out'),
            h('td', { class: r.evHr > 0.01 ? 'pos' : r.evHr < -0.01 ? 'neg' : 'muted' }, r.played ? fmtDollar(r.evHr, true) : '—')))))));

    put(noteEl,
      h('p', { class: 'small muted', style: { padding: '0 2px', fontSize: '.74rem' } },
        `Single-hand Hi-Lo (floored TC, ½-deck), 3:2 BJ, split to 4 hands · ${(SIM_ROUNDS / 1e6).toFixed(0)}M rounds/profile `,
        `(${rules.decks}D ${rules.h17 ? 'H17' : 'S17'} ${rules.das ? 'DAS' : 'NDAS'}${rules.surrender ? ' LS' : ''}${rules.rsa ? ' RSA' : ''}, ${Math.round(rules.penetration * 100)}% pen; flat ${fmtPct(m.flatEv, 2)}; N0 ${fmtN0(m.n0Hours, m.n0)}). `,
        `Wong-out models sitting out at the table; leaving for a fresh shoe improves EV further.`));
  }

  function drawTripOnly() {
    const out = coneEl.querySelector('[data-trip-out]');
    if (!out) return;
    const { profile } = getProfile(st.rules, st.deviations);
    const m = evaluateGame({
      profile,
      bets: st.bets,
      wongOutAt: st.wongOutAt,
      bankroll: st.bankroll,
      rph: st.rph,
      tripBankroll: st.tripBankroll,
      tripHours: st.tripHours,
    });
    put(out,
      h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Trip EV'), h('span', { class: `v ${m.tripEv >= 0 ? 'pos' : 'neg'}` }, fmtDollar(m.tripEv, true))),
      h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Trip SD'), h('span', { class: 'v' }, `±${fmtDollar(m.tripSd)}`)),
      h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'Trip RoR'), h('span', { class: `v ${rorTone(m.tripRor)}` }, fmtRoR(m.tripRor))),
      h('div', { class: 'ev-mini' }, h('span', { class: 'k' }, 'P(ahead)'), h('span', { class: 'v' }, `${Math.round(m.probAheadTrip * 100)}%`)));
  }

  function drawPresets() {
    put(presetsEl, VEGAS_PRESETS.map((p) => {
      const active = st.preset === p.id;
      return h('button', {
        class: `ev-preset ${active ? 'active' : ''}`,
        onclick: () => applyPreset(p),
      },
      h('b', null, p.name),
      h('small', null, p.sub));
    }));
  }

  function drawRules() {
    const r = st.rules;
    const pens = PENETRATIONS[r.decks];
    const setRule = (patch) => {
      st.preset = null;
      st.rules = normalizeVegasRules({ ...st.rules, ...patch });
      save();
      drawPresets();
      drawRules();
      drawOutputs();
    };
    const toggle = (label, checked, onChange, help, disabled = false) => {
      const inp = h('input', { type: 'checkbox', class: 'switch', disabled, onchange: (e) => onChange(e.target.checked) });
      inp.checked = checked;
      return h('label', { class: 'field', style: disabled ? { opacity: 0.45 } : null },
        h('span', null, label, help && h('small', null, help)), inp);
    };

    put(rulesEl,
      h('div', { class: 'section-title' }, 'Las Vegas 3:2 game rules'),
      h('div', { class: 'panel' },
        h('div', { class: 'ev-row-2' },
          h('div', null,
            h('div', { class: 'small muted', style: { marginBottom: '5px' } }, 'Decks'),
            seg([[6, '6 decks'], [2, 'Double deck']], r.decks, (v) => {
              const pen = v === 2 ? 0.65 : 0.75;
              const rph = v === 2 ? 90 : 75;
              st.rph = rph;
              setRule({ decks: v, penetration: pen });
            }, 'Decks')),
          h('div', null,
            h('div', { class: 'small muted', style: { marginBottom: '5px' } }, 'Soft 17'),
            seg([[true, 'H17'], [false, 'S17']], r.h17, (v) => setRule({ h17: v }), 'Soft 17'))),
        h('div', null,
          h('div', { class: 'small muted', style: { marginBottom: '5px' } }, `Penetration · ${PEN_CUT_LABEL[r.decks][r.penetration]}`),
          seg(pens.map((p) => [p, `${Math.round(p * 100)}%`]), r.penetration, (v) => setRule({ penetration: v }), 'Penetration')),
        r.decks === 6
          ? [
            toggle('Late surrender (LS)', r.surrender, (v) => setRule({ surrender: v }), 'Common on Strip 6D shoes (+0.07–0.09% EV)'),
            toggle('Resplit aces (RSA)', r.rsa, (v) => setRule({ rsa: v }), 'Standard at MGM properties & TI (+0.08% EV)'),
          ]
          : [
            toggle('Double after split (DAS)', r.das, (v) => setRule({ das: v }), r.h17 ? 'Off on some Downtown low-limit 2D games' : 'All Vegas S17 2D games allow DAS', !r.h17),
            toggle('Resplit aces (RSA)', r.rsa, (v) => setRule({ rsa: v }), r.das ? 'Select high-limit 2D tables' : 'Unavailable on NDAS double deck', !r.das),
            h('div', { class: 'small muted' }, 'Las Vegas 3:2 double-deck games do not offer late surrender.'),
          ],
        h('div', { class: 'ev-row-strat' },
          h('div', null,
            h('div', { class: 'small muted', style: { marginBottom: '4px' } }, 'Playing strategy'),
            seg([[true, 'BJA deviations'], [false, 'Basic only']], st.deviations, (v) => {
              st.deviations = v; save(); drawRules(); drawOutputs();
            }, 'Strategy')),
          h('label', { class: 'ev-rph-box' },
            h('span', { class: 'small muted' }, 'Rounds / hr'),
            h('input', {
              type: 'number', inputmode: 'numeric', min: 20, max: 250, step: 5, value: st.rph,
              oninput: (e) => { st.rph = Math.max(20, Math.min(300, Number(e.target.value) || 60)); save(); drawOutputs(); },
            })))));
  }

  function drawRamp() {
    const rampInputs = st.bets.map((b, i) => {
      const inp = h('input', {
        type: 'number',
        inputmode: 'numeric',
        min: 0,
        step: st.chipStep,
        value: b,
        'aria-label': `Bet at TC ${RAMP_LABELS[i]}`,
        oninput: (e) => {
          st.bets[i] = Math.max(0, Number(e.target.value) || 0);
          save();
          drawOutputs();
        },
      });
      return h('label', null,
        h('span', { class: 'ev-tclab' }, RAMP_LABELS[i]),
        inp,
        h('span', { class: 'ev-edge', 'data-edge-slot': String(i) }, '—'));
    });

    put(rampEl,
      h('div', { class: 'section-title' }, 'Bankroll & single-hand bet ramp'),
      h('div', { class: 'panel' },
        h('label', { class: 'field' },
          h('span', null, 'Total bankroll ($)', h('small', null, 'Used for Risk of Ruin, Kelly sizing & CE')),
          h('input', {
            type: 'number', inputmode: 'numeric', min: 500, step: 500, value: st.bankroll,
            style: { width: '112px' },
            oninput: (e) => { st.bankroll = Math.max(100, Number(e.target.value) || 0); save(); drawOutputs(); },
          })),
        h('div', null,
          h('div', { class: 'small muted', style: { marginBottom: '5px' } }, 'Wong out (sit out negative counts)'),
          seg([
            [null, 'Play all'],
            [-4, '≤ −4'],
            [-3, '≤ −3'],
            [-2, '≤ −2'],
            [-1, '≤ −1'],
          ], st.wongOutAt, (v) => {
            st.wongOutAt = v; save(); drawRamp(); drawOutputs();
          }, 'Wong out')),
        h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h('span', { class: 'small muted', style: { whiteSpace: 'nowrap' } }, 'Bet by TC ($)'),
          h('span', { class: 'tag', style: { whiteSpace: 'nowrap' }, 'data-spread-badge': '' }, '—')),
        h('div', { class: 'ramp-grid ev-ramp-grid' }, rampInputs),
        h('div', { class: 'divider', style: { width: '100%' } }),
        h('div', { class: 'small muted' }, 'Kelly auto-ramp solver'),
        h('div', { class: 'ev-kelly-limits' },
          h('label', null, 'Table min',
            h('input', {
              type: 'number', inputmode: 'numeric', min: 5, step: 5, value: st.tableMin,
              onchange: (e) => { st.tableMin = Math.max(5, Number(e.target.value) || 25); save(); },
            })),
          h('label', null, 'Max bet',
            h('input', {
              type: 'number', inputmode: 'numeric', min: 25, step: 25, value: st.tableMax,
              onchange: (e) => { st.tableMax = Math.max(st.tableMin, Number(e.target.value) || 200); save(); },
            })),
          h('label', null, 'Chip step',
            h('select', { onchange: (e) => { st.chipStep = Number(e.target.value); save(); } },
              [[5, '$5'], [10, '$10'], [15, '$15'], [25, '$25'], [50, '$50']].map(([v, t]) =>
                h('option', { value: v, selected: st.chipStep === v }, t))))),
        h('div', { class: 'ev-kelly-btns' },
          h('button', { class: 'btn ghost sm', onclick: () => runKelly(0.01, '1% RoR') }, '1% RoR'),
          h('button', { class: 'btn ghost sm', onclick: () => runKelly(0.02, '2% RoR') }, '2% RoR'),
          h('button', { class: 'btn ghost sm', onclick: () => runKelly(0.05, '5% RoR') }, '5% RoR'),
          h('button', { class: 'btn ghost sm', onclick: () => runKelly(Math.exp(-4), 'Half Kelly (1.8%)') }, '½ Kelly'),
          h('button', { class: 'btn ghost sm', onclick: () => runKelly(Math.exp(-2), 'Full Kelly (13.5%)') }, 'Full')),
        h('div', { class: 'row' },
          h('button', {
            class: 'btn ghost sm',
            onclick: () => {
              st.bets = fromTrainerRamp(settings.ramp);
              st.wongOutAt = settings.ramp.wongOut ? settings.ramp.wongOutAt : null;
              save();
              drawRamp();
              drawOutputs();
              toast('Loaded your current trainer bet ramp.', true, 2000);
            },
          }, 'Load trainer ramp'),
          h('button', {
            class: 'btn primary sm',
            onclick: () => {
              const converted = toTrainerRamp(st.bets, st.wongOutAt);
              Object.assign(settings.ramp, converted);
              Object.assign(settings.rules, st.rules);
              save();
              const pill = document.getElementById('rules-pill');
              if (pill) {
                const r = settings.rules;
                pill.textContent = [`${r.decks}D`, r.h17 ? 'H17' : 'S17', r.das ? 'DAS' : 'NDAS', r.surrender ? 'LS' : 'no surrender', r.rsa ? 'RSA' : null]
                  .filter(Boolean).join(' · ') + (r.expanded ? ' · +idx' : '');
              }
              toast(`Applied $${converted.unit} unit ramp & rules to Bet drill & Casino.`, true, 2600);
            },
          }, 'Use in trainer'))));
  }

  function drawAll() {
    drawPresets();
    drawRules();
    drawRamp();
    drawOutputs();
  }

  const grid = h('div', { class: 'ev-grid' },
    h('div', { class: 'ev-col-left' }, rampEl, rulesEl),
    h('div', { class: 'ev-col-right' },
      kpiEl,
      h('div', { class: 'ev-right-split' }, coneEl, tableEl),
      wongEl,
      noteEl));

  calcWrap.append(presetsEl, grid);

  function drawHeader() {
    const n = activeSessions(sessionLog).length;
    const countLabel = n ? `Results (${n})` : 'Results Log';
    put(headEl,
      h('div', { class: 'ev-head-title' },
        h('h1', null, mode === 'log' ? 'Session Results Log' : 'Las Vegas 3:2 EV Calculator'),
        h('span', { class: 'small muted ev-head-sub' }, mode === 'log' ? 'Actual vs. Expected Value' : 'Hi-Lo · 6D & 2D · Single hand')),
      seg([['calc', 'EV Calculator'], ['log', countLabel]], mode, (v) => {
        mode = v;
        const wantHash = v === 'log' ? '#ev/log' : '#ev';
        if (location.hash !== wantHash) history.replaceState(null, '', wantHash);
        syncMode();
      }, 'EV section'));
  }

  function syncMode() {
    calcWrap.hidden = mode !== 'calc';
    logWrap.hidden = mode !== 'log';
    if (mode === 'log') {
      logCleanup?.();
      logCleanup = renderLog(logWrap, drawHeader);
    } else {
      logCleanup?.();
      logCleanup = null;
      drawAll();
    }
    drawHeader();
  }

  const onHash = () => {
    const paired = consumePairHash();
    if (location.hash.startsWith('#ev/log') && (mode !== 'log' || paired)) {
      mode = 'log';
      syncMode();
    } else if (location.hash === '#ev' && mode !== 'calc') {
      mode = 'calc';
      syncMode();
    }
  };
  window.addEventListener('hashchange', onHash);

  body.append(headEl, calcWrap, logWrap);
  root.append(body);
  syncMode();

  return () => {
    logCleanup?.();
    window.removeEventListener('hashchange', onHash);
  };
}
