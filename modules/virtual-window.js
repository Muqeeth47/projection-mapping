/**
 * VIRTUAL WINDOW: a window in your wall, looking out on somewhere else.
 *
 * What makes it read as a window and not a picture is parallax: each view is painted in
 * layers, and the layers slide by different amounts as you move. Step to the right and the
 * far skyline follows you while the rooftop just outside the glass barely moves, exactly as
 * it would through a real pane.
 *
 *   Rain city   the glass is misted; wipe it with a hand. Drops run down and cut trails.
 *   Beach       sunset surf. Gulls keep clear of your hand.
 *   Space       pinch in the sky to send a shooting star.
 *   Snow        frost creeps in from the edges; a warm hand melts it.
 *
 *   Pinch a curtain and drag   pulls the curtains
 *   Fast sideways swipe        next or previous view (real hands only)
 *
 * Drawing budget: every layer, the window frame, the wall and the curtain cloth are painted
 * once into offscreen canvases. A frame is a handful of image stamps plus one pooled set of
 * 100 particles. The mist and frost live in a half-size canvas that is erased under the hand
 * and topped up twice a second.
 */

const SCENES = ['rain', 'beach', 'space', 'snow'];
const INFO = {
  rain: { hint: 'Wipe the misted glass with your hand.', tint: '110,140,215' },
  beach: { hint: 'Move from side to side: the view shifts like a real window.', tint: '255,165,95' },
  space: { hint: 'Pinch in the sky to send a shooting star.', tint: '125,115,255' },
  snow: { hint: 'Hold a hand on the frosted glass to melt it.', tint: '165,195,255' }
};
const MAX_PARTS = 100, TAU = Math.PI * 2;
const { offscreen, rng, radialSprite } = Lab.fx;

let ctx, s;                      // canvas context; one layout unit (window height / 600)
let win, PAD, LW, LH;            // the pane rectangle; parallax margin; layer size
let frameDark, cloth, softSprite, warmSprite;
const scenes = {};               // name -> { layers: [{ img, far }], ...scene data }, built on first use
const frameLit = {};             // name -> the wall and frame lit by that view
let glass, glassCtx, glassFull = null, regrowIn = 0;

let current = 'rain', next = null, veil = 1;
const view = { x: 0, y: 0 };     // where the viewer stands, -1..1 each way
let curtains = 1, curtainTarget = 1, curtainGrab = null, lastCurtain = 1;   // 1 = open
const parts = Array.from({ length: MAX_PARTS }, () => ({ x: 0, y: 0, vx: 0, vy: 0, z: 0, size: 1, seed: 0, life: 0 }));
let partCount = 0;
const drips = Array.from({ length: 12 }, () => ({ x: 0, y: 0, v: 0, wait: 0 }));
const gulls = Array.from({ length: 3 }, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, phase: 0 }));
const shots = Lab.fx.pool(5, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));
const swipes = new Map();
let lastSwipeDir = 0;
let lastSwipeAt = 0, lastSqueak = 0, gullIn = 2, shotIn = 5, waveT = 0;
let rainHiss, lowHiss, surfHiss, windHiss, clothHiss;

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  rainHiss = Lab.sound.hiss(1500);
  lowHiss = Lab.sound.hiss(160);
  surfHiss = Lab.sound.hiss(700);
  windHiss = Lab.sound.hiss(480);
  clothHiss = Lab.sound.hiss(2600);
  softSprite = radialSprite(64, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
  warmSprite = radialSprite(128, [[0, 'rgba(255,236,170,1)'], [0.3, 'rgba(255,190,90,0.5)'], [1, 'rgba(255,150,60,0)']]);
  layout();
  enter(current);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  layout();
  enter(current);
}

function layout() {
  const h = Math.min(height * 0.66, width * 0.62), w = Math.min(width * 0.8, h * 1.45);
  win = { x: Math.round((width - w) / 2), y: Math.round(height * 0.5 - h * 0.5 + height * 0.01), w: Math.round(w), h: Math.round(h) };
  s = win.h / 600;
  PAD = Math.round(win.w * 0.07);
  LW = win.w + PAD * 2; LH = win.h + PAD * 2;
  for (const k in scenes) delete scenes[k];
  for (const k in frameLit) delete frameLit[k];
  frameDark = buildFrame(null);
  buildCloth();
  glass = offscreen(win.w / 2, win.h / 2);
  glassCtx = glass.getContext('2d');
}

