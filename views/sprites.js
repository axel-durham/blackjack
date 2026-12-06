/**
 * Realistic casino playing card center artwork (sculpted classic USPC-style pips,
 * engraved Ace of Spades, fine-line royal court cards) and 3D clay casino chip sprites.
 */

// Classic playing card pip coordinates in a 100x140 viewBox: [x, y, inverted?]
const PIP_LAYOUTS = {
  2: [[50, 31], [50, 109, 1]],
  3: [[50, 29], [50, 70], [50, 111, 1]],
  4: [[35, 31], [65, 31], [35, 109, 1], [65, 109, 1]],
  5: [[35, 31], [65, 31], [50, 70], [35, 109, 1], [65, 109, 1]],
  6: [[35, 30], [65, 30], [35, 70], [65, 70], [35, 110, 1], [65, 110, 1]],
  7: [[35, 30], [65, 30], [50, 50], [35, 70], [65, 70], [35, 110, 1], [65, 110, 1]],
  8: [[35, 30], [65, 30], [50, 50], [35, 70], [65, 70], [50, 90, 1], [35, 110, 1], [65, 110, 1]],
  9: [[35, 29], [65, 29], [35, 56], [65, 56], [50, 70], [35, 84, 1], [65, 84, 1], [35, 111, 1], [65, 111, 1]],
  T: [[35, 28], [65, 28], [50, 42], [35, 56], [65, 56], [35, 84, 1], [65, 84, 1], [50, 98, 1], [35, 112, 1], [65, 112, 1]],
};

// Sleek, sculpted classic casino suit silhouettes centered at (0, 0).
function suitPath(suit) {
  switch (suit) {
    case '♠':
      return '<path d="M0-10.5 C2.2-6.2 8.4-1.6 8.4 3.4 C8.4 6.5 6.0 8.1 3.7 8.1 C2.2 8.1 1.1 7.2 0.5 6.0 C0.6 8.1 1.3 9.7 2.4 10.6 L-2.4 10.6 C-1.3 9.7 -0.6 8.1 -0.5 6.0 C-1.1 7.2 -2.2 8.1 -3.7 8.1 C-6.0 8.1 -8.4 6.5 -8.4 3.4 C-8.4-1.6 -2.2-6.2 0-10.5 Z"/>';
    case '♥':
      return '<path d="M0 10.2 C-2.0 6.8 -8.5 2.0 -8.5-3.4 C-8.5-6.9 -6.0-9.2 -3.2-9.2 C-1.4-9.2 -0.3-8.0 0-6.5 C0.3-8.0 1.4-9.2 3.2-9.2 C6.0-9.2 8.5-6.9 8.5-3.4 C8.5 2.0 2.0 6.8 0 10.2 Z"/>';
    case '♦':
      // Subtle concave-faceted classic Bicycle/Bee casino diamond
      return '<path d="M0-10.6 Q2.6-3.8 7.6 0 Q2.6 3.8 0 10.6 Q-2.6 3.8 -7.6 0 Q-2.6-3.8 0-10.6 Z"/>';
    case '♣':
      return '<path d="M0-10.0 C2.6-10.0 4.4-8.0 4.4-5.4 C4.4-3.8 3.6-2.5 2.6-1.7 C3.5-2.1 4.4-2.3 5.3-2.3 C7.6-2.3 9.2-0.5 9.2 1.9 C9.2 4.3 7.3 6.1 4.9 6.1 C3.1 6.1 1.6 5.0 0.8 3.5 C0.9 6.6 1.5 9.1 2.6 10.4 L-2.6 10.4 C-1.5 9.1 -0.9 6.6 -0.8 3.5 C-1.6 5.0 -3.1 6.1 -4.9 6.1 C-7.3 6.1 -9.2 4.3 -9.2 1.9 C-9.2-0.5 -7.6-2.3 -5.3-2.3 C-4.4-2.3 -3.5-2.1 -2.6-1.7 C-3.6-2.5 -4.4-3.8 -4.4-5.4 C-4.4-8.0 -2.6-10.0 0-10.0 Z"/>';
    default:
      return '';
  }
}

const pipSvgCache = new Map();

/**
 * Returns refined inline SVG artwork for a playing card face (viewBox 0 0 100 140).
 * Cached per rank+suit for fast re-renders.
 */
