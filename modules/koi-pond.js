/**
 * KOI POND: a pond projected on your wall or floor. The fish react to how you move.
 *
 *   Slow, open hand   the koi get curious and circle it
 *   Fast hand (slap)  they bolt away
 *   Pinch             drops food, and they race for it
 *
 * The school is a boids simulation: every fish steers by three local rules (keep apart,
 * line up, stay together) plus food, hands and the pond edge. Each body is a chain of
 * segments dragged behind the head, which is what makes them swim instead of slide.
 *
 * Drawing budget (the hand tracker shares this machine):
 *   - the pond bed, the edge shade, the lily pads and the lotus are painted once into
 *     offscreen canvases and stamped with drawImage
 *   - the caustic shimmer is one 128x128 tile, used as a repeating pattern
 *   - food, ripples and particles live in fixed pools; nothing is allocated per frame
 *   - no shadowBlur anywhere: soft edges are a low-alpha stroke around a fill
 */

const SEGMENTS = 9;
const BODY = [0.75, 1, 1.05, 0.95, 0.8, 0.62, 0.45, 0.3, 0.18]; // body half-width along the spine
const MAX_KOI = 40;
const MAX_FOOD = 60;
const MAX_RIPPLES = 32;
const MAX_PARTICLES = 60;   // motes + droplets + bubbles together
const MOTES = 22;           // the first slots of the pool are always motes
const TRAIL = 8;            // tail positions remembered for the wake
const TAU = Math.PI * 2;

const INK = '#1a1c21', RED = '#e0432b', CREAM = '#f8f0e3';
const SOFT_RIDGE = 'rgba(255,255,255,0.26)';
const VARIETIES = [
  { base: CREAM, fin: '#fff6ea', ridge: SOFT_RIDGE, marks: [{ c: RED, n: [2, 4], r: [0.6, 1.0] }] },                                      // Kohaku
  { base: CREAM, fin: '#fff6ea', ridge: SOFT_RIDGE, marks: [{ c: RED, n: [2, 3], r: [0.6, 0.95] }, { c: INK, n: [3, 6], r: [0.16, 0.34] }] }, // Sanke
  { base: '#f0b429', fin: '#ffd873', ridge: 'rgba(255,247,205,0.6)', scales: true, marks: [] },                                           // Ogon
  { base: '#f3f2ee', fin: '#e9ecef', ridge: SOFT_RIDGE, marks: [{ c: INK, n: [3, 5], r: [0.5, 0.9] }] },                                  // Shiro Utsuri
  { base: '#f47b20', fin: '#ffb066', ridge: SOFT_RIDGE, marks: [{ c: CREAM, n: [1, 3], r: [0.5, 0.9] }] }                                 // orange and white
];

let ctx;                    // the canvas 2D context; all drawing goes straight to it
let bed, shade;             // offscreen: pond floor, dark outer edge
let causticTile, causticPattern;
let lotus;                  // offscreen: one lotus bloom, shared by the pads that carry one
let sweep;                  // continuous water hiss, driven by hand speed

const koi = [];
const pads = [];
const food = Array.from({ length: MAX_FOOD }, () => ({ alive: false, x: 0, y: 0, life: 0, bob: 0, drop: 0 }));
const ripples = Array.from({ length: MAX_RIPPLES }, () => ({ alive: false, x: 0, y: 0, r: 0, max: 1, a: 1 }));
const parts = Array.from({ length: MAX_PARTICLES }, () => ({ kind: 0, x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0, life: 0, max: 1, r: 1, seed: 0 }));
const DEAD = 0, MOTE = 1, DROPLET = 2, BUBBLE = 3;
let foodCursor = 0, rippleCursor = 0, partCursor = MOTES;

const PX = new Float32Array(SEGMENTS * 2 + 1), PY = new Float32Array(SEGMENTS * 2 + 1); // scratch outline
const lastRippleAt = new Map();
let sprinkleLeft = 0, sprinkleIn = 0, lastPlopAt = 0, lastPopAt = 0;

