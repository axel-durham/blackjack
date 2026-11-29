// Fast numeric Monte Carlo blackjack simulator for generating EV/variance tables.
// Builds flat strategy lookup tables directly from engine/strategy.js and engine/active.js
// so decisions stay 100% aligned with the trainer's charts and deviations.

import { cardOfValue } from '../engine/cards.js';
import { decide } from '../engine/strategy.js';
import { shouldInsure } from '../engine/active.js';
import { decksRemaining, trueCount } from '../engine/count.js';

export const TC_MIN = -6;
export const TC_MAX = 8;
export const TC_BUCKETS = TC_MAX - TC_MIN + 1; // 15 buckets: <=-6, -5..-1, 0, +1..+7, >=+8

// Action codes in flat lookup tables.
const ACT = { S: 0, H: 1, D: 2, P: 3, R: 4 };

// Hi-Lo tag by card value 1..10 (1 = Ace, 10 = T/J/Q/K).
const HILO = new Int8Array([0, -1, 1, 1, 1, 1, 1, 0, 0, 0, -1]);

// Precomputed half-deck remaining lookup (exact match to engine/count.js decksRemaining).
const DECKS_REM = new Float64Array(512);
for (let rem = 0; rem < 512; rem++) DECKS_REM[rem] = decksRemaining(rem);

// Count states: 0..5 = TC -6..-1 (rc < 0), 6 = TC 0 (rc = 0), 7 = TC 0 (rc > 0), 8..15 = TC +1..+8 (rc > 0).
const COUNT_STATES = 16;
const STATE_COUNTS = [
  { tc: -6, rc: -1 }, { tc: -5, rc: -1 }, { tc: -4, rc: -1 },
  { tc: -3, rc: -1 }, { tc: -2, rc: -1 }, { tc: -1, rc: -1 },
  { tc: 0, rc: 0 }, { tc: 0, rc: 1 },
  { tc: 1, rc: 1 }, { tc: 2, rc: 1 }, { tc: 3, rc: 1 }, { tc: 4, rc: 1 },
  { tc: 5, rc: 1 }, { tc: 6, rc: 1 }, { tc: 7, rc: 1 }, { tc: 8, rc: 1 },
];

function countStateIndex(tc, rc) {
  if (tc < 0) return tc <= -6 ? 0 : tc + 6;
  if (tc === 0) return rc > 0 ? 7 : 6;
  return tc >= 8 ? 15 : tc + 7;
}

// Construct a representative 2-card hand for querying engine/strategy.js.
function dummyHard(total) {
  const a = Math.min(10, Math.max(2, total - 2));
  const b = total - a;
  return [cardOfValue(a), cardOfValue(b)];
}

function dummySoft(total) {
  const other = total - 11; // 1..9 (1 = A for soft 12)
  return [cardOfValue(1), cardOfValue(other)];
}

/**
 * Compile flat Uint8Array strategy lookup tables for (rules, useDeviations).
 * Guaranteed identical to engine/strategy.js decide() and engine/active.js shouldInsure().
 */
export function buildStrategyTable(rules, useDeviations) {
  const hard = new Uint8Array(COUNT_STATES * 17 * 10 * 4);
  const soft = new Uint8Array(COUNT_STATES * 9 * 10 * 2);
  const pair = new Uint8Array(COUNT_STATES * 10 * 10 * 4);
  const ins = new Uint8Array(COUNT_STATES);

  for (let cs = 0; cs < COUNT_STATES; cs++) {
    const count = useDeviations ? STATE_COUNTS[cs] : undefined;
    ins[cs] = useDeviations && shouldInsure(rules, count) ? 1 : 0;

    for (let u = 0; u < 10; u++) {
      const up = u + 2; // 2..11

      // Hard totals 4..20
      for (let t = 4; t <= 20; t++) {
        const cards = dummyHard(t);
        for (let flags = 0; flags < 4; flags++) {
          const canD = (flags & 2) !== 0;
          const canR = (flags & 1) !== 0;
          const a = decide(cards, up, rules, {
            count,
            legal: { H: true, S: true, D: canD, P: false, R: canR },
          }).action;
          hard[(((cs * 17 + (t - 4)) * 10 + u) * 4) + flags] = ACT[a];
        }
      }

      // Soft totals 12..20 (surrender never applies to soft hands)
      for (let t = 12; t <= 20; t++) {
        const cards = dummySoft(t);
        for (let d = 0; d < 2; d++) {
          const a = decide(cards, up, rules, {
            count,
            legal: { H: true, S: true, D: d === 1, P: false, R: false },
          }).action;
          soft[(((cs * 9 + (t - 12)) * 10 + u) * 2) + d] = ACT[a];
        }
      }

      // Pairs 2..11 (11 = A,A)
      for (let p = 2; p <= 11; p++) {
        const cards = [cardOfValue(p), cardOfValue(p)];
        for (let flags = 0; flags < 4; flags++) {
          const canD = (flags & 2) !== 0;
          const canR = (flags & 1) !== 0;
          const a = decide(cards, up, rules, {
            count,
            legal: { H: true, S: true, D: canD, P: true, R: canR },
          }).action;
          pair[(((cs * 10 + (p - 2)) * 10 + u) * 4) + flags] = ACT[a];
        }
      }
    }
  }

  return { hard, soft, pair, ins };
}