export function cardArtMarkup(rank, suit) {
  const key = `${rank}${suit}`;
  if (pipSvgCache.has(key)) return pipSvgCache.get(key);

  const shape = suitPath(suit);
  const red = suit === '♥' || suit === '♦';
  const ink = red ? '#b01c24' : '#181e1c';
  const crimson = '#a81d25';
  const navy = '#1f3654';
  const gold = '#bfa054';
  const lineInk = '#27302d';
  let body = '';

  if (rank === 'A') {
    if (suit === '♠') {
      // Classic engraved casino Ace of Spades medallion
      body = `
        <g transform="translate(50,70)">
          <circle r="24" fill="none" stroke="${lineInk}" stroke-width="0.6" opacity="0.28"/>
          <circle r="20.5" fill="none" stroke="${gold}" stroke-width="0.9" stroke-dasharray="1.5 2" opacity="0.65"/>
          <g transform="scale(1.85)" fill="${ink}">${shape}</g>
          <path d="M0-9.5 C1.8-5.5 4.2-2.2 4.2 1.2 C4.2 3.1 2.7 4.2 1.2 4.2 L0 2.8 L-1.2 4.2 C-2.7 4.2 -4.2 3.1 -4.2 1.2 C-4.2-2.2 -1.8-5.5 0-9.5 Z" fill="none" stroke="${gold}" stroke-width="0.9" opacity="0.72"/>
        </g>`;
    } else {
      body = `<g transform="translate(50,70) scale(1.82)" fill="${ink}">${shape}</g>`;
    }
  } else if (rank === 'J' || rank === 'Q' || rank === 'K') {
    // Refined traditional casino court card: hairline double frame, 4-color royal tunic/heraldry
    // (crimson, navy, gold, ink) with classic mirrored court symmetry.
    const primary = red ? crimson : navy;
    const secondary = red ? navy : crimson;
    const headpiece = rank === 'K'
      ? `<path d="M-11 0 L-13-7 L-5-3 L0-10 L5-3 L13-7 L11 0 Z" fill="${gold}" stroke="${lineInk}" stroke-width="0.8"/>
         <line x1="-11" y1="0" x2="11" y2="0" stroke="${crimson}" stroke-width="1.4"/>`
      : rank === 'Q'
        ? `<path d="M-10 0 L-12-6 L-5-2 L0-9 L5-2 L12-6 L10 0 Z" fill="${gold}" stroke="${lineInk}" stroke-width="0.8"/>
           <circle cx="0" cy="-10" r="1.4" fill="${crimson}"/>
           <circle cx="-12" cy="-6.8" r="1.1" fill="${gold}"/>
           <circle cx="12" cy="-6.8" r="1.1" fill="${gold}"/>`
        : `<path d="M-11 0 C-11-6 -5-9 0-9 C5-9 11-6 11 0 Z" fill="${primary}" stroke="${lineInk}" stroke-width="0.8"/>
           <path d="M-11 0 L11 0 L9-3 L-9-3 Z" fill="${gold}"/>`;

    const weapon = rank === 'K'
      ? `<line x1="15" y1="-8" x2="15" y2="20" stroke="${gold}" stroke-width="1.4"/>
         <line x1="11.5" y1="-3" x2="18.5" y2="-3" stroke="${gold}" stroke-width="1.3"/>
         <circle cx="15" cy="-9.5" r="1.6" fill="${crimson}"/>`
      : rank === 'Q'
        ? `<line x1="15" y1="-2" x2="15" y2="18" stroke="${lineInk}" stroke-width="0.9"/>
           <circle cx="15" cy="-4" r="3.4" fill="${crimson}" stroke="${gold}" stroke-width="0.8"/>
           <circle cx="15" cy="-4" r="1.2" fill="${gold}"/>`
        : `<line x1="15" y1="-9" x2="15" y2="20" stroke="${lineInk}" stroke-width="1.1"/>
           <path d="M15-10 L19-4 L15 0 L13-4 Z" fill="${gold}" stroke="${lineInk}" stroke-width="0.6"/>`;

    const halfFigure = `
      <g transform="translate(50,41)">
        <!-- Royal mantle / tunic -->
        <path d="M-21 29 L-17 12 C-12 7 12 7 17 12 L21 29 Z" fill="${primary}" opacity="0.9"/>
        <path d="M-12 29 L-6 11 L6 11 L12 29 Z" fill="${secondary}" opacity="0.85"/>
        <path d="M-18 29 L12 11 L16 14 L-12 29 Z" fill="${gold}" opacity="0.72"/>
        <!-- Fine tunic cross-stripe -->
        <line x1="-15" y1="21" x2="15" y2="21" stroke="${gold}" stroke-width="0.85" opacity="0.8"/>
        <!-- Collar & stylized face -->
        <path d="M-9 10 Q0 14 9 10 L7 7 L-7 7 Z" fill="#f9f6ee" stroke="${lineInk}" stroke-width="0.65"/>
        <ellipse cx="0" cy="2.5" rx="6.8" ry="7.2" fill="#f6efe2" stroke="${lineInk}" stroke-width="0.8"/>
        <path d="M-4 3 Q0 5 4 3" fill="none" stroke="${lineInk}" stroke-width="0.6" opacity="0.55"/>
        <circle cx="-2.3" cy="0.5" r="0.7" fill="${lineInk}"/>
        <circle cx="2.3" cy="0.5" r="0.7" fill="${lineInk}"/>
        <!-- Crown / cap -->
        <g transform="translate(0,-5.5)">${headpiece}</g>
        <!-- Held scepter / rose / halberd -->
        ${weapon}
      </g>`;

    body = `
      <rect x="22" y="16" width="56" height="108" rx="1.5" fill="#faf7ef" stroke="${lineInk}" stroke-width="0.75" opacity="0.85"/>
      <rect x="24" y="18" width="52" height="104" rx="1" fill="none" stroke="${gold}" stroke-width="0.65" opacity="0.8"/>
      <clipPath id="cp-${key}"><rect x="24.5" y="18.5" width="51" height="103"/></clipPath>
      <g clip-path="url(#cp-${key})">
        ${halfFigure}
        <g transform="rotate(180 50 70)">${halfFigure}</g>
        <line x1="24" y1="70" x2="76" y2="70" stroke="${gold}" stroke-width="0.85"/>
      </g>
      <g transform="translate(31.5,26.5) scale(0.48)" fill="${ink}">${shape}</g>
      <g transform="translate(68.5,113.5) rotate(180) scale(0.48)" fill="${ink}">${shape}</g>`;
  } else {
    const coords = PIP_LAYOUTS[rank] ?? [];
    const scale = rank === 'T' || rank === '9' ? 0.68 : rank === '8' || rank === '7' ? 0.72 : 0.78;
    body = coords.map(([x, y, inv]) =>
      `<g transform="translate(${x},${y}) ${inv ? 'rotate(180) ' : ''}scale(${scale})" fill="${ink}">${shape}</g>`).join('');
  }

  const svg = `<svg class="card-art" viewBox="0 0 100 140" aria-hidden="true">${body}</svg>`;
  pipSvgCache.set(key, svg);
  return svg;
}

