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
 */

const SEGMENTS = 9;
const PALETTES = [
  { base: '#fff4e6', patch: '#ff7a1a' },
  { base: '#ff8a2a', patch: '#fff4e6' },
  { base: '#fff4e6', patch: '#e23b2e' },
  { base: '#ffd23f', patch: '#ff7a1a' },
  { base: '#f4f4f4', patch: '#22262e' }
];

let koi = [];
let food = [];
let ripples = [];
let pads = [];
let lastRippleAt = new Map();

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  for (let i = 0; i < 12; i++) addKoi();
  for (let i = 0; i < 5; i++) {
    pads.push({ x: random(width), y: random(height), r: random(0.035, 0.06) * Math.min(width, height), vx: 0, vy: 0, rot: random(TWO_PI), drift: random(1000) });
  }
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }

function addKoi(x, y) {
  if (koi.length >= 40) return;
  const a = random(TWO_PI);
  const f = {
    x: x !== undefined ? x : random(width), y: y !== undefined ? y : random(height),
    vx: Math.cos(a) * 60, vy: Math.sin(a) * 60,
    size: random(0.8, 1.25), palette: random(PALETTES),
    patches: Array.from({ length: SEGMENTS }, () => random() < 0.35),
    wander: random(1000), startle: 0, phase: random(TWO_PI), spine: []
  };
  for (let i = 0; i < SEGMENTS; i++) f.spine.push({ x: f.x - Math.cos(a) * i * 10, y: f.y - Math.sin(a) * i * 10 });
  koi.push(f);
}

function addRipple(x, y, max, strength) {
  if (ripples.length < 60) ripples.push({ x, y, r: 4, max, a: strength || 1 });
}

function dropFood(x, y, n) {
  for (let i = 0; i < n; i++) {
    food.push({ x: x + random(-24, 24), y: y + random(-24, 24), life: 14, bob: random(TWO_PI) });
  }
  if (food.length > 60) food.splice(0, food.length - 60);
  addRipple(x, y, 90, 1);
  Lab.sound.noise(0.12, 0.08, 900, 2);
}

