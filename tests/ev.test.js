import test from 'node:test';
import assert from 'node:assert/strict';
import { Shoe, mulberry32, rankValue } from '../engine/cards.js';
import { TableState, playRound } from '../engine/table.js';
import { decide } from '../engine/strategy.js';
import { shouldInsure } from '../engine/active.js';
import { simulateRounds, buildStrategyTable } from '../scripts/sim-engine.js';
import { EV_DATA } from '../engine/evdata.js';
import {
  VEGAS_PRESETS,
  normCdf,
  getProfile,
  evaluateGame,
  compareWongOut,
  optimalRamp,
  tripRiskOfRuin,
  fromTrainerRamp,
  toTrainerRamp,
} from '../engine/evcalc.js';

test('fast Monte Carlo engine matches engine/table.js round-by-round', () => {
  const configs = [
    [{ decks: 6, h17: true, das: true, surrender: true, rsa: true, penetration: 0.75 }, true],
    [{ decks: 6, h17: false, das: true, surrender: true, rsa: false, penetration: 0.80 }, true],
    [{ decks: 2, h17: true, das: false, surrender: false, rsa: false, penetration: 0.65 }, true],
    [{ decks: 2, h17: false, das: true, surrender: false, rsa: true, penetration: 0.75 }, false],
  ];
  for (const [rules, useDev] of configs) {
    const tables = buildStrategyTable(rules, useDev);
    for (let s = 1; s <= 15; s++) {
      const shoe = new Shoe(rules.decks, rules.penetration, mulberry32(s * 7919));
      const vals = shoe.cards.map((c) => rankValue(c.rank));
      const table = new TableState(shoe, rules, 1);
      const ref = [];
      while (!shoe.pastCut && shoe.remaining > 20) {
        const preTc = table.tc;
        const gen = playRound(table, [1], [0]);
        let step = gen.next();
        while (!step.done) {
          const ev = step.value;
          if (ev.type === 'insurance') {
            step = gen.next(useDev && shouldInsure(rules, { tc: table.tc, rc: table.rc }));
          } else if (ev.type === 'decision') {
            const hand = table.seats[0].hands[ev.hand];
            const act = decide(hand.cards, table.dealerUp, rules, {
              legal: ev.legal,
              count: useDev ? { tc: table.tc, rc: table.rc } : undefined,
            }).action;
            step = gen.next(act);
          } else {
            step = gen.next();
          }
        }
        ref.push([table.seats[0].hands.reduce((a, h) => a + h.net, 0), preTc, table.rc]);
      }
      const fast = [];
      simulateRounds(rules, useDev, ref.length, 1, {
        tables,
        customShoe: vals,
        onRound: (net, preTc, rc) => fast.push([net, preTc, rc]),
      });
      assert.deepEqual(fast, ref);
    }
  }
});

test('pre-simulated Las Vegas 3:2 EV tables satisfy blackjack sanity checks', () => {
  const keys = Object.keys(EV_DATA);
  assert.equal(keys.length, 104);
  for (const k of keys) {
    const { f, e, v } = EV_DATA[k];
    assert.equal(f.length, 15);
    assert.equal(e.length, 15);
    assert.equal(v.length, 15);
    const fSum = f.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(fSum - 1) < 1e-4, `${k} freq sum ${fSum}`);
    // EV at TC +5 should be clearly higher than TC 0, which is higher than TC -3
    assert.ok(e[11] > e[6] + 0.02, `${k} EV slope TC+5 vs TC0`);
    assert.ok(e[6] > e[3] + 0.01, `${k} EV slope TC0 vs TC-3`);
    // Single-hand variance at TC 0 should be ~1.25..1.40 (SD ~1.12..1.18)
    assert.ok(v[6] > 1.24 && v[6] < 1.42, `${k} var(0) = ${v[6]}`);
  }

  // Known benchmark comparisons (flat EV)
  const flat = (r, dev = false) => {
    const { profile } = getProfile(r, dev);
    return evaluateGame({ profile, bets: [1, 1, 1, 1, 1, 1, 1], rph: 100 }).flatEv;
  };
  const h17NoRsa = flat({ decks: 6, h17: true, das: true, surrender: true, rsa: false, penetration: 0.75 }, false);
  const h17Rsa = flat({ decks: 6, h17: true, das: true, surrender: true, rsa: true, penetration: 0.75 }, false);
  const s17Rsa = flat({ decks: 6, h17: false, das: true, surrender: true, rsa: true, penetration: 0.75 }, false);
  const h17Bja = flat({ decks: 6, h17: true, das: true, surrender: true, rsa: false, penetration: 0.75 }, true);

  assert.ok(h17NoRsa > -0.0062 && h17NoRsa < -0.0052, `6D H17 DAS LS flat EV ${h17NoRsa}`);
  assert.ok(h17Rsa - h17NoRsa > 0.0005 && h17Rsa - h17NoRsa < 0.0012, `RSA gain ${h17Rsa - h17NoRsa}`);
  assert.ok(s17Rsa - h17Rsa > 0.0017 && s17Rsa - h17Rsa < 0.0025, `S17 vs H17 gain ${s17Rsa - h17Rsa}`);
  assert.ok(h17Bja > h17NoRsa + 0.0005, 'BJA deviations improve flat EV');

  const ddDas = flat({ decks: 2, h17: true, das: true, penetration: 0.65 }, false);
  const ddNdas = flat({ decks: 2, h17: true, das: false, penetration: 0.65 }, false);
  assert.ok(ddDas - ddNdas > 0.0012 && ddDas - ddNdas < 0.0022, `2D DAS vs NDAS ${ddDas - ddNdas}`);

  // All presets resolve cleanly
  for (const p of VEGAS_PRESETS) {
    assert.ok(getProfile(p.rules, true).profile);
    assert.ok(getProfile(p.rules, false).profile);
  }
});

