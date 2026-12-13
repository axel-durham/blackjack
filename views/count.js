import { h, seg, cardEl, keypad, buzz, toast } from '../ui.js';
import { settings, saveSettings, stats, saveStats, pct } from '../store.js';
import { buildDecks, shuffle, Shoe, hiLo, randInt } from '../engine/cards.js';
import { signed, trueCount, plausibleTrueCounts } from '../engine/count.js';
import { TableState, playRound } from '../engine/table.js';
import { tableEl, shoeInfo, sleep, TABLE_SPEEDS, tablePace } from './tableview.js';

const DECK_SPEEDS = [
  { rate: 0.75, label: '0.75/s', tier: 'Learner' },
  { rate: 1, label: '1/s', tier: 'Steady' },
  { rate: 1.25, label: '1.25/s', tier: 'Moderate' },
  { rate: 1.5, label: '1.5/s', tier: 'Brisk' },
  { rate: 2, label: '2/s', tier: 'Pro' },
  { rate: 2.5, label: '2.5/s', tier: 'Blitz' },
];

function deckSpeedMeta(rate) {
  return DECK_SPEEDS.reduce((best, cur) => (
    Math.abs(cur.rate - rate) < Math.abs(best.rate - rate) ? cur : best
  ), DECK_SPEEDS[1]);
}

let mode = 'table';

