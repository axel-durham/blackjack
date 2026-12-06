/**
 * Procedural 3D Canvas renderer for an authentic Vegas 2-wall L-corner Lucite discard tray:
 * - Glossy jet-black acrylic base with semi-circular finger notch & 2 countersunk mounting holes
 * - ONLY TWO thick crystal-clear Lucite walls meeting at a 90° back corner (back-left & back-right)
 * - Clear triangular acrylic top brace spanning the two walls with refractive glass front bevel
 * - Both front faces completely open so raw stacked card edges are 100% unobstructed for estimation
 */

// 3D perspective projection from world coordinates (x right, y up, z toward viewer).
function createCamera({ yaw = -0.68, pitch = 0.34, dist = 460, fov = 470, cx, cy, scale = 1 }) {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  return function project(x, y, z) {
    const x1 = x * cyaw + z * syaw;
    const z1 = -x * syaw + z * cyaw;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const depth = Math.max(40, dist - z2);
    const k = (fov / depth) * scale;
    return {
      x: cx + x1 * k,
      y: cy - y2 * k,
      k,
      depth,
    };
  };
}

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawQuad(ctx, pts, fill, stroke = null, lw = 1) {
  poly(ctx, pts);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

// Deterministic pseudo-random for stable organic card-edge & packet variation.
function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Glossy black rectangular base outline with semi-circular finger notch on the open +X edge.
// Wall 1 sits on x = xL, Wall 2 sits on z = zBack; edges z = zFront and x = xR are both OPEN.
function notchedCornerBase(xL, xR, zBack, zFront, notchR, steps = 14) {
  const pts = [];
  pts.push([xL, zBack]);
  pts.push([xR, zBack]);
  // +X open edge with semi-circular finger notch centered at z = 0
  pts.push([xR, -notchR]);
  for (let i = 1; i < steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI; // -pi/2 -> +pi/2
    pts.push([xR - Math.cos(a) * notchR, Math.sin(a) * notchR]);
  }
  pts.push([xR, notchR]);
  pts.push([xR, zFront]);
  // +Z open edge
  pts.push([xL, zFront]);
  return pts;
}

/**
 * Draw an authentic Vegas 2-wall L-corner Lucite discard tray.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {number} opts.decksPlayed  Exact or fractional decks in the tray
 * @param {number} opts.totalDecks   Shoe size (2, 4, 6, or 8)
 * @param {number} [opts.yaw]        Horizontal viewing angle (~ -0.68 = classic 3/4 corner view)
 * @param {number} [opts.pitch]      Downward viewing pitch
 * @param {boolean} [opts.ticks]     Show frosted gold calibration deck ticks (OFF by default)
 * @param {boolean} [opts.onFelt]    Subtle felt grounding shadow when sitting on table felt
 */
export function drawDiscardTray(canvas, {
  decksPlayed = 0,
  totalDecks = 6,
  yaw = -0.68,
  pitch = 0.34,
  ticks = false,
  onFelt = false,
} = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = canvas.clientWidth || Number(canvas.dataset.w) || 216;
  const cssH = canvas.clientHeight || Number(canvas.dataset.h) || 236;
  const pxW = Math.round(cssW * dpr);
  const pxH = Math.round(cssH * dpr);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  // Exact real-world Vegas casino playing card & discard tray dimensions (1 unit = 1 mm):
  // - Standard Poker-size Bee/Bicycle casino card: 2.5" x 3.5" = 63.5mm x 88.9mm (exact 5:7 ratio)
  // - 1 played casino deck (52 cards @ ~0.317mm incl. micro air gap): 16.5mm (0.65")
  //   -> 4 decks stacked = 66.0mm ≈ 1 card width (63.5mm), the classic real-life estimation benchmark.
  // - Interior well clearance: +2.0mm so cards slide smoothly (65.5mm x 90.9mm)
  // - Cast Lucite wall thickness: 1/4" ≈ 6.0mm; glossy black base: 10.0mm; top cap: 6.0mm
  // - Interior wall headroom above full shoe: 8.0mm (~1/2 deck clearance, matching real 4.5" 6D / 6" 8D trays)
  const CARD_W = 63.5;
  const CARD_L = 88.9;
  const DECK_H = 16.5;
  const CLEARANCE = 2.0;
  const HEADROOM = 8.0;

  const W = CARD_W + CLEARANCE; // 65.5mm interior width
  const D = CARD_L + CLEARANCE; // 90.9mm interior length
  const hw = W / 2;
  const hd = D / 2;
  const wallT = 6.0;
  const baseH = 10.0;
  const capT = 6.0;
  const notchR = 14.0;

  // Constant physical deck thickness across ALL shoe sizes (2D / 4D / 6D / 8D).
  const trayH = totalDecks * DECK_H + HEADROOM;
  const played = Math.max(0, Math.min(totalDecks, decksPlayed));
  const stackH = played * DECK_H;

  // Keep a consistent physical scale (mm -> px) across 2D, 4D, and 6D so shorter trays
  // look genuinely shorter rather than zoomed-in; gently fit 8D so it never clips.
  const refHeightUnits = Math.max(6 * DECK_H + HEADROOM + baseH + capT + 26, trayH + baseH + capT + 26);
  const fitScale = Math.min((cssH * 0.76) / refHeightUnits, (cssW * 0.6) / (W + D * 0.72));
  const cy = cssH * 0.85 - (baseH * fitScale * 0.35);
  const cx = cssW * 0.5;

  const pt = createCamera({
    yaw,
    pitch,
    dist: 470,
    fov: 480,
    cx,
    cy,
    scale: fitScale,
  });

  const xWallOuter = -hw - wallT;
  const zWallOuter = -hd - wallT;
  const xOpen = hw + 2.5;
  const zOpen = hd + 2.5;
  const y0 = baseH;
  const yTop = baseH + trayH;

  // --- 1. Soft grounded felt shadow beneath base ---
  {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 10, 7, 0.66)';
    ctx.shadowBlur = 14;
    drawQuad(ctx, [
      pt(xWallOuter - 3, 0, zWallOuter - 3),
      pt(xOpen + 8, 0, zWallOuter - 2),
      pt(xOpen + 9, 0, zOpen + 7),
      pt(xWallOuter - 2, 0, zOpen + 7),
    ], onFelt ? 'rgba(3, 14, 10, 0.48)' : 'rgba(0, 0, 0, 0.46)');
    ctx.restore();
  }

  // --- 2. Glossy Jet-Black Acrylic Base Plate with Semi-Circular Notch & 2 Screw Holes ---
  {
    const basePts = notchedCornerBase(xWallOuter, xOpen, zWallOuter, zOpen, notchR, 14);
    const topPts = basePts.map(([x, z]) => pt(x, baseH, z));

    // Front-left vertical edge of black base (z = zOpen)
    drawQuad(ctx, [
      pt(xWallOuter, 0, zOpen), pt(xOpen, 0, zOpen),
      pt(xOpen, baseH, zOpen), pt(xWallOuter, baseH, zOpen),
    ], '#161a1a', 'rgba(255, 255, 255, 0.14)', 0.7);

    // Front-right vertical edge of black base (x = xOpen, split around semi-circular notch)
    drawQuad(ctx, [
      pt(xOpen, 0, zWallOuter), pt(xOpen, 0, -notchR),
      pt(xOpen, baseH, -notchR), pt(xOpen, baseH, zWallOuter),
    ], '#0f1313', 'rgba(255, 255, 255, 0.12)', 0.7);
    drawQuad(ctx, [
      pt(xOpen, 0, notchR), pt(xOpen, 0, zOpen),
      pt(xOpen, baseH, zOpen), pt(xOpen, baseH, notchR),
    ], '#0f1313', 'rgba(255, 255, 255, 0.12)', 0.7);

    // Curved 3D inner vertical wall of the semi-circular finger notch (indices 2..16 in basePts)
    for (let i = 2; i < basePts.length - 3; i++) {
      const [x1, z1] = basePts[i];
      const [x2, z2] = basePts[i + 1];
      const shade = 12 + Math.round(((z1 + notchR) / (2 * notchR)) * 22);
      drawQuad(ctx, [
        pt(x1, 0, z1), pt(x2, 0, z2),
        pt(x2, baseH, z2), pt(x1, baseH, z1),
      ], `rgb(${shade},${shade + 3},${shade + 3})`);
    }

    // Glossy piano-black top face of the base
    const bg = ctx.createLinearGradient(
      pt(xWallOuter, baseH, zWallOuter).x, pt(xWallOuter, baseH, zWallOuter).y,
      pt(xOpen, baseH, zOpen).x, pt(xOpen, baseH, zOpen).y,
    );
    bg.addColorStop(0, '#0a0d0d');
    bg.addColorStop(0.42, '#181e1d');
    bg.addColorStop(0.75, '#101414');
    bg.addColorStop(1, '#202625');
    drawQuad(ctx, topPts, bg, 'rgba(210, 232, 224, 0.22)', 0.75);

    // Specular edge sheen along open front edges & curved notch lip
    ctx.beginPath();
    for (let i = 1; i < topPts.length; i++) {
      if (i === 1) ctx.moveTo(topPts[i].x, topPts[i].y);
      else ctx.lineTo(topPts[i].x, topPts[i].y);
    }
    ctx.strokeStyle = 'rgba(225, 245, 238, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Two recessed countersunk mounting screw holes on the black base floor
    const drawHole = (hx, hz) => {
      const c = pt(hx, baseH + 0.15, hz);
      const r = Math.max(2.1, 3.8 * c.k);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, r * 0.58, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#040606';
      ctx.fill();
      ctx.strokeStyle = 'rgba(155, 175, 168, 0.34)';
      ctx.lineWidth = 0.75;
      ctx.stroke();
    };
    drawHole(-hw * 0.1, -hd * 0.36);
    drawHole(-hw * 0.1, hd * 0.32);
  }

  // --- 3. ONLY TWO Clear Lucite Walls Meeting at the 90° Back Corner (-hw, -hd) ---
  {
    // Wall 1 (Back-Left wall along x = -hw .. -hw - wallT, from z = -hd - wallT .. +zOpen)
    const gL = ctx.createLinearGradient(
      pt(-hw, yTop, zWallOuter).x, pt(-hw, yTop, zWallOuter).y,
      pt(-hw, y0, zOpen).x, pt(-hw, y0, zOpen).y,
    );
    gL.addColorStop(0, 'rgba(236, 255, 250, 0.26)');
    gL.addColorStop(0.45, 'rgba(175, 228, 212, 0.11)');
    gL.addColorStop(1, 'rgba(195, 242, 228, 0.18)');
    drawQuad(ctx, [
      pt(-hw, y0, -hd), pt(-hw, y0, zOpen),
      pt(-hw, yTop, zOpen), pt(-hw, yTop, -hd),
    ], gL, 'rgba(225, 252, 244, 0.36)', 0.8);

    // Broad diagonal Lucite glass sheen on Wall 1
    drawQuad(ctx, [
      pt(-hw + 0.1, y0 + trayH * 0.1, -hd * 0.5), pt(-hw + 0.1, y0 + trayH * 0.1, hd * 0.1),
      pt(-hw + 0.1, yTop - trayH * 0.08, hd * 0.75), pt(-hw + 0.1, yTop - trayH * 0.08, hd * 0.25),
    ], 'rgba(255, 255, 255, 0.1)');

    // Wall 2 (Back-Right wall along z = -hd .. -hd - wallT, from x = -hw - wallT .. +xOpen)
    const gR = ctx.createLinearGradient(
      pt(-hw, yTop, -hd).x, pt(-hw, yTop, -hd).y,
      pt(xOpen, y0, -hd).x, pt(xOpen, y0, -hd).y,
    );
    gR.addColorStop(0, 'rgba(230, 252, 246, 0.24)');
    gR.addColorStop(0.5, 'rgba(165, 220, 204, 0.09)');
    gR.addColorStop(1, 'rgba(185, 238, 222, 0.17)');
    drawQuad(ctx, [
      pt(-hw, y0, -hd), pt(xOpen, y0, -hd),
      pt(xOpen, yTop, -hd), pt(-hw, yTop, -hd),
    ], gR, 'rgba(222, 250, 242, 0.34)', 0.8);

    // Subtle glass sheen on Wall 2
    drawQuad(ctx, [
      pt(-hw * 0.4, y0 + trayH * 0.12, -hd + 0.1), pt(hw * 0.2, y0 + trayH * 0.12, -hd + 0.1),
      pt(hw * 0.75, yTop - trayH * 0.06, -hd + 0.1), pt(hw * 0.25, yTop - trayH * 0.06, -hd + 0.1),
    ], 'rgba(255, 255, 255, 0.08)');

    // Crisp back corner vertical joint seam where Wall 1 and Wall 2 meet
    const c0 = pt(-hw, y0, -hd);
    const c1 = pt(-hw, yTop, -hd);
    ctx.beginPath();
    ctx.moveTo(c0.x, c0.y);
    ctx.lineTo(c1.x, c1.y);
    ctx.strokeStyle = 'rgba(225, 250, 244, 0.42)';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // Thick polished OPEN vertical glass edges on the two outer tips (high-contrast bright+dark refraction!)
    // Tip 1: Front-left vertical edge of Wall 1 (at z = zOpen, x = xWallOuter .. -hw)
    const e1 = ctx.createLinearGradient(
      pt(xWallOuter, y0, zOpen).x, pt(xWallOuter, y0, zOpen).y,
      pt(-hw, y0, zOpen).x, pt(-hw, y0, zOpen).y,
    );
    e1.addColorStop(0, 'rgba(28, 42, 38, 0.48)');
    e1.addColorStop(0.5, 'rgba(244, 255, 252, 0.74)');
    e1.addColorStop(1, 'rgba(22, 34, 30, 0.5)');
    drawQuad(ctx, [
      pt(xWallOuter, y0, zOpen), pt(-hw, y0, zOpen),
      pt(-hw, yTop, zOpen), pt(xWallOuter, yTop, zOpen),
    ], e1, 'rgba(245, 255, 252, 0.72)', 0.75);

    // Tip 2: Back-right vertical edge of Wall 2 (at x = xOpen, z = zWallOuter .. -hd)
    const e2 = ctx.createLinearGradient(
      pt(xOpen, y0, zWallOuter).x, pt(xOpen, y0, zWallOuter).y,
      pt(xOpen, y0, -hd).x, pt(xOpen, y0, -hd).y,
    );
    e2.addColorStop(0, 'rgba(26, 40, 36, 0.48)');
    e2.addColorStop(0.5, 'rgba(242, 255, 250, 0.74)');
    e2.addColorStop(1, 'rgba(20, 32, 28, 0.5)');
    drawQuad(ctx, [
      pt(xOpen, y0, zWallOuter), pt(xOpen, y0, -hd),
      pt(xOpen, yTop, -hd), pt(xOpen, yTop, zWallOuter),
    ], e2, 'rgba(245, 255, 252, 0.72)', 0.75);
  }

  // --- 4. 100% Unobstructed Volumetric Card Stack Resting Directly on the Glossy Black Base ---
  // Exact 63.5mm x 88.9mm poker-size cards sitting snug against the two back walls (-hw, -hd).
  if (stackH > 0.4) {
    const xC0 = -hw + 0.4;
    const xC1 = xC0 + CARD_W;
    const zC0 = -hd + 0.4;
    const zC1 = zC0 + CARD_L;
    const yStackTop = y0 + stackH;

    // Subtle dark contact AO right on the black base
    drawQuad(ctx, [
      pt(xC0, y0 + 0.25, zC0), pt(xC1, y0 + 0.25, zC0),
      pt(xC1, y0 + 0.25, zC1), pt(xC0, y0 + 0.25, zC1),
    ], 'rgba(0, 0, 0, 0.45)');

    // Organic packet-by-packet bands (natural slight micro-shift between swept rounds)
    const packetBands = Math.max(1, Math.min(18, Math.round(played * 3.5)));
    for (let b = 0; b < packetBands; b++) {
      const yA = y0 + (b / packetBands) * stackH;
      const yB = y0 + ((b + 1) / packetBands) * stackH;
      const offX = (hash01(b * 5.3 + 1) - 0.5) * 0.9;
      const offZ = (hash01(b * 9.1 + 2) - 0.5) * 0.9;
      const shade = b / Math.max(1, packetBands - 1);

      // Front-left open card face (z = zC1) — brighter warm ivory
      const fR = Math.round(224 + shade * 25);
      const fG = Math.round(218 + shade * 25);
      const fB = Math.round(202 + shade * 24);
      drawQuad(ctx, [
        pt(xC0, yA, zC1 + offZ), pt(xC1 + offX, yA, zC1 + offZ),
        pt(xC1 + offX, yB, zC1 + offZ), pt(xC0, yB, zC1 + offZ),
      ], `rgb(${fR},${fG},${fB})`);

      // Front-right open card face (x = xC1, above the semi-circular finger notch!) — softly shaded ivory
      const sR = Math.round(196 + shade * 24);
      const sG = Math.round(189 + shade * 24);
      const sB = Math.round(172 + shade * 23);
      drawQuad(ctx, [
        pt(xC1 + offX, yA, zC0), pt(xC1 + offX, yA, zC1 + offZ),
        pt(xC1 + offX, yB, zC1 + offZ), pt(xC1 + offX, yB, zC0),
      ], `rgb(${sR},${sG},${sB})`);
    }

    // Crisp individual card-edge striations across BOTH open faces
    const approxCards = Math.max(1, Math.round(played * 52));
    const sliceCount = Math.min(approxCards, Math.max(8, Math.round(stackH * fitScale * 0.95)));
    for (let i = 1; i < sliceCount; i++) {
      const t = i / sliceCount;
      const y = y0 + t * stackH;
      const tone = hash01(i * 11.3);
      const isDark = tone > 0.36;
      const alpha = isDark ? 0.14 + tone * 0.19 : 0.26;

      const a = pt(xC0, y, zC1);
      const b = pt(xC1, y, zC1);
      const c = pt(xC1, y, zC0);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = isDark ? `rgba(86, 74, 54, ${alpha})` : `rgba(255, 253, 246, ${alpha})`;
      ctx.lineWidth = 0.72;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.strokeStyle = isDark ? `rgba(66, 56, 40, ${alpha * 1.1})` : `rgba(246, 241, 228, ${alpha * 0.75})`;
      ctx.lineWidth = 0.72;
      ctx.stroke();
    }

    // Crisp vertical front corner crease where the two raw open card edges meet
    {
      const c0 = pt(xC1, y0, zC1);
      const c1 = pt(xC1, yStackTop, zC1);
      ctx.beginPath();
      ctx.moveTo(c0.x, c0.y);
      ctx.lineTo(c1.x, c1.y);
      ctx.strokeStyle = 'rgba(65, 55, 38, 0.45)';
      ctx.lineWidth = 0.95;
      ctx.stroke();
    }

    // Top card back (Bee-style casino crimson diamond pattern with crisp white margin)
    const topWhite = [
      pt(xC0, yStackTop, zC0), pt(xC1, yStackTop, zC0),
      pt(xC1, yStackTop, zC1), pt(xC0, yStackTop, zC1),
    ];
    drawQuad(ctx, topWhite, '#faf8f2', 'rgba(115, 105, 88, 0.45)', 0.75);

    const pad = 4.2;
    const innerRed = [
      pt(xC0 + pad, yStackTop + 0.15, zC0 + pad), pt(xC1 - pad, yStackTop + 0.15, zC0 + pad),
      pt(xC1 - pad, yStackTop + 0.15, zC1 - pad), pt(xC0 + pad, yStackTop + 0.15, zC1 - pad),
    ];
    const backGrad = ctx.createLinearGradient(innerRed[0].x, innerRed[0].y, innerRed[2].x, innerRed[2].y);
    backGrad.addColorStop(0, '#c02f3c');
    backGrad.addColorStop(0.5, '#9e212c');
    backGrad.addColorStop(1, '#791720');
    drawQuad(ctx, innerRed, backGrad, 'rgba(255, 225, 218, 0.35)', 0.65);

    ctx.save();
    poly(ctx, innerRed);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 226, 216, 0.26)';
    ctx.lineWidth = 0.65;
    const step = 10.5;
    for (let u = -W - D; u <= W + D; u += step) {
      const p1 = pt(xC0, yStackTop + 0.2, u);
      const p2 = pt(xC1, yStackTop + 0.2, u + W * 1.4);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      const q1 = pt(xC0, yStackTop + 0.2, u);
      const q2 = pt(xC1, yStackTop + 0.2, u - W * 1.4);
      ctx.beginPath(); ctx.moveTo(q1.x, q1.y); ctx.lineTo(q2.x, q2.y); ctx.stroke();
    }
    const sheen = ctx.createLinearGradient(innerRed[0].x, innerRed[0].y, innerRed[1].x, innerRed[3].y);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    poly(ctx, innerRed);
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.restore();
  }

  // --- 5. Iconic Clear Triangular Acrylic Top Brace Spanning ONLY the Two Walls ---
  {
    const yCapBot = yTop;
    const yCapTop = yTop + capT;

    // Triangular top surface: back corner -> front-left tip of Wall 1 -> back-right tip of Wall 2
    const triTop = [
      pt(xWallOuter, yCapTop, zWallOuter),
      pt(xOpen, yCapTop, zWallOuter),
      pt(xWallOuter, yCapTop, zOpen),
    ];
    const tg = ctx.createLinearGradient(triTop[0].x, triTop[0].y, triTop[2].x, triTop[1].y);
    tg.addColorStop(0, 'rgba(235, 255, 248, 0.36)');
    tg.addColorStop(0.5, 'rgba(185, 232, 218, 0.15)');
    tg.addColorStop(1, 'rgba(246, 255, 252, 0.44)');
    drawQuad(ctx, triTop, tg, 'rgba(242, 255, 250, 0.76)', 0.85);

    // High-contrast refractive diagonal front rim connecting Wall 1's tip to Wall 2's tip!
    const diagGrad = ctx.createLinearGradient(
      pt(xWallOuter, yCapTop, zOpen).x, pt(xWallOuter, yCapTop, zOpen).y,
      pt(xOpen, yCapBot, zWallOuter).x, pt(xOpen, yCapBot, zWallOuter).y,
    );
    diagGrad.addColorStop(0, 'rgba(244, 255, 252, 0.78)');
    diagGrad.addColorStop(0.24, 'rgba(22, 34, 30, 0.54)');
    diagGrad.addColorStop(0.5, 'rgba(242, 255, 250, 0.8)');
    diagGrad.addColorStop(0.76, 'rgba(24, 38, 34, 0.5)');
    diagGrad.addColorStop(1, 'rgba(240, 255, 250, 0.76)');
    drawQuad(ctx, [
      pt(xWallOuter, yCapBot, zOpen), pt(xOpen, yCapBot, zWallOuter),
      pt(xOpen, yCapTop, zWallOuter), pt(xWallOuter, yCapTop, zOpen),
    ], diagGrad, 'rgba(255, 255, 255, 0.82)', 0.85);
  }

  // --- 6. Optional Frosted Gold Calibration Deck Ticks (strictly at physical DECK_H intervals) ---
  if (ticks) {
    ctx.font = `700 ${Math.max(9, Math.round(cssW * 0.068))}px "DM Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // Subtle half-deck calibration notches (0.5D, 1.5D, ...) for ±½ deck estimation training
    for (let h = 0.5; h < totalDecks; h += 1) {
      const y = y0 + h * DECK_H;
      const pEdge = pt(xOpen, y, -hd);
      const pShort = pt(xOpen - 12, y, -hd);
      ctx.beginPath();
      ctx.moveTo(pEdge.x, pEdge.y);
      ctx.lineTo(pShort.x, pShort.y);
      ctx.strokeStyle = 'rgba(233, 196, 126, 0.34)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    for (let d = 1; d <= totalDecks; d++) {
      const y = y0 + d * DECK_H;
      const pEdge = pt(xOpen, y, -hd);
      const pIn = pt(hw * 0.15, y, -hd);
      ctx.beginPath();
      ctx.moveTo(pEdge.x, pEdge.y);
      ctx.lineTo(pIn.x, pIn.y);
      ctx.strokeStyle = d === totalDecks ? 'rgba(233, 196, 126, 0.86)' : 'rgba(233, 196, 126, 0.62)';
      ctx.lineWidth = d % 2 === 0 ? 1.3 : 0.95;
      ctx.setLineDash(d % 2 === 0 ? [] : [2.5, 2.5]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (totalDecks <= 4 || d % 2 === 0 || d === 1) {
        const lbl = pt(xOpen + 11, y, -hd);
        ctx.fillStyle = 'rgba(233, 196, 126, 0.96)';
        ctx.fillText(`${d}D`, lbl.x, lbl.y);
      }
    }
  }

  ctx.restore();
}

// Reusable offscreen scratch canvas + bounded data-URL cache for static trays.
// Prevents mobile WebKit from accumulating detached high-DPI canvas backing stores across hands.
let scratchCanvas = null;
const staticTrayCache = new Map();
const STATIC_CACHE_MAX = 32;

function renderStaticTrayImg(w, h, opts) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const key = [
    w, h, dpr.toFixed(2),
    Math.round(opts.decksPlayed * 100),
    opts.totalDecks,
    opts.yaw.toFixed(3),
    opts.pitch.toFixed(3),
    opts.ticks ? 1 : 0,
    opts.onFelt ? 1 : 0,
  ].join('|');

  let src = staticTrayCache.get(key);
  if (!src) {
    if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
    scratchCanvas.dataset.w = String(w);
    scratchCanvas.dataset.h = String(h);
    drawDiscardTray(scratchCanvas, opts);
    try {
      src = scratchCanvas.toDataURL('image/png');
    } catch {
      return null;
    }
    if (!src || src === 'data:,') return null;
    if (staticTrayCache.size >= STATIC_CACHE_MAX) {
      staticTrayCache.delete(staticTrayCache.keys().next().value);
    }
    staticTrayCache.set(key, src);
  }
  const img = document.createElement('img');
  img.className = 'tray3d-canvas';
  img.src = src;
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  img.draggable = false;
  if (!opts.onFelt) {
    img.style.width = `${w}px`;
    img.style.height = `${h}px`;
  }
  return img;
}

/**
 * Create a self-contained 3D discard tray DOM element.
 * Supports optional drag-to-tilt when `interactive` is true.
 */
export function createTray3D(decksPlayed, totalDecks, {
  width = 122,
  height = 136,
  yaw = -0.68,
  pitch = 0.34,
  ticks = false,
  onFelt = false,
  interactive = false,
  caption = true,
  compact = false,
} = {}) {
  // On-felt trays render at high internal resolution and scale responsively via CSS width.
  const w = onFelt ? 216 : (compact ? Math.round(width * 0.7) : width);
  const h = onFelt ? 236 : (compact ? Math.round(height * 0.7) : height);
  let mediaEl = null;

  if (!interactive) {
    mediaEl = renderStaticTrayImg(w, h, { decksPlayed, totalDecks, yaw, pitch, ticks, onFelt });
  }

  if (!mediaEl) {
    const canvas = document.createElement('canvas');
    canvas.className = `tray3d-canvas${interactive ? ' interactive' : ''}`;
    if (!onFelt) {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    canvas.dataset.w = String(w);
    canvas.dataset.h = String(h);
    canvas.setAttribute('aria-hidden', 'true');

    let curYaw = yaw;
    let curPitch = pitch;
    const paint = () => drawDiscardTray(canvas, {
      decksPlayed, totalDecks, yaw: curYaw, pitch: curPitch, ticks, onFelt,
    });
    paint();

    if (interactive) {
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      canvas.title = 'Drag to inspect angle';
      canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        curYaw = Math.max(-1.15, Math.min(-0.22, curYaw + (e.clientX - lastX) * 0.012));
        curPitch = Math.max(0.12, Math.min(0.62, curPitch + (e.clientY - lastY) * 0.008));
        lastX = e.clientX;
        lastY = e.clientY;
        paint();
      });
      const end = () => { dragging = false; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
    }
    mediaEl = canvas;
  }

  const wrap = document.createElement('div');
  wrap.className = `tray tray3d${compact ? ' compact' : ''}${onFelt ? ' on-felt' : ''}`;
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `Discard tray: about ${Math.round(decksPlayed * 2) / 2} of ${totalDecks} decks played`);
  wrap.append(mediaEl);

  if (caption) {
    const cap = document.createElement('div');
    cap.className = 'tray-cap';
    cap.innerHTML = `Discard tray<br><span>${totalDecks}D shoe</span>`;
    wrap.append(cap);
  }
  return wrap;
}
