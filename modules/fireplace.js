/**
 * FIREPLACE: a brick hearth with a fire you tend by hand.
 *
 *   Raise a hand     the fire builds; lower it and the fire settles
 *   Wave sideways    fans the flames: they lean, flare and throw sparks
 *   Pinch            drops a log on the pile
 *
 * The fire is three things layered with additive blending: tongues (bezier flame shapes
 * that sway on smooth noise), a pool of soft flame particles that break off them, and
 * embers. The room is lit by the fire: the brickwork is painted once at full firelight and
 * a black wash is laid over it, thinner when the fire is high.
 *
 * Drawing budget (the hand tracker shares this machine):
 *   - brickwork, mantle, hearth, andirons, logs and every glow are painted once into
 *     offscreen canvases; a frame only stamps them
 *   - flame gradients are built once in a 1x1 space and stretched with the transform
 *   - flames, embers and smoke are fixed pools, 120 particles in all; no per-frame allocation
 *   - no shadowBlur: glows are pre-rendered radial sprites drawn additively
 */

const MAX_LOGS = 5;
const MAX_FLAMES = 84, MAX_EMBERS = 24, MAX_SMOKE = 12;
const TAU = Math.PI * 2;
// Where each log lies on the pile: sideways offset, height, tilt. Lengths are in layout units.
const SLOTS = [
  { ox: -66, oy: 0, angle: -0.07 }, { ox: 62, oy: 3, angle: 0.09 }, { ox: -4, oy: 34, angle: 0.02 },
  { ox: -60, oy: 62, angle: -0.16 }, { ox: 54, oy: 68, angle: 0.2 }
];
const SIZES = { low: 0.3, medium: 0.6, high: 1 };
const MOODS = { low: 'Gentle embers', medium: 'Cosy warmth', high: 'Roaring blaze' };

let ctx;                      // the canvas 2D context; all drawing goes straight to it
let G;                        // layout: where the fireplace sits on this screen
let room, front;              // offscreen: the lit fireplace, the andirons in front of the fire
let glowSprite, smokeSprite, shadowSprite, flameSprites;
let gradOuter, gradMid, gradCore;

const logs = [];              // index = slot on the pile
let nextSlot = 0;
const flames = Array.from({ length: MAX_FLAMES }, () => ({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 1 }));
const embers = Array.from({ length: MAX_EMBERS }, () => ({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, grav: 0, seed: 0 }));
const smoke = Array.from({ length: MAX_SMOKE }, () => ({ life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 1 }));
const tongues = Array.from({ length: MAX_LOGS * 2 + 1 }, () => ({ x: 0, y: 0, w: 0, h: 0 }));
let tongueCount = 0, flameCursor = 0, emberCursor = 0, smokeCursor = 0;

let intensity = 0.6, target = 0.6;   // how high the fire burns, 0..1
let blow = 0;                        // sideways draught from a waving hand, -1..1
let gust = 0;                        // fanning stokes the fire for a moment
let flash = 0;                       // a pop lights the room for an instant
let roar, wind;                      // continuous sounds: the fire, the draught
let crackleIn = 0.5, popIn = -1;
let flameDebt = 0, emberDebt = 0, smokeDebt = 0;
let shownMood = '', shownCount = -1;

function setup() {
  pixelDensity(1);
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  roar = Lab.sound.hiss(320);
  wind = Lab.sound.hiss(2400);

  buildSprites();
  layout();
  placeLog(true);
  placeLog(true);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  layout();
  for (const log of logs) buildLog(log);
}