export function render(root) {
  root.classList.add('view-play');
  let alive = true;
  const body = h('div', { class: 'view-body' });
  const headEl = h('div', { class: 'count-setup-head' },
    h('h1', { style: { fontSize: '1.3rem' } }, 'Counting'),
    h('p', { class: 'small muted' }, 'Hi-Lo: 2–6 are +1, 7–9 are 0, tens and aces are −1.'));
  const segEl = h('div', { class: 'count-setup-seg' });
  const stage = h('div', { class: 'count-stage' });
  const setActive = (on) => {
    root.classList.toggle('in-session', on);
    headEl.hidden = on;
    segEl.hidden = on;
  };
  const drawSeg = () => segEl.replaceChildren(seg([['table', 'Full table'], ['deck', 'Deck countdown']], mode, (v) => {
    mode = v;
    drawSeg();
    start();
  }, 'Counting mode'));

  let stop = () => {};
  let refreshSetup = null;
  function start() {
    stop();
    setActive(false);
    refreshSetup = null;
    stage.replaceChildren();
    stop = mode === 'deck' ? deckMode(stage) : tableMode(stage);
  }

  root.addEventListener('bj:tab-show', () => {
    if (!root.classList.contains('in-session')) refreshSetup?.();
  });

  drawSeg();
  body.append(headEl, segEl, stage);
  root.append(body);
  start();
  return () => {
    alive = false;
    setActive(false);
    stop();
  };

  // ---------------- deck countdown ----------------
  function deckMode(el) {
    setActive(false);
    let run = { cancelled: false };
    const speedLabel = h('div', { class: 'small muted' });
    const speedSeg = h('div');
    const perFlash = h('div');
    const opts = settings.count;
    opts.flash ??= 1;
    opts.speed = deckSpeedMeta(opts.speed ?? 1).rate;
    const drawOpts = () => {
      const meta = deckSpeedMeta(opts.speed);
      const flashMs = (1000 / opts.speed) * (opts.flash === 2 ? 1.4 : 1);
      const estSecs = Math.round((50 / opts.flash) * (flashMs / 1000));
      speedLabel.textContent = opts.flash === 2
        ? `Speed · ${meta.tier} (${(flashMs / 1000).toFixed(2).replace(/0$/, '')}s/pair · ~${estSecs}s deck)`
        : `Speed · ${meta.tier} (~${estSecs}s deck)`;
      const s = seg(DECK_SPEEDS.map((x) => [x.rate, x.label]), opts.speed, (v) => { opts.speed = v; saveSettings(); drawOpts(); }, 'Speed');
      s.classList.add('compact');
      speedSeg.replaceChildren(s);
      perFlash.replaceChildren(seg([[1, 'One card'], [2, 'Two at a time']], opts.flash, (v) => { opts.flash = v; saveSettings(); drawOpts(); }, 'Cards per flash'));
    };
    drawOpts();
    const best = stats.count.deckBest;
    const intro = h('div', { class: 'panel' },
      h('p', { class: 'small' }, 'One deck is dealt with 1–3 cards secretly removed. Keep the running count, then enter it at the end. Pros count a deck in under 25 seconds.'),
      speedLabel, speedSeg,
      h('div', { class: 'small muted' }, 'Cards per flash'),
      perFlash,
      best && h('p', { class: 'small muted' }, `Best correct run: ${best.toFixed(1)}s`),
      h('button', { class: 'btn primary block', onclick: go }, 'Start'));
    el.replaceChildren(intro);

    async function go() {
      run.cancelled = true;
      run = { cancelled: false };
      const my = run;
      setActive(true);
      const deck = shuffle(buildDecks(1));
      const removed = randInt(Math.random, 1, 3);
      const shown = deck.slice(removed);
      const answerRc = shown.reduce((s, c) => s + hiLo(c), 0);
      const flashSlot = h('div', { class: 'flash-stage' });
      const progress = h('div', { class: 'timer' }, `0 / ${shown.length}`);
      const stopNow = () => { my.cancelled = true; deckMode(el); };
      el.replaceChildren(
        h('div', { class: 'deck-hud' },
          h('span', { class: 'small muted' }, 'Deck countdown'),
          progress,
          h('button', { class: 'hud-end', onclick: stopNow }, 'Stop')),
        h('div', { class: 'felt deck-felt' }, flashSlot));
      const t0 = performance.now();
      const step = opts.flash;
      for (let i = 0; i < shown.length; i += step) {
        if (my.cancelled || !alive) return;
        const group = shown.slice(i, i + step);
        flashSlot.replaceChildren(h('div', { class: 'cards' }, group.map((c) => cardEl(c, { size: 'big' }))));
        progress.textContent = `${Math.min(i + step, shown.length)} / ${shown.length}`;
        await sleep((1000 / opts.speed) * (step === 2 ? 1.4 : 1), root);
      }
      const secs = (performance.now() - t0) / 1000;
      if (my.cancelled || !alive) return;
      el.replaceChildren(
        h('div', { class: 'deck-hud' },
          h('span', { class: 'small muted' }, `${shown.length} cards in ${secs.toFixed(1)}s`),
          h('button', { class: 'hud-end', onclick: stopNow }, 'Settings')),
        h('div', { class: 'panel' },
          keypad({
            question: 'Running count',
            onSubmit: (v) => {
              const ok = v === answerRc;
              stats.count.checks++;
              if (ok) stats.count.correct++;
              if (ok && (!stats.count.deckBest || secs < stats.count.deckBest)) stats.count.deckBest = secs;
              stats.count.history.push({ mode: 'deck', ok, secs: Math.round(secs * 10) / 10, ts: Date.now() });
              stats.count.history = stats.count.history.slice(-200);
              saveStats();
              if (!ok) buzz(120);
              const missing = deck.slice(0, removed);
              el.replaceChildren(
                h('div', { class: `feedback ${ok ? 'good' : 'bad'}` },
                  h('div', { class: 'fb-head' }, ok ? '✓ Correct' : `✗ It was ${signed(answerRc)}`),
                  h('div', { class: 'fb-body' },
                    !ok && h('div', null, `You said ${signed(v)}.`),
                    `Removed cards: `, missing.map((c) => `${c.rank === 'T' ? '10' : c.rank}${c.suit}`).join(' '),
                    ` (their tags total ${signed(-answerRc)}, which is why the deck didn’t end at 0). `,
                    `Time ${secs.toFixed(1)}s.`)),
                h('div', { class: 'row' },
                  h('button', { class: 'btn primary', onclick: go }, 'Again'),
                  h('button', { class: 'btn ghost', onclick: () => deckMode(el) }, 'Settings')));
            },
          })));
    }
    return () => { run.cancelled = true; };
  }

  // ---------------- full table ----------------
  function tableMode(el) {
    setActive(false);
    const opts = settings.count;
    opts.ask ??= 'random';
    opts.tableSpeed ??= 2;
    let session = null;
    const optSlot = h('div', { class: 'panel' });
    const drawOpts = () => optSlot.replaceChildren(
      h('p', { class: 'small' }, 'A real shoe is dealt to the whole table with natural pauses after the initial deal (for pair cancellation), between seats, and before clearing the felt.'),
      h('div', { class: 'small muted' }, 'Players at the table'),
      seg([[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6'], [7, '7']], opts.players, (v) => { opts.players = v; saveSettings(); drawOpts(); }, 'Players'),
      h('div', { class: 'small muted' }, 'Table seat'),
      seg([['first', '1st base'], ['middle', 'Middle'], ['third', '3rd base']], settings.seatPos ?? 'middle', (v) => { settings.seatPos = v; saveSettings(); drawOpts(); }, 'Table seat'),
      h('div', { class: 'small muted' }, 'Dealing speed'),
      Object.assign(seg(TABLE_SPEEDS, opts.tableSpeed, (v) => { opts.tableSpeed = v; saveSettings(); drawOpts(); }, 'Speed'), { className: 'seg compact' }),
      h('div', { class: 'small muted' }, 'Ask for the count'),
      seg([['round', 'Every round'], ['random', 'Randomly'], ['shoe', 'End of shoe']], opts.ask, (v) => { opts.ask = v; saveSettings(); drawOpts(); }, 'Ask'),
      h('label', { class: 'field' }, h('span', null, 'Also ask for true count'),
        Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { opts.askTc = e.target.checked; saveSettings(); } }), { checked: !!opts.askTc })),
      h('label', { class: 'field' }, h('span', null, 'Hide hand totals', h('small', null, 'Read cards and cancel pairs by sight without printed totals')),
        Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { settings.hideTotals = e.target.checked; saveSettings(); } }), { checked: !!settings.hideTotals })),
      h('label', { class: 'field' }, h('span', null, 'Tray calibration ticks', h('small', null, 'Show frosted deck lines on the 3D discard tray')),
        Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { settings.trayTicks = e.target.checked; saveSettings(); } }), { checked: !!settings.trayTicks })),
      h('button', { class: 'btn primary block', onclick: begin }, 'Deal'));
    refreshSetup = drawOpts;
    drawOpts();
    el.replaceChildren(optSlot);

    function begin() {
      const rules = settings.rules;
      const token = { cancelled: false };
      session = token;
      setActive(true);
      const shoe = new Shoe(rules.decks, rules.penetration);
      const table = new TableState(shoe, rules, opts.players);
      const pace = tablePace(opts.tableSpeed);
      const top = h('div', { class: 'play-top' });
      const info = h('div', { class: 'play-top-info' });
      const felt = h('div', { class: 'felt-slot' });
      const prompt = h('div', { class: 'prompt-sheet' });
      let checks = 0;
      let good = 0;
      const score = h('div', { class: 'statline' });
      const drawScore = () => score.replaceChildren(
        h('span', null, 'Checks ', h('b', null, `${good}/${checks}`)),
        h('span', null, 'All-time ', h('b', null, pct(stats.count.correct, stats.count.checks))));
      drawScore();
      top.append(info, score);
      const endSession = () => { token.cancelled = true; tableMode(el); };
      el.replaceChildren(top, felt, prompt);
      const mainEl = document.getElementById('main');
      if (mainEl) mainEl.scrollTop = 0;
      const draw = (turn, extra = {}) => {
        info.replaceChildren(shoeInfo(table, rules, { compact: true, seatPos: settings.seatPos, onEnd: endSession }));
        felt.replaceChildren(tableEl(table, { turn, totals: !settings.hideTotals, seatPos: settings.seatPos, rules, ...extra }));
      };

      const ask = (question, answer, accept = [answer]) => new Promise((resolve) => {
        let done = false;
        let autoTimer = null;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(autoTimer);
          prompt.replaceChildren();
          resolve();
        };
        prompt.replaceChildren(h('div', { class: 'panel' }, keypad({
          question,
          onSubmit: (v) => {
            const ok = accept.includes(v);
            checks++;
            if (ok) good++;
            stats.count.checks++;
            if (ok) stats.count.correct++;
            stats.count.history.push({ mode: 'table', ok, ts: Date.now() });
            stats.count.history = stats.count.history.slice(-200);
            saveStats();
            drawScore();
            if (!ok) buzz(120);
            const auto = ok && settings.autoAdvance;
            prompt.replaceChildren(h('div', {
              class: `feedback ${ok ? 'good' : 'bad'}`,
              onclick: finish,
              style: { cursor: 'pointer' },
            },
            h('div', { class: 'fb-head' }, ok ? `✓ ${signed(answer)}` : `✗ It’s ${signed(answer)}`),
            !ok && h('div', { class: 'fb-body' }, `You said ${signed(v)}.`),
            !auto && h('button', { class: 'btn primary block', onclick: (e) => { e.stopPropagation(); finish(); } }, 'Continue')));
            if (auto) autoTimer = setTimeout(finish, 750);
          },
        })));
      });

      (async () => {
        let sinceAsk = 0;
        let askAfter = randInt(Math.random, 1, 3);
        while (!token.cancelled && alive) {
          if (table.shuffleIfNeeded()) {
            toast('♻ Shuffle: new shoe, count resets to 0.', true, 1600);
          }
          let turn = null;
          for (const ev of playRound(table, Array(opts.players).fill(1))) {
            if (token.cancelled || !alive) return;
            if (ev.type === 'turn') {
              turn = { seat: ev.seat, hand: ev.hand };
              draw(turn);
              await sleep(pace.turn, root);
              continue;
            }
            if (ev.type === 'settle') { draw(turn); continue; }
            if (ev.type === 'split') {
              draw(turn);
              await sleep(Math.round(pace.turn * 0.6), root);
              continue;
            }
            draw(turn);
            if (ev.type === 'deal' && ev.hidden) {
              // Beat after the 2-card initial deal finishes so you can cancel pairs.
              await sleep(pace.postDeal, root);
            } else if (ev.type === 'reveal') {
              // Extra beat on the hole card flip before dealer draws.
              await sleep(pace.card + Math.round(pace.turn * 0.6), root);
            } else {
              await sleep(pace.card, root);
            }
          }
          draw(null);
          await sleep(pace.settle, root);
          if (token.cancelled || !alive) return;
          // Visually sweep cards from the felt into the upper-left 3D discard tray.
          draw(null, { sweeping: true });
          await sleep(320, root);
          if (token.cancelled || !alive) return;
          table.reset();
          draw(null);
          sinceAsk++;
          const due = opts.ask === 'round' || (opts.ask === 'random' && sinceAsk >= askAfter) ||
            (opts.ask === 'shoe' && table.shoe.pastCut);
          if (due && opts.ask !== 'shoe') {
            sinceAsk = 0;
            askAfter = randInt(Math.random, 1, 3);
            await ask('Running count?', table.rc);
            if (opts.askTc && !token.cancelled) {
              const tcs = plausibleTrueCounts(table.rc, table.decks);
              await ask(`True count? (${table.decks} decks left)`, trueCount(table.rc, table.decks), tcs);
            }
          } else if (due && opts.ask === 'shoe') {
            await ask('Running count at end of shoe?', table.rc);
            table.shoe.shuffle();
            table.rc = 0;
          }
        }
      })();
    }
    return () => { if (session) session.cancelled = true; };
  }
}
