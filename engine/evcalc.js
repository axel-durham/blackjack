// Closed-form blackjack EV, variance, SCORE, N0, Risk of Ruin, and Kelly ramp solver
// powered by pre-simulated Las Vegas 3:2 Hi-Lo tables (engine/evdata.js).

import { EV_DATA, TC_MIN, TC_MAX, PENETRATIONS, SIM_ROUNDS } from './evdata.js';

export { TC_MIN, TC_MAX, PENETRATIONS, SIM_ROUNDS };

// Real-world low-stakes ($5–$25 min) 3:2 Las Vegas presets (based on Vegas Advantage surveys).
export const VEGAS_PRESETS = Object.freeze([
  {
    id: 'ti-6d',
    name: 'Treasure Island 6D ($15)',
    sub: 'Strip · 6D H17 DAS LS RSA · 75%',
    rules: { decks: 6, h17: true, das: true, surrender: true, rsa: true, penetration: 0.75 },
    tableMin: 15,
    tableMax: 200,
    chipStep: 5,
    rph: 75,
  },
  {
    id: 'ellis-6d',
    name: 'Ellis Island 6D ($10)',
    sub: 'Off-Strip shoe (non-CSM) · 6D H17 DAS RSA · 75%',
    rules: { decks: 6, h17: true, das: true, surrender: false, rsa: true, penetration: 0.75 },
    tableMin: 10,
    tableMax: 150,
    chipStep: 5,
    rph: 75,
  },
  {
    id: 'southpoint-2d',
    name: 'South Point / Locals 2D ($10)',
    sub: 'South Point, Palms, Station · 2D H17 DAS · 65%',
    rules: { decks: 2, h17: true, das: true, surrender: false, rsa: false, penetration: 0.65 },
    tableMin: 10,
    tableMax: 150,
    chipStep: 5,
    rph: 90,
  },
  {
    id: 'elcortez-2d',
    name: 'El Cortez / Downtown 2D ($15)',
    sub: 'Downtown <$25 pitch · 2D H17 NDAS · 60%',
    rules: { decks: 2, h17: true, das: false, surrender: false, rsa: false, penetration: 0.60 },
    tableMin: 15,
    tableMax: 150,
    chipStep: 5,
    rph: 90,
  },
  {
    id: 'downtown-6d',
    name: 'Downtown / Off-Strip 6D ($10)',
    sub: 'Downtown Grand, Boyd, Strat · 6D H17 DAS · 75%',
    rules: { decks: 6, h17: true, das: true, surrender: false, rsa: false, penetration: 0.75 },
    tableMin: 10,
    tableMax: 150,
    chipStep: 5,
    rph: 75,
  },
  {
    id: 'strip-25-6d',
    name: 'Strip Floor 6D ($25)',
    sub: 'MGM floor, TI, Caesars · 6D H17 DAS LS RSA · 75%',
    rules: { decks: 6, h17: true, das: true, surrender: true, rsa: true, penetration: 0.75 },
    tableMin: 25,
    tableMax: 300,
    chipStep: 25,
    rph: 75,
  },
]);