// ------------------------------------------------------------------ room: wall, frame, curtains
/** The wall and the window frame with a hole for the pane. `tint` lights it from the view outside. */
function buildFrame(tint) {
  const c = offscreen(width, height), g = c.getContext('2d'), r = rng(3);
  const cx = win.x + win.w / 2, cy = win.y + win.h / 2;
  g.fillStyle = '#060505';
  g.fillRect(0, 0, width, height);
  if (tint) {
    // light from outside falls on the wall around the window and fades to black well before the edge
    const glow = g.createRadialGradient(cx, cy, win.h * 0.3, cx, cy, Math.max(win.w, win.h) * 0.95);
    glow.addColorStop(0, `rgba(${tint},0.34)`);
    glow.addColorStop(0.5, `rgba(${tint},0.1)`);
    glow.addColorStop(1, `rgba(${tint},0)`);
    g.fillStyle = glow;
    g.fillRect(0, 0, width, height);
    for (let x = 0; x < width; x += 46 * s) {                 // wallpaper stripes show only where lit
      g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.08})`;
      g.fillRect(x, 0, 20 * s, height);
    }
  }
  const wood = tint ? ['#6b4a2f', '#8a6240', '#3d2a1b'] : ['#1c140d', '#251a11', '#100b07'];
  const t = 26 * s;                                           // casing thickness
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(win.x - t + 6 * s, win.y - t + 10 * s, win.w + t * 2, win.h + t * 2 + 16 * s);
  g.fillStyle = wood[0];
  g.fillRect(win.x - t, win.y - t, win.w + t * 2, win.h + t * 2);
  g.fillStyle = wood[1];                                      // lit top and left edges
  g.fillRect(win.x - t, win.y - t, win.w + t * 2, 4 * s);
  g.fillRect(win.x - t, win.y - t, 4 * s, win.h + t * 2);
  g.fillStyle = wood[2];                                      // the shadowed inner step
  g.fillRect(win.x - 6 * s, win.y - 6 * s, win.w + 12 * s, win.h + 12 * s);
  g.clearRect(win.x, win.y, win.w, win.h);
  // glazing bars: one upright, one across at the meeting rail
  const bar = 9 * s;
  g.fillStyle = wood[0];
  g.fillRect(cx - bar / 2, win.y, bar, win.h);
  g.fillRect(win.x, win.y + win.h * 0.44 - bar / 2, win.w, bar);
  g.fillStyle = wood[1];
  g.fillRect(cx - bar / 2, win.y, 2 * s, win.h);
  g.fillRect(win.x, win.y + win.h * 0.44 - bar / 2, win.w, 2 * s);
  // faint streaks of room light on the glass
  g.save();
  g.beginPath(); g.rect(win.x, win.y, win.w, win.h); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (const at of [0.12, 0.2, 0.68]) {
    g.beginPath();
    g.moveTo(win.x + win.w * at, win.y); g.lineTo(win.x + win.w * (at + 0.05), win.y);
    g.lineTo(win.x + win.w * (at - 0.17), win.y + win.h); g.lineTo(win.x + win.w * (at - 0.22), win.y + win.h);
    g.closePath(); g.fill();
  }
  g.restore();
  // sill
  const sy = win.y + win.h + t - 4 * s;
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(win.x - t - 14 * s, sy + 16 * s, win.w + t * 2 + 28 * s, 12 * s);
  g.fillStyle = wood[0];
  g.fillRect(win.x - t - 18 * s, sy, win.w + t * 2 + 36 * s, 18 * s);
  g.fillStyle = tint ? `rgba(${tint},0.55)` : wood[1];
  g.fillRect(win.x - t - 18 * s, sy, win.w + t * 2 + 36 * s, 3 * s);
  // curtain rod
  const ry = win.y - t - 20 * s;
  g.fillStyle = tint ? '#b08a4a' : '#2a2114';
  g.fillRect(win.x - t - 46 * s, ry, win.w + t * 2 + 92 * s, 6 * s);
  for (const x of [win.x - t - 50 * s, win.x + win.w + t + 50 * s]) { g.beginPath(); g.arc(x, ry + 3 * s, 8 * s, 0, TAU); g.fill(); }
  return c;
}

/** One curtain's cloth with its folds. Drawn squeezed sideways, so the folds bunch as it gathers. */
function buildCloth() {
  const w = 256, h = Math.ceil(win.h + 90 * s);
  cloth = offscreen(w, h);
  const g = cloth.getContext('2d'), r = rng(9);
  g.fillStyle = '#a8492f';
  g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x++) {                               // folds: a few sine waves of light and shade
    const v = Math.sin(x * 0.2) * 0.5 + Math.sin(x * 0.073 + 1) * 0.35 + Math.sin(x * 0.41 + 2) * 0.15;
    g.fillStyle = v > 0 ? `rgba(255,200,150,${v * 0.26})` : `rgba(20,0,0,${-v * 0.5})`;
    g.fillRect(x, 0, 1, h);
  }
  for (let i = 0; i < 900; i++) {                             // weave
    g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`;
    g.fillRect(r() * w, r() * h, 1, 2 + r() * 5);
  }
  const fall = g.createLinearGradient(0, 0, 0, h);            // darker toward the floor, hem at the bottom
  fall.addColorStop(0, 'rgba(0,0,0,0)');
  fall.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = fall;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(0, h - 10 * s, w, 2 * s);
}

function curtainWidth() {
  // fully open, each curtain still hangs as a gathered strip beside the window
  return (win.w / 2 + 40 * s) * (1 - curtains * 0.84);
}

