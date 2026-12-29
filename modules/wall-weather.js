/**
 * WALL WEATHER: five kinds of weather for your wall, each one touchable.
 *
 *   Rain      a hand held out works like an umbrella: drops burst on it and it stays dry below
 *   Thunder   the same storm with lightning; pinch to call a bolt down where your hand is
 *   Snow      sweep a hand and the flakes swirl away on the gust
 *   Sunny     reach for the sun to catch its glare; birds cross and sing as they go
 *   Aurora    the curtains of light bend toward a hand and ring as it moves through them
 *
 * A fast swipe up or down with a real hand moves to the next or previous weather.
 *
 * Drawing budget (the hand tracker shares this machine):
 *   - each scene's sky, hills, trees and ground are painted once into an offscreen canvas,
 *     built the first time that weather is shown; clouds are one tileable strip slid at two
 *     speeds for parallax
 *   - one pool of 120 particles serves whichever weather is showing, in three depth layers;
 *     ripples and splashes are a second fixed pool of 24
 *   - rain is three stroke calls a frame (one per depth), not one per drop
 *   - no shadowBlur and no per-frame gradients: glows are pre-rendered sprites
 *   - the outer edge of every scene fades to black, so a projector throws no bright frame
 */

const WEATHERS = ['rain', 'thunder', 'snow', 'sunny', 'aurora'];
const HINTS = {
  rain: 'Hold a hand out and it works like an umbrella.',
  thunder: 'Pinch to call down lightning.',
  snow: 'Sweep a hand to blow the snow around.',
  sunny: 'Reach for the sun to catch its glare.',
  aurora: 'Move a hand through the lights. They follow it and ring.'
};
const MAX_PARTICLES = 120, MAX_SPLASHES = 24, BOLT_MAX = 80, BRANCHES = 4, BRANCH_MAX = 10;
const TAU = Math.PI * 2;
const CHIME = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];   // G major pentatonic, low to high

let ctx, U;                    // canvas context; one layout unit (screen-size independent)
let shade;                     // offscreen: black fade around the edge
const scenes = {};             // name -> { back, fore, clouds }, built on first use
let softSprite, sunGlow, raySprite, curtains;

let current = 'rain', next = null, veil = 1;   // veil: black cover used to change scene
const parts = Array.from({ length: MAX_PARTICLES }, () => ({ x: 0, y: 0, vx: 0, vy: 0, z: 0, size: 1, len: 1, speed: 1, seed: 0 }));
let partCount = 0;
const splashes = Array.from({ length: MAX_SPLASHES }, () => ({ life: 0, max: 1, x: 0, y: 0, r: 1, kind: 0 }));
let splashCursor = 0;

let gust = 0, windDir = 1;     // a fast sideways hand raises a gust that dies away
const swipes = new Map();      // hand id -> distance travelled in the current vertical swipe
let lastSwipeAt = 0, lastTickAt = 0, lastSweepAt = 0, lastChimeAt = 0;

// thunder
const bolt = new Float32Array(BOLT_MAX * 2);
const branches = Array.from({ length: BRANCHES }, () => ({ n: 0, pts: new Float32Array(BRANCH_MAX * 2) }));
let boltN = 0, boltAge = 9, strikeIn = 2, thunderIn = -1, thunderVol = 0, lastPinchStrike = 0;
// snow, sunny, aurora
let snowDepth = 0, flare = 0, sunSpin = 0;
const birds = Array.from({ length: 3 }, () => ({ alive: false, x: 0, y: 0, vx: 0, phase: 0, sang: false }));
let birdIn = 3, chirpLeft = 0, chirpIn = 0;
const star = { life: 0, x: 0, y: 0, vx: 0, vy: 0 };
let starIn = 6;

let rainHi, rainLo, windHiss, drone;

function setup() {
  pixelDensity(1);
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  rainHi = Lab.sound.hiss(1300);
  rainLo = Lab.sound.hiss(420);
  windHiss = Lab.sound.hiss(520);
  drone = Lab.sound.hiss(180);
  buildSprites();
  resized();
  enter(current);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  resized();
  enter(current);
}

function resized() {
  U = Math.min(width, height) / 800;
  for (const name in scenes) delete scenes[name];
  buildShade();
}