function setup() {
  pixelDensity(1);
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  sweep = Lab.sound.hiss(1700);

  buildCaustics();
  buildLotus();
  buildBed();

  for (let i = 0; i < 12; i++) addKoi();
  const m = Math.min(width, height);
  for (let i = 0; i < 5; i++) {
    const r = random(0.04, 0.065) * m;
    const pad = {
      x: random(r, width - r), y: random(r, height - r), r, vx: 0, vy: 0,
      rot: random(TAU), drift: random(1000), tilt: 0, tiltV: 0,
      bloom: i < 2, bloomAt: random(TAU), sprite: null, shadow: null
    };
    buildPad(pad);
    pads.push(pad);
  }
  for (let i = 0; i < MOTES; i++) {
    const p = parts[i];
    p.kind = MOTE; p.x = random(width); p.y = random(height);
    p.vx = random(-5, 5); p.vy = random(-4, 4); p.r = random(0.8, 1.9); p.seed = random(100);
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  buildBed();
  causticPattern = ctx.createPattern(causticTile, 'repeat');
}

// ------------------------------------------------------------------ painted once
function offscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** The pond floor (stones, moss, deep edges) and the edge shade that sits over the fish. */
function buildBed() {
  const w = width, h = height, unit = Math.min(w, h) / 800, R = Math.hypot(w, h) / 2;
  bed = offscreen(w, h);
  const g = bed.getContext('2d');

  const water = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.08, w / 2, h / 2, R);
  water.addColorStop(0, '#07303a');
  water.addColorStop(0.55, '#041f27');
  water.addColorStop(1, '#010b0f');
  g.fillStyle = water;
  g.fillRect(0, 0, w, h);

  // grit
  g.fillStyle = '#9fd8cf';
  g.globalAlpha = 0.07;
  for (let i = 0, n = Math.round(w * h / 2600); i < n; i++) g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);

  // river pebbles: contact shadow, stone, a dab of light on the upper left
  const stones = ['#10444d', '#0c3a44', '#153f46', '#1a4a4a', '#0a323c', '#1d3f4c'];
  for (let i = 0, n = Math.round(w * h / 6500); i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const rx = (7 + Math.random() * 20) * unit, ry = rx * (0.6 + Math.random() * 0.3), rot = Math.random() * Math.PI;
    g.globalAlpha = 0.5; g.fillStyle = '#00080b';
    g.beginPath(); g.ellipse(x + 3 * unit, y + 4 * unit, rx, ry, rot, 0, TAU); g.fill();
    g.globalAlpha = 0.4 + Math.random() * 0.35; g.fillStyle = stones[(Math.random() * stones.length) | 0];
    g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill();
    g.globalAlpha = 0.055; g.fillStyle = '#c4f0e8';
    g.beginPath(); g.ellipse(x - rx * 0.2, y - ry * 0.25, rx * 0.5, ry * 0.36, rot, 0, TAU); g.fill();
  }

  // moss: dark clumps of overlapping blobs
  for (let i = 0, n = 5 + Math.round(w * h / 260000); i < n; i++) {
    const cx = Math.random() * w, cy = Math.random() * h, spread = (40 + Math.random() * 70) * unit;
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * spread;
      g.globalAlpha = 0.28 + Math.random() * 0.3;
      g.fillStyle = k % 3 ? '#0a2c20' : '#12492d';
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, (6 + Math.random() * 16) * unit, (4 + Math.random() * 10) * unit, a, 0, TAU);
      g.fill();
    }
  }

  // the bed falls away into the dark near the edge
  g.globalAlpha = 1;
  const deep = g.createRadialGradient(w / 2, h / 2, R * 0.5, w / 2, h / 2, R);
  deep.addColorStop(0, 'rgba(0,5,8,0)');
  deep.addColorStop(1, 'rgba(0,5,8,0.88)');
  g.fillStyle = deep;
  g.fillRect(0, 0, w, h);

  // drawn over the fish: keeps the outer edge near black, so a projector throws no frame of light
  shade = offscreen(w, h);
  const s = shade.getContext('2d');
  const edge = s.createRadialGradient(w / 2, h / 2, R * 0.62, w / 2, h / 2, R);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.92)');
  s.fillStyle = edge;
  s.fillRect(0, 0, w, h);
}

/** One seamless tile of water light. Every wave has a whole number of cycles, so it tiles. */
function buildCaustics() {
  const S = 128, k = TAU / S;
  causticTile = offscreen(S, S);
  const g = causticTile.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const a = Math.sin(k * (2 * x + y) + 2.2 * Math.sin(k * (3 * y - x)));
      const b = Math.sin(k * (2 * y - x) + 2.0 * Math.sin(k * (2 * x + 2 * y) + 1.7));
      const c = Math.sin(k * (x + 3 * y) + 1.6 * Math.sin(k * (3 * x) + 0.6));
      // light gathers where the wave fronts cancel: thin, web-like lines
      const v = Math.pow(1 - Math.abs(a + b + c) / 3, 7);
      const i = (y * S + x) * 4;
      d[i] = 190; d[i + 1] = 240; d[i + 2] = 255; d[i + 3] = v * 255;
    }
  }
  g.putImageData(img, 0, 0);
  causticPattern = ctx.createPattern(causticTile, 'repeat');
}

function padOutline(g, r) {
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, r, 0.17, TAU - 0.17);
  g.closePath();
}

/** A notched pad with curved veins and a lit rim, plus its soft shadow. */
function buildPad(pad) {
  const r = pad.r, S = Math.ceil(r * 2.7);
  pad.sprite = offscreen(S, S);
  let g = pad.sprite.getContext('2d');
  g.translate(S / 2, S / 2);

  const leaf = g.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.05, 0, 0, r);
  leaf.addColorStop(0, '#49b874');
  leaf.addColorStop(0.7, '#2b9159');
  leaf.addColorStop(1, '#1c6f44');
  padOutline(g, r);
  g.fillStyle = leaf;
  g.fill();

  g.save();
  padOutline(g, r);
  g.clip();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(190,240,195,0.34)';
  for (let k = 0; k < 11; k++) {
    const a = 0.45 + k * ((TAU - 0.9) / 10), bend = a + (k % 2 ? 0.16 : -0.16);
    g.lineWidth = k % 2 ? 1 : 1.6;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(Math.cos(bend) * r * 0.55, Math.sin(bend) * r * 0.55, Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
    g.stroke();
  }
  // lit on the upper left, in shade on the lower right
  g.lineWidth = r * 0.09;
  g.strokeStyle = 'rgba(0,35,20,0.42)';
  g.beginPath(); g.arc(0, 0, r, 0.3, 2.2); g.stroke();
  g.strokeStyle = 'rgba(215,255,220,0.5)';
  g.beginPath(); g.arc(0, 0, r, 3.3, 5.2); g.stroke();
  g.restore();

  // a bead of water
  g.fillStyle = 'rgba(225,255,245,0.55)';
  g.beginPath(); g.arc(r * 0.35, r * 0.42, Math.max(1.5, r * 0.05), 0, TAU); g.fill();

  pad.shadow = offscreen(S, S);
  g = pad.shadow.getContext('2d');
  g.translate(S / 2, S / 2);
  g.fillStyle = 'rgba(0,6,9,0.42)';
  padOutline(g, r);
  g.fill();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,6,9,0.14)';
  for (const lw of [r * 0.14, r * 0.3]) { g.lineWidth = lw; padOutline(g, r); g.stroke(); }
}