function drawCurtains() {
  const cw = curtainWidth(), top = win.y - 40 * s, h = cloth.height, left = win.x - 40 * s, right = win.x + win.w + 40 * s;
  const lit = 0.45 + 0.55 * curtains;                         // closed curtains sit in a darker room
  ctx.globalAlpha = 1;
  ctx.drawImage(cloth, left, top, cw, h);
  ctx.setTransform(-1, 0, 0, 1, right, top);                  // the other one is its mirror image
  ctx.drawImage(cloth, 0, 0, cw, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.globalAlpha = 1 - lit;
  ctx.fillRect(left, top, cw, h);
  ctx.fillRect(right - cw, top, cw, h);
  ctx.globalAlpha = 0.5;                                      // each curtain's leading edge turns away from the light
  ctx.fillRect(left + cw - 5 * s, top, 5 * s, h);
  ctx.fillRect(right - cw, top, 5 * s, h);
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ the four views, painted once
function layer(far, paint) {
  const img = offscreen(LW, LH);
  paint(img.getContext('2d'));
  return { img, far };
}

function fillSky(g, stops) {
  const grad = g.createLinearGradient(0, 0, 0, LH);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, LW, LH);
}

function buildRain() {
  const r = rng(101), lights = [];
  const sky = layer(1, g => {
    fillSky(g, [[0, '#070b1c'], [0.5, '#1d1b3a'], [0.8, '#4a3550'], [1, '#6a4a55']]);
    for (let i = 0; i < 26; i++) {
      const x = r() * LW, y = r() * LH * 0.5, rad = (50 + r() * 90) * s;
      const c = g.createRadialGradient(x, y, 0, x, y, rad);
      c.addColorStop(0, 'rgba(48,46,78,0.5)'); c.addColorStop(1, 'rgba(48,46,78,0)');
      g.fillStyle = c; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });
  const towers = (g, colour, minW, maxW, minH, maxH, windows) => {
    for (let x = -20 * s; x < LW;) {
      const w = (minW + r() * (maxW - minW)) * s, h = LH * (minH + r() * (maxH - minH)), top = LH - h;
      g.fillStyle = colour;
      g.fillRect(x, top, w, h);
      if (r() < 0.3) g.fillRect(x + w * 0.45, top - 22 * s, 2 * s, 22 * s);
      const cw = windows.cw * s, ch = windows.ch * s;
      for (let wy = top + ch; wy < LH - ch; wy += ch * 1.7) {
        for (let wx = x + cw * 0.8; wx < x + w - cw; wx += cw * 1.7) {
          if (r() > windows.lit) continue;
          g.fillStyle = r() < 0.75 ? `rgba(255,${200 + (r() * 40 | 0)},130,${windows.a})` : `rgba(160,210,255,${windows.a})`;
          g.fillRect(wx, wy, cw, ch);
          if (windows.keep && r() < 0.05 && lights.length < 12) lights.push(wx, wy, cw, ch);
        }
      }
      x += w + (2 + r() * 8) * s;
    }
  };
  const far = layer(0.8, g => {
    towers(g, '#151b38', 34, 76, 0.3, 0.56, { cw: 3, ch: 4, lit: 0.22, a: 0.5 });
    const haze = g.createLinearGradient(0, LH * 0.6, 0, LH);
    haze.addColorStop(0, 'rgba(120,80,90,0)'); haze.addColorStop(1, 'rgba(150,95,85,0.4)');
    g.fillStyle = haze; g.fillRect(0, LH * 0.6, LW, LH * 0.4);
  });
  const near = layer(0.45, g => {
    towers(g, '#0a0d1e', 80, 150, 0.34, 0.66, { cw: 8, ch: 11, lit: 0.32, a: 0.9, keep: true });
    const street = g.createLinearGradient(0, LH * 0.82, 0, LH);
    street.addColorStop(0, 'rgba(255,150,70,0)'); street.addColorStop(1, 'rgba(255,150,70,0.32)');
    g.fillStyle = street; g.fillRect(0, LH * 0.82, LW, LH * 0.18);
  });
  const mast = { x: LW * 0.2, y: LH * 0.66 };
  const roof = layer(0.14, g => {
    g.fillStyle = '#04050b';
    g.fillRect(0, LH * 0.93, LW, LH * 0.07);                  // the parapet just outside
    g.fillRect(LW * 0.66, LH * 0.74, 64 * s, 62 * s);         // water tank on legs
    g.beginPath(); g.moveTo(LW * 0.66 - 6 * s, LH * 0.74); g.lineTo(LW * 0.66 + 32 * s, LH * 0.74 - 22 * s); g.lineTo(LW * 0.66 + 70 * s, LH * 0.74); g.fill();
    for (const lx of [4, 56]) g.fillRect(LW * 0.66 + lx * s, LH * 0.74 + 60 * s, 5 * s, LH * 0.2);
    g.fillRect(mast.x, mast.y, 3 * s, LH * 0.3);              // aerial
    g.fillRect(mast.x - 12 * s, mast.y + 14 * s, 27 * s, 2 * s);
  });
  return { layers: [sky, far, near, roof], lights, mast };
}

function buildBeach() {
  const r = rng(202), horizon = LH * 0.57, shore = LH * 0.8, sunX = LW * 0.46;
  const sky = layer(1, g => {
    fillSky(g, [[0, '#231f5c'], [0.25, '#8a3a7c'], [0.43, '#f06f52'], [0.57, '#ffd07a'], [0.571, '#7c3f73'], [0.8, '#262a5c'], [1, '#262a5c']]);
    const glow = g.createRadialGradient(sunX, horizon - 26 * s, 0, sunX, horizon - 26 * s, 260 * s);
    glow.addColorStop(0, 'rgba(255,240,190,0.95)'); glow.addColorStop(0.16, 'rgba(255,200,110,0.6)'); glow.addColorStop(1, 'rgba(255,140,80,0)');
    g.save(); g.beginPath(); g.rect(0, 0, LW, horizon); g.clip();
    g.fillStyle = glow; g.fillRect(0, 0, LW, horizon);
    g.fillStyle = '#fff4cf';
    g.beginPath(); g.arc(sunX, horizon - 26 * s, 44 * s, 0, TAU); g.fill();
    for (let i = 0; i < 7; i++) {                             // long evening clouds
      g.fillStyle = `rgba(${90 + i * 12},40,90,0.35)`;
      g.beginPath(); g.ellipse(r() * LW, horizon * (0.25 + r() * 0.6), (90 + r() * 160) * s, (5 + r() * 9) * s, 0, 0, TAU); g.fill();
    }
    g.restore();
    for (let y = horizon + 2 * s; y < shore; y += 5 * s) {    // the sun's road on the water
      const k = (y - horizon) / (shore - horizon), w = (26 + k * 120 + r() * 40) * s;
      g.fillStyle = `rgba(255,205,130,${0.5 - k * 0.3})`;
      g.fillRect(sunX - w / 2 + (r() - 0.5) * 18 * s, y, w, 2 * s);
    }
  });
  const land = layer(0.8, g => {
    g.fillStyle = '#2b1c45';
    g.beginPath(); g.moveTo(0, horizon + 1);
    for (let x = 0; x <= LW * 0.3; x += 8) g.lineTo(x, horizon - Math.max(0, Math.sin(x / (LW * 0.3) * Math.PI) * 36 * s + Math.sin(x * 0.05) * 4 * s));
    g.lineTo(LW * 0.3, horizon + 1); g.fill();
    g.fillStyle = '#1b1230';                                  // a boat far out
    g.fillRect(LW * 0.74, horizon - 3 * s, 16 * s, 3 * s);
    g.beginPath(); g.moveTo(LW * 0.74 + 8 * s, horizon - 20 * s); g.lineTo(LW * 0.74 + 15 * s, horizon - 4 * s); g.lineTo(LW * 0.74 + 8 * s, horizon - 4 * s); g.fill();
  });
  const sand = layer(0.4, g => {
    const grad = g.createLinearGradient(0, shore, 0, LH);
    grad.addColorStop(0, '#b97f55'); grad.addColorStop(0.2, '#c99563'); grad.addColorStop(1, '#6e452b');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(0, LH);
    for (let x = 0; x <= LW + 10; x += 10) g.lineTo(x, shore + Math.sin(x * 0.006 / s) * 7 * s);
    g.lineTo(LW, LH); g.fill();
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(60,30,10,${r() * 0.18})`; g.fillRect(r() * LW, shore + 10 * s + r() * (LH - shore), 2 * s, 1 * s); }
  });
  const palm = layer(0.12, g => {
    g.strokeStyle = '#0c0714'; g.fillStyle = '#0c0714'; g.lineCap = 'round';
    const bx = LW * 0.9, by = LH, tx = LW * 0.8, ty = LH * 0.24;
    g.lineWidth = 15 * s;
    g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(LW * 0.9, LH * 0.55, tx, ty); g.stroke();
    for (let i = 0; i < 9; i++) {                             // fronds: a curved spine with leaflets hanging from it
      const a = -Math.PI * 0.95 + i * (Math.PI * 0.9 / 8) + (r() - 0.5) * 0.15, len = (150 + r() * 70) * s;
      const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.6 + len * 0.42;
      const mx = tx + Math.cos(a) * len * 0.55, my = ty + Math.sin(a) * len * 0.75;
      g.lineWidth = 4 * s;
      g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
      g.lineWidth = 2.4 * s;
      for (let k = 1; k <= 12; k++) {
        const u = k / 12, px = (1 - u) * (1 - u) * tx + 2 * (1 - u) * u * mx + u * u * ex, py = (1 - u) * (1 - u) * ty + 2 * (1 - u) * u * my + u * u * ey;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px - Math.cos(a) * 4 * s, py + (26 - u * 14) * s); g.stroke();
      }
    }
    for (let i = 0; i < 46; i++) {                            // dune grass in the near corner
      const x = r() * LW * 0.34, h = (30 + r() * 70) * s;
      g.lineWidth = 2.5 * s;
      g.beginPath(); g.moveTo(x, LH); g.quadraticCurveTo(x + 6 * s, LH - h * 0.6, x + (r() - 0.3) * 40 * s, LH - h); g.stroke();
    }
  });
  return { layers: [sky, land, sand, palm], horizon, shore, sunX };
}

function buildSpace() {
  const r = rng(303), twinkles = [];
  const deep = layer(1, g => {
    g.fillStyle = '#01020a'; g.fillRect(0, 0, LW, LH);
    const hues = ['120,60,200', '40,140,190', '210,70,140', '70,80,220'];
    for (let i = 0; i < 16; i++) {
      const x = r() * LW, y = r() * LH, rad = (90 + r() * 190) * s;
      const c = g.createRadialGradient(x, y, 0, x, y, rad);
      c.addColorStop(0, `rgba(${hues[i % 4]},0.2)`); c.addColorStop(1, `rgba(${hues[i % 4]},0)`);
      g.fillStyle = c; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0, n = Math.round(LW * LH / 700); i < n; i++) {
      g.fillStyle = `rgba(${200 + (r() * 55 | 0)},${210 + (r() * 45 | 0)},255,${0.2 + r() * 0.8})`;
      const size = r() < 0.92 ? 1 : 2;
      g.fillRect(r() * LW, r() * LH, size, size);
    }
  });
  const stars = layer(0.75, g => {
    for (let i = 0; i < 70; i++) {
      const x = r() * LW, y = r() * LH, size = (3 + r() * 5) * s;
      g.globalAlpha = 0.5 + r() * 0.5;
      g.drawImage(softSprite, x - size, y - size, size * 2, size * 2);
      if (i < 14) twinkles.push(x, y);
    }
  });
  const planet = layer(0.42, g => {
    const px = LW * 0.68, py = LH * 0.36, pr = 86 * s;
    const ring = (front) => {
      g.save(); g.translate(px, py); g.rotate(-0.38);
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = `rgba(${225 - k * 14},${200 - k * 10},${170 + k * 8},${0.5 - k * 0.07})`;
        g.lineWidth = 5 * s;
        g.beginPath(); g.ellipse(0, 0, pr * (1.45 + k * 0.13), pr * (0.34 + k * 0.03), 0, front ? 0 : Math.PI, front ? Math.PI : TAU); g.stroke();
      }
      g.restore();
    };
    ring(false);
    const ball = g.createRadialGradient(px - pr * 0.4, py - pr * 0.4, pr * 0.1, px, py, pr);
    ball.addColorStop(0, '#ffd9a0'); ball.addColorStop(0.5, '#c9824f'); ball.addColorStop(1, '#2a1220');
    g.fillStyle = ball;
    g.beginPath(); g.arc(px, py, pr, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(px, py, pr, 0, TAU); g.clip();
    for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(90,40,30,${0.08 + r() * 0.12})`; g.fillRect(px - pr, py - pr + i * pr * 0.23 + r() * 6 * s, pr * 2, (4 + r() * 10) * s); }
    g.restore();
    ring(true);
    const mx = LW * 0.3, my = LH * 0.24, mr = 16 * s;
    const moon = g.createRadialGradient(mx - mr * 0.4, my - mr * 0.4, 1, mx, my, mr);
    moon.addColorStop(0, '#e8ecf5'); moon.addColorStop(1, '#3a3f55');
    g.fillStyle = moon;
    g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
  });
  const limb = layer(0.12, g => {
    // the curve of the moon you are standing on, with craters and a thin lit rim
    const cx = LW * 0.5, cy = LH * 1.9, R = LH * 1.06;
    g.fillStyle = '#0a0b12';
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(190,200,235,0.5)'; g.lineWidth = 2 * s;
    g.beginPath(); g.arc(cx, cy, R, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * (1.34 + r() * 0.32), d = R - (8 + r() * 40) * s;
      g.fillStyle = 'rgba(40,44,62,0.8)';
      g.beginPath(); g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, (10 + r() * 22) * s, (3 + r() * 5) * s, 0, 0, TAU); g.fill();
    }
  });
  return { layers: [deep, stars, planet, limb], twinkles };
}

