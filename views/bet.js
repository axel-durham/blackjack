import { h, seg, keypad, trayEl, buzz, chipPicker, bindKeys } from '../ui.js';
import { settings, saveSettings, stats, saveStats, pct } from '../store.js';
import { randInt } from '../engine/cards.js';
import { trueCount, plausibleTrueCounts, signed } from '../engine/count.js';
import { betUnits, betChoices, rampRows } from '../engine/betting.js';
import { trayYawForSeat } from './tableview.js';

let show = 'tray';

export function render(root) {
  const rules = settings.rules;
  const ramp = settings.ramp;
  let timer = null;
  let waitingNext = false;
  let lastChips = !!settings.chips;
  const statEl = h('div', { class: 'statline' });
  const segEl = h('div');
  const stage = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });

  const drawStats = () => statEl.replaceChildren(
    h('span', null, 'True count ', h('b', null, pct(stats.tc.correct, stats.tc.answered))),
    h('span', null, 'Bet sizing ', h('b', null, pct(stats.bet.correct, stats.bet.answered))));
  const drawSeg = () => segEl.replaceChildren(h('div', { class: 'bet-segs' },
    Object.assign(seg([['tray', 'Tray'], ['decks', 'Decks']], show, (v) => { show = v; drawSeg(); next(); }, 'Deck display'), { className: 'seg compact' }),
    Object.assign(seg([[false, 'Units'], [true, 'Chips']], !!settings.chips, (v) => { settings.chips = v; lastChips = v; saveSettings(); drawSeg(); next(); }, 'Bet input'), { className: 'seg compact' })));

  function next() {
    clearTimeout(timer);
    waitingNext = false;
    const minD = rules.decks <= 2 ? 0.5 : 1;
    const steps = [];
    for (let d = minD; d <= rules.decks - 0.5; d += 0.5) steps.push(d);
    const decks = steps[randInt(Math.random, 0, steps.length - 1)];
    // Bias toward counts that matter for betting.
    const targetTc = randInt(Math.random, -3, 7);
    const rc = Math.round(targetTc * decks + (Math.random() - 0.5) * decks);
    const tc = trueCount(rc, decks);
    const accept = show === 'tray' ? plausibleTrueCounts(rc, decks) : [tc];

    // Subtle angle jitter around the user's preferred seat so you estimate 3D volume, not pixel height.
    const trayYaw = trayYawForSeat(settings.seatPos) + (Math.random() - 0.5) * 0.18;
    const decksPlayed = rules.decks - decks;
    const traySlot = h('div', { class: 'tray-drill-slot' });
    const drawTray = (revealTicks = false) => {
      traySlot.replaceChildren(trayEl(decksPlayed, rules.decks, {
        interactive: true,
        ticks: settings.trayTicks || revealTicks,
        yaw: trayYaw,
        width: 112,
        height: 122,
      }));
    };
    if (show === 'tray') drawTray(false);

    const countBox = h('div', { class: 'count-strip tray-drill-strip', style: { alignItems: 'center' } },
      h('div', { class: 'metric' },
        h('span', { class: 'k' }, 'Running count'),
        h('span', { class: 'v' }, signed(rc)),
        show === 'tray' && h('span', { class: 'tray-hint' }, 'Drag tray to shift angle')),
      show === 'tray'
        ? traySlot
        : h('div', { class: 'metric' }, h('span', { class: 'k' }, 'Decks left'), h('span', { class: 'v' }, String(decks))));
    const fb = h('div');
    const step2 = h('div');
    stage.replaceChildren(countBox, fb, step2, h('div', { class: 'panel' }, keypad({
      question: 'True count',
      onSubmit: (v) => {
        const tcOk = accept.includes(v);
        stats.tc.answered++;
        if (tcOk) stats.tc.correct++;
        saveStats();
        drawStats();
        if (!tcOk) buzz(80);
        // After answering, reveal calibration ticks on the 3D tray so you can visually verify your estimate.
        if (show === 'tray') drawTray(true);
        stage.lastChild.remove();
        fb.replaceChildren(h('div', { class: `feedback ${tcOk ? 'good' : 'bad'}` },
          h('div', { class: 'fb-head' }, h('span', null, tcOk ? '✓' : '✗'), `TC ${signed(tc)}`),
          h('div', { class: 'fb-body' },
            `${signed(rc)} ÷ ${decks} decks = ${(rc / decks).toFixed(2)}, rounded down → ${signed(tc)}.`,
            !tcOk && h('div', null, `You said ${signed(v)}.`),
            show === 'tray' && accept.length > 1 && h('div', { class: 'muted' }, `Accepted ${accept.map(signed).join(' / ')} (±½ deck reading the tray).`))));
        askBet(tc, tcOk);
      },
    })));

    function askBet(tcUsed, tcOk) {
      const want = betUnits(tcUsed, ramp);
      const choices = betChoices(ramp);
      const bar = settings.chips
        ? chipPicker({ unit: ramp.unit, maxBet: Math.max(...ramp.units) * ramp.unit, onBet: (d) => pickBet(d / ramp.unit),
          extra: ramp.wongOut ? [['Sit out', () => pickBet(0)]] : [] })
        : h('div', {
          class: 'actions bet-row',
          style: { '--bet-cols': String(choices.length), '--bet-cols-sm': String(Math.min(choices.length, 6)), position: 'static', padding: 0, background: 'none' },
        },
        choices.map((u) => h('button', { class: 'act unit-bet', onclick: () => pickBet(u) },
          u === 0 ? 'Sit out' : `${u}u`, h('span', { class: 'kbd' }, u ? `$${u * ramp.unit}` : ''))));
      step2.replaceChildren(h('div', { class: 'panel' }, h('div', { class: 'small muted' }, `Bet at TC ${signed(tcUsed)}?`), bar));

      function pickBet(u) {
        const betOk = u === want;
        stats.bet.answered++;
        if (betOk) stats.bet.correct++;
        saveStats();
        drawStats();
        if (!betOk) buzz(80);
        waitingNext = true;
        const auto = tcOk && betOk && settings.autoAdvance;
        const headline = want === 0 ? 'Sit out' : `Bet $${want * ramp.unit} (${want} unit${want > 1 ? 's' : ''})`;
        if (auto) {
          step2.replaceChildren(h('div', {
            class: 'feedback good',
            onclick: next,
            style: { cursor: 'pointer' },
          }, h('div', { class: 'fb-head' }, h('span', null, '✓'), headline)));
          timer = setTimeout(next, 900);
          return;
        }
        const rows = rampRows(ramp);
        const hlIndex = ramp.wongOut && tcUsed <= ramp.wongOutAt ? 0
          : (ramp.wongOut ? 1 : 0) + Math.min(Math.max(tcUsed - 1, 0), ramp.units.length - 1);
        step2.replaceChildren(h('div', { class: `feedback ${betOk ? 'good' : 'bad'}` },
          h('div', { class: 'fb-head' }, h('span', null, betOk ? '✓' : '✗'), headline),
          !betOk && h('div', { class: 'fb-body' }, u === 0 ? 'You sat out.' : `You bet $${Math.round(u * ramp.unit)}.`),
          h('div', { class: 'list' }, rows.map((r, i) => h('div', { class: 'li', style: i === hlIndex ? { background: '#e9c47e22' } : null },
            h('span', { class: 'grow' }, `TC ${r.tc}`), h('span', { class: 'idxv' }, r.units ? `${r.units}u · $${r.units * ramp.unit}` : 'sit out'))))),
        h('button', { class: 'btn primary block', onclick: next }, 'Next hand →'));
      }
    }
  }

  bindKeys(root, (k) => {
    if (waitingNext && (k === 'enter' || k === ' ')) { next(); return true; }
    return false;
  });

  root.addEventListener('bj:tab-show', () => {
    if (!!settings.chips !== lastChips) {
      lastChips = !!settings.chips;
      drawSeg();
      next();
    }
  });

  drawSeg();
  drawStats();
  root.append(h('div', { class: 'view-body' },
    h('div', { class: 'play-head' },
      h('div', { class: 'play-title' }, h('h1', { style: { fontSize: '1.25rem' } }, 'True count & bet'),
        h('p', { class: 'small muted intro' }, 'Divide the running count by decks left (read from the discard tray), round down, then size your bet from your ramp. Edit the ramp in ⚙︎ Settings.')),
      segEl, statEl),
    stage));
  next();
  return () => clearTimeout(timer);
}