function petal(g, a, len, wid) {
  const c = Math.cos(a), s = Math.sin(a);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(c * len * 0.5 - s * wid, s * len * 0.5 + c * wid, c * len, s * len);
  g.quadraticCurveTo(c * len * 0.5 + s * wid, s * len * 0.5 - c * wid, 0, 0);
  g.fill();
  g.stroke();
}

/** One lotus bloom: three rings of petals around a yellow heart. */
function buildLotus() {
  const S = 160, R = S * 0.46;
  lotus = offscreen(S, S);
  const g = lotus.getContext('2d');
  g.translate(S / 2, S / 2);
  g.fillStyle = 'rgba(0,25,14,0.3)';
  g.beginPath(); g.arc(R * 0.08, R * 0.12, R * 0.82, 0, TAU); g.fill();
  g.lineWidth = 1;
  const rings = [
    { n: 9, len: R, wid: R * 0.3, fill: '#f29ab9', turn: 0 },
    { n: 7, len: R * 0.74, wid: R * 0.25, fill: '#f9c4d6', turn: 0.3 },
    { n: 5, len: R * 0.48, wid: R * 0.2, fill: '#fff0f4', turn: 0.1 }
  ];
  for (const ring of rings) {
    g.fillStyle = ring.fill;
    g.strokeStyle = 'rgba(150,40,85,0.28)';
    for (let k = 0; k < ring.n; k++) petal(g, ring.turn + k * TAU / ring.n, ring.len, ring.wid);
  }
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.arc(0, 0, R * 0.15, 0, TAU); g.fill();
  g.fillStyle = '#e0931a';
  for (let k = 0; k < 8; k++) {
    g.beginPath(); g.arc(Math.cos(k * TAU / 8) * R * 0.1, Math.sin(k * TAU / 8) * R * 0.1, R * 0.025, 0, TAU); g.fill();
  }
}

// ------------------------------------------------------------------ pools
function addKoi(x, y) {
  if (koi.length >= MAX_KOI) return;
  const a = random(TAU), variety = VARIETIES[koi.length % VARIETIES.length];   // an even mix of varieties
  const f = {
    x: x !== undefined ? x : random(width), y: y !== undefined ? y : random(height),
    vx: Math.cos(a) * 60, vy: Math.sin(a) * 60,
    size: random(0.8, 1.25), variety, marks: [],
    wander: random(1000), startle: 0, phase: random(TAU), spine: [],
    // this frame's pose: wobbled centre line, its normals and angles
    cx: new Float32Array(SEGMENTS), cy: new Float32Array(SEGMENTS),
    nx: new Float32Array(SEGMENTS), ny: new Float32Array(SEGMENTS), an: new Float32Array(SEGMENTS),
    tailA: 0, trail: new Float32Array(TRAIL * 2), trailIn: 0
  };
  for (let i = 0; i < SEGMENTS; i++) f.spine.push({ x: f.x - Math.cos(a) * i * 10, y: f.y - Math.sin(a) * i * 10 });
  for (let k = 0; k < TRAIL; k++) { f.trail[k * 2] = f.spine[SEGMENTS - 1].x; f.trail[k * 2 + 1] = f.spine[SEGMENTS - 1].y; }

  // markings sit at a place along the spine and a little off centre; sizes are in body widths
  for (const kind of variety.marks) {
    const n = Math.floor(random(kind.n[0], kind.n[1] + 1));
    for (let k = 0; k < n; k++) {
      const at = random(0.2, 6.4), r = random(kind.r[0], kind.r[1]);
      f.marks.push({ at, off: random(-0.5, 0.5), rx: r * random(1.0, 1.5), ry: r * random(0.7, 1), rot: random(-0.6, 0.6), c: kind.c });
      // a smaller blob beside it, so the edge reads as a blotch and not an ellipse
      f.marks.push({ at: constrain(at + random(-0.8, 0.8), 0, 7.4), off: random(-0.7, 0.7), rx: r * 0.62, ry: r * 0.5, rot: random(-1, 1), c: kind.c });
    }
  }
  koi.push(f);
}

function addRipple(x, y, max, strength) {
  const r = ripples[rippleCursor];
  rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
  r.alive = true; r.x = x; r.y = y; r.r = 4; r.max = max; r.a = strength || 1;
}

/** Takes the next slot after the motes, overwriting the oldest droplet or bubble. */
function spawn(kind, x, y, vx, vy, vz, life, r) {
  const p = parts[partCursor];
  partCursor = partCursor + 1 >= MAX_PARTICLES ? MOTES : partCursor + 1;
  p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.z = 0; p.vz = vz; p.life = life; p.max = life; p.r = r;
}

function splash(x, y, n, power, unit) {
  for (let i = 0; i < n; i++) {
    const a = random(TAU), v = random(40, 150) * power * unit;
    spawn(DROPLET, x, y, Math.cos(a) * v, Math.sin(a) * v, random(170, 330) * power * unit, 1.2, random(1.4, 2.6) * unit);
  }
}