function buildSnow() {
  const r = rng(404);
  const ridge = (x, base, amp, f, ph) => base + Math.sin(x * f / s + ph) * amp + Math.sin(x * f * 2.7 / s + ph * 3) * amp * 0.4;
  const sky = layer(1, g => {
    fillSky(g, [[0, '#0a1430'], [0.5, '#26426e'], [0.78, '#7f9cbd'], [1, '#a9bfd6']]);
    const mx = LW * 0.26, my = LH * 0.22;
    const halo = g.createRadialGradient(mx, my, 0, mx, my, 150 * s);
    halo.addColorStop(0, 'rgba(235,242,255,0.55)'); halo.addColorStop(1, 'rgba(235,242,255,0)');
    g.fillStyle = halo; g.fillRect(mx - 150 * s, my - 150 * s, 300 * s, 300 * s);
    g.fillStyle = '#f4f7ff';
    g.beginPath(); g.arc(mx, my, 24 * s, 0, TAU); g.fill();
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.6})`; g.fillRect(r() * LW, r() * LH * 0.5, 1.4, 1.4); }
  });
  const peaks = layer(0.78, g => {
    for (const [base, amp, colour, cap, ph] of [[0.6, 80, '#4f6a8d', '#c5d5e8', 0.5], [0.68, 54, '#3d5578', '#aebfd6', 2.2]]) {
      const top = x => LH * base - Math.abs(Math.sin(x * 0.0042 / s + ph)) * amp * s - Math.abs(Math.sin(x * 0.011 / s + ph * 2)) * amp * 0.5 * s;
      g.fillStyle = colour;
      g.beginPath(); g.moveTo(0, LH);
      for (let x = 0; x <= LW + 6; x += 6) g.lineTo(x, top(x));
      g.lineTo(LW, LH); g.fill();
      g.fillStyle = cap;                                      // snow lies on the upper slopes
      g.beginPath(); g.moveTo(0, top(0));
      for (let x = 0; x <= LW + 6; x += 6) g.lineTo(x, top(x));
      for (let x = LW; x >= 0; x -= 6) g.lineTo(x, top(x) + (10 + 8 * Math.sin(x * 0.09)) * s);
      g.fill();
    }
  });
  const forest = layer(0.45, g => {
    const pine = (x, y, h, colour) => {
      g.fillStyle = colour;
      for (let k = 0; k < 4; k++) {
        const t = y - h + k * h * 0.2, b = y - h * (0.6 - k * 0.2), half = h * (0.1 + k * 0.07);
        g.beginPath(); g.moveTo(x, t); g.lineTo(x + half, b); g.lineTo(x - half, b); g.fill();
      }
      g.fillStyle = 'rgba(235,242,250,0.8)';                  // snow on the left of each tier
      for (let k = 0; k < 4; k++) {
        const t = y - h + k * h * 0.2, b = y - h * (0.6 - k * 0.2), half = h * (0.1 + k * 0.07);
        g.beginPath(); g.moveTo(x, t); g.lineTo(x - half, b); g.lineTo(x - half * 0.3, b - h * 0.03); g.fill();
      }
    };
    for (let i = 0; i < 26; i++) { const x = r() * LW; pine(x, ridge(x, LH * 0.74, 10 * s, 0.006, 1), (60 + r() * 60) * s, '#22384f'); }
    g.fillStyle = '#dfe8f2';
    g.beginPath(); g.moveTo(0, LH);
    for (let x = 0; x <= LW + 8; x += 8) g.lineTo(x, ridge(x, LH * 0.76, 10 * s, 0.006, 1));
    g.lineTo(LW, LH); g.fill();
    const shade = g.createLinearGradient(0, LH * 0.76, 0, LH);
    shade.addColorStop(0, 'rgba(110,140,180,0)'); shade.addColorStop(1, 'rgba(110,140,180,0.45)');
    g.fillStyle = shade; g.fillRect(0, LH * 0.74, LW, LH * 0.26);
    // a cabin with a lit window
    const cx = LW * 0.62, cy = LH * 0.79;
    g.fillStyle = '#2a1d18'; g.fillRect(cx, cy - 34 * s, 70 * s, 34 * s);
    g.fillStyle = '#eef3f9';
    g.beginPath(); g.moveTo(cx - 8 * s, cy - 32 * s); g.lineTo(cx + 35 * s, cy - 60 * s); g.lineTo(cx + 78 * s, cy - 32 * s); g.fill();
    g.fillStyle = '#2a1d18'; g.fillRect(cx + 50 * s, cy - 62 * s, 9 * s, 18 * s);
    for (let i = 0; i < 8; i++) { const x = cx + (r() * 110 - 20) * s; pine(x, ridge(x, LH * 0.8, 6 * s, 0.006, 1) + 14 * s, (80 + r() * 70) * s, '#152638'); }
    return 0;
  });
  forest.cabin = { x: LW * 0.62 + 14 * s, y: LH * 0.79 - 24 * s };
  const branch = layer(0.12, g => {
    g.strokeStyle = '#120d0b'; g.lineCap = 'round';
    const twig = (x0, y0, x1, y1, w) => {
      g.strokeStyle = '#120d0b'; g.lineWidth = w;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = '#f2f6fb'; g.lineWidth = w * 0.6;       // snow sits along the top
      g.beginPath(); g.moveTo(x0, y0 - w * 0.55); g.lineTo(x1, y1 - w * 0.55); g.stroke();
    };
    twig(-10 * s, LH * 0.1, LW * 0.36, LH * 0.2, 10 * s);
    twig(LW * 0.16, LH * 0.15, LW * 0.28, LH * 0.3, 6 * s);
    twig(LW * 0.26, LH * 0.175, LW * 0.42, LH * 0.14, 5 * s);
    twig(LW * 0.07, LH * 0.12, LW * 0.12, LH * 0.25, 5 * s);
    g.fillStyle = '#eef3f9';                                  // snow banked on the ledge outside
    g.beginPath(); g.moveTo(0, LH);
    for (let x = 0; x <= LW + 8; x += 8) g.lineTo(x, LH * 0.95 - Math.abs(Math.sin(x * 0.004 / s)) * 14 * s);
    g.lineTo(LW, LH); g.fill();
  });
  return { layers: [sky, peaks, forest, branch], cabin: forest.cabin };
}

/** What covers the glass at rest: an even mist for rain, frost thick at the edges for snow. */
function buildGlassFull(name) {
  if (name !== 'rain' && name !== 'snow') return null;
  const w = glass.width, h = glass.height, c = offscreen(w, h), g = c.getContext('2d'), r = rng(name === 'rain' ? 7 : 8);
  if (name === 'rain') {
    g.fillStyle = 'rgba(176,192,222,0.3)';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      const x = r() * w, y = r() * h, rad = 20 + r() * 60, b = g.createRadialGradient(x, y, 0, x, y, rad);
      b.addColorStop(0, 'rgba(200,212,236,0.16)'); b.addColorStop(1, 'rgba(200,212,236,0)');
      g.fillStyle = b; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  } else {
    const m = Math.min(w, h) * 0.34;
    for (const [x0, y0, x1, y1, x, y, sw, sh] of [[0, 0, m, 0, 0, 0, m, h], [w, 0, w - m, 0, w - m, 0, m, h], [0, 0, 0, m, 0, 0, w, m], [0, h, 0, h - m, 0, h - m, w, m]]) {
      const grad = g.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, 'rgba(232,242,255,0.6)'); grad.addColorStop(1, 'rgba(232,242,255,0)');
      g.fillStyle = grad; g.fillRect(x, y, sw, sh);
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1;
    for (let i = 0; i < 260; i++) {                           // feathery crystals growing in from the edge
      const side = (r() * 4) | 0, along = r();
      let x = side < 2 ? (side ? w : 0) : along * w, y = side < 2 ? along * h : (side === 2 ? 0 : h);
      let a = Math.atan2(h / 2 - y, w / 2 - x) + (r() - 0.5) * 1.2;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0, n = 3 + (r() * 6 | 0); k < n; k++) {
        x += Math.cos(a) * (6 + r() * 12); y += Math.sin(a) * (6 + r() * 12); a += (r() - 0.5) * 0.9;
        g.lineTo(x, y);
        if (r() < 0.6) { g.lineTo(x + Math.cos(a + 1) * 7, y + Math.sin(a + 1) * 7); g.moveTo(x, y); }
      }
      g.stroke();
    }
  }
  return c;
}

function scene(name) {
  if (!scenes[name]) scenes[name] = name === 'rain' ? buildRain() : name === 'beach' ? buildBeach() : name === 'space' ? buildSpace() : buildSnow();
  return scenes[name];
}

// ------------------------------------------------------------------ scene start and switching
function enter(name) {
  current = name;
  scene(name);
  if (!frameLit[name]) frameLit[name] = buildFrame(INFO[name].tint);
  glassFull = buildGlassFull(name);
  glassCtx.clearRect(0, 0, glass.width, glass.height);
  if (glassFull) glassCtx.drawImage(glassFull, 0, 0);
  for (const p of parts) { p.seed = Math.random(); p.life = 0; }
  for (const g of gulls) g.alive = false;
  shots.clear();
  partCount = 0;
  if (name === 'rain') {
    partCount = Lab.fx.scaled(72, 30);
    for (let i = 0; i < partCount; i++) resetStreak(parts[i], true);
    for (const d of drips) { d.x = Math.random() * win.w; d.y = Math.random() * win.h; d.v = 0; d.wait = Math.random() * 3; }
  } else if (name === 'snow') {
    partCount = Lab.fx.scaled(90, 36);
    for (let i = 0; i < partCount; i++) resetFlake(parts[i], true);
  } else if (name === 'beach') {
    partCount = Lab.fx.scaled(34, 14);
    for (let i = 0; i < partCount; i++) parts[i].life = Math.random();
  }
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = INFO[name].hint;
}

function setScene(name) {
  if (!SCENES.includes(name) || name === (next || current)) return;
  next = name;
  for (const n of SCENES) {
    const btn = document.getElementById('scene-' + n);
    if (btn) btn.classList.toggle('active', n === name);
  }
  Lab.sound.tone(520, 0.3, 'sine', 0.05, 330);
}

function stepScene(by) {
  setScene(SCENES[(SCENES.indexOf(next || current) + by + SCENES.length) % SCENES.length]);
}

function toggleCurtains() {
  curtainTarget = curtainTarget > 0.5 ? 0 : 1;
  curtainGrab = null;
}

function resetStreak(p, anywhere) {
  p.z = p.seed < 0.5 ? 0 : 1;
  p.size = (16 + p.z * 22 + Math.random() * 10) * s;
  p.vy = (700 + p.z * 500) * s;
  p.x = Math.random() * (win.w + 80 * s);
  p.y = anywhere ? Math.random() * win.h : -p.size;
}

function resetFlake(p, anywhere) {
  p.z = p.seed < 0.4 ? 0 : p.seed < 0.78 ? 1 : 2;
  p.size = (1.6 + p.z * 2.6 + Math.random() * 1.4) * s;
  p.vy = (30 + p.z * 40 + Math.random() * 20) * s;
  p.x = Math.random() * win.w;
  p.y = anywhere ? Math.random() * win.h : -8 * s;
}

// ------------------------------------------------------------------ hands
function inPane(x, y) { return x > win.x && x < win.x + win.w && y > win.y && y < win.y + win.h; }

function readHands(dt) {
  const now = millis();
  let ax = 0, ay = 0, n = 0;
  for (const hand of Lab.hands) {
    ax += hand.palm.x; ay += hand.palm.y; n++;

    // curtains: pinch on the cloth or near its leading edge, then drag
    const p = hand.pinchPoint, cw = curtainWidth(), left = win.x - 40 * s, right = win.x + win.w + 40 * s;
    if (hand.pinchStart && p.y > win.y - 50 * s && p.y < win.y + win.h + 60 * s) {
      if (p.x > left && p.x < left + cw + 50 * s) curtainGrab = { id: hand.id, side: -1 };
      else if (p.x < right && p.x > right - cw - 50 * s) curtainGrab = { id: hand.id, side: 1 };
      else if (current === 'space' && inPane(p.x, p.y) && curtains > 0.5) launchShot(p.x - win.x, p.y - win.y, 1);
    }
    if (curtainGrab && curtainGrab.id === hand.id) {
      if (hand.pinch) {
        const w = curtainGrab.side < 0 ? p.x - left : right - p.x;
        curtains = constrain((1 - w / (win.w / 2 + 40 * s)) / 0.84, 0, 1);
        curtainTarget = curtains;
      } else curtainGrab = null;
    }

    if (hand.mouse) continue;
    const vx = hand.vel.x;
    if (Math.abs(vx) > width * 0.55 && Math.abs(vx) > Math.abs(hand.vel.y) * 1.8 && !hand.pinch) {
      const run = (swipes.get(hand.id) || 0) + vx * dt;
      swipes.set(hand.id, run);
      // Bringing the hand back after a swipe is not a second swipe: the opposite way waits longer.
      if (Math.abs(run) > width * 0.22 && now - lastSwipeAt > (Math.sign(run) === lastSwipeDir ? 900 : 1800)) {
        lastSwipeAt = now;
        lastSwipeDir = Math.sign(run);
        swipes.set(hand.id, 0);
        stepScene(run < 0 ? 1 : -1);
      }
    } else swipes.set(hand.id, 0);
  }
  if (swipes.size > 8) swipes.clear();
  if (curtainGrab && !Lab.hands.some(h => h.id === curtainGrab.id)) curtainGrab = null;

  // where the viewer stands: the middle of the hands, eased so the view glides
  const tx = n ? constrain((ax / n / width - 0.5) * 2, -1, 1) : 0, ty = n ? constrain((ay / n / height - 0.5) * 2, -1, 1) : 0;
  const ease = 1 - Math.exp(-dt * 3.5);
  view.x += (tx - view.x) * ease; view.y += (ty * 0.5 - view.y) * ease;

  curtains += (curtainTarget - curtains) * (1 - Math.exp(-dt * 4));
  const moving = Math.abs(curtains - lastCurtain) / Math.max(dt, 0.001);
  clothHiss.level(Math.min(0.05, moving * 0.06));
  if ((curtains < 0.01) !== (lastCurtain < 0.01) || (curtains > 0.99) !== (lastCurtain > 0.99)) Lab.sound.noise(0.03, 0.04, 3200, 5);   // rings knock at the end of the rod
  lastCurtain = curtains;
}

/** Rub the mist or frost off the glass under each hand. */
function wipeGlass() {
  if (!glassFull || curtains < 0.3) return;
  const now = millis();
  glassCtx.globalCompositeOperation = 'destination-out';
  for (const hand of Lab.hands) {
    if (!inPane(hand.palm.x, hand.palm.y)) continue;
    const frost = current === 'snow', R = (hand.size * 0.9 + 22 * s) / 2;
    const x = (hand.palm.x - win.x) / 2, y = (hand.palm.y - win.y) / 2;
    // mist comes off in one pass; frost has to be warmed away
    glassCtx.globalAlpha = frost ? 0.12 : 0.85;
    glassCtx.drawImage(softSprite, x - R, y - R, R * 2, R * 2);
    if (!frost && hand.speed > 260 && now - lastSqueak > 190) {
      lastSqueak = now;
      const f = 700 + Math.random() * 500;
      Lab.sound.tone(f, 0.09, 'sine', 0.014, f * 1.25);          // a finger squeaking on wet glass
    } else if (frost && now - lastSqueak > 320) {
      lastSqueak = now;
      Lab.sound.noise(0.02, 0.012, 5200 + Math.random() * 2500, 6);
    }
  }
  glassCtx.globalAlpha = 1;
  glassCtx.globalCompositeOperation = 'source-over';
}

function regrowGlass(dt) {
  if (!glassFull || (regrowIn -= dt) > 0) return;
  regrowIn = 0.5;
  const k = current === 'snow' ? 0.03 : 0.045;
  // move every pixel a small step back toward the resting picture: fade what is there, add the rest
  glassCtx.globalCompositeOperation = 'destination-out';
  glassCtx.globalAlpha = k;
  glassCtx.fillRect(0, 0, glass.width, glass.height);
  glassCtx.globalCompositeOperation = 'lighter';
  glassCtx.drawImage(glassFull, 0, 0);
  glassCtx.globalCompositeOperation = 'source-over';
  glassCtx.globalAlpha = 1;
}

// ------------------------------------------------------------------ moving parts of each view
/** Put the origin where a point `far` deep in the view sits on screen right now. */
function at(far) {
  ctx.setTransform(1, 0, 0, 1, win.x + view.x * PAD * far, win.y + view.y * PAD * far);
}

function drawRain(dt, t, sc) {
  // lit windows that switch on and off, and the aerial's red lamp
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD * 0.45, win.y - PAD + view.y * PAD * 0.45);
  ctx.fillStyle = '#0a0d1e';
  for (let i = 0; i < sc.lights.length; i += 4) {
    if (Math.sin(t * 0.21 + i * 1.7) > 0.25) continue;
    ctx.fillRect(sc.lights[i] - 1, sc.lights[i + 1] - 1, sc.lights[i + 2] + 2, sc.lights[i + 3] + 2);
  }
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD * 0.14, win.y - PAD + view.y * PAD * 0.14);
  const blink = Math.max(0, Math.sin(t * 2.4));
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = blink;
  ctx.drawImage(warmSprite, sc.mast.x - 9 * s, sc.mast.y - 10 * s, 20 * s, 20 * s);
  ctx.globalCompositeOperation = 'source-over';

  // rain between the buildings and the glass, as two stroke calls
  ctx.strokeStyle = '#a8bde0';
  ctx.lineCap = 'round';
  for (let z = 0; z < 2; z++) {
    at(z ? 0.1 : 0.35);
    ctx.globalAlpha = z ? 0.5 : 0.28;
    ctx.lineWidth = (z ? 1.5 : 1) * s;
    ctx.beginPath();
    for (let i = 0; i < partCount; i++) {
      const p = parts[i];
      if (p.z !== z) continue;
      p.y += p.vy * dt; p.x -= p.vy * 0.14 * dt;
      if (p.y > win.h + p.size) resetStreak(p, false);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.size * 0.14, p.y - p.size);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Drops sitting on the pane. Each waits, then runs, and cuts a clear trail through the mist. */
function drawDrips(dt) {
  ctx.setTransform(1, 0, 0, 1, win.x, win.y);
  glassCtx.globalCompositeOperation = 'destination-out';
  glassCtx.globalAlpha = 0.5;
  ctx.fillStyle = 'rgba(205,222,250,0.75)';
  for (const d of drips) {
    if (d.wait > 0) d.wait -= dt;
    else {
      d.v = Math.min(260 * s, d.v + 420 * s * dt);
      d.y += d.v * dt;
      d.x += Math.sin(d.y * 0.05) * 14 * s * dt;
      glassCtx.drawImage(softSprite, d.x / 2 - 2.5, d.y / 2 - 2.5, 5, 5);
      if (Math.random() < dt * 0.9) { d.wait = 0.4 + Math.random() * 2.5; d.v = 0; }   // drops stall and start again
      if (d.y > win.h + 10) { d.y = -6; d.x = Math.random() * win.w; d.v = 0; d.wait = Math.random() * 4; }
    }
    ctx.beginPath(); ctx.ellipse(d.x, d.y, 2.4 * s, 3.4 * s, 0, 0, TAU); ctx.fill();
  }
  glassCtx.globalAlpha = 1;
  glassCtx.globalCompositeOperation = 'source-over';
}

function drawBeach(dt, t, sc) {
  waveT += dt;
  // glints on the water under the sun
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD, win.y - PAD + view.y * PAD);
  ctx.fillStyle = '#fff1c9';
  for (let i = 0; i < partCount; i++) {
    const p = parts[i];
    p.life -= dt * (0.6 + p.seed);
    if (p.life <= 0) {
      p.life = 1;
      const k = Math.random();
      p.y = sc.horizon + 4 * s + k * (sc.shore - sc.horizon - 8 * s);
      p.x = sc.sunX + (Math.random() - 0.5) * (60 + k * 300) * s;
      p.size = (5 + k * 16) * s;
    }
    ctx.globalAlpha = Math.sin(p.life * Math.PI) * 0.8;
    ctx.fillRect(p.x - p.size / 2, p.y, p.size, 1.6 * s);
  }
  // three lines of surf running up the sand and sliding back
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD * 0.4, win.y - PAD + view.y * PAD * 0.4);
  ctx.lineCap = 'round';
  let surf = 0;
  for (let w = 0; w < 3; w++) {
    const ph = (waveT * 0.16 + w / 3) % 1, reach = Math.sin(ph * Math.PI);       // 0 out at sea, 1 at the top of the sand
    const y0 = sc.shore - 26 * s + reach * 44 * s;
    surf = Math.max(surf, reach * (ph < 0.5 ? 1 : 0.5));
    ctx.globalAlpha = 0.25 + reach * 0.6;
    ctx.strokeStyle = '#fff6ea';
    ctx.lineWidth = (2 + reach * 5) * s;
    ctx.beginPath();
    for (let x = -10; x <= LW + 24; x += 24) {
      const y = y0 + Math.sin(x * 0.012 / s + w * 2 + waveT * 0.5) * 6 * s + Math.sin(x * 0.006 / s) * 7 * s;
      if (x < 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  surfHiss.level((0.012 + surf * 0.045) * (1 - veil) * (0.35 + 0.65 * curtains));

  // gulls, which keep their distance from a hand
  if ((gullIn -= dt) <= 0) {
    gullIn = 4 + Math.random() * 7;
    const g = gulls.find(o => !o.alive);
    if (g) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      g.alive = true; g.x = dir > 0 ? -30 * s : win.w + 30 * s; g.y = win.h * (0.12 + Math.random() * 0.3);
      g.vx = dir * (70 + Math.random() * 50) * s; g.vy = 0; g.phase = Math.random() * TAU;
      if (Math.random() < 0.7) { const f = 1500 + Math.random() * 500; Lab.sound.tone(f, 0.22, 'sawtooth', 0.012, f * 0.7); }
    }
  }
  at(0.6);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#1a1026';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  for (const g of gulls) {
    if (!g.alive) continue;
    for (const hand of Lab.hands) {
      const dx = g.x + win.x - hand.palm.x, dy = g.y + win.y - hand.palm.y, R = hand.size + 110 * s, d = Math.hypot(dx, dy);
      if (d < R && d > 1) { g.vy += dy / d * 900 * s * dt; g.vx += dx / d * 500 * s * dt; }
    }
    g.vy *= Math.exp(-dt * 2);
    g.x += g.vx * dt; g.y += g.vy * dt; g.phase += dt * 9;
    if (g.x < -70 * s || g.x > win.w + 70 * s || g.y < -60 * s) { g.alive = false; continue; }
    const span = 15 * s, flap = Math.sin(g.phase) * span * 0.6;
    ctx.moveTo(g.x - span, g.y - flap);
    ctx.quadraticCurveTo(g.x - span * 0.5, g.y - flap * 0.2 - span * 0.3, g.x, g.y);
    ctx.quadraticCurveTo(g.x + span * 0.5, g.y - flap * 0.2 - span * 0.3, g.x + span, g.y - flap);
  }
  ctx.stroke();
}

function launchShot(x, y, dir) {
  const p = shots.spawn(), a = (0.25 + Math.random() * 0.5) * (Math.random() < 0.5 ? 1 : -1);
  p.x = x; p.y = y; p.max = p.life = 0.9;
  p.vx = Math.cos(a) * 620 * s * dir * (Math.random() < 0.5 ? 1 : -1); p.vy = Math.abs(Math.sin(a)) * 420 * s;
  Lab.sound.tone(2100, 0.7, 'sine', 0.025, 700);
}

function drawSpace(dt, t, sc) {
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD * 0.75, win.y - PAD + view.y * PAD * 0.75);
  for (let i = 0; i < sc.twinkles.length; i += 2) {
    const k = 0.5 + 0.5 * Math.sin(t * (1.6 + i * 0.13) + i), size = (6 + 8 * k) * s;
    ctx.globalAlpha = k;
    ctx.drawImage(softSprite, sc.twinkles[i] - size, sc.twinkles[i + 1] - size, size * 2, size * 2);
  }
  if ((shotIn -= dt) <= 0) { shotIn = 5 + Math.random() * 9; launchShot(Math.random() * win.w * 0.8, Math.random() * win.h * 0.3, 1); }
  at(0.6);
  ctx.strokeStyle = '#eef2ff';
  ctx.lineCap = 'round';
  for (const p of shots.items) {
    if (p.life <= 0) continue;
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    const k = Math.max(0, p.life / p.max);
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = k * (pass ? 0.95 : 0.3);
      ctx.lineWidth = (pass ? 1.8 : 5) * s;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * (pass ? 0.07 : 0.16), p.y - p.vy * (pass ? 0.07 : 0.16)); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawSnow(dt, t, sc) {
  // the cabin window flickers like firelight
  ctx.setTransform(1, 0, 0, 1, win.x - PAD + view.x * PAD * 0.45, win.y - PAD + view.y * PAD * 0.45);
  const fire = 0.75 + 0.25 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
  ctx.fillStyle = '#ffc56b';
  ctx.globalAlpha = fire;
  ctx.fillRect(sc.cabin.x, sc.cabin.y, 14 * s, 12 * s);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = fire * 0.5;
  ctx.drawImage(warmSprite, sc.cabin.x - 28 * s, sc.cabin.y - 28 * s, 70 * s, 70 * s);
  ctx.globalCompositeOperation = 'source-over';

  ctx.fillStyle = '#fff';
  for (let z = 0; z < 3; z++) {
    at(0.6 - z * 0.25);
    ctx.globalAlpha = 0.55 + z * 0.2;
    for (let i = 0; i < partCount; i++) {
      const p = parts[i];
      if (p.z !== z) continue;
      p.y += p.vy * dt;
      p.x += Math.sin(t * (0.6 + p.seed) + p.seed * 40) * 16 * s * dt + 10 * s * dt;
      if (p.y > win.h + 8) resetFlake(p, false);
      if (p.x > win.w + 10) p.x = -10;
      if (z === 0) ctx.fillRect(p.x, p.y, p.size, p.size);
      else ctx.drawImage(softSprite, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ frame
function draw() {
  const dt = Math.min(0.033, deltaTime / 1000), t = millis() / 1000;
  ctx = drawingContext;
  Lab.update(width, height);
  readHands(dt);

  if (next) {
    veil = Math.min(1, veil + dt * 4.5);
    if (veil >= 1) { enter(next); next = null; }
  } else if (veil > 0) veil = Math.max(0, veil - dt * 2.4);

  const sc = scene(current);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  if (curtains > 0.02) {
    // each layer is a crop of a wider painting; how far the crop slides depends on its depth
    for (let i = 0; i < sc.layers.length; i++) {
      const L = sc.layers[i];
      ctx.drawImage(L.img, win.x - PAD + view.x * PAD * L.far, win.y - PAD + view.y * PAD * L.far);
      if (i === sc.layers.length - 2) {
        if (current === 'rain') drawRain(dt, t, sc);
        else if (current === 'beach') drawBeach(dt, t, sc);
        else if (current === 'space') drawSpace(dt, t, sc);
        else drawSnow(dt, t, sc);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    if (glassFull) {
      wipeGlass();
      regrowGlass(dt);
      if (current === 'rain') drawDrips(dt);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(glass, win.x, win.y, win.w, win.h);
    }
    if (veil > 0) {
      ctx.fillStyle = '#000';
      ctx.globalAlpha = veil;
      ctx.fillRect(win.x, win.y, win.w, win.h);
      ctx.globalAlpha = 1;
    }
  }

  // the room: dark wall and frame, then the same lit by the view, as far as the curtains let light in
  ctx.drawImage(frameDark, 0, 0);
  const light = (1 - veil) * Math.min(1, curtains * 1.3);
  if (light > 0.01 && frameLit[current]) {
    ctx.globalAlpha = light;
    ctx.drawImage(frameLit[current], 0, 0);
    ctx.globalAlpha = 1;
  }
  drawCurtains();

  // standing sounds: heard through the glass, and duller with the curtains drawn
  const open = (1 - veil) * (0.35 + 0.65 * curtains);
  rainHiss.level(current === 'rain' ? 0.05 * open : 0);
  lowHiss.level((current === 'rain' ? 0.05 : current === 'space' ? 0.045 : 0) * open);
  windHiss.level(current === 'snow' ? (0.028 + 0.014 * Math.sin(t * 0.5)) * open : 0);
  if (current !== 'beach') surfHiss.level(0);

  Lab.drawHands(ctx, 'rgba(255,255,255,0.8)');
}

function keyPressed() {
  if (key >= '1' && key <= '4') setScene(SCENES[Number(key) - 1]);
  else if (key === 'c' || key === 'C') toggleCurtains();
  else if (keyCode === LEFT_ARROW) stepScene(-1);
  else if (keyCode === RIGHT_ARROW) stepScene(1);
}
