import { h, cardsEl, trayEl, isShown } from '../ui.js';
import { handInfo } from '../engine/hand.js';
import { settings } from '../store.js';
import { chipStackEl } from './sprites.js';

const RESULT_TEXT = { win: 'Win', lose: 'Lose', push: 'Push', blackjack: 'BJ', surrender: 'Surr' };

function totalText(cards) {
  if (!cards.length) return '';
  const info = handInfo(cards);
  if (info.bust) return `Bust ${info.total}`;
  if (info.blackjack) return 'Blackjack';
  return info.soft && info.total < 21 ? `${info.total - 10}/${info.total}` : String(info.total);
}

/**
 * Resolve hero seat index from preferred seat position ('first' | 'middle' | 'third').
 * In engine/table.js, seat 0 is dealt first (First Base, far right from player's POV)
 * and seat N-1 is dealt last (Third Base, far left from player's POV).
 */
export function seatIndexForPos(seatCount, seatPos = 'middle') {
  if (seatCount <= 1) return 0;
  if (seatPos === 'first') return 0;
  if (seatPos === 'third') return seatCount - 1;
  return Math.floor(seatCount / 2);
}

export function seatPosLabel(seatPos) {
  if (seatPos === 'first') return '1st base';
  if (seatPos === 'third') return '3rd base';
  return 'Middle';
}

// Camera horizontal yaw for the 2-wall L-corner discard tray based on where you sit.
// ~ -0.68 looks cleanly into the open front corner with both back Lucite walls framing the stack.
export function trayYawForSeat(seatPos = 'middle') {
  if (seatPos === 'first') return -0.54;
  if (seatPos === 'third') return -0.82;
  return -0.68;
}

// Actual cards physically resting in the discard tray (drawn minus cards still live on the felt).
export function discardedDecks(table, rules, { includeLive = false } = {}) {
  const totalCards = rules.decks * 52;
  const drawn = Math.max(0, totalCards - table.shoe.remaining);
  if (includeLive) return drawn / 52;
  let onFelt = table.dealer.cards.length;
  for (const s of table.seats) {
    for (const hd of s.hands) onFelt += hd.cards.length;
  }
  return Math.max(0, drawn - onFelt) / 52;
}