function sprinkleFood() {
  for (let i = 0; i < 5; i++) dropFood(random(0.1, 0.9) * width, random(0.15, 0.85) * height, 2);
}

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
  const wa = noise(f.wander) * TWO_PI * 4;
  ax += Math.cos(wa) * 45; ay += Math.sin(wa) * 45;

  // food: head for the nearest pellet
  let nearest = null, nd = 420 * unit;
  for (const p of food) {
    const d = Math.hypot(p.x - f.x, p.y - f.y);
    if (d < nd) { nd = d; nearest = p; }
  }
  if (nearest) {
    ax += (nearest.x - f.x) / nd * 420; ay += (nearest.y - f.y) / nd * 420;
    if (nd < 16 * unit * f.size) {
      food.splice(food.indexOf(nearest), 1);
      f.size = Math.min(1.7, f.size + 0.02);
      addRipple(nearest.x, nearest.y, 40, 0.7);
      Lab.sound.tone(random(500, 700), 0.05, 'sine', 0.04, 300);
    }
  }

  // hands: fast = danger, slow = interesting
  for (const hand of Lab.hands) {
    const dx = f.x - hand.palm.x, dy = f.y - hand.palm.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    if (hand.speed > 520 && d < 300 * unit) {
      ax += dx / d * 2600; ay += dy / d * 2600;
      if (f.startle < 0.3) addRipple(f.x, f.y, 50, 0.6);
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
}

// ------------------------------------------------------------------ drawing
const BODY = [0.75, 1, 1.05, 0.95, 0.8, 0.62, 0.45, 0.3, 0.18]; // body width along the spine

function drawKoi(f, unit) {
  const w = 13 * f.size * unit;
  const heading = Math.atan2(f.vy, f.vx);
  noStroke();

  // side fins
  const fin = f.spine[2];
  const finA = Math.atan2(f.spine[1].y - fin.y, f.spine[1].x - fin.x);
  fill(red(f.palette.base), green(f.palette.base), blue(f.palette.base), 150);
  for (const side of [-1, 1]) {
    push();
    translate(fin.x, fin.y);
    rotate(finA + side * (2.2 + Math.sin(f.phase) * 0.25));
    ellipse(w * 0.9, 0, w * 1.6, w * 0.6);
    pop();
  }

  // tail, wagging
  const tail = f.spine[SEGMENTS - 1], before = f.spine[SEGMENTS - 2];
  const tailA = Math.atan2(tail.y - before.y, tail.x - before.x) + Math.sin(f.phase) * 0.5;
  push();
  translate(tail.x, tail.y);
  rotate(tailA);
  triangle(0, 0, w * 1.7, -w * 0.9, w * 1.7, w * 0.9);
  pop();

  // body, tail to head so the head sits on top
  for (let i = SEGMENTS - 1; i >= 0; i--) {
    const s = f.spine[i];
    const wob = Math.sin(f.phase - i * 0.7) * i * 0.5 * unit;
    const nx = -Math.sin(heading), ny = Math.cos(heading);
    fill(f.patches[i] ? f.palette.patch : f.palette.base);
    circle(s.x + nx * wob, s.y + ny * wob, w * 2 * BODY[i]);
  }
  // eyes
  fill(20);
  const hx = Math.cos(heading), hy = Math.sin(heading);
  circle(f.x + hx * w * 0.3 - hy * w * 0.5, f.y + hy * w * 0.3 + hx * w * 0.5, w * 0.28);
  circle(f.x + hx * w * 0.3 + hy * w * 0.5, f.y + hy * w * 0.3 - hx * w * 0.5, w * 0.28);
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const unit = Math.min(width, height) / 800; // keeps fish the same apparent size on any screen
  background(1, 20, 28);
  Lab.update(width, height);

  for (const hand of Lab.hands) {
    if (hand.pinchStart) dropFood(hand.pinchPoint.x, hand.pinchPoint.y, 4);
    const last = lastRippleAt.get(hand.id) || 0;
    if (hand.speed > 260 && millis() - last > 130) {
      lastRippleAt.set(hand.id, millis());
      addRipple(hand.palm.x, hand.palm.y, 60 + hand.speed * 0.06, 0.8);
      if (hand.speed > 900) Lab.sound.noise(0.18, 0.06, 500, 0.7);
    }
  }

  // food
  noStroke();
  for (let i = food.length - 1; i >= 0; i--) {
    const p = food[i];
    p.life -= dt;
    if (p.life <= 0) { food.splice(i, 1); continue; }
    fill(214, 164, 92, Math.min(255, p.life * 120));
    circle(p.x, p.y + Math.sin(millis() * 0.004 + p.bob) * 2, 7 * unit + 2);
  }

  for (const f of koi) steerKoi(f, dt, unit);
  for (const f of koi) drawKoi(f, unit);

  // lily pads float above the fish and get nudged by passing hands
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
    fill(46, 160, 90, 235);
    arc(p.x, p.y, p.r * 2, p.r * 2, p.rot + 0.35, p.rot + TWO_PI - 0.05, PIE);
    stroke(30, 120, 66);
    strokeWeight(2);
    for (let k = 1; k < 6; k++) {
      const a = p.rot + 0.35 + k * 0.95;
      line(p.x, p.y, p.x + Math.cos(a) * p.r * 0.85, p.y + Math.sin(a) * p.r * 0.85);
    }
    noStroke();
  }

  // ripples
  noFill();
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    r.r += (r.max - r.r) * dt * 2.4 + 20 * dt;
    const k = 1 - r.r / r.max;
    if (k <= 0.02) { ripples.splice(i, 1); continue; }
    stroke(160, 225, 240, 200 * k * r.a);
    strokeWeight(1 + 3 * k);
    circle(r.x, r.y, r.r * 2);
  }

  Lab.drawHands(drawingContext, 'rgba(180,235,255,0.7)');
}

function keyPressed() {
  if (key === 'a' || key === 'A') addKoi(width / 2, height / 2);
  else if (key === ' ') sprinkleFood();
}
