import { isRed } from './engine/cards.js';
import { settings } from './store.js';
import { signed } from './engine/count.js';
import { createTray3D } from './views/tray3d.js';
import { cardArtMarkup } from './views/sprites.js';

// Tabs stay mounted but hidden; only the visible one should react to keys or keep dealing.
export const isShown = (el) => el.isConnected && !el.closest('[hidden]');

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    }
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : String(kid));
  }
  return el;
}

// replaceChildren() prints null/false as text; skip them like h() does.
export function put(el, ...kids) {
  el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
}

const RANK_LABEL = { T: '10' };
// Views re-render whole tables; track first draw, previous hidden state (for hole-card flip),
// and deterministic slight hand-dealt rotation per card object.
const drawn = new WeakSet();
const wasHidden = new WeakSet();
const jitterMap = new WeakMap();

function cardJitter(card) {
  if (!card || typeof card !== 'object') return 0;
  if (!jitterMap.has(card)) {
    const r = ((Math.random() - 0.5) * 3.2);
    jitterMap.set(card, Math.round(r * 10) / 10);
  }
  return jitterMap.get(card);
}

export function cardEl(card, {
  hidden = false,
  size = '',
  doubled = false,
  tucked = false,
  fromX = null,
  fromY = null,
  compactArt = false,
} = {}) {
  const style = {};
  if (card && typeof card === 'object') style['--jitter'] = `${cardJitter(card)}deg`;
  if (fromX != null) style['--from-x'] = `${fromX}px`;
  if (fromY != null) style['--from-y'] = `${fromY}px`;

  if (hidden || !card) {
    const freshBack = card && !drawn.has(card);
    if (card) {
      drawn.add(card);
      wasHidden.add(card);
    }
    return h('div', {
      class: `card back ${size} ${tucked ? 'tucked' : ''} ${freshBack ? 'fresh' : ''}`.trim(),
      style,
      'aria-label': 'face-down card',
    }, h('span', { class: 'back-pattern', 'aria-hidden': 'true' }));
  }

  const r = RANK_LABEL[card.rank] ?? card.rank;
  const fresh = !drawn.has(card);
  const flipped = wasHidden.has(card);
  drawn.add(card);
  wasHidden.delete(card);

  const isSmall = size === 'sm' || compactArt;
  const corner = (cls) => h('span', { class: `corner ${cls}`, 'aria-hidden': 'true' },
    h('span', { class: 'r' }, r),
    h('span', { class: 's-small' }, card.suit));

  return h('div', {
    class: `card ${size} ${isRed(card) ? 'red' : ''} ${fresh ? 'fresh' : ''} ${flipped ? 'flipped' : ''} ${doubled ? 'doubled' : ''}`.trim(),
    style,
    'aria-label': `${r}${card.suit}${doubled ? ' (doubled)' : ''}`,
  },
    corner('tl'),
    !isSmall && h('span', { class: 'art-wrap', html: cardArtMarkup(card.rank, card.suit) }),
    isSmall && h('span', { class: 's', 'aria-hidden': 'true' }, card.suit),
    corner('br'));
}

export function cardsEl(cards, opts = {}) {
  const cls = [
    'cards',
    opts.overlap ? 'overlap' : '',
    opts.cascade ? 'cascade' : '',
    opts.dealer ? 'dealer-cards' : '',
    opts.doubled && cards.length >= 3 ? 'has-double' : '',
  ].filter(Boolean).join(' ');
  return h('div', { class: cls },
    cards.map((c, i) => {
      const hidden = opts.hideIndex === i;
      const isDoubledCard = !!opts.doubled && i === cards.length - 1 && cards.length >= 3;
      const tucked = !!opts.tuckHole && hidden && i === 1;
      const el = cardEl(c, {
        size: opts.size,
        hidden,
        doubled: isDoubledCard,
        tucked,
        fromX: opts.fromX,
        fromY: opts.fromY,
        compactArt: opts.compactArt,
      });
      el.style.setProperty('--idx', String(i));
      return el;
    }));
}

export function seg(options, value, onPick, label = '') {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label },
    options.map(([v, text]) => h('button', {
      'aria-pressed': String(v === value),
      onclick: () => onPick(v),
    }, text)));
}

export function buzz(ms = 60) {
  if (settings.haptics && navigator.vibrate) navigator.vibrate(ms);
}

let toastTimer;
export function toast(content, good = false, ms = 3200) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: `toast ${good ? 'good' : ''}`, role: 'status', onclick: () => el.remove() }, content);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), ms);
}

