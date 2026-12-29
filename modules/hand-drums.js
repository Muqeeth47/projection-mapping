/**
 * HAND DRUMS: a beat pad on the wall.
 *
 *   Fingertip into a pad    plays it; all ten fingertips count
 *   Mouse                   click a pad
 *   Keys 1 to 9             play the pads in order
 *
 * Every drum is built from the shared synth (Lab.sound.tone and Lab.sound.noise).
 * Camera and tracking come from the shared engine in core/.
 */

const PAD_COLORS = [
  '#ef4444', '#f97316', '#fbbf24',
  '#10b981', '#06b6d4', '#3b82f6',
  '#8b5cf6', '#ec4899', '#f43f5e'
];
const TIPS = [4, 8, 12, 16, 20];
const HIT_COOLDOWN = 0.1;         // seconds a fingertip waits before it can hit again

const KIT_LABELS = {
  classic: ['Kick', 'Snare', 'Hi-hat', 'High tom', 'Low tom', 'Crash', 'Clap', 'Rim', 'Cowbell'],
  electronic: ['Bass', 'Snap', 'Tick', 'Zap', 'Bleep', 'Buzz', 'Pop', 'Chirp', 'Drop'],
  lofi: ['Thud', 'Brush', 'Tap', 'Knock', 'Shaker', 'Click', 'Bump', 'Swish', 'Ping']
};

let pads = [];
let padRGB = [];                  // PAD_COLORS as [r, g, b], worked out once
let currentKit = 'classic';
let gridLayout = '3x3';           // '3x3', '2x4', '4x2'
let totalHits = 0;
let shownHits = -1;

const fingerStates = new Map();   // 'handId_tip' -> { wasIn: pad index, cooldown: seconds }
let particles = [];
let ripples = [];

// ------------------------------------------------------------------ setup
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  padRGB = PAD_COLORS.map(hexColour => { const c = color(hexColour); return [red(c), green(c), blue(c)]; });
  buildPadGrid();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  buildPadGrid();
}

function buildPadGrid() {
  pads = [];
  let cols, rows;
  if (gridLayout === '3x3') { cols = 3; rows = 3; }
  else if (gridLayout === '2x4') { cols = 4; rows = 2; }
  else { cols = 2; rows = 4; }

  const margin = 30, gap = 12;
  const totalW = width - margin * 2;
  const totalH = height - margin * 2 - 80;            // room for the toolbar and badge
  const padW = (totalW - gap * (cols - 1)) / cols;
  const padH = (totalH - gap * (rows - 1)) / rows;
  const labels = KIT_LABELS[currentKit] || KIT_LABELS.classic;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (idx >= 9) break;
      pads.push({
        x: margin + c * (padW + gap),
        y: margin + 50 + r * (padH + gap),
        w: padW, h: padH,
        rgb: padRGB[idx % padRGB.length],
        label: labels[idx] || 'Pad ' + (idx + 1),
        index: idx,
        hitAnim: 0,                                   // 1 on a hit, fades to 0
        lastHitTime: 0
      });
    }
  }
}

// ------------------------------------------------------------------ frame
function draw() {
  const dt = Math.min(0.05, deltaTime / 1000), k = dt * 60;   // k: old per-frame speeds at 60 fps
  Lab.update(width, height);
  background(8, 8, 15);

  renderPads(k);
  processHands(dt);
  renderFingerCursors();
  updateParticles(k);
  renderParticles();
  updateRipples(k);
  renderRipples();
  showStatus();
}