function dropFood(x, y, n) {
  const unit = Math.min(width, height) / 800;
  for (let i = 0; i < n; i++) {
    const p = food[foodCursor];
    foodCursor = (foodCursor + 1) % MAX_FOOD;
    p.alive = true; p.x = x + random(-24, 24); p.y = y + random(-24, 24); p.life = 14; p.bob = random(TAU); p.drop = 1;
  }
  addRipple(x, y, 90, 1);
  splash(x, y, 4, 0.8, unit);
  if (millis() - lastPlopAt > 45) {
    lastPlopAt = millis();
    const pitch = random(360, 640);                      // every plop lands on a different note
    Lab.sound.tone(pitch, 0.11, 'sine', 0.07, pitch * 0.42);
    Lab.sound.noise(0.05, 0.03, random(1800, 2600), 1.2);
  }
}

/** Five handfuls, one after another, so they read (and sound) like separate drops. */
function sprinkleFood() { sprinkleLeft = 5; sprinkleIn = 0; }

// ------------------------------------------------------------------ simulation
function steerKoi(f, dt, unit) {
  let ax = 0, ay = 0;

  // boids: separation, alignment, cohesion
  let sepX = 0, sepY = 0, aliX = 0, aliY = 0, cohX = 0, cohY = 0, n = 0;
  for (const o of koi) {
    if (o === f) continue;
    const dx = o.x - f.x, dy = o.y - f.y;
    const d = Math.hypot(dx, dy);
    if (d < 150 * unit && d > 0.01) {
      n++;
      aliX += o.vx; aliY += o.vy; cohX += o.x; cohY += o.y;
      if (d < 55 * unit) { sepX -= dx / d * (55 * unit - d); sepY -= dy / d * (55 * unit - d); }
    }
  }
  if (n) {
    ax += sepX * 3 + (aliX / n - f.vx) * 0.6 + (cohX / n - f.x) * 0.25;
    ay += sepY * 3 + (aliY / n - f.vy) * 0.6 + (cohY / n - f.y) * 0.25;
  }

  // lazy wandering, from smooth noise so turns are gradual
  f.wander += dt * 0.35;
  const wa = noise(f.wander) * TAU * 4;
  ax += Math.cos(wa) * 45; ay += Math.sin(wa) * 45;

  // food: head for the nearest pellet
  let nearest = null, nd = 420 * unit;
  for (let i = 0; i < MAX_FOOD; i++) {
    const p = food[i];
    if (!p.alive) continue;
    const d = Math.hypot(p.x - f.x, p.y - f.y);
    if (d < nd) { nd = d; nearest = p; }
  }
  if (nearest) {
    ax += (nearest.x - f.x) / nd * 420; ay += (nearest.y - f.y) / nd * 420;
    if (nd < 16 * unit * f.size) {
      nearest.alive = false;
      f.size = Math.min(1.7, f.size + 0.02);
      addRipple(nearest.x, nearest.y, 40, 0.7);
      for (let k = 0; k < 2; k++) {
        spawn(BUBBLE, nearest.x + random(-6, 6) * unit, nearest.y + random(-6, 6) * unit, random(-10, 10), random(-22, -8), 0, random(0.45, 0.8), random(2, 4) * unit);
      }
      if (millis() - lastPopAt > 40) {
        lastPopAt = millis();
        const pitch = random(850, 1250);
        Lab.sound.tone(pitch, 0.045, 'sine', 0.035, pitch * 1.7);   // a bubble: short, sliding up
      }
    }
  }

  // hands: fast = danger, slow = interesting
  for (const hand of Lab.hands) {
    const dx = f.x - hand.palm.x, dy = f.y - hand.palm.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    if (hand.speed > 520 && d < 300 * unit) {
      ax += dx / d * 2600; ay += dy / d * 2600;
      if (f.startle < 0.3) addRipple(f.x, f.y, 44, 0.4);
      f.startle = 1;
    } else if (hand.speed < 220 && d < 320 * unit && !nearest) {
      const ring = 90 * unit + hand.size * 0.6;   // orbit the hand at a polite distance
      const pull = (d - ring) / d;
      ax += -dx * pull * 1.6 + -dy / d * 60;
      ay += -dy * pull * 1.6 + dx / d * 60;
    }
  }

  // stay in the pond
  const m = 70 * unit;
  if (f.x < m) ax += (m - f.x) * 8; else if (f.x > width - m) ax -= (f.x - (width - m)) * 8;
  if (f.y < m) ay += (m - f.y) * 8; else if (f.y > height - m) ay -= (f.y - (height - m)) * 8;

  f.vx += ax * dt; f.vy += ay * dt;
  f.startle = Math.max(0, f.startle - dt * 0.9);
  const cruise = (70 + (nearest ? 70 : 0)) * unit, maxV = cruise + f.startle * 380 * unit;
  let sp = Math.hypot(f.vx, f.vy) || 1;
  if (sp > maxV) { f.vx *= maxV / sp; f.vy *= maxV / sp; }
  else if (sp < cruise * 0.6) { f.vx *= 1 + dt * 2; f.vy *= 1 + dt * 2; }
  f.x += f.vx * dt; f.y += f.vy * dt;

  // drag the spine behind the head
  sp = Math.hypot(f.vx, f.vy);
  f.phase += dt * (4 + sp * 0.05);
  const seg = 9 * f.size * unit;
  f.spine[0].x = f.x; f.spine[0].y = f.y;
  for (let i = 1; i < SEGMENTS; i++) {
    const a = f.spine[i - 1], b = f.spine[i];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    b.x = a.x + Math.cos(ang) * seg; b.y = a.y + Math.sin(ang) * seg;
  }

  // remember where the tail has been, for the wake
  f.trailIn -= dt;
  if (f.trailIn <= 0) {
    f.trailIn = 0.045;
    f.trail.copyWithin(2, 0, (TRAIL - 1) * 2);
    f.trail[0] = f.spine[SEGMENTS - 1].x; f.trail[1] = f.spine[SEGMENTS - 1].y;
  }
}

