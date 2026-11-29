// Multi-threaded Monte Carlo generator for Las Vegas 3:2 EV/variance lookup tables.
// Usage:
//   node scripts/sim-ev.js              # run a quick 20M-round benchmark & sanity check
//   node scripts/sim-ev.js --write      # generate engine/evdata.js (200M rounds/profile)
//   node scripts/sim-ev.js --write --rounds=100000000

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { simulateRounds, TC_MIN, TC_MAX, TC_BUCKETS } from './sim-engine.js';

export const PENETRATIONS = {
  6: [0.67, 0.75, 0.80, 0.85],
  2: [0.50, 0.60, 0.65, 0.75],
};

export function profileKey({ decks, h17, das, surrender, rsa, penetration, deviations }) {
  return [
    `${decks}d`,
    h17 ? 'h17' : 's17',
    das ? 'das' : 'ndas',
    surrender ? 'ls' : 'nols',
    rsa ? 'rsa' : 'norsa',
    Math.round(penetration * 100),
    deviations ? 'bja' : 'basic',
  ].join('-');
}

export function buildVegasProfiles() {
  const specs = [];
  // 6D Las Vegas 3:2 shoes (all DAS; H17/S17 x LS/noLS x RSA/noRSA)
  for (const h17 of [true, false]) {
    for (const surrender of [true, false]) {
      for (const rsa of [false, true]) {
        for (const penetration of PENETRATIONS[6]) {
          for (const deviations of [true, false]) {
            specs.push({ decks: 6, h17, das: true, surrender, rsa, penetration, deviations });
          }
        }
      }
    }
  }
  // 2D Las Vegas 3:2 pitch games (never LS in Vegas)
  const ddCombos = [
    { h17: true, das: true, rsa: false },
    { h17: true, das: false, rsa: false },
    { h17: true, das: true, rsa: true },
    { h17: false, das: true, rsa: false },
    { h17: false, das: true, rsa: true },
  ];
  for (const c of ddCombos) {
    for (const penetration of PENETRATIONS[2]) {
      for (const deviations of [true, false]) {
        specs.push({ decks: 2, ...c, surrender: false, penetration, deviations });
      }
    }
  }
  return specs;
}

if (!isMainThread) {
  const { spec, rounds, seed } = workerData;
  const rules = {
    decks: spec.decks,
    h17: spec.h17,
    das: spec.das,
    surrender: spec.surrender,
    rsa: spec.rsa,
    penetration: spec.penetration,
  };
  const { counts, sums, sumSqs } = simulateRounds(rules, spec.deviations, rounds, seed);
  let totalN = 0;
  for (let i = 0; i < TC_BUCKETS; i++) totalN += counts[i];

  const f = [];
  const e = [];
  const v = [];
  for (let i = 0; i < TC_BUCKETS; i++) {
    const n = counts[i];
    const freq = n / totalN;
    const mean = n > 0 ? sums[i] / n : 0;
    const variance = n > 1 ? Math.max(0.5, sumSqs[i] / n - mean * mean) : 1.32;
    f.push(Number(freq.toFixed(6)));
    e.push(Number(mean.toFixed(5)));
    v.push(Number(variance.toFixed(4)));
  }

  let flatEv = 0;
  for (let i = 0; i < TC_BUCKETS; i++) flatEv += (sums[i] / totalN);
  parentPort.postMessage({ key: profileKey(spec), f, e, v, flatEv });
}