// ------------------------------------------------------------------ painted once
function offscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** A repeatable random stream, so the brickwork and each log look the same after a resize. */
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function radialSprite(size, stops) {
  const c = offscreen(size, size), g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function buildSprites() {
  glowSprite = radialSprite(128, [[0, 'rgba(255,170,80,1)'], [0.4, 'rgba(255,110,30,0.45)'], [1, 'rgba(255,80,0,0)']]);
  smokeSprite = radialSprite(64, [[0, 'rgba(92,84,78,1)'], [1, 'rgba(92,84,78,0)']]);
  shadowSprite = radialSprite(64, [[0, 'rgba(0,0,0,0.8)'], [0.6, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]);
  flameSprites = [
    radialSprite(64, [[0, 'rgba(230,70,10,0.7)'], [0.6, 'rgba(160,25,0,0.35)'], [1, 'rgba(90,0,0,0)']]),        // dying
    radialSprite(64, [[0, 'rgba(255,190,70,0.9)'], [0.5, 'rgba(255,110,20,0.55)'], [1, 'rgba(220,40,0,0)']]),   // orange
    radialSprite(64, [[0, 'rgba(255,250,220,1)'], [0.35, 'rgba(255,200,80,0.8)'], [1, 'rgba(255,120,0,0)']])    // fresh
  ];
  // Tongue colours, base (0) to tip (-1) of a shape one unit tall. The transform stretches them.
  const ramp = stops => {
    const grad = ctx.createLinearGradient(0, 0, 0, -1);
    for (const [at, colour] of stops) grad.addColorStop(at, colour);
    return grad;
  };
  gradOuter = ramp([[0, 'rgba(255,90,10,0.42)'], [0.5, 'rgba(230,50,5,0.26)'], [1, 'rgba(160,20,0,0)']]);
  gradMid = ramp([[0, 'rgba(255,170,40,0.5)'], [0.6, 'rgba(255,110,15,0.28)'], [1, 'rgba(255,60,0,0)']]);
  gradCore = ramp([[0, 'rgba(255,240,190,0.5)'], [0.5, 'rgba(255,205,90,0.3)'], [1, 'rgba(255,160,30,0)']]);
}

/** Size the fireplace to the screen, then repaint everything that depends on it. */
function layout() {
  const W = width, H = height;
  const fw = Math.min(W * 0.86, H * 1.25), fh = Math.min(H * 0.64, fw * 0.7);
  const top = (H - fh) / 2 + H * 0.01, u = fw / 900, pier = fw * 0.13;
  G = {
    u, fw, fh, cx: W / 2, left: W / 2 - fw / 2, right: W / 2 + fw / 2, top,
    mantleH: fh * 0.075, hearthY: top + fh,
    boxL: W / 2 - fw / 2 + pier, boxR: W / 2 + fw / 2 - pier, boxT: top + fh * 0.185, boxB: top + fh,
    fireY: top + fh - 27 * u
  };
  buildRoom();
  buildFront();
}

function bricks(g, x0, y0, x1, y1, bw, bh, rgb, vary, mortar, r) {
  g.save();
  g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
  g.fillStyle = mortar;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  const gap = Math.max(1.5, bh * 0.12);
  let row = 0;
  for (let y = y0; y < y1; y += bh + gap, row++) {
    for (let x = x0 - (row % 2 ? bw / 2 : 0); x < x1; x += bw + gap) {
      const v = (r() - 0.5) * 2 * vary, d = r() < 0.08 ? -30 : 0;   // now and then an over-fired dark brick
      g.fillStyle = `rgb(${(rgb[0] + v + d) | 0},${(rgb[1] + v * 0.5 + d * 0.5) | 0},${(rgb[2] + v * 0.4 + d * 0.4) | 0})`;
      g.fillRect(x, y, bw, bh);
      g.fillStyle = 'rgba(255,230,200,0.1)';
      g.fillRect(x, y, bw, Math.max(1, bh * 0.12));
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(x, y + bh * 0.86, bw, bh * 0.14);
      for (let k = 0; k < 5; k++) {
        g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,220,190,0.1)';
        g.fillRect(x + r() * bw, y + r() * bh, 1.5, 1.5);
      }
    }
  }
  g.restore();
}

function poly(g, pts, colour) {
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.fill();
}

/** The whole fireplace at full firelight. Each frame dims it with a black wash. */
function buildRoom() {
  const { u, fw, fh, cx, left, right, top, mantleH, hearthY, boxL, boxR, boxT, boxB } = G;
  room = offscreen(width, height);
  const g = room.getContext('2d'), r = rng(7);
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);

  // firebox: a back wall set in from the opening, with slanted sides and top for depth
  const inX = (boxR - boxL) * 0.14, inT = (boxB - boxT) * 0.1;
  bricks(g, boxL + inX, boxT + inT, boxR - inX, boxB, 44 * u, 20 * u, [64, 44, 35], 10, '#140c09', r);
  poly(g, [boxL, boxT, boxL + inX, boxT + inT, boxL + inX, boxB, boxL, boxB], '#2a1a14');
  poly(g, [boxR, boxT, boxR - inX, boxT + inT, boxR - inX, boxB, boxR, boxB], '#2a1a14');
  poly(g, [boxL, boxT, boxR, boxT, boxR - inX, boxT + inT, boxL + inX, boxT + inT], '#170e0a');
  const soot = g.createLinearGradient(0, boxT, 0, boxT + (boxB - boxT) * 0.7);
  soot.addColorStop(0, 'rgba(0,0,0,0.8)');
  soot.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = soot;
  g.fillRect(boxL, boxT, boxR - boxL, boxB - boxT);

  // ash bed
  g.fillStyle = '#35302c';
  g.beginPath(); g.ellipse(cx, boxB - 5 * u, (boxR - boxL) * 0.4, 15 * u, 0, 0, TAU); g.fill();
  for (let i = 0; i < 140; i++) {
    const a = r() * TAU, d = Math.sqrt(r());
    g.fillStyle = r() < 0.5 ? 'rgba(150,140,130,0.35)' : 'rgba(10,8,7,0.5)';
    g.fillRect(cx + Math.cos(a) * d * (boxR - boxL) * 0.38, boxB - 5 * u + Math.sin(a) * d * 12 * u, 2 * u, 1.5 * u);
  }

  // surround: two brick piers and a course of upright bricks over the opening
  bricks(g, left, top + mantleH, boxL, hearthY, 46 * u, 20 * u, [146, 72, 50], 26, '#3a2c25', r);
  bricks(g, boxR, top + mantleH, right, hearthY, 46 * u, 20 * u, [146, 72, 50], 26, '#3a2c25', r);
  bricks(g, boxL, top + mantleH, boxR, boxT, 21 * u, (boxT - top - mantleH) * 1.2, [152, 76, 52], 22, '#3a2c25', r);
  // the opening's edges fall into shadow
  const lip = g.createLinearGradient(0, boxT, 0, boxT + 26 * u);
  lip.addColorStop(0, 'rgba(0,0,0,0.75)');
  lip.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lip;
  g.fillRect(boxL, boxT, boxR - boxL, 26 * u);

  // mantle: a beam with grain, a lit top edge and a shadow under it
  const mL = left - fw * 0.04, mW = fw * 1.08;
  const wood = g.createLinearGradient(0, top, 0, top + mantleH);
  wood.addColorStop(0, '#6a4830');
  wood.addColorStop(1, '#3a2513');
  g.fillStyle = wood;
  g.fillRect(mL, top, mW, mantleH);
  g.lineWidth = Math.max(1, u);
  for (let i = 0; i < 34; i++) {
    const y = top + r() * mantleH, x = mL + r() * mW * 0.8, len = (60 + r() * 240) * u;
    g.strokeStyle = r() < 0.5 ? 'rgba(20,10,4,0.35)' : 'rgba(190,140,90,0.16)';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len / 2, y + (r() - 0.5) * 5 * u, x + len, y); g.stroke();
  }
  g.fillStyle = 'rgba(255,225,180,0.22)';
  g.fillRect(mL, top, mW, Math.max(1.5, 3 * u));
  const under = g.createLinearGradient(0, top + mantleH, 0, top + mantleH + 18 * u);
  under.addColorStop(0, 'rgba(0,0,0,0.6)');
  under.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = under;
  g.fillRect(left, top + mantleH, fw, 18 * u);

  // hearth: a stone slab, wider than the surround
  const hL = left - fw * 0.06, hW = fw * 1.12, hH = fh * 0.05;
  g.fillStyle = '#5a5049';
  g.fillRect(hL, hearthY, hW, hH);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.2)' : 'rgba(255,240,220,0.09)';
    g.fillRect(hL + r() * hW, hearthY + r() * hH, 2 * u, 1.5 * u);
  }
  g.fillStyle = 'rgba(255,235,205,0.25)';
  g.fillRect(hL, hearthY, hW, Math.max(1.5, 3 * u));
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(hL, hearthY + hH * 0.7, hW, hH * 0.3);

  // firelight: everything is tinted and dimmed by its distance from the fire
  const fy = G.fireY - fh * 0.18;
  const light = g.createRadialGradient(cx, fy, 20 * u, cx, fy, fw * 0.8);
  light.addColorStop(0, '#fff1d8');
  light.addColorStop(0.25, '#ffb872');
  light.addColorStop(0.6, '#8a3d18');
  light.addColorStop(1, '#120603');
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = light;
  g.fillRect(0, 0, width, height);
  g.globalCompositeOperation = 'source-over';
}