/** Work out this frame's centre line once: the swim wave bends it sideways, more toward the tail. */
function poseKoi(f, unit) {
  const s = f.spine, amp = 0.55 * unit * f.size * (1 + f.startle * 0.8);
  for (let i = 0; i < SEGMENTS; i++) {
    const a = s[i > 0 ? i - 1 : 0], b = s[i < SEGMENTS - 1 ? i + 1 : i];
    let tx = a.x - b.x, ty = a.y - b.y;                  // points toward the head
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const wob = Math.sin(f.phase - i * 0.7) * i * amp;
    f.nx[i] = -ty; f.ny[i] = tx;
    f.cx[i] = s[i].x - ty * wob; f.cy[i] = s[i].y + tx * wob;
    f.an[i] = Math.atan2(ty, tx);
  }
  const e = SEGMENTS - 1;
  f.tailA = Math.atan2(f.cy[e] - f.cy[e - 1], f.cx[e] - f.cx[e - 1]) + Math.sin(f.phase - 5.4) * 0.42 * (1 + f.startle * 0.5);
}

// ------------------------------------------------------------------ koi shapes
// Each of these adds a sub-path to the current path. The caller begins, fills and strokes.

/** The body: one smooth outline from the snout, down one flank to the tail root and back. */
function bodyPath(f, w, ox, oy) {
  const n = SEGMENTS * 2 + 1;
  PX[0] = f.cx[0] + f.ny[0] * w * 0.95 + ox;            // snout, ahead of the first spine point
  PY[0] = f.cy[0] - f.nx[0] * w * 0.95 + oy;
  for (let i = 0; i < SEGMENTS; i++) {
    const bw = w * BODY[i];
    PX[1 + i] = f.cx[i] + f.nx[i] * bw + ox;     PY[1 + i] = f.cy[i] + f.ny[i] * bw + oy;
    PX[n - 1 - i] = f.cx[i] - f.nx[i] * bw + ox; PY[n - 1 - i] = f.cy[i] - f.ny[i] * bw + oy;
  }
  // a curve through the midpoints, using the points themselves as handles
  ctx.moveTo((PX[n - 1] + PX[0]) / 2, (PY[n - 1] + PY[0]) / 2);
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    ctx.quadraticCurveTo(PX[i], PY[i], (PX[i] + PX[j]) / 2, (PY[i] + PY[j]) / 2);
  }
  ctx.closePath();
}

/** The tail fin: two lobes and a notch, swinging a beat behind the body. */
function tailPath(f, w, k, ox, oy) {
  const e = SEGMENTS - 1, bx = f.cx[e] + ox, by = f.cy[e] + oy, a = f.tailA, L = w * 2.4 * k;
  const sw = Math.sin(f.phase - 6.3) * 0.18;
  const px = -Math.sin(a) * w * 0.17, py = Math.cos(a) * w * 0.17;
  ctx.moveTo(bx + px, by + py);
  ctx.quadraticCurveTo(bx + Math.cos(a + 0.8) * L * 0.55, by + Math.sin(a + 0.8) * L * 0.55, bx + Math.cos(a + 0.42 + sw) * L, by + Math.sin(a + 0.42 + sw) * L);
  ctx.quadraticCurveTo(bx + Math.cos(a + 0.1) * L * 0.8, by + Math.sin(a + 0.1) * L * 0.8, bx + Math.cos(a + sw) * L * 0.55, by + Math.sin(a + sw) * L * 0.55);
  ctx.quadraticCurveTo(bx + Math.cos(a - 0.1) * L * 0.8, by + Math.sin(a - 0.1) * L * 0.8, bx + Math.cos(a - 0.42 + sw) * L, by + Math.sin(a - 0.42 + sw) * L);
  ctx.quadraticCurveTo(bx + Math.cos(a - 0.8) * L * 0.55, by + Math.sin(a - 0.8) * L * 0.55, bx - px, by - py);
  ctx.closePath();
}

/** A side fin rooted on the flank at spine point i, swept back by `spread` radians. */
function finPath(f, i, side, w, len, spread, ox, oy) {
  const bx = f.cx[i] + f.nx[i] * side * w * BODY[i] * 0.8 + ox, by = f.cy[i] + f.ny[i] * side * w * BODY[i] * 0.8 + oy;
  const a = f.an[i] + Math.PI - side * spread;           // straight back, then out to the side
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(bx + Math.cos(a - side * 0.55) * len * 0.6, by + Math.sin(a - side * 0.55) * len * 0.6, bx + Math.cos(a) * len, by + Math.sin(a) * len);
  ctx.quadraticCurveTo(bx + Math.cos(a + side * 0.5) * len * 0.55, by + Math.sin(a + side * 0.5) * len * 0.55, bx, by);
}

function finsPath(f, w, k, ox, oy) {
  const flap = Math.sin(f.phase) * 0.22;
  finPath(f, 2, 1, w, w * 2.0 * k, 0.95 + flap, ox, oy);
  finPath(f, 2, -1, w, w * 2.0 * k, 0.95 - flap, ox, oy);
  finPath(f, 5, 1, w, w * 1.0 * k, 0.8 - flap, ox, oy);
  finPath(f, 5, -1, w, w * 1.0 * k, 0.8 + flap, ox, oy);
}