// Standard normal CDF (Abramowitz & Stegun 7.1.26, max error < 1.5e-7).
export function normCdf(x) {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

// Snap a requested penetration to the nearest pre-simulated penetration for `decks`.
export function snapPenetration(decks, pen) {
  const list = PENETRATIONS[decks] ?? PENETRATIONS[6];
  return list.reduce((best, p) => (Math.abs(p - pen) < Math.abs(best - pen) ? p : best), list[0]);
}

// Normalize arbitrary rule selections into the supported Las Vegas 3:2 rule space.
export function normalizeVegasRules(r) {
  const decks = r.decks <= 2 ? 2 : 6;
  const h17 = r.h17 !== false;
  let das = decks === 6 ? true : r.das !== false;
  const surrender = decks === 6 ? !!r.surrender : false;
  let rsa = !!r.rsa;
  // Vegas 2D NDAS games are always H17 and never RSA.
  if (decks === 2 && !das) {
    rsa = false;
    if (!h17) das = true;
  }
  const penetration = snapPenetration(decks, r.penetration ?? (decks === 2 ? 0.65 : 0.75));
  return { decks, h17, das, surrender, rsa, penetration };
}

export function profileKey(rules, deviations = true) {
  const r = normalizeVegasRules(rules);
  return [
    `${r.decks}d`,
    r.h17 ? 'h17' : 's17',
    r.das ? 'das' : 'ndas',
    r.surrender ? 'ls' : 'nols',
    r.rsa ? 'rsa' : 'norsa',
    Math.round(r.penetration * 100),
    deviations ? 'bja' : 'basic',
  ].join('-');
}

export function getProfile(rules, deviations = true) {
  const normalized = normalizeVegasRules(rules);
  const key = profileKey(normalized, deviations);
  const profile = EV_DATA[key];
  if (!profile) throw new Error(`Missing EV profile: ${key}`);
  return { key, rules: normalized, profile };
}

/**
 * Expand a 7-slot bet ramp [<=0, +1, +2, +3, +4, +5, >=+6] (in dollars)
 * and optional wongOutAt threshold (null = play all, or -1..-4 = sit out at TC <= wongOutAt)
 * across the 15 simulation TC buckets (TC_MIN..TC_MAX).
 */
export function expandBets(bets, wongOutAt = null) {
  const out = [];
  for (let tc = TC_MIN; tc <= TC_MAX; tc++) {
    if (wongOutAt !== null && tc <= wongOutAt) {
      out.push(0);
    } else if (tc <= 0) {
      out.push(Math.max(0, Number(bets[0]) || 0));
    } else if (tc >= 6) {
      out.push(Math.max(0, Number(bets[6]) || 0));
    } else {
      out.push(Math.max(0, Number(bets[tc]) || 0));
    }
  }
  return out;
}

/**
 * Trip / finite-horizon Risk of Ruin (Brownian motion with absorbing barrier at -B).
 * Returns probability of touching -bankroll at any time within `hours` (or `rounds`).
 */
export function tripRiskOfRuin(evTotal, sdTotal, bankroll) {
  if (bankroll <= 0) return 1;
  if (sdTotal <= 0) return evTotal < 0 ? 1 : 0;
  const z1 = (-bankroll - evTotal) / sdTotal;
  const p1 = normCdf(z1);
  const exponent = (-2 * evTotal * bankroll) / (sdTotal * sdTotal);
  const z2 = (-bankroll + evTotal) / sdTotal;
  // Avoid Inf * 0 when exponent is huge and z2 is very negative.
  let p2 = 0;
  if (exponent > 700) {
    // Only happens with strong negative EV and huge bankroll; p1 already ~1 or reflection term dominates.
    p2 = z2 > -30 ? 1 : 0;
  } else if (exponent > -700) {
    p2 = Math.exp(exponent) * normCdf(z2);
  }
  return Math.min(1, Math.max(0, p1 + p2));
}

/**
 * Compute full CVCX / BJA-style EV, variance, SCORE, N0, RoR, and per-TC breakdown
 * for a single-hand bet ramp on a given pre-simulated profile.
 */
export function evaluateGame({
  profile,
  bets,
  wongOutAt = null,
  bankroll = 25000,
  rph = 80,
  tripBankroll = 5000,
  tripHours = 10,
}) {
  const { f, e, v } = profile;
  const bucketBets = expandBets(bets, wongOutAt);

  let evRound = 0;
  let secondMoment = 0;
  let avgBetAll = 0;
  let playFrac = 0;
  let flatEv = 0;

  for (let i = 0; i < f.length; i++) {
    const p = f[i];
    const b = bucketBets[i];
    const mu = e[i];
    const vr = v[i];
    flatEv += p * mu;
    if (b > 0) {
      playFrac += p;
      avgBetAll += p * b;
      const mean = b * mu;
      evRound += p * mean;
      secondMoment += p * (b * b * vr + mean * mean);
    }
  }

  const varRound = Math.max(0, secondMoment - evRound * evRound);
  const sdRound = Math.sqrt(varRound);
  const evHr = evRound * rph;
  const varHr = varRound * rph;
  const sdHr = Math.sqrt(varHr);
  const ev100 = evRound * 100;
  const sd100 = sdRound * 10;
  const avgBetPlayed = playFrac > 0 ? avgBetAll / playFrac : 0;
  const iba = avgBetAll > 0 ? evRound / avgBetAll : 0;
  const handsPerHr = rph * playFrac;

  const positive = evRound > 0 && varRound > 0;
  const n0 = positive ? varRound / (evRound * evRound) : Infinity;
  const n0Hours = positive ? n0 / rph : Infinity;
  const score = positive ? 1_000_000 / n0 : 0;
  const ror = positive && bankroll > 0
    ? Math.min(1, Math.exp((-2 * evRound * bankroll) / varRound))
    : (avgBetAll > 0 ? 1 : 0);
  const kellyRatio = positive && bankroll > 0 ? varRound / (evRound * bankroll) : Infinity;
  const ceHr = bankroll > 0 ? evHr - varHr / (2 * bankroll) : -Infinity;

  // Trip / session numbers
  const tripEv = evHr * tripHours;
  const tripSd = sdHr * Math.sqrt(Math.max(0, tripHours));
  const tripRor = avgBetAll > 0 ? tripRiskOfRuin(tripEv, tripSd, tripBankroll) : 0;
  const probAheadTrip = tripSd > 0 ? normCdf(tripEv / tripSd) : (tripEv > 0 ? 1 : 0.5);

  // Per-TC breakdown rows grouped cleanly for display: <=-3, -2, -1, 0, +1, +2, +3, +4, +5, >=+6
  const groups = [
    { label: '≤ −3', min: TC_MIN, max: -3 },
    { label: '−2', min: -2, max: -2 },
    { label: '−1', min: -1, max: -1 },
    { label: '0', min: 0, max: 0 },
    { label: '+1', min: 1, max: 1 },
    { label: '+2', min: 2, max: 2 },
    { label: '+3', min: 3, max: 3 },
    { label: '+4', min: 4, max: 4 },
    { label: '+5', min: 5, max: 5 },
    { label: '≥ +6', min: 6, max: TC_MAX },
  ];

  const rows = groups.map((g) => {
    let freq = 0;
    let wEv = 0;
    let contribRound = 0;
    let bet = 0;
    let played = false;
    for (let tc = g.min; tc <= g.max; tc++) {
      const i = tc - TC_MIN;
      const p = f[i];
      freq += p;
      wEv += p * e[i];
      const b = bucketBets[i];
      if (b > 0) {
        played = true;
        bet = b;
        contribRound += p * b * e[i];
      }
    }
    return {
      label: g.label,
      tc: g.min === g.max ? g.min : (g.max < 0 ? g.max : g.min),
      freq,
      edge: freq > 0 ? wEv / freq : 0,
      bet,
      played,
      evHr: contribRound * rph,
    };
  });

  // Min / max active bets for spread display
  const activeBets = bucketBets.filter((b) => b > 0);
  const minBet = activeBets.length ? Math.min(...activeBets) : 0;
  const maxBet = activeBets.length ? Math.max(...activeBets) : 0;
  const spread = minBet > 0 ? maxBet / minBet : 0;

  return {
    flatEv,
    evRound,
    varRound,
    sdRound,
    evHr,
    varHr,
    sdHr,
    ev100,
    sd100,
    avgBetAll,
    avgBetPlayed,
    playFrac,
    handsPerHr,
    iba,
    score,
    n0,
    n0Hours,
    ror,
    kellyRatio,
    ceHr,
    tripEv,
    tripSd,
    tripRor,
    probAheadTrip,
    minBet,
    maxBet,
    spread,
    rows,
  };
}

/**
 * Compare Play-All vs sitting out at TC <= -1, -2, -3, -4 for the current game & ramp.
 */
export function compareWongOut({ profile, bets, bankroll, rph }) {
  const thresholds = [null, -4, -3, -2, -1];
  return thresholds.map((w) => {
    const m = evaluateGame({ profile, bets, wongOutAt: w, bankroll, rph });
    return {
      wongOutAt: w,
      label: w === null ? 'Play all' : `Sit out ≤ ${w}`,
      evHr: m.evHr,
      ror: m.ror,
      n0Hours: m.n0Hours,
      score: m.score,
      handsPerHr: m.handsPerHr,
      playFrac: m.playFrac,
    };
  });
}

// Compute aggregated (ev, var) for each of the 7 bet slots [<=0, +1, +2, +3, +4, +5, >=+6].
function slotStats(profile) {
  const { f, e, v } = profile;
  const slots = [];
  for (let s = 0; s < 7; s++) {
    const lo = s === 0 ? TC_MIN : s;
    const hi = s === 0 ? 0 : s === 6 ? TC_MAX : s;
    let w = 0;
    let ev = 0;
    let vr = 0;
    for (let tc = lo; tc <= hi; tc++) {
      const i = tc - TC_MIN;
      w += f[i];
      ev += f[i] * e[i];
      vr += f[i] * v[i];
    }
    slots.push({ ev: w > 0 ? ev / w : 0, var: w > 0 ? vr / w : 1.32 });
  }
  return slots;
}

const roundChip = (val, step) => Math.round(val / step) * step;

/**
 * Solve for a Kelly-optimal monotonic single-hand Vegas bet ramp matching a target Risk of Ruin
 * (e.g. 0.01 = 1%, 0.05 = 5%, 0.1353 = full Kelly), respecting tableMin, tableMax, and chipStep.
 */
export function optimalRamp({
  profile,
  bankroll = 25000,
  targetRoR = 0.01,
  tableMin = 25,
  tableMax = 500,
  chipStep = 25,
  wongOutAt = null,
}) {
  const stats = slotStats(profile);
  const step = Math.max(1, chipStep);
  const minB = Math.max(step, roundChip(tableMin, step));
  const maxB = Math.max(minB, roundChip(tableMax, step));

  // Build a ramp for a given Kelly fraction `f`: b_s = f * B * ev_s / var_s, clamped & monotonic.
  const build = (f) => {
    const bets = new Array(7).fill(minB);
    for (let s = 0; s < 7; s++) {
      if (stats[s].ev > 0) {
        const raw = f * bankroll * (stats[s].ev / stats[s].var);
        const clamped = Math.min(maxB, Math.max(minB, roundChip(raw, step)));
        bets[s] = clamped;
      } else {
        bets[s] = minB;
      }
      if (s > 0 && bets[s] < bets[s - 1]) bets[s] = bets[s - 1];
    }
    return bets;
  };

  // Theoretical unconstrained Kelly fraction for targetRoR is f0 = -2 / ln(targetRoR).
  // Because tableMin forces betting at negative counts, binary-search f so actual RoR hits targetRoR.
  const clampedTarget = Math.min(0.5, Math.max(0.0005, targetRoR));
  const fTheory = -2 / Math.log(clampedTarget);

  // Check if even maxing out at positive counts can beat the game at this tableMin/bankroll.
  let lo = 0.02;
  let hi = Math.max(4, fTheory * 3);
  let bestBets = build(fTheory);
  let bestEv = -Infinity;

  // Sweep a fine grid + binary refine around the sweet spot (handles non-monotonic RoR when tableMin drags EV).
  // Note: as f increases from 0, RoR first drops (from 100% as positive bets overcome tableMin drag),
  // hits a minimum RoR at some f_min, then rises again as variance grows faster than EV!
  let minRor = Infinity;
  let fAtMinRor = fTheory;
  const SAMPLES = 80;
  for (let k = 0; k <= SAMPLES; k++) {
    const f = lo * Math.pow(hi / lo, k / SAMPLES);
    const b = build(f);
    const m = evaluateGame({ profile, bets: b, wongOutAt, bankroll, rph: 100 });
    if (m.ror < minRor) {
      minRor = m.ror;
      fAtMinRor = f;
    }
    if (m.ror <= clampedTarget && m.evRound > bestEv) {
      bestEv = m.evRound;
      bestBets = b;
    }
  }

  if (bestEv > -Infinity) {
    // Refine upward from fAtMinRor to find highest-EV ramp still <= targetRoR.
    let a = fAtMinRor;
    let z = hi;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (a + z) / 2;
      const b = build(mid);
      const m = evaluateGame({ profile, bets: b, wongOutAt, bankroll, rph: 100 });
      if (m.ror <= clampedTarget) {
        if (m.evRound >= bestEv) {
          bestEv = m.evRound;
          bestBets = b;
        }
        a = mid;
      } else {
        z = mid;
      }
    }
    return { bets: bestBets, feasible: true, minAchievableRoR: minRor };
  }

  // Target RoR isn't achievable at this bankroll + tableMin; return the lowest-RoR ramp possible.
  return { bets: build(fAtMinRor), feasible: false, minAchievableRoR: minRor };
}

// Convert trainer ramp (settings.ramp: { unit, units: [<=+1, +2..+6+], wongOut, wongOutAt }) -> calculator bets[7].
export function fromTrainerRamp(ramp) {
  const u = ramp.unit || 25;
  const a = ramp.units || [1, 2, 4, 6, 8, 10];
  return [a[0] * u, a[0] * u, a[1] * u, a[2] * u, a[3] * u, a[4] * u, a[5] * u];
}

// Convert calculator bets[7] -> trainer ramp { unit, units[6], wongOut, wongOutAt }.
export function toTrainerRamp(bets, wongOutAt) {
  const positive = bets.filter((b) => b > 0);
  const unit = positive.length ? Math.min(...positive) : 25;
  const units = [
    Math.max(1, Math.round(bets[1] / unit)),
    Math.max(1, Math.round(bets[2] / unit)),
    Math.max(1, Math.round(bets[3] / unit)),
    Math.max(1, Math.round(bets[4] / unit)),
    Math.max(1, Math.round(bets[5] / unit)),
    Math.max(1, Math.round(bets[6] / unit)),
  ];
  return {
    unit,
    units,
    wongOut: wongOutAt !== null,
    wongOutAt: wongOutAt !== null ? wongOutAt : -1,
  };
}