// ------------------------------------------------------------------ painted once
function offscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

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
  softSprite = radialSprite(64, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
  sunGlow = radialSprite(256, [[0, 'rgba(255,244,190,1)'], [0.25, 'rgba(255,225,120,0.55)'], [1, 'rgba(255,200,60,0)']]);

  // twelve soft rays around a hole, turned slowly as one image
  raySprite = offscreen(256, 256);
  let g = raySprite.getContext('2d');
  g.translate(128, 128);
  const ray = g.createLinearGradient(0, 0, 128, 0);
  ray.addColorStop(0.2, 'rgba(255,228,110,0.55)');
  ray.addColorStop(1, 'rgba(255,228,110,0)');
  g.fillStyle = ray;
  for (let i = 0; i < 12; i++) {
    g.rotate(TAU / 12);
    g.beginPath(); g.moveTo(28, -5); g.lineTo(i % 2 ? 126 : 98, 0); g.lineTo(28, 5); g.closePath(); g.fill();
  }

  // aurora: one column of each curtain. Faint and coloured high up, bright along the lower hem.
  const column = (top, main) => {
    const c = offscreen(8, 128), cg = c.getContext('2d'), grad = cg.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, `rgba(${top},0)`);
    grad.addColorStop(0.5, `rgba(${top},0.3)`);
    grad.addColorStop(0.88, `rgba(${main},0.9)`);
    grad.addColorStop(0.96, 'rgba(235,255,240,1)');
    grad.addColorStop(1, `rgba(${main},0)`);
    cg.fillStyle = grad;
    cg.fillRect(0, 0, 8, 128);
    return c;
  };
  curtains = [column('60,120,255', '80,255,150'), column('150,80,255', '60,230,200'), column('255,80,180', '170,255,120')];
}

/** A black fade on all four sides. Scenes are bright; the wall around them should not be. */
function buildShade() {
  shade = offscreen(width, height);
  const g = shade.getContext('2d'), m = Math.min(width, height) * 0.13;
  const side = (x0, y0, x1, y1, x, y, w, h) => {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.25, 'rgba(0,0,0,0.75)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
  };
  side(0, 0, m, 0, 0, 0, m, height);
  side(width, 0, width - m, 0, width - m, 0, m, height);
  side(0, 0, 0, m, 0, 0, width, m);
  side(0, height, 0, height - m, 0, height - m, width, m);
}

function sky(g, stops) {
  const grad = g.createLinearGradient(0, 0, 0, height);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, width, height);
}

function ridge(x, base, amp, f, phase) {
  return base + Math.sin(x * f / U + phase) * amp + Math.cos(x * f * 2.3 / U + phase * 2) * amp * 0.45;
}

function hills(g, base, amp, f, phase, colour) {
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(0, height);
  for (let x = 0; x <= width + 12; x += 12) g.lineTo(x, ridge(x, base, amp, f, phase));
  g.lineTo(width, height);
  g.closePath();
  g.fill();
}

/** Pines standing on a ridge: three stacked triangles each. */
function pines(g, r, count, base, amp, f, phase, colour, minH, maxH) {
  g.fillStyle = colour;
  for (let i = 0; i < count; i++) {
    const x = r() * width, h = (minH + r() * (maxH - minH)) * U, y = ridge(x, base, amp, f, phase) + 3 * U, w = h * 0.3;
    for (let k = 0; k < 3; k++) {
      const top = y - h + k * h * 0.22, bot = y - h * (0.52 - k * 0.26), half = w * (0.5 + k * 0.28);
      g.beginPath(); g.moveTo(x, top); g.lineTo(x + half, bot); g.lineTo(x - half, bot); g.closePath(); g.fill();
    }
    g.fillRect(x - w * 0.08, y - h * 0.06, w * 0.16, h * 0.08);
  }
}

/** A strip of clouds that repeats sideways, so it can slide forever. */
function cloudStrip(r, body, lit, count, scale) {
  const w = width, h = height * 0.34, c = offscreen(w, h), g = c.getContext('2d');
  for (let i = 0; i < count; i++) {
    const cx = r() * w, cy = h * (0.3 + r() * 0.36), span = (90 + r() * 120) * U * scale;
    for (let k = 0, n = 9 + Math.floor(r() * 6); k < n; k++) {
      const px = cx + (r() - 0.5) * span * 2, py = cy + (r() - 0.5) * span * 0.3, rad = (30 + r() * 46) * U * scale;
      const grad = g.createRadialGradient(-rad * 0.25, -rad * 0.3, rad * 0.1, 0, 0, rad);
      // many faint puffs build one soft mass; a strong puff would read as a ball
      grad.addColorStop(0, `rgba(${lit},0.42)`);
      grad.addColorStop(0.5, `rgba(${body},0.34)`);
      grad.addColorStop(1, `rgba(${body},0)`);
      g.fillStyle = grad;
      for (let wrap = -1; wrap <= 1; wrap++) {          // drawn three times so the strip's ends match
        g.setTransform(1, 0, 0, 1, px + wrap * w, py);
        g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.fill();
      }
    }
  }
  return c;
}