/**
 * Break a dollar/unit bet into realistic casino chip discs (largest on bottom, smallest on top).
 */
const DENOMS = [500, 100, 25, 5, 1];
const DENOM_CLASS = { 500: 'c500', 100: 'c100', 25: 'c25', 5: 'c5', 1: 'c1' };

export function decomposeChips(dollars) {
  let rem = Math.max(0, Math.round(dollars));
  const chips = [];
  for (const d of DENOMS) {
    while (rem >= d && chips.length < 10) {
      chips.push(d);
      rem -= d;
    }
  }
  return chips;
}

/**
 * Create a 3D stacked casino chip sprite inside a painted betting circle.
 */
export function chipStackEl(betUnits, { unit = null, compact = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = `bet-spot${compact ? ' compact' : ''}`;

  const ring = document.createElement('div');
  ring.className = 'bet-circle';

  if (betUnits > 0) {
    const dollars = unit ? Math.round(betUnits * unit) : Math.round(betUnits * 5);
    const chips = decomposeChips(dollars);
    const stack = document.createElement('div');
    stack.className = 'chip3d-stack';
    stack.setAttribute('aria-hidden', 'true');

    const visible = chips.slice(0, 7);
    visible.forEach((denom, idx) => {
      const disc = document.createElement('span');
      disc.className = `chip3d ${DENOM_CLASS[denom]}`;
      disc.style.setProperty('--ci', String(idx));
      if (idx === visible.length - 1) {
        const face = document.createElement('em');
        face.textContent = unit ? `$${denom}` : `${denom}`;
        disc.append(face);
      }
      stack.append(disc);
    });
    ring.append(stack);
  }

  wrap.append(ring);

  // Always reserve the bet label line so Betting (0u) -> Active (1u) never changes seat height.
  const lbl = document.createElement('span');
  lbl.className = `bet-val${betUnits > 0 ? '' : ' empty'}`;
  lbl.textContent = betUnits > 0
    ? (unit ? `$${Math.round(betUnits * unit)}` : `${betUnits}u`)
    : '\u00A0';
  wrap.append(lbl);
  return wrap;
}