/** Two iron andirons that stand in front of the fire, rim-lit on the side that faces it. */
function buildFront() {
  const { u, fw, cx, boxL, boxR } = G, h = 96 * u;
  front = offscreen(boxR - boxL, h);
  const g = front.getContext('2d'), base = h - 2 * u;
  for (let side = -1; side <= 1; side += 2) {
    const x = cx - boxL + side * fw * 0.19, w = 8 * u, postTop = base - 62 * u;
    g.fillStyle = '#0d0a09';
    g.fillRect(x - w / 2, postTop, w, 62 * u);
    g.beginPath(); g.arc(x, postTop - 5 * u, 8 * u, 0, TAU); g.fill();
    g.lineCap = 'round';
    g.strokeStyle = '#0d0a09';
    g.lineWidth = 6 * u;
    g.beginPath();
    g.moveTo(x - 15 * u, base); g.quadraticCurveTo(x - 12 * u, base - 16 * u, x, base - 18 * u);
    g.quadraticCurveTo(x + 12 * u, base - 16 * u, x + 15 * u, base);
    g.stroke();
    g.strokeStyle = 'rgba(255,150,60,0.6)';
    g.lineWidth = Math.max(1, 1.5 * u);
    g.beginPath(); g.moveTo(x - side * w / 2, postTop + 2 * u); g.lineTo(x - side * w / 2, base - 20 * u); g.stroke();
    g.beginPath(); g.arc(x, postTop - 5 * u, 7 * u, side > 0 ? 2.2 : -0.9, side > 0 ? 4.1 : 0.9); g.stroke();
  }
}