// Fast 32-bit PRNG (xoshiro128** seeded via splitmix32).
function makeRng(seed) {
  let z = seed >>> 0;
  const sm = () => {
    z = (z + 0x9e3779b9) >>> 0;
    let t = z;
    t = Math.imul(t ^ (t >>> 16), 0x85ebca6b);
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
    return (t ^ (t >>> 16)) >>> 0;
  };
  let s0 = sm(), s1 = sm(), s2 = sm(), s3 = sm();
  return () => {
    const res = Math.imul(((s1 * 5) << 7) | ((s1 * 5) >>> 25), 9) >>> 0;
    const t = s1 << 9;
    s2 ^= s0; s3 ^= s1; s1 ^= s2; s0 ^= s3;
    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);
    return res;
  };
}

function buildNumericShoe(decks) {
  const n = decks * 52;
  const shoe = new Uint8Array(n);
  let k = 0;
  for (let d = 0; d < decks; d++) {
    for (let s = 0; s < 4; s++) {
      shoe[k++] = 1; // A
      for (let v = 2; v <= 9; v++) shoe[k++] = v;
      shoe[k++] = 10; shoe[k++] = 10; shoe[k++] = 10; shoe[k++] = 10; // T, J, Q, K
    }
  }
  return shoe;
}

/**
 * Simulate `numRounds` flat 1-unit single-hand rounds and accumulate per-TC stats.
 * Optional `onRound(net, preTc, postRc)` callback for exact testing against engine/table.js,
 * and optional `customShoe` (array of card values 1..10) for deterministic replay tests.
 */