test('EV, SCORE, N0, RoR, and Trip RoR identities', () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-5);
  assert.ok(Math.abs(normCdf(-1.959964) - 0.025) < 1e-5);

  const { profile } = getProfile({ decks: 6, h17: false, das: true, surrender: true, rsa: true, penetration: 0.80 }, true);
  const m = evaluateGame({
    profile,
    bets: [25, 50, 100, 150, 225, 300, 300],
    wongOutAt: -2,
    bankroll: 30000,
    rph: 80,
    tripBankroll: 5000,
    tripHours: 10,
  });

  assert.ok(m.evHr > 30 && m.evHr < 120, `expected realistic Strip HL EV/hr, got ${m.evHr}`);
  assert.ok(Math.abs(m.score * m.n0 - 1_000_000) < 1e-6);
  assert.ok(Math.abs(m.ror - Math.exp(-2 / m.kellyRatio)) < 1e-9);
  assert.ok(m.tripRor >= 0 && m.tripRor <= 1);
  assert.ok(m.probAheadTrip > 0.5 && m.probAheadTrip < 1);
  assert.ok(tripRiskOfRuin(m.evHr * 10, m.sdHr * Math.sqrt(10), 30000) <= m.ror + 1e-9);

  // Wong-out comparison: sitting out at <= -2 beats play-all in EV/hr and RoR
  const wong = compareWongOut({ profile, bets: [25, 25, 75, 150, 225, 300, 300], bankroll: 25000, rph: 80 });
  const playAll = wong.find((r) => r.wongOutAt === null);
  const wMinus2 = wong.find((r) => r.wongOutAt === -2);
  assert.ok(wMinus2.evHr > playAll.evHr);
  assert.ok(wMinus2.ror < playAll.ror);
  assert.ok(wMinus2.handsPerHr < playAll.handsPerHr);
});

test('Kelly optimalRamp solver hits target RoR with monotonic chip-rounded bets', () => {
  const { profile } = getProfile({ decks: 6, h17: true, das: true, surrender: true, rsa: true, penetration: 0.75 }, true);
  const res = optimalRamp({
    profile,
    bankroll: 40000,
    targetRoR: 0.02,
    tableMin: 25,
    tableMax: 500,
    chipStep: 25,
    wongOutAt: -2,
  });
  assert.equal(res.feasible, true);
  assert.equal(res.bets.length, 7);
  for (let i = 0; i < 7; i++) {
    assert.equal(res.bets[i] % 25, 0);
    assert.ok(res.bets[i] >= 25 && res.bets[i] <= 500);
    if (i > 0) assert.ok(res.bets[i] >= res.bets[i - 1], 'ramp must be monotonic');
  }
  const m = evaluateGame({ profile, bets: res.bets, wongOutAt: -2, bankroll: 40000, rph: 80 });
  assert.ok(m.ror <= 0.02 + 1e-6, `RoR ${m.ror} should not exceed target 0.02`);
  assert.ok(m.evHr > 0);
});

test('trainer ramp conversion round-trips cleanly', () => {
  const trainer = { unit: 25, units: [1, 2, 4, 6, 8, 10], wongOut: true, wongOutAt: -2 };
  const bets = fromTrainerRamp(trainer);
  assert.deepEqual(bets, [25, 25, 50, 100, 150, 200, 250]);
  assert.deepEqual(toTrainerRamp(bets, -2), trainer);
});