function roundedBar(g, w, h) {
  const r = h * 0.42;
  g.beginPath();
  g.moveTo(-w / 2 + r, -h / 2);
  g.lineTo(w / 2 - r, -h / 2); g.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  g.lineTo(w / 2, h / 2 - r); g.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  g.lineTo(-w / 2 + r, h / 2); g.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  g.lineTo(-w / 2, -h / 2 + r); g.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  g.closePath();
}

/** Paint a log twice: its charred bark, and the glowing cracks that are added on top as it heats. */
function buildLog(log) {
  const u = G.u, w = log.w * u, h = log.h * u, pad = Math.ceil(h * 0.8), r = rng(log.seed);
  log.sprite = offscreen(w + pad * 2, h + pad * 2);
  let g = log.sprite.getContext('2d');
  g.translate(pad + w / 2, pad + h / 2);

  const bark = g.createLinearGradient(0, -h / 2, 0, h / 2);
  bark.addColorStop(0, '#4f321e');
  bark.addColorStop(0.5, '#2e1c10');
  bark.addColorStop(1, '#150c07');
  roundedBar(g, w, h);
  g.fillStyle = bark;
  g.fill();
  g.save();
  roundedBar(g, w, h);
  g.clip();
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {                              // bark ridges run along the grain
    const x = (r() - 0.5) * w, y = (r() - 0.5) * h, len = (6 + r() * 22) * u;
    g.strokeStyle = r() < 0.3 ? 'rgba(125,86,52,0.35)' : 'rgba(8,4,2,0.5)';
    g.lineWidth = (0.8 + r() * 1.6) * u;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (r() - 0.5) * 3 * u); g.stroke();
  }
  g.fillStyle = 'rgba(5,3,2,0.55)';
  for (let i = 0; i < 9; i++) {                               // charred patches, mostly underneath
    g.beginPath(); g.ellipse((r() - 0.5) * w, h * 0.22 + (r() - 0.5) * h * 0.4, (10 + r() * 26) * u, (4 + r() * 7) * u, 0, 0, TAU); g.fill();
  }
  g.restore();
  // the sawn end: pale wood with growth rings
  g.fillStyle = '#7d5834';
  g.beginPath(); g.ellipse(w / 2, 0, h * 0.26, h / 2, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(40,24,12,0.5)';
  g.lineWidth = Math.max(1, u);
  for (let k = 1; k < 4; k++) { g.beginPath(); g.ellipse(w / 2, 0, h * 0.26 * k / 4, h / 2 * k / 4, 0, 0, TAU); g.stroke(); }
  g.fillStyle = '#1a0f08';
  g.beginPath(); g.ellipse(-w / 2, 0, h * 0.2, h / 2, 0, 0, TAU); g.fill();

  log.cracks = offscreen(w + pad * 2, h + pad * 2);
  g = log.cracks.getContext('2d');
  g.translate(pad + w / 2, pad + h / 2);
  g.fillStyle = 'rgba(255,80,0,0.3)';
  for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse((r() - 0.5) * w * 0.8, h * 0.3, (18 + r() * 26) * u, h * 0.3, 0, 0, TAU); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let k = 0; k < 6; k++) {
    const pts = [];
    let x = (r() - 0.5) * w * 0.8, y = (r() - 0.5) * h * 0.6;
    for (let s = 0, n = 3 + Math.floor(r() * 4); s < n; s++) {
      pts.push(x, y);
      x += (8 + r() * 14) * u; y += (r() - 0.5) * h * 0.35;
    }
    for (let pass = 0; pass < 2; pass++) {                    // a wide dull glow, then a thin bright line
      g.strokeStyle = pass ? 'rgba(255,205,100,0.95)' : 'rgba(255,90,10,0.5)';
      g.lineWidth = (pass ? 1.3 : 4.5) * u;
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      g.stroke();
    }
  }
}