// Curved gold felt lettering matching the active table rules.
export function feltArcSvg(rules) {
  const h17Line = rules?.h17 ? 'DEALER MUST HIT SOFT 17' : 'DEALER MUST STAND ON ALL 17s';
  const idBase = `arc-${rules?.h17 ? 'h' : 's'}-${Math.random().toString(36).slice(2, 7)}`;
  return h('div', {
    class: 'felt-arc-markings',
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 600 135" preserveAspectRatio="xMidYMid meet">
      <defs>
        <path id="${idBase}-1" d="M 55 24 Q 300 108 545 24" />
        <path id="${idBase}-2" d="M 78 46 Q 300 120 522 46" />
        <path id="${idBase}-3" d="M 110 68 Q 300 130 490 68" />
      </defs>
      <path d="M 28 16 Q 300 116 572 16" fill="none" stroke="rgba(233,196,126,0.22)" stroke-width="1.3"/>
      <path d="M 88 64 Q 300 134 512 64" fill="none" stroke="rgba(233,196,126,0.16)" stroke-width="1"/>
      <text class="felt-txt felt-txt-main"><textPath href="#${idBase}-1" startOffset="50%" text-anchor="middle">BLACKJACK PAYS 3 TO 2</textPath></text>
      <text class="felt-txt felt-txt-sub"><textPath href="#${idBase}-2" startOffset="50%" text-anchor="middle">${h17Line}</textPath></text>
      <text class="felt-txt felt-txt-ins"><textPath href="#${idBase}-3" startOffset="50%" text-anchor="middle">INSURANCE PAYS 2 TO 1</textPath></text>
    </svg>`,
  });
}

/**
 * Realistic curved 3D-POV multi-seat casino table.
 * Seats are arranged in real casino order: First Base (seat 0) on the far right,
 * curving across to Third Base (seat N-1) on the far left — so cards deal right-to-left
 * from the 3D shoe (upper-right) and sweep into the 3D discard tray (upper-left).
 */
export function tableEl(table, opts = {}) {
  const { dealer } = table;
  const rules = opts.rules ?? table.rules ?? settings.rules;
  const seatPos = opts.seatPos ?? settings.seatPos ?? 'middle';
  const hideTotals = opts.totals === false || !!settings.hideTotals;
  const sweeping = !!opts.sweeping;

  const seated = table.seats
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => opts.allSeats || s.hands.length || i === opts.hero);

  // Visual left-to-right order: Third Base (highest index) on left → First Base (index 0) on right.
  const visualSeats = [...seated].reverse();
  const n = visualSeats.length;
  const solo = n <= 1;
  const compactCards = n >= 3;

  // Discard tray sits on the dealer's right (upper-left of screen), scaled cleanly via CSS.
  const wide = typeof window !== 'undefined' && window.innerWidth >= 900;
  const trayDecks = discardedDecks(table, rules, { includeLive: sweeping });
  const trayNode = trayEl(trayDecks, rules.decks, {
    caption: false,
    onFelt: true,
    ticks: settings.trayTicks,
    yaw: trayYawForSeat(seatPos),
    pitch: 0.34,
  });

  // Dealer cards: upcard + tucked hole card until revealed.
  const dealerCards = cardsEl(dealer.cards, {
    dealer: true,
    tuckHole: true,
    size: '',
    overlap: dealer.cards.length > 3,
    hideIndex: dealer.holeHidden ? 1 : -1,
    fromX: wide ? 180 : 110,
    fromY: wide ? -28 : -18,
  });
  const dealerTotal = !dealer.holeHidden && dealer.cards.length ? totalText(dealer.cards) : '';

  // Arc curve depth & tangent rotation scale cleanly with seat count without pushing seats below fold.
  const arcScale = wide ? 1.15 : 1;
  const arcDepth = Math.round((n <= 1 ? 0 : n === 2 ? 12 : n <= 4 ? 24 : 32) * arcScale);
  const maxRot = n <= 1 ? 0 : n === 2 ? 5 : n <= 4 ? 9 : 11;

  const seatNodes = visualSeats.map(({ s, i }, visIdx) => {
    const hero = i === opts.hero;
    const isActive = opts.turn?.seat === i;
    const u = n <= 1 ? 0 : (visIdx / (n - 1)) * 2 - 1; // -1 (left / 3rd base) .. +1 (right / 1st base)
    const drop = Math.round((1 - u * u) * arcDepth);
    const rot = Math.round(-u * maxRot * 10) / 10;
    // Direction from upper-right shoe toward this seat for natural deal flight.
    const fromX = Math.round((1 - u) * 95 + 36);
    const fromY = Math.round(-90 - drop * 0.5);

    let label = opts.names?.[i] ?? `Seat ${i + 1}`;
    if (hero) label = 'You';
    else if (n >= 3 && i === 0) label = '1st';
    else if (n >= 3 && i === table.seats.length - 1) label = '3rd';

    const hands = s.hands.length
      ? s.hands.map((hand, hi) => {
        const isCurrent = isActive && opts.turn?.hand === hi && s.hands.length > 1;
        return h('div', { class: `hand ${isCurrent ? 'current' : ''}` },
          cardsEl(hand.cards, {
            cascade: true,
            doubled: !!hand.doubled,
            size: compactCards ? 'sm' : '',
            fromX,
            fromY,
          }),
          !hideTotals && h('div', { class: 'tot' }, totalText(hand.cards) || '\u00A0'),
          h('div', { class: 'seat-footer' },
            hand.result
              ? h('span', { class: `res ${hand.result}` }, RESULT_TEXT[hand.result])
              : opts.showBets && chipStackEl(hand.bet, { unit: opts.unit, compact: n >= 4 })));
      })
      : [h('div', { class: 'hand empty-hand' },
          h('div', { class: 'cards cascade' }),
          !hideTotals && h('div', { class: 'tot' }, '\u00A0'),
          h('div', { class: 'seat-footer' },
            opts.showBets ? chipStackEl(0, { unit: opts.unit, compact: n >= 4 }) : h('div', { class: 'bet-spot empty-spot' }, h('div', { class: 'bet-circle' }))))];

    return h('div', {
      class: `seat seat-arc ${hero ? 'hero' : ''} ${isActive ? 'active' : ''}`,
      style: {
        '--arc-drop': `${drop}px`,
        '--arc-rot': `${rot}deg`,
        '--sweep-x': `${Math.round(-120 - (u + 1) * 85)}px`,
        '--sweep-y': `${Math.round(-130 - drop)}px`,
      },
    },
    h('div', { class: 'hands' }, hands),
    h('div', { class: 'who' }, label));
  });

  const povClass = `pov-${seatPos}`;
  return h('div', { class: `casino-stage ${povClass}` },
    h('div', {
      class: `felt casino-table ${povClass} ${solo ? 'solo' : ''} ${sweeping ? 'sweeping' : ''}`,
      'data-seats': String(n),
    },
    h('div', { class: 'dealer-rail', 'aria-hidden': 'true' },
      h('div', { class: 'chip-rack' },
        h('span', { class: 'rack-col r1' }),
        h('span', { class: 'rack-col r5' }),
        h('span', { class: 'rack-col r25' }),
        h('span', { class: 'rack-col r100' }),
        h('span', { class: 'rack-col r500' }))),
    h('div', { class: 'table-top-zone' },
      h('div', { class: 'felt-tray', title: `Discard tray (${rules.decks}D shoe)` }, trayNode),
      h('div', { class: 'dealer-spot' },
        h('div', { class: 'spot-label' }, 'Dealer'),
        dealerCards,
        h('div', { class: 'hand-total' }, hideTotals ? '\u00A0' : (dealerTotal || '\u00A0'))),
      h('div', { class: 'felt-spacer', 'aria-hidden': 'true' })),
    feltArcSvg(rules),
    h('div', { class: 'seats seats-arc', style: { '--n': String(Math.max(1, n)) } }, seatNodes),
    h('div', { class: 'leather-rail', 'aria-hidden': 'true' })));
}

/**
 * Compact table status strip above the felt (the 3D discard tray itself now lives on the felt).
 */
export function shoeInfo(table, rules, { showCount = false, compact = false, seatPos = null, onEnd = null, endLabel = 'End' } = {}) {
  const pos = seatPos ?? settings.seatPos ?? 'middle';
  return h('div', { class: `count-strip table-hud ${compact ? 'compact' : ''}` },
    h('div', { class: 'metric' }, h('span', { class: 'k' }, 'Shoe'), h('span', { class: 'v' }, `${rules.decks}D`)),
    h('div', { class: 'metric' }, h('span', { class: 'k' }, 'Round'), h('span', { class: 'v' }, String(table.round))),
    h('div', { class: 'metric' }, h('span', { class: 'k' }, 'Seat'), h('span', { class: 'v hud-seat' }, seatPosLabel(pos))),
    showCount && h('div', { class: 'metric' }, h('span', { class: 'k' }, 'RC / TC'), h('span', { class: 'v' }, `${table.rc} / ${table.tc}`)),
    onEnd && h('button', { class: 'hud-end', onclick: onEnd }, endLabel));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Unified dealing speeds & natural casino rhythm for Count (Full table) and Casino modes.
export const TABLE_SPEEDS = Object.freeze([
  [1, 'Learner'],
  [2, 'Steady'],
  [3, 'Casino'],
  [4, 'Fast'],
  [5, 'Pro'],
]);

const PACE = {
  1: { card: 1000, postDeal: 1500, turn: 650, settle: 2500 },
  2: { card: 750, postDeal: 1300, turn: 550, settle: 2200 },
  3: { card: 550, postDeal: 1200, turn: 480, settle: 2000 },
  4: { card: 380, postDeal: 800, turn: 320, settle: 1400 },
  5: { card: 240, postDeal: 450, turn: 180, settle: 900 },
};

export function tablePace(speed) {
  return PACE[speed] ?? PACE[3];
}

// Animation delay that also pauses while the tab owning `el` is hidden.
export async function sleep(ms, el) {
  await wait(ms);
  while (el && el.isConnected && !isShown(el)) await wait(200);
}
