import { h, seg, keypad, toast, buzz, bindKeys, ACTION_KEYS, chipPicker, money, put } from '../ui.js';
import { settings, saveSettings, stats, saveStats, pct, recordCell } from '../store.js';
import { Shoe } from '../engine/cards.js';
import { TableState, playRound } from '../engine/table.js';
import { decide } from '../engine/strategy.js';
import { shouldInsure, activeDeviations } from '../engine/active.js';
import { plausibleTrueCounts, signed } from '../engine/count.js';
import { betUnits, betChoices } from '../engine/betting.js';
import { describeHand, upLabel, handInfo } from '../engine/hand.js';
import { situationKey } from '../engine/scenarios.js';
import { KIND_TO_TABLE } from './chartview.js';
import { upValue } from '../engine/cards.js';
import { actionBar, actionName } from './common.js';
import { tableEl, shoeInfo, sleep, TABLE_SPEEDS, tablePace, seatIndexForPos } from './tableview.js';

export function render(root) {
  root.classList.add('view-play');
  let alive = true;
  let session = null;
  const body = h('div', { class: 'view-body' });
  const barSlot = h('div', { class: 'bar-slot' });
  let redrawSetup = null;
  root.append(body, barSlot);
  root.addEventListener('bj:tab-show', () => {
    if (!root.classList.contains('in-session')) redrawSetup?.();
  });
  setup();
  return () => {
    alive = false;
    root.classList.remove('in-session');
    if (session) session.cancelled = true;
  };

  function setup() {
    root.classList.remove('in-session');
    const o = settings.sim;
    o.showCount ??= false;
    o.betting ??= true;
    barSlot.replaceChildren();
    const draw = () => put(body,
      h('div', null, h('h1', { style: { fontSize: '1.3rem' } }, 'Casino session'),
        h('p', { class: 'small muted' }, 'Play a real shoe at a full table: bet by the count, play with deviations, and answer surprise count checks. Every decision is graded.')),
      h('div', { class: 'panel' },
        h('div', { class: 'small muted' }, 'Other players'),
        seg([[0, 'Heads-up'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], o.players, (v) => { o.players = v; saveSettings(); draw(); }),
        o.players > 0 && h('div', { class: 'small muted' }, 'Table seat'),
        o.players > 0 && seg([['first', '1st base'], ['middle', 'Middle'], ['third', '3rd base']], settings.seatPos ?? 'middle', (v) => { settings.seatPos = v; saveSettings(); draw(); }, 'Table seat'),
        h('div', { class: 'small muted' }, 'Grade my plays against'),
        seg([[false, 'Basic strategy'], [true, 'Basic + deviations']], settings.deviations !== false, (v) => { settings.deviations = v; saveSettings(); draw(); }, 'Scoring'),
        h('div', { class: 'small muted' }, 'Dealing speed'),
        Object.assign(seg(TABLE_SPEEDS, o.speed > 5 ? 3 : o.speed, (v) => { o.speed = v; saveSettings(); draw(); }, 'Speed'), { className: 'seg compact' }),
        h('label', { class: 'field' }, h('span', null, 'Betting', h('small', null, 'Off: flat 1-unit bets, no bet grading — just play the hands')),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { o.betting = e.target.checked; saveSettings(); draw(); } }), { checked: o.betting })),
        o.betting && h('label', { class: 'field' }, h('span', null, 'Bet with chips', h('small', null, `Stack $ chips instead of tapping units ($${settings.ramp.unit} unit)`)),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { settings.chips = e.target.checked; saveSettings(); } }), { checked: !!settings.chips })),
        h('label', { class: 'field' }, h('span', null, 'Surprise count checks', h('small', null, 'Asked for the running count before some rounds')),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { o.checks = e.target.checked; saveSettings(); } }), { checked: !!o.checks })),
        h('label', { class: 'field' }, h('span', null, 'Hide hand totals', h('small', null, 'Read cards and cancel pairs by sight without printed totals')),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { settings.hideTotals = e.target.checked; saveSettings(); } }), { checked: !!settings.hideTotals })),
        h('label', { class: 'field' }, h('span', null, 'Tray calibration ticks', h('small', null, 'Show frosted deck lines on the 3D discard tray')),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { settings.trayTicks = e.target.checked; saveSettings(); } }), { checked: !!settings.trayTicks })),
        h('label', { class: 'field' }, h('span', null, 'Show the count', h('small', null, 'Training wheels: display RC/TC on screen')),
          Object.assign(h('input', { type: 'checkbox', class: 'switch', onchange: (e) => { o.showCount = e.target.checked; saveSettings(); } }), { checked: !!o.showCount })),
        h('button', { class: 'btn primary block', onclick: play }, 'Sit down')),
      history());
    redrawSetup = draw;
    draw();
  }

  function history() {
    const hist = stats.sim.history.slice(-5).reverse();
    if (!hist.length) return null;
    return h('div', null, h('div', { class: 'section-title', style: { marginBottom: '8px' } }, 'Recent sessions'),
      h('div', { class: 'list' }, hist.map((s) => h('div', { class: 'li' },
        h('div', { class: 'grow' }, `${s.rounds} rounds · ${s.net >= 0 ? '+' : ''}${s.net}u`,
          h('div', { class: 'sub' }, `${s.mode === 'basic' ? 'Basic' : 'Basic + dev.'}: plays ${pct(s.playOk, s.plays)} · Bets ${pct(s.betOk, s.bets)} · Counts ${pct(s.countOk, s.counts)}`)),
        h('span', { class: 'sub' }, new Date(s.ts).toLocaleDateString())))));
  }

  function play() {
    root.classList.add('in-session');
    const rules = settings.rules;
    const ramp = settings.ramp;
    const o = settings.sim;
    const CANCEL = Symbol('cancel');
    let cancelWait = null;
    const token = { cancelled: false };
    session = token;
    const endNow = () => {
      token.cancelled = true;
      barSlot.replaceChildren();
      panel.replaceChildren();
      cancelWait?.();
    };
    const seats = o.players + 1;
    const seatPos = seats === 1 ? 'middle' : (settings.seatPos ?? 'middle');
    const hero = seatIndexForPos(seats, seatPos);
    const names = Array.from({ length: seats }, (_, i) => `P${i + 1}`);
    const table = new TableState(new Shoe(rules.decks, rules.penetration), rules, seats);
    const pace = tablePace(o.speed);
    const chips = o.betting && settings.chips;
    const fmt = (units) => (chips ? money(units, ramp.unit) : `${units}u`);
    const fmtSigned = (units) => (units > 0 ? '+' : units < 0 ? '−' : '') + fmt(Math.abs(units));
    const s = { chips, unit: ramp.unit, rounds: 0, net: 0, plays: 0, playOk: 0, bets: 0, betOk: 0, counts: 0, countOk: 0, curve: [0], mistakes: [] };
    let turn = null;
    let lastStack = [];

    const top = h('div', { class: 'play-top' });
    const felt = h('div', { class: 'felt-slot' });
    const panel = h('div', { class: 'play-panel' });
    body.replaceChildren(top, felt, panel);
    const mainEl = document.getElementById('main');
    if (mainEl) mainEl.scrollTop = 0;
    const draw = (extra = {}) => {
      top.replaceChildren(shoeInfo(table, rules, { showCount: o.showCount, compact: true, seatPos, onEnd: endNow }),
        h('div', { class: 'statline' },
          h('span', null, 'Net ', h('b', null, fmtSigned(s.net))),
          h('span', null, 'Plays ', h('b', null, pct(s.playOk, s.plays))),
          o.betting && h('span', null, 'Bets ', h('b', null, pct(s.betOk, s.bets))),
          h('span', null, 'Counts ', h('b', null, pct(s.countOk, s.counts)))));
      felt.replaceChildren(tableEl(table, { hero, turn, names, showBets: true, allSeats: true, unit: chips ? ramp.unit : null, seatPos, rules, ...extra }));
    };
    const mistake = (text) => {
      s.mistakes.push(text);
      buzz(90);
      toast(text);
    };
    const waitFor = (build) => new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true;
        cancelWait = null;
        resolve(v);
      };
      cancelWait = () => done(CANCEL);
      build(done);
    });
    const pauseOrTap = (ms) => waitFor((done) => {
      const t = setTimeout(() => finish('timeout'), ms);
      const onTap = () => finish('tap');
      const onKey = (e) => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); finish('key'); }
      };
      const finish = (v) => {
        clearTimeout(t);
        felt.removeEventListener('click', onTap);
        document.removeEventListener('keydown', onKey);
        done(v);
      };
      cancelWait = () => finish(CANCEL);
      felt.addEventListener('click', onTap, { once: true });
      document.addEventListener('keydown', onKey);
    });
    const acceptTcs = () => plausibleTrueCounts(table.rc, table.decks);

    (async () => {
      draw();
      while (!token.cancelled && alive) {
        if (table.shuffleIfNeeded()) {
          toast('♻ Shuffle: new shoe, count resets to 0.', true, 1800);
        }
        table.reset();
        turn = null;
        draw();

        // Surprise count check before the bet.
        if (o.checks && table.round > 0 && Math.random() < 0.3) {
          const chk = await waitFor((done) => {
            panel.replaceChildren();
            barSlot.replaceChildren(h('div', { class: 'bar-popup' }, keypad({
              question: 'Count check: running count?',
              onSubmit: (v) => {
                s.counts++;
                if (v === table.rc) {
                  s.countOk++;
                  toast(`✓ Running count ${signed(table.rc)}`, true, 1400);
                } else mistake(`Count check: it was ${signed(table.rc)}, you said ${signed(v)}.`);
                barSlot.replaceChildren();
                draw();
                done(v);
              },
            })));
          });
          if (chk === CANCEL || token.cancelled || !alive) break;
        }

        // Bet (flat 1 unit when betting practice is off).
        const tcNow = table.tc;
        const wants = new Set(acceptTcs().map((tc) => betUnits(tc, ramp)));
        const bet = !o.betting ? 1 : await waitFor((done) => {
          panel.replaceChildren(h('div', { class: 'small muted', style: { textAlign: 'center' } }, 'Place your bet'));
          if (chips) {
            const extra = ramp.wongOut ? [['Sit out', () => done(0)]] : [];
            barSlot.replaceChildren(chipPicker({ unit: ramp.unit, maxBet: Math.max(...ramp.units) * ramp.unit, initial: lastStack, extra,
              onBet: (d, stack) => { lastStack = stack; done(d / ramp.unit); } }));
            return;
          }
          const choices = betChoices(ramp);
          barSlot.replaceChildren(h('div', { class: 'actions bet-row', style: { '--bet-cols': String(choices.length), '--bet-cols-sm': String(Math.min(choices.length, 6)) } },
            choices.map((u) => h('button', { class: 'act unit-bet', onclick: () => done(u) }, u === 0 ? 'Sit out' : `${u}u`))));
        });
        if (bet === CANCEL || bet === null || token.cancelled || !alive) break;
        if (o.betting) {
          s.bets++;
          if ([...wants].some((u) => Math.abs(u - bet) < 1e-9)) s.betOk++;
          else mistake(`Bet: at TC ${signed(tcNow)} your ramp says ${fmt(betUnits(tcNow, ramp))}${chips ? ` (${betUnits(tcNow, ramp)}u)` : ''}, you bet ${bet ? fmt(bet) : 'nothing'}.`);
        }
        barSlot.replaceChildren();
        panel.replaceChildren();

        const bets = Array.from({ length: seats }, (_, i) => (i === hero ? bet : 1));
        const gen = playRound(table, bets, [hero]);
        let step = gen.next();
        while (!step.done) {
          if (token.cancelled || !alive) break;
          const ev = step.value;
          if (ev.type === 'turn') {
            turn = { seat: ev.seat, hand: ev.hand };
            if (ev.seat !== hero) {
              draw();
              await sleep(pace.turn, root);
            }
            step = gen.next();
            continue;
          }
          if (ev.type === 'insurance') {
            draw();
            const take = await waitFor((done) => {
              barSlot.replaceChildren(h('div', { class: 'actions two' },
                h('button', { class: 'act yes', onclick: () => done(true) }, 'Insurance'),
                h('button', { class: 'act no', onclick: () => done(false) }, 'No insurance')));
            });
            if (take === CANCEL || token.cancelled || !alive) break;
            // Basic strategy never takes insurance; with deviations it's an index play (TC +3).
            const withDevs = settings.deviations !== false;
            const right = withDevs ? new Set(acceptTcs().map((tc) => shouldInsure(rules, { tc, rc: table.rc }))) : new Set([false]);
            s.plays++;
            if (right.has(take)) s.playOk++;
            else mistake(withDevs ? `Insurance: take it at TC +3 or higher. TC was ${signed(table.tc)}.` : 'Insurance: basic strategy never takes it.');
            const ins = activeDeviations(rules).find((d) => d.kind === 'insurance');
            if (ins && withDevs) recordCell('index', ins.id, right.has(take));
            saveStats();
            barSlot.replaceChildren();
            step = gen.next(take);
            continue;
          }
          if (ev.type === 'decision') {
            draw();
            const hand = table.seats[hero].hands[ev.hand];
            const up = table.dealerUp;
            const action = await waitFor((done) => {
              const bar = actionBar(ev.legal, done);
              barSlot.replaceChildren(bar.el);
              bindKeys(bar.el, (k) => {
                if (ACTION_KEYS[k] && ev.legal[ACTION_KEYS[k]]) { done(ACTION_KEYS[k]); return true; }
                return false;
              });
            });
            if (action === CANCEL || token.cancelled || !alive) break;
            barSlot.replaceChildren();
            const count = { rc: table.rc, tc: table.tc };
            // Scoring mode is read live, so it can be switched mid-session.
            const withDevs = settings.deviations !== false;
            const exact = decide(hand.cards, up, rules, { legal: ev.legal, count: withDevs ? count : undefined });
            const ok = withDevs
              ? acceptTcs().some((tc) => decide(hand.cards, up, rules, { legal: ev.legal, count: { tc, rc: table.rc } }).action === action)
              : exact.action === action;
            s.plays++;
            if (ok) s.playOk++;
            logDecision(hand.cards, up, ev.legal, action, exact.action, ok);
            if (!ok) {
              const dv = exact.deviation;
              mistake(`${describeHand(hand.cards)} v ${upLabel(upValue(up))}: ${actionName(exact.action)}, not ${actionName(action)}.` +
                (dv ? ` Index play ${dv.title} (RC ${signed(count.rc)}, TC ${signed(count.tc)}).` : ' Basic strategy.'));
            }
            step = gen.next(action);
            continue;
          }
          if (ev.type === 'split') {
            draw();
            await sleep(Math.round(pace.turn * 0.6), root);
          } else if (ev.type !== 'settle') {
            draw();
            if (ev.type === 'deal' && ev.hidden) {
              await sleep(pace.postDeal, root);
            } else if (ev.type === 'reveal') {
              await sleep(pace.card + Math.round(pace.turn * 0.6), root);
            } else {
              await sleep(pace.card, root);
            }
          }
          step = gen.next();
        }
        if (token.cancelled || !alive) break;
        turn = null;
        s.rounds++;
        const net = table.seats[hero].hands.reduce((a, hd) => a + hd.net, 0);
        s.net += net;
        s.curve.push(s.net);
        draw();
        if (bet > 0) {
          panel.replaceChildren(h('div', { class: 'small', style: { textAlign: 'center', fontWeight: 700, color: net > 0 ? 'var(--good)' : net < 0 ? 'var(--bad)' : 'var(--muted)' } },
            net ? fmtSigned(net) : 'Push'));
        }
        if (settings.autoAdvance) {
          const r = await pauseOrTap(o.betting ? 850 : 1200);
          if (r === CANCEL || token.cancelled || !alive) break;
        } else {
          const r = await waitFor((done) => {
            barSlot.replaceChildren(h('div', { class: 'actions one' },
              h('button', { class: 'btn primary', onclick: () => done('next') }, 'Next round →')));
            bindKeys(barSlot.firstChild, (k) => { if (k === 'enter' || k === ' ') { done('next'); return true; } return false; });
          });
          if (r === CANCEL || token.cancelled || !alive) break;
        }
        barSlot.replaceChildren();
        panel.replaceChildren();
        draw({ sweeping: true });
        await sleep(260, root);
      }
      if (alive) summary(s);
    })();
  }

  // Feed casino decisions into the same per-cell records as the drills, so they show in
  // Charts → My mistakes and steer the Basic / Index drills.
  function logDecision(cards, upCard, legal, action, correct, ok) {
    const rules = settings.rules;
    const info = handInfo(cards);
    const up = upValue(upCard);
    let table = info.soft ? 'soft' : 'hard';
    let key = info.total;
    if (legal.P && (action === 'P' || correct === 'P')) {
      table = 'pairs';
      key = info.pair;
    } else if (legal.R && !info.soft && (action === 'R' || correct === 'R')) table = 'surrender';
    recordCell('basic', situationKey(table, key, up), ok);
    const spot = activeDeviations(rules).find((d) => KIND_TO_TABLE[d.kind] === table && d.key === key && d.up === up);
    if (spot && settings.deviations !== false) recordCell('index', spot.id, ok);
    saveStats();
  }

  function summary(s) {
    if (!alive) return;
    root.classList.remove('in-session');
    const mode = settings.deviations !== false ? 'deviations' : 'basic';
    const rec = { ts: Date.now(), mode, rounds: s.rounds, net: s.net, plays: s.plays, playOk: s.playOk, bets: s.bets, betOk: s.betOk, counts: s.counts, countOk: s.countOk };
    if (s.rounds) {
      stats.sim.history.push(rec);
      stats.sim.history = stats.sim.history.slice(-100);
      saveStats();
    }
    const metric = (k, v) => h('div', { class: 'metric' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
    put(body,
      h('h1', { style: { fontSize: '1.3rem' } }, 'Session summary'),
      h('div', { class: 'summary-grid' },
        metric('Rounds', String(s.rounds)),
        metric('Result', `${s.net >= 0 ? '+' : '−'}${Math.abs(s.net)}u`),
        metric(mode === 'basic' ? 'Playing (basic)' : 'Playing (+ dev.)', pct(s.playOk, s.plays)),
        s.bets > 0 && metric('Betting', pct(s.betOk, s.bets)),
        metric('Count checks', `${s.countOk}/${s.counts}`),
        metric(`At $${s.unit}/unit`, `${s.net * settings.ramp.unit >= 0 ? '+' : '−'}$${Math.abs(s.net * settings.ramp.unit)}`)),
      s.curve.length > 2 && spark(s.curve),
      s.mistakes.length
        ? h('div', null, h('div', { class: 'section-title', style: { marginBottom: '8px' } }, `Mistakes (${s.mistakes.length})`),
          h('div', { class: 'list' }, s.mistakes.slice(-30).map((m) => h('div', { class: 'li small' }, m))))
        : s.rounds > 0 && h('div', { class: 'feedback good' }, h('div', { class: 'fb-head' }, '✓ Perfect session')));
    barSlot.replaceChildren(h('div', { class: 'actions one' }, h('button', { class: 'btn primary', onclick: setup }, 'Done')));
  }
}

function spark(values) {
  const w = 300;
  const hgt = 70;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const span = max - min || 1;
  const x = (i) => (i / (values.length - 1)) * w;
  const y = (v) => hgt - 4 - ((v - min) / span) * (hgt - 8);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('class', 'spark');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Bankroll over the session');
  svg.innerHTML = `<line x1="0" x2="${w}" y1="${y(0)}" y2="${y(0)}" stroke="#ffffff33" stroke-dasharray="3 3"/>` +
    `<path d="${d}" fill="none" stroke="#e9c47e" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  return h('div', { class: 'panel' }, h('div', { class: 'small muted' }, 'Bankroll (units)'), svg);
}
