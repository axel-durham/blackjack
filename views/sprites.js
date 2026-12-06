/**
 * Realistic casino playing card center artwork (pips, Ace of Spades, court emblems)
 * and 3D stacked clay casino chip sprites for table betting circles.
 */

// Standard playing card pip coordinates in a 100x140 viewBox: [x, y, inverted?]
// Kept inset from corner indices so dual-corner rank/suit never touches outer pips.
const PIP_LAYOUTS = {
  2: [[50, 34], [50, 106, 1]],
  3: [[50, 32], [50, 70], [50, 108, 1]],
  4: [[37, 37], [63, 37], [37, 103, 1], [63, 103, 1]],
  5: [[37, 37], [63, 37], [50, 70], [37, 103, 1], [63, 103, 1]],
  6: [[37, 35], [63, 35], [37, 70], [63, 70], [37, 105, 1], [63, 105, 1]],
  7: [[37, 35], [63, 35], [50, 52], [37, 70], [63, 70], [37, 105, 1], [63, 105, 1]],
  8: [[37, 35], [63, 35], [50, 52], [37, 70], [63, 70], [50, 88, 1], [37, 105, 1], [63, 105, 1]],
  9: [[37, 33], [63, 33], [37, 57], [63, 57], [50, 70], [37, 83, 1], [63, 83, 1], [37, 107, 1], [63, 107, 1]],
  T: [[37, 32], [63, 32], [50, 45], [37, 57], [63, 57], [37, 83, 1], [63, 83, 1], [50, 95, 1], [37, 108, 1], [63, 108, 1]],
};

// Crisp vector suit shapes centered at (0, 0) in a ~20x20 unit box.
function suitPath(suit) {
  switch (suit) {
    case '♠':
      return '<path d="M0-10 C5-4 10 0 10 4.2 C10 7.5 7.2 9.4 4.4 9.4 C2.7 9.4 1.4 8.5 0.6 7.3 L1.2 10.5 L-1.2 10.5 L-0.6 7.3 C-1.4 8.5 -2.7 9.4 -4.4 9.4 C-7.2 9.4 -10 7.5 -10 4.2 C-10 0 -5-4 0-10 Z"/>';
    case '♥':
      return '<path d="M0 9.6 C-2 7.2 -10 2.4 -10-3.2 C-10-7.2 -7-9.6 -3.8-9.6 C-1.6-9.6 -0.3-8.4 0-7.1 C0.3-8.4 1.6-9.6 3.8-9.6 C7-9.6 10-7.2 10-3.2 C10 2.4 2 7.2 0 9.6 Z"/>';
    case '♦':
      return '<path d="M0-10.5 L8.2 0 L0 10.5 L-8.2 0 Z"/>';
    case '♣':
      return '<path d="M0-9.6 C2.8-9.6 4.8-7.4 4.8-4.7 C4.8-3.4 4.2-2.2 3.3-1.4 C4.2-1.8 5.2-2 6.1-2 C8.5-2 10.2-0.1 10.2 2.3 C10.2 4.9 8.1 6.8 5.6 6.8 C3.6 6.8 1.9 5.6 1.1 4.1 L1.8 10.2 L-1.8 10.2 L-1.1 4.1 C-1.9 5.6 -3.6 6.8 -5.6 6.8 C-8.1 6.8 -10.2 4.9 -10.2 2.3 C-10.2-0.1 -8.5-2 -6.1-2 C-5.2-2 -4.2-1.8 -3.3-1.4 C-4.2-2.2 -4.8-3.4 -4.8-4.7 C-4.8-7.4 -2.8-9.6 0-9.6 Z"/>';
    default:
      return '';
  }
}

const pipSvgCache = new Map();

/**
 * Returns inline SVG markup for the center art of a playing card (viewBox 0 0 100 140).
 * Cached per rank+suit for fast re-renders.
 */