// Signed-integer keypad (iOS number pads have no minus key).
export function keypad({ question = 'Running count', onSubmit, submitLabel = 'Check' }) {
  let neg = false;
  let digits = '';
  const val = h('span', { class: 'val empty' }, '?');
  const display = h('div', { class: 'kp-display' }, h('span', { class: 'q' }, question), val);
  const render = () => {
    const empty = digits === '';
    val.className = `val ${empty ? 'empty' : ''}`;
    val.textContent = empty ? (neg ? '−' : '?') : signed(neg ? -Number(digits) : Number(digits));
  };
  const press = (k) => {
    if (k === '±') neg = !neg;
    else if (k === '⌫') digits = digits.slice(0, -1);
    else if (digits.length < 3) digits = digits === '0' ? k : digits + k;
    render();
  };
  const submit = () => {
    if (digits === '') return;
    onSubmit(neg ? -Number(digits) : Number(digits));
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '⌫'];
  const pad = h('div', { class: 'keypad' },
    keys.map((k) => h('button', { onclick: () => press(k), 'aria-label': k === '±' ? 'toggle sign' : k === '⌫' ? 'delete' : k }, k)),
    h('button', { class: 'enter', onclick: submit }, submitLabel));
  const onKey = (e) => {
    if (!pad.isConnected) return document.removeEventListener('keydown', onKey);
    if (!isShown(pad)) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === '-' || e.key === '+') press('±');
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter') submit();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, display, pad);
}

// 3D clear-acrylic discard tray: how many decks have been played out of the shoe.
export function trayEl(decksPlayed, totalDecks, {
  caption = true,
  compact = false,
  ticks = settings.trayTicks,
  yaw = -0.36,
  pitch = 0.32,
  interactive = false,
  onFelt = false,
  width = 104,
  height = 114,
} = {}) {
  return createTray3D(decksPlayed, totalDecks, {
    caption, compact, ticks: !!ticks, yaw, pitch, interactive, onFelt, width, height,
  });
}

export const ACTION_KEYS = { h: 'H', s: 'S', d: 'D', p: 'P', r: 'R' };

// Keyboard shortcuts for action buttons while `root` is mounted.
export function bindKeys(root, handler) {
  const onKey = (e) => {
    if (!root.isConnected) return document.removeEventListener('keydown', onKey);
    if (!isShown(root)) return;
    if (e.metaKey || e.ctrlKey || e.target.closest?.('input,select,textarea,dialog[open]')) return;
    if (handler(e.key.toLowerCase()) === true) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
}

// Casino chips. $1 only appears when the unit isn't a multiple of $5.
const CHIP_COLORS = { 1: 'white', 5: 'red', 25: 'green', 100: 'black', 500: 'purple' };

export function chipDenoms(unit, maxBet) {
  const d = [5, 25, 100];
  if (unit % 5) d.unshift(1);
  if (maxBet >= 500) d.push(500);
  return d;
}

/**
 * Build a bet from chips. `initial` pre-stacks chips (the last bet), so rebetting is one
 * tap on Deal. onBet(dollars, stack) fires on Deal; extra = [[label, onClick]] adds
 * buttons such as Sit out / Leave.
 */
export function chipPicker({ unit, maxBet, onBet, extra = [], initial = [] }) {
  const stack = [...initial];
  const amount = h('div', { class: 'chip-amount' });
  const pile = h('div', { class: 'chip-pile', 'aria-hidden': 'true' });
  const total = () => stack.reduce((a, b) => a + b, 0);
  const deal = h('button', { class: 'btn primary deal', onclick: () => onBet(total(), [...stack]) }, 'Deal');
  const draw = () => {
    const t = total();
    amount.textContent = t ? `$${t}` : 'Tap chips to bet';
    amount.classList.toggle('empty', !t);
    deal.disabled = !t;
    deal.textContent = t ? `Deal $${t}` : 'Deal';
    const counts = {};
    for (const c of stack) counts[c] = (counts[c] ?? 0) + 1;
    pile.replaceChildren(...Object.keys(counts).map(Number).sort((a, b) => b - a).map((c) =>
      h('div', { class: 'chip-col' },
        Array.from({ length: Math.min(counts[c], 8) }, () => h('i', { class: `disc ${CHIP_COLORS[c]}` })),
        counts[c] > 1 && h('span', null, `×${counts[c]}`))));
  };
  const chips = h('div', { class: 'chips' }, chipDenoms(unit, maxBet).map((c) =>
    h('button', { class: `chip ${CHIP_COLORS[c]}`, 'aria-label': `$${c} chip`, onclick: () => { stack.push(c); draw(); } }, `$${c}`)));
  draw();
  return h('div', { class: 'chip-picker' },
    h('div', { class: 'chip-display' }, pile, amount),
    chips,
    h('div', { class: 'row chip-tools' },
      h('button', { class: 'btn ghost', onclick: () => { stack.pop(); draw(); } }, 'Undo'),
      h('button', { class: 'btn ghost', onclick: () => { stack.length = 0; draw(); } }, 'Clear'),
      h('button', { class: 'btn ghost', onclick: () => { stack.push(...stack); draw(); } }, '×2')),
    h('div', { class: 'row' },
      ...extra.map(([label, fn]) => h('button', { class: 'btn ghost', style: { flex: '0 0 auto' }, onclick: fn }, label)),
      deal));
}

export const money = (units, unit) => `$${Math.round(units * unit * 100) / 100}`;