// ------------------------------------------------------------------ controls
/** Put a log in the next slot of the pile. A full pile burns its oldest log away to make room. */
function placeLog(settled) {
  const slot = nextSlot, spot = SLOTS[slot];
  nextSlot = (nextSlot + 1) % MAX_LOGS;
  if (logs[slot]) burst(logX(logs[slot]), logY(logs[slot]), 8);           // the old one collapses in sparks
  const log = {
    ox: spot.ox + random(-10, 10), oy: spot.oy, angle: spot.angle + random(-0.04, 0.04),
    w: random(200, 236), h: random(38, 46), seed: Math.floor(random(1, 1e9)),
    heat: settled ? 1 : 0,          // how well it has caught, 0..1
    fall: settled ? 0 : 1,          // 1 = just dropped from above, 0 = resting on the pile
    sprite: null, cracks: null
  };
  buildLog(log);
  logs[slot] = log;
}

function addLog() {
  placeLog(false);
  target = Math.min(1, target + 0.08);
}

function setFlameSize(size) { target = SIZES[size]; }

function logX(log) { return G.cx + log.ox * G.u; }
function logY(log) { return G.fireY - log.oy * G.u; }

function showStatus() {
  const mood = target < 0.45 ? 'low' : target < 0.8 ? 'medium' : 'high';
  const count = logs.filter(Boolean).length;
  if (mood === shownMood && count === shownCount) return;      // only touch the page when it changes
  shownMood = mood; shownCount = count;
  for (const size in SIZES) {
    const btn = document.getElementById('flame-' + size);
    if (btn) btn.classList.toggle('active', size === mood);
  }
  const status = document.getElementById('fire-status');
  if (status) status.textContent = MOODS[mood] + ', ' + count + (count === 1 ? ' log' : ' logs');
}

function readHands(dt) {
  for (const hand of Lab.hands) {
    if (hand.pinchStart) addLog();
    // A real hand's height sets the fire. The mouse does not, so it can reach the buttons.
    if (!hand.mouse) target = constrain(map(hand.palm.y, height * 0.8, height * 0.2, 0.2, 1), 0.2, 1);
    if (Math.abs(hand.vel.x) > 420) {
      const push = constrain(hand.vel.x / 1600, -1, 1);
      if (Math.abs(push) > Math.abs(blow)) blow = push;
      gust = Math.min(1, gust + Math.abs(push) * dt * 4);
    }
  }
  blow *= Math.exp(-dt * 2.5);
  gust *= Math.exp(-dt * 0.9);
}