function renderPads(k) {
  push();
  textAlign(CENTER, CENTER);
  for (const pad of pads) {
    pad.hitAnim *= Math.pow(0.92, k);
    const [r, g, b] = pad.rgb, hit = pad.hitAnim;

    // glow on a hit: two wide soft strokes
    if (hit > 0.05) {
      noFill();
      stroke(r, g, b, hit * 30);
      strokeWeight(26 + hit * 20);
      rect(pad.x, pad.y, pad.w, pad.h, 16);
      stroke(r, g, b, hit * 55);
      strokeWeight(12 + hit * 8);
      rect(pad.x, pad.y, pad.w, pad.h, 16);
    }

    fill(r, g, b, (0.15 + hit * 0.6) * 255);
    stroke(r, g, b, (0.3 + hit * 0.7) * 255);
    strokeWeight(2 + hit * 2);
    rect(pad.x, pad.y, pad.w, pad.h, 16);

    if (hit > 0.1) {                                  // an outline that swells with the hit
      const grow = 1 + hit * 0.05, sw = pad.w * grow, sh = pad.h * grow;
      noFill();
      stroke(r, g, b, hit * 150);
      strokeWeight(3);
      rect(pad.x + pad.w / 2 - sw / 2, pad.y + pad.h / 2 - sh / 2, sw, sh, 18);
    }

    noStroke();
    fill(r, g, b, (0.5 + hit * 0.5) * 255);
    textFont('Fredoka');
    textSize(Math.min(pad.w * 0.15, 22));
    text(pad.label, pad.x + pad.w / 2, pad.y + pad.h / 2);

    fill(255, 255, 255, 30);                          // the key that plays this pad
    textSize(12);
    text(pad.index + 1, pad.x + pad.w - 16, pad.y + 16);
  }
  pop();
}

// ------------------------------------------------------------------ hands
function padAt(x, y) {
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return i;
  }
  return -1;
}

function processHands(dt) {
  const active = new Set();

  for (const hand of Lab.hands) {
    if (hand.mouse) {                                 // the mouse plays a pad with a click
      if (hand.pinchStart) {
        const i = padAt(hand.pinchPoint.x, hand.pinchPoint.y);
        if (i >= 0) triggerPad(i, hand.pinchPoint.x, hand.pinchPoint.y);
      }
      continue;
    }
    for (const tip of TIPS) {
      const p = hand.pts[tip], id = hand.id + '_' + tip;
      active.add(id);
      let state = fingerStates.get(id);
      if (!state) fingerStates.set(id, state = { wasIn: -1, cooldown: 0 });
      if (state.cooldown > 0) { state.cooldown -= dt; continue; }

      const hitPad = padAt(p.x, p.y);
      if (hitPad >= 0 && state.wasIn !== hitPad) {    // the tip just crossed into this pad
        triggerPad(hitPad, p.x, p.y);
        state.cooldown = HIT_COOLDOWN;
      }
      state.wasIn = hitPad;
    }
  }

  for (const id of fingerStates.keys()) if (!active.has(id)) fingerStates.delete(id);
}

function triggerPad(index, hitX, hitY) {
  const pad = pads[index];
  if (!pad) return;

  const now = millis();
  if (now - pad.lastHitTime < 80) return;
  pad.lastHitTime = now;
  pad.hitAnim = 1;
  totalHits++;
  playDrumSound(index);

  const x = hitX || pad.x + pad.w / 2, y = hitY || pad.y + pad.h / 2, [r, g, b] = pad.rgb;
  const count = Lab.fx.scaled(12, 5);
  for (let i = 0; i < count; i++) {
    const angle = random(TWO_PI), speed = random(2, 8);
    particles.push({ x, y, vx: cos(angle) * speed, vy: sin(angle) * speed, r, g, b, life: 1, size: random(3, 7) });
  }
  ripples.push({ x, y, radius: 10, maxRadius: Math.max(pad.w, pad.h) * 0.8, r, g, b, life: 1 });
}

function renderFingerCursors() {
  push();
  for (const hand of Lab.hands) {
    if (hand.mouse) {
      noFill();
      stroke(255, 255, 255, 150);
      strokeWeight(2);
      circle(hand.pinchPoint.x, hand.pinchPoint.y, hand.pinch ? 12 : 20);
      continue;
    }
    noStroke();
    for (const tip of TIPS) {
      const p = hand.pts[tip];
      fill(255, 255, 255, 120);
      circle(p.x, p.y, 10);
      fill(255, 255, 255, 200);
      circle(p.x, p.y, 4);
    }
  }
  pop();
}

// ------------------------------------------------------------------ particles and ripples
function updateParticles(k) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * k; p.y += p.vy * k;
    p.vy += 0.1 * k;
    p.life -= 0.025 * k;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function renderParticles() {
  push();
  noStroke();
  for (const p of particles) {
    fill(p.r, p.g, p.b, p.life * 220);
    circle(p.x, p.y, p.size * p.life);
  }
  pop();
}