export function cardArtMarkup(rank, suit) {
  const key = `${rank}${suit}`;
  if (pipSvgCache.has(key)) return pipSvgCache.get(key);

  const shape = suitPath(suit);
  const red = suit === '♥' || suit === '♦';
  const accent = red ? '#b5282c' : '#182421';
  const gold = '#c69a47';
  let body = '';

  if (rank === 'A') {
    if (suit === '♠') {
      // Ornate casino Ace of Spades medallion
      body = `
        <g transform="translate(50,70)">
          <circle r="27" fill="none" stroke="${gold}" stroke-width="1.2" opacity="0.55"/>
          <circle r="23.5" fill="none" stroke="${accent}" stroke-width="0.6" stroke-dasharray="2 2.5" opacity="0.35"/>
          <g transform="scale(2.15)" fill="${accent}">${shape}</g>
          <path d="M0-10 C2.4-6 4.5-3 4.5 0.5 C4.5 2.7 2.8 4 1.2 4 L0 2.5 L-1.2 4 C-2.8 4 -4.5 2.7 -4.5 0.5 C-4.5-3 -2.4-6 0-10 Z" fill="${gold}" opacity="0.48"/>
        </g>`;
    } else {
      body = `<g transform="translate(50,70) scale(2.15)" fill="${accent}">${shape}</g>`;
    }
  } else if (rank === 'J' || rank === 'Q' || rank === 'K') {
    // Classic symmetric casino court frame with crown / royal emblem
    const emblem = rank === 'K'
      ? `<path d="M-16 6 L-19-8 L-8-1 L0-13 L8-1 L19-8 L16 6 Z" fill="${gold}" stroke="${accent}" stroke-width="1.1"/>
         <rect x="-15" y="6" width="30" height="4.5" rx="1.5" fill="${accent}"/>
         <circle cx="0" cy="-14.5" r="2.2" fill="${gold}"/>`
      : rank === 'Q'
        ? `<path d="M-15 6 L-17-6 L-7 0 L0-11 L7 0 L17-6 L15 6 Z" fill="${gold}" stroke="${accent}" stroke-width="1.1"/>
           <circle cx="-17" cy="-7.5" r="2" fill="${gold}"/>
           <circle cx="0" cy="-12.5" r="2.3" fill="${gold}"/>
           <circle cx="17" cy="-7.5" r="2" fill="${gold}"/>
           <rect x="-14" y="6" width="28" height="4" rx="1.5" fill="${accent}"/>`
        : `<path d="M-12 6 L-12-4 L0-11 L12-4 L12 6 Z" fill="${accent}" opacity="0.88"/>
           <path d="M-9 4 L0-7 L9 4 Z" fill="${gold}"/>
           <rect x="-13" y="6" width="26" height="4" rx="1.5" fill="${gold}"/>`;

    body = `
      <rect x="20" y="18" width="60" height="104" rx="4" fill="${red ? '#b5282c0c' : '#1824210c'}" stroke="${gold}" stroke-width="1.2"/>
      <rect x="23" y="21" width="54" height="98" rx="2.5" fill="none" stroke="${accent}" stroke-width="0.6" opacity="0.32"/>
      <line x1="23" y1="70" x2="77" y2="70" stroke="${gold}" stroke-width="0.9" opacity="0.6"/>
      <g transform="translate(50,45)">${emblem}</g>
      <g transform="translate(50,95) rotate(180)">${emblem}</g>
      <g transform="translate(32,32) scale(0.55)" fill="${accent}" opacity="0.72">${shape}</g>
      <g transform="translate(68,108) rotate(180) scale(0.55)" fill="${accent}" opacity="0.72">${shape}</g>`;
  } else {
    const coords = PIP_LAYOUTS[rank] ?? [];
    const scale = rank === 'T' || rank === '9' ? 0.78 : rank === '8' || rank === '7' ? 0.84 : 0.92;
    body = coords.map(([x, y, inv]) =>
      `<g transform="translate(${x},${y}) ${inv ? 'rotate(180) ' : ''}scale(${scale})" fill="${accent}">${shape}</g>`).join('');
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
 * @param {number} betUnits  Bet in table units
 * @param {object} opts
 * @param {number|null} [opts.unit] Dollar value per unit (null = unit mode, maps 1u → $5 visual chips)
 * @param {boolean} [opts.compact]  Smaller stack for crowded 5–7 seat tables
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

    // Limit visual stack height to 7 discs so it sits nicely inside the betting circle.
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