// ------------------------------------------------------------------ particles
function spawnFlame(heat) {
  const u = G.u, t = tongues[Math.floor(Math.random() * tongueCount)], p = flames[flameCursor];
  flameCursor = (flameCursor + 1) % MAX_FLAMES;
  p.x = t.x + (Math.random() - 0.5) * t.w * 0.5;
  p.y = t.y - (0.2 + Math.random() * 0.5) * t.h;
  p.vx = (Math.random() - 0.5) * 30 * u + blow * 160 * u;
  p.vy = -(60 + Math.random() * 150 * heat) * u;
  p.size = (30 + Math.random() * 46 * heat) * u;
  p.max = p.life = 0.45 + Math.random() * 0.45;
}

function spawnEmber(x, y, vx, vy, grav, life) {
  const p = embers[emberCursor];
  emberCursor = (emberCursor + 1) % MAX_EMBERS;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.grav = grav; p.max = p.life = life; p.seed = Math.random() * 100;
}

/** Sparks thrown outward that fall back: a pop, a log landing, a log collapsing. */
function burst(x, y, n) {
  const u = G.u;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = (120 + Math.random() * 260) * u;
    spawnEmber(x, y, Math.cos(a) * v, Math.sin(a) * v, 520 * u, 0.6 + Math.random() * 0.7);
  }
  flash = Math.min(0.3, flash + 0.04 * n);
}

function spawnSmoke() {
  const u = G.u, p = smoke[smokeCursor];
  smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
  p.x = G.cx + (Math.random() - 0.5) * 120 * u;
  p.y = G.fireY - (170 + Math.random() * 90) * u;
  p.vx = (Math.random() - 0.5) * 14 * u; p.vy = -(18 + Math.random() * 20) * u;
  p.size = (50 + Math.random() * 30) * u;
  p.max = p.life = 3 + Math.random() * 1.5;
}