/** A line down the back from spine point `from` to `to`, leaning sideways by `lean`. */
function backPath(f, from, to, lean) {
  ctx.moveTo(f.cx[from] + f.nx[from] * lean, f.cy[from] + f.ny[from] * lean);
  for (let i = from + 1; i < to; i++) {
    ctx.quadraticCurveTo(f.cx[i] + f.nx[i] * lean, f.cy[i] + f.ny[i] * lean, (f.cx[i] + f.cx[i + 1]) / 2 + f.nx[i] * lean, (f.cy[i] + f.cy[i + 1]) / 2 + f.ny[i] * lean);
  }
  ctx.lineTo(f.cx[to] + f.nx[to] * lean, f.cy[to] + f.ny[to] * lean);
}

function drawKoiShadow(f, unit) {
  const w = 13 * f.size * unit, ox = 9 * unit * f.size, oy = 14 * unit * f.size;
  ctx.lineWidth = w * 0.5;
  ctx.beginPath();
  bodyPath(f, w, ox, oy);
  tailPath(f, w, 1, ox, oy);
  finsPath(f, w, 1, ox, oy);
  ctx.fill();
  ctx.stroke();                                         // a wide faint stroke feathers the edge
}

/** Two ribbons of disturbed water spreading out behind a fish that is bolting. */
function drawWake(f, unit) {
  const w = 13 * f.size * unit, T = f.trail;
  for (let band = 0; band < 2; band++) {
    const k0 = band ? 3 : 0, k1 = band ? TRAIL - 1 : 3;
    ctx.globalAlpha = f.startle * (band ? 0.12 : 0.28);
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let k = k0; k <= k1; k++) {
        const a = k > 0 ? k - 1 : 0, b = k < TRAIL - 1 ? k + 1 : k;
        let tx = T[b * 2] - T[a * 2], ty = T[b * 2 + 1] - T[a * 2 + 1];
        const l = Math.hypot(tx, ty) || 1, out = side * (w * 0.5 + k * w * 0.3);
        const x = T[k * 2] - ty / l * out, y = T[k * 2 + 1] + tx / l * out;
        if (k === k0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}

function drawKoi(f, unit) {
  const w = 13 * f.size * unit, v = f.variety;

  // fins and tail: two translucent layers, so they thicken toward the root
  ctx.fillStyle = v.fin;
  ctx.globalAlpha = 0.5;
  ctx.beginPath(); finsPath(f, w, 1, 0, 0); tailPath(f, w, 1, 0, 0); ctx.fill();
  ctx.globalAlpha = 0.38;
  ctx.beginPath(); finsPath(f, w, 0.62, 0, 0); tailPath(f, w, 0.6, 0, 0); ctx.fill();
  ctx.globalAlpha = 1;

  // body, with everything on its skin clipped to the silhouette
  ctx.save();
  ctx.beginPath();
  bodyPath(f, w, 0, 0);
  ctx.fillStyle = v.base;
  ctx.fill();
  ctx.clip();

  for (const m of f.marks) {
    const i = m.at | 0, u = m.at - i, side = m.off * w * BODY[i];
    ctx.fillStyle = m.c;
    ctx.beginPath();
    ctx.ellipse(f.cx[i] + (f.cx[i + 1] - f.cx[i]) * u + f.nx[i] * side, f.cy[i] + (f.cy[i + 1] - f.cy[i]) * u + f.ny[i] * side, m.rx * w, m.ry * w, f.an[i] + m.rot, 0, TAU);
    ctx.fill();
  }

  if (v.scales) {                                         // Ogon: rows of scale edges catching the light
    ctx.strokeStyle = 'rgba(150,92,0,0.3)';
    ctx.lineWidth = Math.max(1, w * 0.07);
    ctx.beginPath();
    for (let i = 1; i < 7; i++) {
      for (let side = -1; side <= 1; side++) {
        const x = f.cx[i] + f.nx[i] * side * w * BODY[i] * 0.5, y = f.cy[i] + f.ny[i] * side * w * BODY[i] * 0.5, r = w * BODY[i] * 0.3;
        ctx.moveTo(x + Math.cos(f.an[i] + 2.1) * r, y + Math.sin(f.an[i] + 2.1) * r);
        ctx.arc(x, y, r, f.an[i] + 2.1, f.an[i] + 4.2);
      }
    }
    ctx.stroke();
  }

  // roundness: flanks fall into shade, the ridge of the back catches light
  ctx.strokeStyle = 'rgba(0,18,24,0.36)';
  ctx.lineWidth = w * 0.5;
  ctx.beginPath(); bodyPath(f, w, 0, 0); ctx.stroke();
  ctx.strokeStyle = v.ridge;
  ctx.lineWidth = w * 0.46;
  ctx.beginPath(); backPath(f, 1, 6, 0); ctx.stroke();
  // dorsal fin: seen from above it is a thin blade that leans with each stroke
  ctx.strokeStyle = 'rgba(40,20,10,0.3)';
  ctx.lineWidth = Math.max(1, w * 0.13);
  ctx.beginPath(); backPath(f, 2, 5, Math.sin(f.phase - 2.1) * w * 0.12); ctx.stroke();
  // gill line
  ctx.strokeStyle = 'rgba(0,18,24,0.22)';
  ctx.lineWidth = Math.max(1, w * 0.08);
  ctx.beginPath(); ctx.arc(f.cx[0], f.cy[0], w * 0.78, f.an[0] + 2.0, f.an[0] + 4.28); ctx.stroke();
  ctx.restore();

  // eyes, and barbels on the bigger fish
  const tx = f.ny[0], ty = -f.nx[0], nx = f.nx[0], ny = f.ny[0];
  const ex = f.cx[0] + tx * w * 0.3, ey = f.cy[0] + ty * w * 0.3, er = Math.max(1.2, w * 0.12);
  ctx.fillStyle = '#0b0d10';
  ctx.beginPath();
  ctx.arc(ex + nx * w * 0.5, ey + ny * w * 0.5, er, 0, TAU);
  ctx.moveTo(ex - nx * w * 0.5 + er, ey - ny * w * 0.5);
  ctx.arc(ex - nx * w * 0.5, ey - ny * w * 0.5, er, 0, TAU);
  ctx.fill();
  if (f.size > 1.1) {
    const sx = f.cx[0] + tx * w * 0.78, sy = f.cy[0] + ty * w * 0.78, sway = Math.sin(f.phase * 0.7) * w * 0.1;
    ctx.strokeStyle = v.fin;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(1, w * 0.07);
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      ctx.moveTo(sx + nx * side * w * 0.25, sy + ny * side * w * 0.25);
      ctx.quadraticCurveTo(sx + tx * w * 0.35 + nx * side * w * 0.5, sy + ty * w * 0.35 + ny * side * w * 0.5, sx + tx * w * 0.2 + nx * side * (w * 0.8 + sway), sy + ty * w * 0.2 + ny * side * (w * 0.8 + sway));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------------ water layers
function drawFood(dt, t, unit) {
  const r = 3.5 * unit + 1;
  for (let i = 0; i < MAX_FOOD; i++) {
    const p = food[i];
    if (!p.alive) continue;
    p.life -= dt;
    if (p.life <= 0) { p.alive = false; continue; }
    p.drop = Math.max(0, p.drop - dt * 5);               // falls in from above, then floats
    const y = p.y + Math.sin(t * 4 + p.bob) * 2, fade = Math.min(1, p.life * 0.5), grow = 1 + p.drop * 1.3;
    ctx.globalAlpha = 0.4 * fade * (1 - p.drop);
    ctx.fillStyle = '#00080b';
    ctx.beginPath(); ctx.arc(p.x + 5 * unit, y + 8 * unit, r * 1.15, 0, TAU); ctx.fill();
    ctx.globalAlpha = fade;
    ctx.fillStyle = '#d6a45c';
    ctx.beginPath(); ctx.arc(p.x, y, r * grow, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f6dcae';
    ctx.beginPath(); ctx.arc(p.x - r * 0.3, y - r * 0.3, r * 0.35 * grow, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles(kind, dt, t, unit) {
  const from = kind === MOTE ? 0 : MOTES, to = kind === MOTE ? MOTES : MAX_PARTICLES;
  for (let i = from; i < to; i++) {
    const p = parts[i];
    if (p.kind !== kind) continue;
    if (kind === MOTE) {
      // dust and pollen hanging in the water, drifting and winking
      p.x += (p.vx + Math.sin(t * 0.3 + p.seed) * 4) * dt;
      p.y += (p.vy + Math.cos(t * 0.23 + p.seed) * 3) * dt;
      if (p.x < -4) p.x = width + 4; else if (p.x > width + 4) p.x = -4;
      if (p.y < -4) p.y = height + 4; else if (p.y > height + 4) p.y = -4;
      ctx.globalAlpha = 0.13 + 0.1 * Math.sin(t * 0.8 + p.seed * 7);
      ctx.fillStyle = '#d2ebd7';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * unit, 0, TAU); ctx.fill();
      continue;
    }
    p.life -= dt;
    if (p.life <= 0) { p.kind = DEAD; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (kind === DROPLET) {
      // thrown up off the surface; z is its height, drawn as a shift up the screen
      p.z += p.vz * dt; p.vz -= 1100 * unit * dt;
      if (p.z < 0) { p.kind = DEAD; addRipple(p.x, p.y, 14 * unit, 0.4); continue; }
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = '#00080b';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#d7f5ff';
      ctx.beginPath(); ctx.arc(p.x, p.y - p.z, p.r, 0, TAU); ctx.fill();
    } else {
      // a bubble swells as it rises, then is gone
      const k = p.life / p.max, r = p.r * (1.9 - k);
      ctx.globalAlpha = 0.7 * k;
      ctx.strokeStyle = '#c8f0fa';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x - r * 0.35, p.y - r * 0.35, Math.max(0.7, r * 0.22), 0, TAU); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/** Two copies of the tile, at different sizes, sliding different ways. Additive, very faint. */
function drawCaustics(t, unit) {
  const scale = Math.max(1, unit);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = causticPattern;
  for (let layer = 0; layer < 2; layer++) {
    const s = (layer ? 4.4 : 3) * scale, span = 128 * s;
    const ox = (layer ? -t * 9 : t * 14) % span, oy = (layer ? t * 6 : t * 8) % span;
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.globalAlpha = layer ? 0.05 : 0.06;
    ctx.fillRect(-128, -128, width / s + 256, height / s + 256);
  }
  ctx.restore();
}

function drawPads(dt, unit) {
  for (const p of pads) {
    for (const hand of Lab.hands) {
      const d = Math.hypot(p.x - hand.palm.x, p.y - hand.palm.y);
      if (d < p.r + hand.size) { p.vx += hand.vel.x * dt * 2; p.vy += hand.vel.y * dt * 2; }
    }
    p.drift += dt * 0.1;
    p.vx += (noise(p.drift) - 0.5) * 6 * dt; p.vy += (noise(p.drift + 50) - 0.5) * 6 * dt;
    p.vx *= 0.97; p.vy *= 0.97;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += (p.vx + p.vy) * dt * 0.01;
    if (p.x < p.r || p.x > width - p.r) { p.vx *= -0.6; p.x = constrain(p.x, p.r, width - p.r); }
    if (p.y < p.r || p.y > height - p.r) { p.vy *= -0.6; p.y = constrain(p.y, p.r, height - p.r); }

    // a fish passing under, or a ripple crossing, rocks the pad; a spring settles it
    let push = 0;
    for (const f of koi) {
      const dx = f.x - p.x, dy = f.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) push += dt * (0.8 + f.startle * 4);
    }
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = ripples[i];
      if (r.alive && Math.abs(Math.hypot(r.x - p.x, r.y - p.y) - r.r) < p.r * 0.6) push += dt * 5 * (1 - r.r / r.max) * r.a;
    }
    p.tiltV += push * 5 + (-p.tilt * 36 - p.tiltV * 3) * dt;
    p.tilt = constrain(p.tilt + p.tiltV * dt, -1, 1);

    const half = p.sprite.width / 2, c = Math.cos(p.rot), s = Math.sin(p.rot);
    ctx.setTransform(c, s, -s, c, p.x + 10 * unit, p.y + 15 * unit);
    ctx.drawImage(p.shadow, -half, -half);
    const a = p.rot + p.tilt * 0.12, sx = 1 + p.tilt * 0.04, sy = 1 - p.tilt * 0.04;
    ctx.setTransform(Math.cos(a) * sx, Math.sin(a) * sx, -Math.sin(a) * sy, Math.cos(a) * sy, p.x, p.y);
    ctx.drawImage(p.sprite, -half, -half);
    if (p.bloom) {
      const size = p.r * 1.15, lean = p.tilt * p.r * 0.1;
      ctx.translate(Math.cos(p.bloomAt) * p.r * 0.3 + lean, Math.sin(p.bloomAt) * p.r * 0.3);
      ctx.rotate(p.tilt * 0.35);
      ctx.scale(1 + p.tilt * 0.1, 1 - p.tilt * 0.1);
      ctx.drawImage(lotus, -size / 2, -size / 2, size, size);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawRipples(dt) {
  // rings: a strong outer one and a fainter one inside it
  ctx.strokeStyle = '#a0e1f0';
  for (let i = 0; i < MAX_RIPPLES; i++) {
    const r = ripples[i];
    if (!r.alive) continue;
    r.r += (r.max - r.r) * dt * 2.4 + 20 * dt;
    const k = 1 - r.r / r.max;
    if (k <= 0.02) { r.alive = false; continue; }
    ctx.globalAlpha = 0.78 * k * r.a;
    ctx.lineWidth = 1 + 3 * k;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.4 * k * r.a;
    ctx.lineWidth = 1 + 1.5 * k;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * 0.66, 0, TAU); ctx.stroke();
  }
  // a short, sharp glint on the side of each ring that faces the light
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < MAX_RIPPLES; i++) {
    const r = ripples[i];
    if (!r.alive) continue;
    ctx.globalAlpha = Math.min(1, 1.3 * (1 - r.r / r.max) * r.a);
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, -2.55, -1.8); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ frame
function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const unit = Math.min(width, height) / 800; // keeps fish the same apparent size on any screen
  const t = millis() / 1000;
  ctx = drawingContext;
  ctx.globalAlpha = 1;
  ctx.drawImage(bed, 0, 0);
  Lab.update(width, height);

  let fastest = 0;
  for (const hand of Lab.hands) {
    if (hand.pinchStart) dropFood(hand.pinchPoint.x, hand.pinchPoint.y, 4);
    if (hand.speed > fastest) fastest = hand.speed;
    const last = lastRippleAt.get(hand.id) || 0;
    if (hand.speed > 260 && millis() - last > 130) {
      lastRippleAt.set(hand.id, millis());
      addRipple(hand.palm.x, hand.palm.y, 60 + hand.speed * 0.06, 0.8);
      if (hand.speed > 900) {                             // a slap: spray and a splash
        splash(hand.palm.x, hand.palm.y, 6, 1.2, unit);
        Lab.sound.noise(0.18, 0.06, 500, 0.7);
      }
    }
  }
  sweep.level(constrain((fastest - 450) / 2600, 0, 1) * 0.1);   // water rushing past a fast hand

  if (sprinkleLeft > 0 && (sprinkleIn -= dt) <= 0) {
    sprinkleLeft--; sprinkleIn = 0.09;
    dropFood(random(0.1, 0.9) * width, random(0.15, 0.85) * height, 2);
  }

  for (const f of koi) { steerKoi(f, dt, unit); poseKoi(f, unit); }

  // from the floor up
  drawParticles(MOTE, dt, t, unit);
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,6,9,0.4)';
  ctx.strokeStyle = 'rgba(0,6,9,0.13)';
  for (const f of koi) drawKoiShadow(f, unit);
  drawFood(dt, t, unit);
  ctx.strokeStyle = '#bfeaf5';
  ctx.lineWidth = 1.6 * unit;
  ctx.lineCap = 'round';
  for (const f of koi) if (f.startle > 0.25) drawWake(f, unit);
  ctx.globalAlpha = 1;
  for (const f of koi) drawKoi(f, unit);
  drawParticles(BUBBLE, dt, t, unit);
  drawCaustics(t, unit);

  // on the surface
  drawPads(dt, unit);
  ctx.drawImage(shade, 0, 0);
  drawRipples(dt);
  drawParticles(DROPLET, dt, t, unit);

  Lab.drawHands(ctx, 'rgba(180,235,255,0.7)');
}

function keyPressed() {
  if (key === 'a' || key === 'A') addKoi(width / 2, height / 2);
  else if (key === ' ') sprinkleFood();
}