async function runPool(specs, rounds, concurrency) {
  const selfUrl = fileURLToPath(import.meta.url);
  const results = new Map();
  let next = 0;
  let done = 0;
  const t0 = performance.now();

  await new Promise((resolve, reject) => {
    let active = 0;
    const launch = () => {
      while (active < concurrency && next < specs.length) {
        const idx = next++;
        const spec = specs[idx];
        active++;
        const w = new Worker(selfUrl, {
          workerData: { spec, rounds, seed: (idx + 1) * 2654435761 >>> 0 },
        });
        w.on('message', (msg) => {
          results.set(msg.key, msg);
          done++;
          if (done % 10 === 0 || done === specs.length) {
            const elapsed = (performance.now() - t0) / 1000;
            const rate = (done * rounds) / elapsed / 1e6;
            console.log(`[${done}/${specs.length}] ${elapsed.toFixed(1)}s (${rate.toFixed(1)}M rounds/s)`);
          }
        });
        w.on('error', reject);
        w.on('exit', (code) => {
          active--;
          if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
          else if (next < specs.length) launch();
          else if (active === 0) resolve();
        });
      }
    };
    launch();
  });

  return results;
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const doWrite = args.includes('--write');
  const roundsArg = args.find((a) => a.startsWith('--rounds='));
  const rounds = roundsArg ? Number(roundsArg.split('=')[1]) : (doWrite ? 200_000_000 : 20_000_000);
  const concurrency = Math.max(1, availableParallelism() - 2);
  const allSpecs = buildVegasProfiles();
  // Quick mode runs 6 key Las Vegas benchmarks; --write runs all 104 profiles.
  const specs = doWrite ? allSpecs : [
    { decks: 6, h17: true, das: true, surrender: true, rsa: false, penetration: 0.75, deviations: false },
    { decks: 6, h17: true, das: true, surrender: true, rsa: false, penetration: 0.75, deviations: true },
    { decks: 6, h17: false, das: true, surrender: true, rsa: true, penetration: 0.80, deviations: false },
    { decks: 6, h17: false, das: true, surrender: true, rsa: true, penetration: 0.80, deviations: true },
    { decks: 2, h17: true, das: true, surrender: false, rsa: false, penetration: 0.65, deviations: false },
    { decks: 2, h17: true, das: true, surrender: false, rsa: false, penetration: 0.65, deviations: true },
  ];

  console.log(`Simulating ${specs.length} profiles × ${(rounds / 1e6).toFixed(0)}M rounds on ${concurrency} threads...`);
  const results = await runPool(specs, rounds, concurrency);

  // Print sanity summary for key benchmarks
  console.log('\nKey benchmark flat-bet EV (should match published house edges):');
  for (const key of [
    '6d-h17-das-ls-norsa-75-basic',
    '6d-h17-das-ls-norsa-75-bja',
    '6d-s17-das-ls-rsa-80-basic',
    '6d-s17-das-ls-rsa-80-bja',
    '2d-h17-das-nols-norsa-65-basic',
    '2d-h17-das-nols-norsa-65-bja',
    '2d-h17-ndas-nols-norsa-65-basic',
    '2d-s17-das-nols-norsa-65-basic',
  ]) {
    const r = results.get(key);
    if (!r) continue;
    const i0 = -TC_MIN;
    console.log(
      `  ${key.padEnd(34)} flat ${(r.flatEv * 100).toFixed(3)}% | TC 0: ${(r.e[i0] * 100).toFixed(2)}% | TC+2: ${(r.e[i0 + 2] * 100).toFixed(2)}% | TC+5: ${(r.e[i0 + 5] * 100).toFixed(2)}% | SD(0): ${Math.sqrt(r.v[i0]).toFixed(3)}`
    );
  }

  if (doWrite) {
    const lines = [
      `// Generated by \`node scripts/sim-ev.js --write\` (${(rounds / 1e6).toFixed(0)}M flat-bet rounds/profile, Hi-Lo floored TC, half-deck resolution).`,
      '// Do not edit by hand.',
      `export const TC_MIN = ${TC_MIN};`,
      `export const TC_MAX = ${TC_MAX};`,
      `export const SIM_ROUNDS = ${rounds};`,
      `export const PENETRATIONS = ${JSON.stringify(PENETRATIONS)};`,
      'export const EV_DATA = {',
    ];
    for (const spec of specs) {
      const k = profileKey(spec);
      const { f, e, v } = results.get(k);
      lines.push(`  '${k}': { f: [${f.join(',')}], e: [${e.join(',')}], v: [${v.join(',')}] },`);
    }
    lines.push('};', '');
    writeFileSync(new URL('../engine/evdata.js', import.meta.url), lines.join('\n'));
    console.log(`\nWrote engine/evdata.js (${specs.length} profiles).`);
  }
}