function drawSmoke(dt) {
  const u = G.u;
  for (let i = 0; i < MAX_SMOKE; i++) {
    const p = smoke[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    p.x += (p.vx + blow * 40 * u) * dt; p.y += p.vy * dt; p.size += 22 * u * dt;
    // fade out before the lintel: smoke goes up the flue, not across the brickwork
    const k = p.life / p.max, fade = constrain((p.y - p.size * 0.3 - G.boxT) / (60 * u), 0, 1);
    ctx.globalAlpha = 0.09 * Math.sin(k * Math.PI) * fade;
    ctx.drawImage(smokeSprite, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawFlames(dt) {
  const u = G.u;
  for (let i = 0; i < MAX_FLAMES; i++) {
    const p = flames[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vy -= 260 * u * dt;                                   // hot gas accelerates upward
    p.vx += ((Math.random() - 0.5) * 240 * u + blow * 420 * u) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const k = Math.max(0, p.life / p.max), s = p.size * (0.45 + 0.55 * k);
    ctx.globalAlpha = Math.min(1, k * 1.6) * 0.8;
    ctx.drawImage(flameSprites[k > 0.6 ? 2 : k > 0.3 ? 1 : 0], p.x - s / 2, p.y - s * 0.7, s, s * 1.4);
  }
  ctx.globalAlpha = 1;
}

function drawEmbers(dt, t) {
  const u = G.u, core = Math.max(1.5, 2.2 * u), halo = 14 * u;
  ctx.fillStyle = '#ffe0a8';
  for (let i = 0; i < MAX_EMBERS; i++) {
    const p = embers[i];
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vy += p.grav * dt;
    p.x += (p.vx + Math.sin(t * 5 + p.seed) * 22 * u + blow * 120 * u) * dt;
    p.y += p.vy * dt;
    if (p.y > G.hearthY) { p.life = 0; continue; }          // landed on the hearth
    const k = p.life / p.max, wink = Math.sin(t * 19 + p.seed * 7) > 0 ? 1 : 0.6;
    ctx.globalAlpha = k * 0.5 * wink;
    ctx.drawImage(glowSprite, p.x - halo / 2, p.y - halo / 2, halo, halo);
    ctx.globalAlpha = Math.min(1, k * 2) * wink;
    ctx.fillRect(p.x - core / 2, p.y - core / 2, core, core);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ fire
/** One flame shape: three nested layers, red outside to near white at the heart. */
function drawTongue(x, y, w, h, sway, lean) {
  for (let layer = 0; layer < 3; layer++) {
    // inner layers are smaller and lag the outer one, so the heart of the flame moves inside it
    const k = layer === 0 ? 1 : layer === 1 ? 0.68 : 0.4, tip = lean * (1 - layer * 0.3);
    ctx.setTransform(w * k, 0, 0, h * k, x, y);
    ctx.fillStyle = layer === 0 ? gradOuter : layer === 1 ? gradMid : gradCore;
    ctx.beginPath();
    ctx.moveTo(-0.5, 0);
    ctx.bezierCurveTo(-0.62, -0.3, -0.18 + sway, -0.62, tip, -1);
    ctx.bezierCurveTo(0.22 + sway, -0.6, 0.6, -0.28, 0.5, 0);
    ctx.quadraticCurveTo(0, 0.16, -0.5, 0);
    ctx.fill();
  }
}

/** Work out this frame's tongues: two along each burning log and a tall one in the middle. */
function poseTongues(heat, t) {
  const u = G.u, boxH = G.boxB - G.boxT;
  let n = 0, caught = 0, lit = 0;
  for (const log of logs) {
    if (!log || log.fall > 0) continue;
    caught += log.heat; lit++;
    for (let side = -1; side <= 1; side += 2) {
      const tg = tongues[n++], along = side * log.w * u * 0.2, flick = noise(t * 1.7 + log.seed % 97 + side * 31);
      tg.x = logX(log) + Math.cos(log.angle) * along;
      tg.y = logY(log) + Math.sin(log.angle) * along - log.h * u * 0.2;
      tg.w = (54 + 58 * heat) * u * (0.6 + 0.4 * log.heat);
      tg.h = (0.16 + 0.36 * heat) * boxH * (0.7 + 0.55 * flick) * log.heat * (0.85 + log.oy * 0.003);
    }
  }
  if (lit) {
    const tg = tongues[n++], flick = noise(t * 1.3 + 500);
    tg.x = G.cx; tg.y = G.fireY - 30 * u;
    tg.w = (84 + 84 * heat) * u;
    tg.h = (0.2 + 0.46 * heat) * boxH * (0.75 + 0.5 * flick) * (caught / lit);
  }
  tongueCount = n;
}

// ------------------------------------------------------------------ sound
function fireSounds(dt, heat) {
  roar.level(0.025 + 0.08 * heat);                           // the steady body of the fire
  wind.level(Math.abs(blow) * 0.06);                         // air rushing when you fan it

  crackleIn -= dt;
  if (crackleIn <= 0) {
    crackleIn = 0.17 + Math.random() * 0.67 / Math.max(0.25, heat);
    const log = logs[Math.floor(Math.random() * logs.length)];
    if (heat > 0.15 && log && log.fall <= 0) {
      // every crackle you hear is a spark you can see leave that log
      Lab.sound.noise(0.025 + Math.random() * 0.035, 0.04 + Math.random() * 0.06, 1200 + Math.random() * 2000, 2);
      const u = G.u;
      spawnEmber(logX(log) + (Math.random() - 0.5) * log.w * u * 0.7, logY(log) - log.h * u * 0.3,
        (Math.random() - 0.5) * 60 * u, -(110 + Math.random() * 120) * u, -20 * u, 1.2 + Math.random());
      if (Math.random() < 0.15 * heat) popIn = Math.random() * 0.2;
    }
  }
  if (popIn >= 0 && (popIn -= dt) < 0) {
    const log = logs[Math.floor(Math.random() * logs.length)];
    if (log && log.fall <= 0) {
      const pitch = 800 + Math.random() * 400;
      Lab.sound.tone(pitch, 0.07, 'sine', 0.08, 100);        // a knot bursting
      burst(logX(log), logY(log) - log.h * G.u * 0.3, 5);
    }
  }
}

// ------------------------------------------------------------------ frame
function draw() {
  const dt = Math.min(0.033, deltaTime / 1000), t = millis() / 1000, u = G.u;
  ctx = drawingContext;
  Lab.update(width, height);
  readHands(dt);
  showStatus();

  intensity += (target - intensity) * Math.min(1, dt * 3);
  flash *= Math.exp(-dt * 7);
  const heat = Math.min(1.15, intensity + gust * 0.25);
  const flicker = 0.78 + 0.22 * noise(t * 3.1) + flash;
  const level = constrain(0.22 + 0.78 * heat * flicker, 0, 1);

  // the room, lit as brightly as the fire burns
  ctx.globalAlpha = 1;
  ctx.drawImage(room, 0, 0);
  ctx.fillStyle = '#000';
  ctx.globalAlpha = (1 - level) * 0.82;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  smokeDebt += dt * 1.3 * heat;
  while (smokeDebt >= 1) { smokeDebt--; spawnSmoke(); }
  drawSmoke(dt);

  // logs: a new one falls in, lands with a thud and sparks, then slowly catches
  for (const log of logs) {
    if (!log) continue;
    if (log.fall > 0) {
      log.fall -= dt * 3.2;
      if (log.fall <= 0) {
        log.fall = 0;
        Lab.sound.tone(190, 0.3, 'triangle', 0.12, 60);
        Lab.sound.noise(0.12, 0.08, 180, 1);
        burst(logX(log), logY(log), 7);
      }
    } else if (log.heat < 1) log.heat = Math.min(1, log.heat + dt * 0.35);
    const x = logX(log), y = logY(log) - log.fall * log.fall * 300 * u;
    const w = log.w * u, h = log.h * u, c = Math.cos(log.angle), s = Math.sin(log.angle);
    ctx.globalAlpha = 1 - log.fall;
    ctx.drawImage(shadowSprite, x - w * 0.6, logY(log) + h * 0.15, w * 1.2, h * 0.9);
    ctx.globalAlpha = 1;
    ctx.setTransform(c, s, -s, c, x, y);
    ctx.drawImage(log.sprite, -log.sprite.width / 2, -log.sprite.height / 2);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // everything that gives off light adds to what is under it
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, 0.22 * heat * flicker);
  ctx.drawImage(glowSprite, G.cx - G.fw * 0.375, G.fireY - G.fh * 0.56, G.fw * 0.75, G.fh * 0.8);
  ctx.globalAlpha = Math.min(1, 0.35 * heat * flicker);
  ctx.drawImage(glowSprite, G.cx - G.fw * 0.45, G.hearthY - 24 * u, G.fw * 0.9, 60 * u);   // on the hearth stone
  for (const log of logs) {
    if (!log || log.fall > 0) continue;
    const c = Math.cos(log.angle), s = Math.sin(log.angle);
    ctx.globalAlpha = Math.min(1, log.heat * (0.45 + 0.55 * heat) * (0.7 + 0.3 * noise(t * 2 + log.seed % 89)));
    ctx.setTransform(c, s, -s, c, logX(log), logY(log));
    ctx.drawImage(log.cracks, -log.cracks.width / 2, -log.cracks.height / 2);
  }
  ctx.globalAlpha = 1;

  poseTongues(heat, t);
  for (let i = 0; i < tongueCount; i++) {
    const tg = tongues[i];
    if (tg.h < 2) continue;
    drawTongue(tg.x, tg.y, tg.w, tg.h, (noise(t * 1.1 + i * 17) - 0.5) * 0.5 + blow * 0.5, (noise(t * 0.9 + i * 29) - 0.5) * 1.2 + blow * 1.6);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  if (tongueCount) {
    flameDebt += dt * (20 + 70 * heat);
    while (flameDebt >= 1) { flameDebt--; spawnFlame(heat); }
  }
  drawFlames(dt);
  emberDebt += dt * gust * 10;                                // fanning throws extra sparks
  while (emberDebt >= 1) {
    emberDebt--;
    spawnEmber(G.cx + (Math.random() - 0.5) * 160 * u, G.fireY - 30 * u, blow * 200 * u, -(120 + Math.random() * 160) * u, -20 * u, 1 + Math.random());
  }
  drawEmbers(dt, t);
  ctx.globalCompositeOperation = 'source-over';

  ctx.drawImage(front, G.boxL, G.hearthY - front.height + 2 * u);
  fireSounds(dt, heat);
  Lab.drawHands(ctx, 'rgba(255,205,130,0.75)');
}

function keyPressed() {
  if (key === '1') setFlameSize('low');
  else if (key === '2') setFlameSize('medium');
  else if (key === '3') setFlameSize('high');
  else if (key === 'l' || key === 'L') addLog();
}