function updateRipples(k) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const rp = ripples[i];
    rp.radius += (rp.maxRadius - rp.radius) * (1 - Math.pow(0.9, k));
    rp.life -= 0.04 * k;
    if (rp.life <= 0) ripples.splice(i, 1);
  }
}

function renderRipples() {
  push();
  noFill();
  for (const rp of ripples) {
    stroke(rp.r, rp.g, rp.b, rp.life * 120);
    strokeWeight(2 + rp.life * 3);
    circle(rp.x, rp.y, rp.radius * 2);
  }
  pop();
}

// ------------------------------------------------------------------ controls
function setKit(kit) {
  if (!KITS[kit]) return;
  currentKit = kit;
  for (const name in KITS) {
    const btn = document.getElementById('kit-' + name);
    if (btn) btn.classList.toggle('active', name === kit);
  }
  buildPadGrid();
}

function toggleLayout() {
  if (gridLayout === '3x3') gridLayout = '2x4';
  else if (gridLayout === '2x4') gridLayout = '4x2';
  else gridLayout = '3x3';
  buildPadGrid();
}

function keyPressed() {
  const num = parseInt(key, 10);
  if (num >= 1 && num <= 9) triggerPad(num - 1);
}

function showStatus() {
  if (totalHits === shownHits) return;                // only touch the page when it changes
  shownHits = totalHits;
  const el = document.getElementById('hits-count');
  if (el) el.textContent = totalHits + (totalHits === 1 ? ' hit' : ' hits');
}

// ------------------------------------------------------------------ sound
const tone = (freq, dur, type, vol, slideTo) => Lab.sound.tone(freq, dur, type, vol, slideTo);
const hiss = (dur, vol, freq, q) => Lab.sound.noise(dur, vol, freq, q);

const DRUM = {
  kick:    () => tone(150, 0.2, 'sine', 0.15, 30),
  snare:   () => { hiss(0.12, 0.1, 1800, 0.5); tone(200, 0.08, 'triangle', 0.07); },
  hat:     () => hiss(0.05, 0.07, 9000, 1.2),
  crash:   () => hiss(0.22, 0.07, 9000, 1.2),
  tomHigh: () => tone(300, 0.25, 'sine', 0.11, 150),
  tomLow:  () => tone(180, 0.25, 'sine', 0.11, 90),
  bump:    () => tone(120, 0.25, 'sine', 0.11, 60),
  clap:    () => { for (let i = 0; i < 3; i++) setTimeout(() => hiss(0.08, 0.08, 1500, 0.7), i * 10); },
  rim:     () => tone(800, 0.03, 'square', 0.05),
  cowbell: () => { tone(587, 0.12, 'square', 0.03); tone(845, 0.12, 'square', 0.03); },
  snap:    () => tone(1800, 0.04, 'sine', 0.09, 600),
  tick:    () => tone(4000, 0.015, 'sine', 0.04),
  zap:     () => tone(1200, 0.1, 'sawtooth', 0.05, 50),
  bleep:   () => tone(880, 0.08, 'sine', 0.05),
  buzz:    () => tone(120, 0.15, 'sawtooth', 0.04),
  pop:     () => tone(400, 0.06, 'sine', 0.11, 100),
  chirp:   () => tone(300, 0.08, 'sine', 0.05, 2000),
  drop:    () => tone(800, 0.35, 'sine', 0.09, 40),
  brush:   () => hiss(0.08, 0.07, 3000, 1),
  shaker:  () => hiss(0.06, 0.06, 7000, 1.5)
};

// Which drum each pad plays, in pad order, for each kit.
const KITS = {
  classic:    ['kick', 'snare', 'hat', 'tomHigh', 'tomLow', 'crash', 'clap', 'rim', 'cowbell'],
  electronic: ['kick', 'snap', 'tick', 'zap', 'bleep', 'buzz', 'pop', 'chirp', 'drop'],
  lofi:       ['kick', 'brush', 'tick', 'rim', 'shaker', 'tick', 'bump', 'brush', 'bleep']
};

function playDrumSound(index) {
  const name = (KITS[currentKit] || KITS.classic)[index];
  if (name && DRUM[name]) DRUM[name]();
}