function buildStorm() {
  const back = offscreen(width, height), g = back.getContext('2d'), r = rng(11);
  sky(g, [[0, '#141c26'], [0.45, '#2e3a47'], [0.8, '#3a4654'], [1, '#1a222b']]);
  hills(g, height * 0.74, 34 * U, 0.006, 1.2, '#1c2630');
  hills(g, height * 0.79, 22 * U, 0.011, 4.1, '#131a21');
  pines(g, r, Math.round(width / (46 * U)), height * 0.79, 22 * U, 0.011, 4.1, '#0e141a', 26, 62);
  // wet ground, with streaks of sky caught in the puddles
  const ground = g.createLinearGradient(0, height * 0.8, 0, height);
  ground.addColorStop(0, '#18212a');
  ground.addColorStop(1, '#0b1015');
  g.fillStyle = ground;
  g.fillRect(0, height * 0.82, width, height * 0.18);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(150,175,200,${0.03 + r() * 0.06})`;
    g.fillRect(r() * width, height * (0.83 + r() * 0.16), (30 + r() * 140) * U, Math.max(1, 1.5 * U));
  }
  return { back, clouds: cloudStrip(r, '44,52,63', '92,104,120', 16, 1.25) };
}

function buildSnow() {
  const back = offscreen(width, height), g = back.getContext('2d'), r = rng(23);
  sky(g, [[0, '#1c2f48'], [0.4, '#3f6088'], [0.66, '#8fb0cc'], [1, '#b9cadb']]);
  hills(g, height * 0.6, 40 * U, 0.005, 0.4, '#9db6cd');
  pines(g, r, Math.round(width / (70 * U)), height * 0.6, 40 * U, 0.005, 0.4, '#56728c', 18, 34);
  hills(g, height * 0.68, 30 * U, 0.008, 2.6, '#c6d8e8');
  pines(g, r, Math.round(width / (48 * U)), height * 0.68, 30 * U, 0.008, 2.6, '#1f3347', 34, 84);
  const field = g.createLinearGradient(0, height * 0.72, 0, height);
  field.addColorStop(0, '#e4edf5');
  field.addColorStop(1, '#b3c6d9');
  g.fillStyle = field;
  g.beginPath();
  g.moveTo(0, height);
  for (let x = 0; x <= width + 12; x += 12) g.lineTo(x, ridge(x, height * 0.76, 12 * U, 0.004, 5));
  g.lineTo(width, height); g.closePath(); g.fill();
  for (let i = 0; i < 16; i++) {                       // blue hollows in the drifts
    g.fillStyle = 'rgba(120,150,185,0.16)';
    g.beginPath(); g.ellipse(r() * width, height * (0.8 + r() * 0.18), (60 + r() * 150) * U, (6 + r() * 12) * U, 0, 0, TAU); g.fill();
  }
  return { back };
}

function buildSunny() {
  const back = offscreen(width, height), g = back.getContext('2d'), r = rng(37);
  sky(g, [[0, '#1568c8'], [0.45, '#5fb2ec'], [0.74, '#bfe6f5'], [1, '#bfe6f5']]);
  hills(g, height * 0.66, 34 * U, 0.004, 0.9, '#7cb98a');
  hills(g, height * 0.72, 26 * U, 0.007, 3.3, '#57a361');
  pines(g, r, Math.round(width / (120 * U)), height * 0.72, 26 * U, 0.007, 3.3, '#2f7240', 30, 60);
  const meadow = g.createLinearGradient(0, height * 0.76, 0, height);
  meadow.addColorStop(0, '#4c9c52');
  meadow.addColorStop(1, '#27642f');
  g.fillStyle = meadow;
  g.beginPath();
  g.moveTo(0, height);
  for (let x = 0; x <= width + 12; x += 12) g.lineTo(x, ridge(x, height * 0.79, 10 * U, 0.005, 2));
  g.lineTo(width, height); g.closePath(); g.fill();
  g.lineCap = 'round';
  for (let i = 0, n = Math.round(width / (2.2 * U)); i < n; i++) {     // grass, longer toward the viewer
    const x = r() * width, y = height * (0.8 + r() * 0.2), len = (6 + (y / height - 0.8) * 90 + r() * 8) * U;
    g.strokeStyle = r() < 0.5 ? 'rgba(30,90,40,0.55)' : 'rgba(150,215,120,0.4)';
    g.lineWidth = Math.max(1, 1.4 * U);
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 6 * U, y - len * 0.6, x + (r() - 0.5) * 12 * U, y - len); g.stroke();
  }
  const petals = ['#fff3a8', '#ffffff', '#ffb3c8', '#ffd36b'];
  for (let i = 0; i < 60; i++) {
    const x = r() * width, y = height * (0.82 + r() * 0.17), s = (2 + (y / height - 0.8) * 16) * U;
    g.fillStyle = petals[(r() * petals.length) | 0];
    g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
    g.fillStyle = '#e09a1a';
    g.beginPath(); g.arc(x, y, s * 0.4, 0, TAU); g.fill();
  }
  return { back, clouds: cloudStrip(r, '226,238,250', '255,255,255', 5, 0.8) };
}

function buildAurora() {
  const back = offscreen(width, height), g = back.getContext('2d'), r = rng(53);
  sky(g, [[0, '#02040c'], [0.6, '#081029'], [0.85, '#0f1b3c'], [1, '#0f1b3c']]);
  for (let i = 0, n = Math.round(width * height / 3800); i < n; i++) {
    const s = r() < 0.9 ? 1.2 : 2.2;
    g.fillStyle = `rgba(220,230,255,${0.25 + r() * 0.7})`;
    g.fillRect(r() * width, r() * height * 0.8, s * U, s * U);
  }
  const twinkles = new Float32Array(14 * 2);
  for (let i = 0; i < 14; i++) { twinkles[i * 2] = r() * width; twinkles[i * 2 + 1] = r() * height * 0.6; }
  // the land is its own layer: the lights hang behind it
  const fore = offscreen(width, height), f = fore.getContext('2d');
  hills(f, height * 0.83, 16 * U, 0.008, 1.1, '#03060d');
  pines(f, r, Math.round(width / (40 * U)), height * 0.83, 16 * U, 0.008, 1.1, '#03060d', 30, 90);
  return { back, fore, twinkles };
}

function scene(name) {
  const key = name === 'thunder' ? 'rain' : name;
  if (!scenes[key]) scenes[key] = key === 'rain' ? buildStorm() : key === 'snow' ? buildSnow() : key === 'sunny' ? buildSunny() : buildAurora();
  return scenes[key];
}

// ------------------------------------------------------------------ scenes: start and switch
function resetDrop(d, anywhere) {
  d.z = d.seed < 0.42 ? 0 : d.seed < 0.8 ? 1 : 2;          // far, middle, near
  d.len = (10 + d.z * 13 + Math.random() * 8) * U;
  d.speed = (520 + d.z * 330 + Math.random() * 140) * U;
  d.x = (Math.random() * 1.35 - 0.1) * width;
  d.y = anywhere ? Math.random() * height : -d.len - Math.random() * height * 0.25;
}

function resetFlake(s, anywhere) {
  s.z = s.seed < 0.42 ? 0 : s.seed < 0.8 ? 1 : 2;
  s.size = (1.4 + s.z * 2.6 + Math.random() * 1.6) * U;
  s.speed = (26 + s.z * 34 + Math.random() * 22) * U;
  s.x = Math.random() * width;
  s.y = anywhere ? Math.random() * height : -10 * U;
  s.vx = 0; s.vy = 0;
}

/** Set the particle pool up for a weather. */
function enter(name) {
  current = name;
  for (const p of parts) p.seed = Math.random();
  for (const s of splashes) s.life = 0;
  for (const b of birds) b.alive = false;
  boltAge = 9; strikeIn = 1.2 + Math.random() * 2; thunderIn = -1; flare = 0; snowDepth = 0; star.life = 0;
  if (name === 'rain' || name === 'thunder') {
    partCount = 96;
    for (let i = 0; i < partCount; i++) resetDrop(parts[i], true);
  } else if (name === 'snow') {
    partCount = 110;
    for (let i = 0; i < partCount; i++) resetFlake(parts[i], true);
  } else if (name === 'sunny') {
    partCount = 44;
    for (let i = 0; i < partCount; i++) {
      const m = parts[i];
      m.x = Math.random() * width; m.y = Math.random() * height;
      m.vx = 0; m.vy = 0; m.size = (1 + Math.random() * 2.2) * U;
    }
  } else partCount = 0;
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = HINTS[name];
}

function setWeather(name) {
  if (!WEATHERS.includes(name) || name === (next || current)) return;
  next = name;
  for (const w of WEATHERS) {
    const btn = document.getElementById('w-' + w);
    if (btn) btn.classList.toggle('active', w === name);
  }
  Lab.sound.tone(400, 0.25, 'sine', 0.05, 700);
}

function stepWeather(by) {
  const i = WEATHERS.indexOf(next || current);
  setWeather(WEATHERS[(i + by + WEATHERS.length) % WEATHERS.length]);
}

function addSplash(x, y, r, kind, life) {
  const s = splashes[splashCursor];
  splashCursor = (splashCursor + 1) % MAX_SPLASHES;
  s.x = x; s.y = y; s.r = r; s.kind = kind; s.max = s.life = life;
}

// ------------------------------------------------------------------ hands
function readHands(dt) {
  const now = millis();
  for (const hand of Lab.hands) {
    if (Math.abs(hand.vel.x) > 500) {
      const g = Math.min(1, Math.abs(hand.vel.x) / 2000);
      if (g > gust) { gust = g; windDir = Math.sign(hand.vel.x); }
    }
    if (hand.mouse) continue;                               // the mouse has the buttons; swipes are for hands
    const vy = hand.vel.y;
    if (Math.abs(vy) > height * 0.5 && Math.abs(vy) > Math.abs(hand.vel.x) * 1.8) {
      const run = (swipes.get(hand.id) || 0) + vy * dt;
      swipes.set(hand.id, run);
      if (Math.abs(run) > height * 0.2 && now - lastSwipeAt > 800) {
        lastSwipeAt = now;
        swipes.set(hand.id, 0);
        stepWeather(run < 0 ? 1 : -1);                      // up = next, down = previous
      }
    } else swipes.set(hand.id, 0);
  }
  if (swipes.size > 8) swipes.clear();
  gust *= Math.exp(-dt * 1.2);
}

/** A soft sound for a hand cutting fast through the air, pitched for the weather. */
function sweepSound(freq) {
  const now = millis();
  if (now - lastSweepAt < 260) return;
  for (const hand of Lab.hands) {
    if (hand.speed > 750) {
      lastSweepAt = now;
      Lab.sound.noise(0.18, 0.035, freq, 0.8);
      return;
    }
  }
}

// ------------------------------------------------------------------ rain and thunder
function drawClouds(sc, t, y, slow, fast, alpha) {
  const w = width, h = sc.clouds.height;
  for (let layer = 0; layer < 2; layer++) {
    // the far layer is smaller, fainter and slower
    const speed = layer ? fast : slow, k = layer ? 1 : 0.72, off = (t * speed * U) % w;
    ctx.globalAlpha = alpha * (layer ? 1 : 0.6);
    ctx.drawImage(sc.clouds, -off, y + (layer ? 0 : -h * 0.08), w, h * k);
    ctx.drawImage(sc.clouds, w - off, y + (layer ? 0 : -h * 0.08), w, h * k);
  }
  ctx.globalAlpha = 1;
}

function strike(atX) {
  let x = atX !== undefined ? atX : (0.2 + Math.random() * 0.6) * width, y = height * 0.14;
  const end = height * (0.8 + Math.random() * 0.08);
  let used = 0;
  boltN = 0;
  for (const b of branches) b.n = 0;
  while (y < end && boltN < BOLT_MAX) {
    bolt[boltN * 2] = x; bolt[boltN * 2 + 1] = y; boltN++;
    if (boltN > 2 && used < BRANCHES && Math.random() < 0.22) {
      const b = branches[used++], dir = Math.random() < 0.5 ? -1 : 1;
      let bx = x, by = y;
      for (let k = 0, n = 4 + Math.floor(Math.random() * 5); k < n && b.n < BRANCH_MAX; k++) {
        b.pts[b.n * 2] = bx; b.pts[b.n * 2 + 1] = by; b.n++;
        bx += ((Math.random() - 0.5) * 34 + dir * 16) * U; by += (10 + Math.random() * 16) * U;
      }
    }
    y += (14 + Math.random() * 26) * U;
    x += (Math.random() - 0.5) * 46 * U;
  }
  boltAge = 0;
  addSplash(x, end, 60 * U, 0, 0.6);
  // light arrives at once, sound later: a distant strike is quieter and its thunder is late
  const far = atX !== undefined ? 0 : Math.random();
  thunderIn = 0.08 + far * 0.9;
  thunderVol = 0.24 - far * 0.11;
}

function flashLevel() {
  // a strike flickers: one bright stroke and a weaker return a moment later
  const a = Math.exp(-boltAge * 9), b = boltAge > 0.12 ? 0.7 * Math.exp(-(boltAge - 0.12) * 12) : 0;
  return boltAge < 1 ? Math.max(a, b) : 0;
}

function drawBolt(level) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {                    // a wide soft glow, then the white core
    ctx.globalAlpha = level * (pass ? 1 : 0.35);
    ctx.strokeStyle = pass ? '#eef2ff' : '#96aaff';
    ctx.lineWidth = (pass ? 2.4 : 8) * U;
    ctx.beginPath();
    ctx.moveTo(bolt[0], bolt[1]);
    for (let i = 1; i < boltN; i++) ctx.lineTo(bolt[i * 2], bolt[i * 2 + 1]);
    ctx.stroke();
    ctx.lineWidth = (pass ? 1.2 : 4) * U;
    ctx.beginPath();
    for (const b of branches) {
      if (b.n < 2) continue;
      ctx.moveTo(b.pts[0], b.pts[1]);
      for (let i = 1; i < b.n; i++) ctx.lineTo(b.pts[i * 2], b.pts[i * 2 + 1]);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawRain(dt, t, storm) {
  const sc = scene('rain'), now = millis();
  let level = 0;
  if (storm) {
    boltAge += dt;
    if ((strikeIn -= dt) <= 0) { strikeIn = 2 + Math.random() * 4; strike(); }
    for (const hand of Lab.hands) {
      if (hand.pinchStart && now - lastPinchStrike > 700) { lastPinchStrike = now; strike(hand.pinchPoint.x); }
    }
    if (thunderIn >= 0 && (thunderIn -= dt) < 0) {
      Lab.sound.noise(1.3, thunderVol, 170, 0.6);            // the crack
      Lab.sound.noise(2.4, thunderVol * 0.7, 80, 0.5);       // the long roll under it
      Lab.sound.tone(58, 1.6, 'sine', thunderVol * 0.5, 38);
    }
    level = flashLevel();
  }

  drawClouds(sc, t, 0, 7, 16, 1);
  if (level > 0.02) {
    // the flash lights the clouds from inside, then the whole scene
    ctx.globalCompositeOperation = 'lighter';
    drawClouds(sc, t, 0, 7, 16, level * 0.5);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#dfe6ff';
    ctx.globalAlpha = level * 0.4;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    drawBolt(level);
  }

  // drops: move them all, then draw each depth as one path
  const slant = -0.2 + windDir * gust * 0.5;                 // sideways travel per unit of fall
  for (let i = 0; i < partCount; i++) {
    const d = parts[i];
    d.y += d.speed * dt; d.x += d.speed * slant * dt;
    const ground = height * (0.82 + d.z * 0.055);
    if (d.y > ground) {
      if (d.z > 0) addSplash(d.x, ground, (7 + d.z * 7) * U, 0, 0.45);
      resetDrop(d, false);
      continue;
    }
    if (d.z === 0) continue;
    for (const hand of Lab.hands) {
      // the hand is an umbrella: a drop that reaches its upper side bursts there
      const dx = d.x - hand.palm.x, dy = d.y - hand.palm.y, R = hand.size * 0.9 + 26 * U;
      if (dy < R * 0.2 && dx * dx + dy * dy < R * R) {
        addSplash(d.x, d.y, (6 + d.z * 4) * U, 1, 0.28);
        if (now - lastTickAt > 70) { lastTickAt = now; Lab.sound.noise(0.03, 0.03, 2500 + Math.random() * 1700, 3); }
        resetDrop(d, false);
        break;
      }
    }
  }
  ctx.strokeStyle = '#a9c2e0';
  ctx.lineCap = 'round';
  for (let z = 0; z < 3; z++) {
    ctx.globalAlpha = 0.26 + z * 0.17;
    ctx.lineWidth = (0.9 + z * 0.45) * U;
    ctx.beginPath();
    for (let i = 0; i < partCount; i++) {
      const d = parts[i];
      if (d.z !== z) continue;
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - slant * d.len, d.y - d.len);
    }
    ctx.stroke();
  }

  // rings where drops land, and bursts on the hand
  ctx.strokeStyle = '#c4d8f0';
  for (let i = 0; i < MAX_SPLASHES; i++) {
    const s = splashes[i];
    if (s.life <= 0) continue;
    s.life -= dt;
    const k = Math.max(0, s.life / s.max), r = s.r * (1.15 - k);
    ctx.globalAlpha = k * 0.75;
    ctx.lineWidth = Math.max(1, 1.3 * U);
    ctx.beginPath();
    if (s.kind === 0) ctx.ellipse(s.x, s.y, r, r * 0.3, 0, 0, TAU);
    else ctx.arc(s.x, s.y, r, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ snow
function drawSnow(dt, t) {
  sweepSound(650);
  snowDepth = Math.min(height * 0.07, snowDepth + dt * 1.2 * U);
  const wind = windDir * gust * 260 * U;
  for (let i = 0; i < partCount; i++) {
    const s = parts[i];
    for (const hand of Lab.hands) {
      // a moving hand drags the air with it; flakes nearby are carried along and pushed aside
      const dx = s.x - hand.palm.x, dy = s.y - hand.palm.y, R = hand.size + 70 * U, d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        const d = Math.sqrt(d2) || 1, near = 1 - d / R;
        s.vx += (hand.vel.x * 0.9 + dx / d * 260 * U) * near * dt * 6;
        s.vy += (hand.vel.y * 0.9 + dy / d * 260 * U) * near * dt * 6;
      }
    }
    s.vx *= Math.exp(-dt * 2.2); s.vy *= Math.exp(-dt * 2.2);
    s.x += (s.vx + wind * (0.4 + s.z * 0.3) + Math.sin(t * (0.7 + s.seed) + s.seed * 40) * 14 * U) * dt;
    s.y += (s.vy + s.speed) * dt;
    if (s.y > height - snowDepth * (0.5 + s.z * 0.25)) resetFlake(s, false);
    if (s.x < -12) s.x = width + 12; else if (s.x > width + 12) s.x = -12;
  }
  // far flakes are specks; nearer ones are soft discs
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.6;
  for (let i = 0; i < partCount; i++) {
    const s = parts[i];
    if (s.z === 0) ctx.fillRect(s.x, s.y, s.size, s.size);
  }
  for (let z = 1; z < 3; z++) {
    ctx.globalAlpha = z === 1 ? 0.8 : 0.95;
    for (let i = 0; i < partCount; i++) {
      const s = parts[i];
      if (s.z === z) ctx.drawImage(softSprite, s.x - s.size, s.y - s.size, s.size * 2, s.size * 2);
    }
  }
  // the drift along the bottom deepens while it snows
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#f2f6fa';
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width + 24; x += 24) ctx.lineTo(x, height - snowDepth * (0.75 + 0.25 * Math.sin(x * 0.011 / U + 1.3)));
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------------ sunny
function drawSunny(dt, t) {
  const sc = scene('sunny'), sunX = width * 0.76, sunY = height * 0.24, m = Math.min(width, height);
  sweepSound(2800);

  // sun: glow, turning rays, disc
  sunSpin += dt * 0.12;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.85;
  ctx.drawImage(sunGlow, sunX - m * 0.3, sunY - m * 0.3, m * 0.6, m * 0.6);
  const rays = 150 * U * (1 + 0.05 * Math.sin(t * 1.3)), c = Math.cos(sunSpin) * rays / 128, s = Math.sin(sunSpin) * rays / 128;
  ctx.globalAlpha = 0.8;
  ctx.setTransform(c, s, -s, c, sunX, sunY);
  ctx.drawImage(raySprite, -128, -128);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff6c4';
  ctx.beginPath(); ctx.arc(sunX, sunY, 36 * U, 0, TAU); ctx.fill();

  drawClouds(sc, t, height * 0.04, 5, 11, 0.95);

  // glare: a hand near the sun throws a string of ghosts along the line from sun to hand
  let reach = false;
  for (const hand of Lab.hands) {
    const d = Math.hypot(hand.palm.x - sunX, hand.palm.y - sunY);
    if (d < m * 0.24) {
      reach = true;
      if (flare > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 1; k <= 4; k++) {
          const fx = sunX + (hand.palm.x - sunX) * k * 0.8, fy = sunY + (hand.palm.y - sunY) * k * 0.8, size = (26 + k * 22) * U;
          ctx.globalAlpha = flare * 0.5 / k;
          ctx.drawImage(k % 2 ? sunGlow : softSprite, fx - size, fy - size, size * 2, size * 2);
        }
      }
    }
  }
  flare = constrain(flare + (reach ? dt * 3 : -dt * 2), 0, 1);
  if (flare > 0.02) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = flare * 0.7;
    ctx.drawImage(sunGlow, sunX - m * 0.42, sunY - m * 0.42, m * 0.84, m * 0.84);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // birds cross now and then, and sing as they come into view
  if ((birdIn -= dt) <= 0) {
    birdIn = 6 + Math.random() * 9;
    const b = birds.find(o => !o.alive);
    if (b) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      b.alive = true; b.sang = false; b.x = dir > 0 ? -30 * U : width + 30 * U;
      b.y = height * (0.16 + Math.random() * 0.26); b.vx = dir * (90 + Math.random() * 70) * U; b.phase = Math.random() * TAU;
    }
  }
  ctx.strokeStyle = '#22313f';
  ctx.lineWidth = Math.max(1.5, 2.2 * U);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const b of birds) {
    if (!b.alive) continue;
    b.x += b.vx * dt; b.phase += dt * 11;
    const yy = b.y + Math.sin(b.phase * 0.5) * 5 * U, span = 13 * U, flap = Math.sin(b.phase) * span * 0.7;
    if (!b.sang && b.x > width * 0.12 && b.x < width * 0.88) { b.sang = true; chirpLeft = 3; chirpIn = 0; }
    if (b.x < -60 * U || b.x > width + 60 * U) { b.alive = false; continue; }
    ctx.moveTo(b.x - span, yy - flap);
    ctx.quadraticCurveTo(b.x - span * 0.5, yy - flap * 0.2 - span * 0.35, b.x, yy);
    ctx.quadraticCurveTo(b.x + span * 0.5, yy - flap * 0.2 - span * 0.35, b.x + span, yy - flap);
  }
  ctx.stroke();
  if (chirpLeft > 0 && (chirpIn -= dt) <= 0) {
    chirpLeft--; chirpIn = 0.07 + Math.random() * 0.05;
    const pitch = 2200 + Math.random() * 900;
    Lab.sound.tone(pitch, 0.06, 'sine', 0.03, pitch * (Math.random() < 0.5 ? 1.4 : 0.75));
  }

  // pollen: drifts on its own, scatters from a moving hand
  ctx.fillStyle = '#fffbe0';
  for (let i = 0; i < partCount; i++) {
    const p = parts[i];
    for (const hand of Lab.hands) {
      const dx = p.x - hand.palm.x, dy = p.y - hand.palm.y, R = hand.size + 60 * U, d2 = dx * dx + dy * dy;
      if (d2 < R * R) { const near = 1 - Math.sqrt(d2) / R; p.vx += hand.vel.x * near * dt * 5; p.vy += hand.vel.y * near * dt * 5; }
    }
    p.vx *= Math.exp(-dt * 1.8); p.vy *= Math.exp(-dt * 1.8);
    p.x += (p.vx + Math.sin(t * 0.5 + p.seed * 30) * 9 * U + windDir * gust * 90 * U) * dt;
    p.y += (p.vy - 5 * U + Math.cos(t * 0.37 + p.seed * 50) * 7 * U) * dt;
    if (p.x < -8) p.x = width + 8; else if (p.x > width + 8) p.x = -8;
    if (p.y < -8) p.y = height + 8; else if (p.y > height + 8) p.y = -8;
    ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 1.4 + p.seed * 70);
    ctx.drawImage(softSprite, p.x - p.size * 2, p.y - p.size * 2, p.size * 4, p.size * 4);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ aurora
function drawAurora(dt, t) {
  const sc = scene('aurora'), now = millis();

  for (let i = 0; i < 14; i++) {                            // a few stars that twinkle
    const size = (3 + 3 * Math.sin(t * 1.7 + i * 2.4)) * U;
    ctx.globalAlpha = 0.45 + 0.45 * Math.sin(t * 2.3 + i * 1.9);
    ctx.drawImage(softSprite, sc.twinkles[i * 2] - size, sc.twinkles[i * 2 + 1] - size, size * 2, size * 2);
  }

  if (star.life <= 0 && (starIn -= dt) <= 0) {              // a shooting star, with a falling note
    starIn = 8 + Math.random() * 12;
    star.life = 0.9; star.x = (0.15 + Math.random() * 0.6) * width; star.y = height * (0.06 + Math.random() * 0.2);
    star.vx = (420 + Math.random() * 260) * U; star.vy = (130 + Math.random() * 120) * U;
    Lab.sound.tone(1900, 0.6, 'sine', 0.02, 900);
  }
  if (star.life > 0) {
    star.life -= dt; star.x += star.vx * dt; star.y += star.vy * dt;
    ctx.strokeStyle = '#f0f4ff';
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = Math.max(0, star.life) * (pass ? 0.9 : 0.3);
      ctx.lineWidth = (pass ? 1.6 : 4) * U;
      ctx.beginPath(); ctx.moveTo(star.x, star.y); ctx.lineTo(star.x - star.vx * (pass ? 0.06 : 0.14), star.y - star.vy * (pass ? 0.06 : 0.14)); ctx.stroke();
    }
  }

  // curtains: thin columns of one stretched sprite, added together. Each column picks its
  // own height and brightness, which makes the folds and rays.
  const step = 8 * U, reach = 180 * U;
  ctx.globalCompositeOperation = 'lighter';
  for (let b = 0; b < 3; b++) {
    const base = height * (0.44 + b * 0.09);
    for (let x = -step; x < width; x += step) {
      let y = base + Math.sin(x * 0.004 / U + t * 0.5 + b * 1.7) * 50 * U + Math.sin(x * 0.011 / U - t * 0.33 + b) * 22 * U;
      let a = 0.17 + 0.13 * Math.sin(x * 0.028 / U + t * 1.9 + b * 3) + 0.1 * Math.sin(x * 0.011 / U - t * 0.7 + b);
      for (const hand of Lab.hands) {
        // a hand pulls the hem toward itself and brightens the light around it
        const dx = (x - hand.palm.x) / reach, pull = Math.exp(-dx * dx);
        y += (hand.palm.y - y) * 0.28 * pull;
        a += 0.13 * pull;
      }
      if (a <= 0.01) continue;
      const h = height * (0.3 + 0.1 * Math.sin(x * 0.006 / U + t * 0.4 + b * 2));
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(curtains[b], x, y - h, step + 1, h);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(sc.fore, 0, 0);

  // the lights ring: a hand moving through them plays a note, higher toward the right
  if (now - lastChimeAt > 340) {
    for (const hand of Lab.hands) {
      if (hand.speed > 280 && hand.palm.y < height * 0.8) {
        lastChimeAt = now;
        const note = CHIME[constrain(Math.floor(hand.palm.x / width * CHIME.length), 0, CHIME.length - 1)];
        Lab.sound.tone(note, 1.3, 'sine', 0.04);
        Lab.sound.tone(note * 2, 0.9, 'sine', 0.012);
        break;
      }
    }
  }
}

// ------------------------------------------------------------------ frame
function draw() {
  const dt = Math.min(0.033, deltaTime / 1000), t = millis() / 1000;
  ctx = drawingContext;
  Lab.update(width, height);
  readHands(dt);

  // changing weather: black closes over the old scene, then opens on the new one
  if (next) {
    veil = Math.min(1, veil + dt * 4.5);
    if (veil >= 1) { enter(next); next = null; }
  } else if (veil > 0) veil = Math.max(0, veil - dt * 2.6);

  ctx.globalAlpha = 1;
  ctx.drawImage(scene(current).back, 0, 0);
  if (current === 'rain') drawRain(dt, t, false);
  else if (current === 'thunder') drawRain(dt, t, true);
  else if (current === 'snow') drawSnow(dt, t);
  else if (current === 'sunny') drawSunny(dt, t);
  else drawAurora(dt, t);

  ctx.drawImage(shade, 0, 0);
  if (veil > 0) {
    ctx.fillStyle = '#000';
    ctx.globalAlpha = veil;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
  }

  // the standing sounds fade between scenes by themselves: each is just a level
  const open = 1 - veil, wet = current === 'rain' || current === 'thunder';
  rainHi.level(wet ? (current === 'thunder' ? 0.07 : 0.05) * open : 0);
  rainLo.level(wet ? 0.04 * open : 0);
  windHiss.level(open * (current === 'snow' ? 0.03 + gust * 0.08 + 0.012 * Math.sin(t * 0.6) : current === 'aurora' ? 0.015 : gust * 0.04));
  drone.level(current === 'aurora' ? 0.035 * open : 0);

  Lab.drawHands(ctx, 'rgba(255,255,255,0.8)');
}

function keyPressed() {
  if (key >= '1' && key <= '5') setWeather(WEATHERS[Number(key) - 1]);
  else if (keyCode === UP_ARROW) stepWeather(1);
  else if (keyCode === DOWN_ARROW) stepWeather(-1);
}