export function simulateRounds(rules, useDeviations, numRounds, seed = 1, opts = {}) {
  const { hard, soft, pair, ins } = opts.tables ?? buildStrategyTable(rules, useDeviations);
  const decks = rules.decks;
  const totalCards = decks * 52;
  const cutIndex = Math.round(totalCards * rules.penetration);
  const h17 = !!rules.h17;
  const das = !!rules.das;
  const surrender = !!rules.surrender;
  const rsa = !!rules.rsa;
  const minCards = 20; // matches TableState.shuffleIfNeeded for 1 seat (1*8 + 12)

  const shoe = opts.customShoe ? Uint8Array.from(opts.customShoe) : buildNumericShoe(decks);
  const shoeLen = shoe.length;
  const rand = makeRng(seed);
  const fixedShoe = !!opts.customShoe;

  let dealt = shoeLen; // force initial shuffle unless fixedShoe
  let rc = 0;

  if (fixedShoe) {
    dealt = 0;
  }

  const shuffle = () => {
    for (let i = shoeLen - 1; i > 0; i--) {
      const j = rand() % (i + 1);
      const tmp = shoe[i];
      shoe[i] = shoe[j];
      shoe[j] = tmp;
    }
    dealt = 0;
    rc = 0;
  };

  // Per-bucket accumulators (Float64 to avoid precision loss over 100M+ rounds).
  const counts = new Float64Array(TC_BUCKETS);
  const sums = new Float64Array(TC_BUCKETS);
  const sumSqs = new Float64Array(TC_BUCKETS);

  // Pre-allocated hand slots (max 4 hands from splits).
  const hBet = new Uint8Array(4);
  const hTot = new Uint8Array(4);
  const hSoft = new Uint8Array(4);
  const hC0 = new Uint8Array(4);
  const hC1 = new Uint8Array(4);
  const hLen = new Uint8Array(4);
  const hFromAces = new Uint8Array(4);
  const hSur = new Uint8Array(4);

  const onRound = opts.onRound ?? null;

  for (let r = 0; r < numRounds; r++) {
    if (!fixedShoe && (dealt >= cutIndex || shoeLen - dealt <= minCards)) {
      shuffle();
    }

    const rem0 = shoeLen - dealt;
    const preTc = trueCount(rc, DECKS_REM[rem0]);
    const bucket = preTc <= TC_MIN ? 0 : preTc >= TC_MAX ? TC_BUCKETS - 1 : preTc - TC_MIN;

    // Deal: player1, dealerUp, player2, dealerHole (hidden)
    const p0 = shoe[dealt++]; rc += HILO[p0];
    const dUp = shoe[dealt++]; rc += HILO[dUp];
    const p1 = shoe[dealt++]; rc += HILO[p1];
    const dHole = shoe[dealt++];

    const pBJ = (p0 === 1 && p1 === 10) || (p0 === 10 && p1 === 1);
    const dBJ = (dUp === 1 && dHole === 10) || (dUp === 10 && dHole === 1);

    let insNet = 0;
    if (dUp === 1 && useDeviations) {
      const liveTc = trueCount(rc, DECKS_REM[shoeLen - dealt]);
      if (ins[countStateIndex(liveTc, rc)]) {
        insNet = dBJ ? 1 : -0.5;
      }
    }

    let roundNet = 0;

    if ((dUp === 1 || dUp === 10) && dBJ) {
      rc += HILO[dHole];
      roundNet = (pBJ ? 0 : -1) + insNet;
    } else if (pBJ) {
      rc += HILO[dHole];
      roundNet = 1.5 + insNet;
    } else {
      // Initialize hand 0
      let nHands = 1;
      hBet[0] = 1;
      hC0[0] = p0;
      hC1[0] = p1;
      hLen[0] = 2;
      hFromAces[0] = 0;
      hSur[0] = 0;
      let t0 = p0 + p1;
      let s0 = 0;
      if ((p0 === 1 || p1 === 1) && t0 + 10 <= 21) { t0 += 10; s0 = 1; }
      hTot[0] = t0;
      hSoft[0] = s0;

      const uIdx = (dUp === 1 ? 11 : dUp) - 2; // 0..9

      for (let h = 0; h < nHands; h++) {
        if (hLen[h] === 1) {
          const c = shoe[dealt++]; rc += HILO[c];
          hC1[h] = c;
          hLen[h] = 2;
          let t = hC0[h] + c;
          let s = 0;
          if ((hC0[h] === 1 || c === 1) && t + 10 <= 21) { t += 10; s = 1; }
          hTot[h] = t;
          hSoft[h] = s;
        }

        if (hFromAces[h]) {
          // Split aces can only resplit if RSA and drew another Ace and < 4 hands.
          if (!(rsa && nHands < 4 && hC0[h] === 1 && hC1[h] === 1)) continue;
        }

        while (hTot[h] < 21) {
          const liveTc = trueCount(rc, DECKS_REM[shoeLen - dealt]);
          const cs = countStateIndex(liveTc, rc);
          const two = hLen[h] === 2;
          const fromA = hFromAces[h] === 1;
          let act;

          if (fromA) {
            // Only legal moves are Stand or Resplit (when A,A and rsa and nHands < 4)
            if (rsa && two && hC0[h] === 1 && hC1[h] === 1 && nHands < 4) {
              // Query pair table for A,A (always P in standard strategy, queried for completeness)
              act = pair[(((cs * 10 + 9) * 10 + uIdx) * 4)];
              if (act !== 3) act = 0;
            } else {
              break;
            }
          } else {
            const canD = two && (nHands === 1 || das);
            const canP = two && hC0[h] === hC1[h] && nHands < 4;
            const canR = two && nHands === 1 && surrender;
            const flags = (canD ? 2 : 0) | (canR ? 1 : 0);

            if (canP) {
              const pIdx = (hC0[h] === 1 ? 11 : hC0[h]) - 2; // 0..9
              act = pair[(((cs * 10 + pIdx) * 10 + uIdx) * 4) + flags];
            } else if (hSoft[h]) {
              act = soft[(((cs * 9 + (hTot[h] - 12)) * 10 + uIdx) * 2) + (canD ? 1 : 0)];
            } else {
              act = hard[(((cs * 17 + (hTot[h] - 4)) * 10 + uIdx) * 4) + flags];
            }
          }

          if (act === 0) { // Stand
            break;
          } else if (act === 4) { // Surrender
            hSur[h] = 1;
            break;
          } else if (act === 2) { // Double
            hBet[h] = 2;
            const c = shoe[dealt++]; rc += HILO[c];
            let t = hTot[h] + c;
            let s = hSoft[h];
            if (c === 1 && t + 10 <= 21) { t += 10; s = 1; }
            if (t > 21 && s) { t -= 10; s = 0; }
            hTot[h] = t;
            hSoft[h] = s;
            hLen[h]++;
            break;
          } else if (act === 3) { // Split
            const splitVal = hC0[h];
            const isAce = splitVal === 1 ? 1 : 0;
            // Insert twin at h + 1 (matches engine/table.js splice order)
            for (let k = nHands; k > h + 1; k--) {
              hBet[k] = hBet[k - 1];
              hTot[k] = hTot[k - 1];
              hSoft[k] = hSoft[k - 1];
              hC0[k] = hC0[k - 1];
              hC1[k] = hC1[k - 1];
              hLen[k] = hLen[k - 1];
              hFromAces[k] = hFromAces[k - 1];
              hSur[k] = hSur[k - 1];
            }
            nHands++;
            hBet[h + 1] = 1;
            hC0[h + 1] = splitVal;
            hC1[h + 1] = 0;
            hLen[h + 1] = 1;
            hFromAces[h + 1] = isAce;
            hSur[h + 1] = 0;
            hTot[h + 1] = splitVal === 1 ? 11 : splitVal;
            hSoft[h + 1] = isAce;

            hFromAces[h] = isAce;
            const c = shoe[dealt++]; rc += HILO[c];
            hC1[h] = c;
            hLen[h] = 2;
            let t = splitVal + c;
            let s = 0;
            if ((splitVal === 1 || c === 1) && t + 10 <= 21) { t += 10; s = 1; }
            hTot[h] = t;
            hSoft[h] = s;
            if (isAce && !(rsa && nHands < 4 && c === 1)) break;
          } else { // Hit (act === 1)
            const c = shoe[dealt++]; rc += HILO[c];
            let t = hTot[h] + c;
            let s = hSoft[h];
            if (c === 1 && t + 10 <= 21) { t += 10; s = 1; }
            if (t > 21 && s) { t -= 10; s = 0; }
            hTot[h] = t;
            hSoft[h] = s;
            hLen[h]++;
          }
        }
      }

      // Reveal dealer hole card
      rc += HILO[dHole];

      let anyLive = false;
      for (let h = 0; h < nHands; h++) {
        if (!hSur[h] && hTot[h] <= 21) { anyLive = true; break; }
      }

      let dTot = dUp + dHole;
      let dSoft = 0;
      if ((dUp === 1 || dHole === 1) && dTot + 10 <= 21) { dTot += 10; dSoft = 1; }

      if (anyLive) {
        while (dTot < 17 || (dTot === 17 && dSoft && h17)) {
          const c = shoe[dealt++]; rc += HILO[c];
          dTot += c;
          if (c === 1 && dTot + 10 <= 21) { dTot += 10; dSoft = 1; }
          if (dTot > 21 && dSoft) { dTot -= 10; dSoft = 0; }
        }
      }

      for (let h = 0; h < nHands; h++) {
        const b = hBet[h];
        if (hSur[h]) roundNet -= 0.5 * b;
        else if (hTot[h] > 21) roundNet -= b;
        else if (dTot > 21 || hTot[h] > dTot) roundNet += b;
        else if (hTot[h] < dTot) roundNet -= b;
      }
      roundNet += insNet;
    }

    counts[bucket] += 1;
    sums[bucket] += roundNet;
    sumSqs[bucket] += roundNet * roundNet;

    if (onRound) onRound(roundNet, preTc, rc);
  }

  return { counts, sums, sumSqs };
}
