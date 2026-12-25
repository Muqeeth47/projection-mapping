/**
 * WALL EYES: your furniture is watching you.
 *
 * Inspired by @buildwbrendan's interactive eyes. Every object you outlined in Wall Mapper
 * gets a pair of eyes that follow your hands. (No outlines yet? A few pairs float on the wall.)
 * The eyes are drawn from scratch here; no code or art from other eye projects is used.
 *
 *   Move a hand      they follow it, and pupils widen as you get close
 *   Pinch or slap    poke one and it squeezes shut and shudders
 *   Walk away        after a while they doze off; come back and they startle awake
 *
 * Each pupil is a damped spring chasing its target, which gives the slight overshoot and
 * wobble that makes the eyes feel alive instead of glued to your hand.
 */

const IRIS = ['#4aa3ff', '#3ecf8e', '#c98a3c', '#b06cff', '#ff7a59'];

let eyes = [];
let lastSeenAt = 0;
let asleep = false;
let zoneSignature = '';

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  buildEyes();
  lastSeenAt = millis();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); buildEyes(); }

function addPair(cx, cy, r, gap, color) {
  const shared = { blinkIn: random(1.5, 5), blink: 0, hurt: 0 }; // a pair blinks together
  for (const side of [-1, 1]) eyes.push({ cx: cx + side * gap, cy, r, px: 0, py: 0, vx: 0, vy: 0, color, shared });
}

function buildEyes() {
  eyes = [];
  Lab.zones.load();
  zoneSignature = JSON.stringify(Lab.zones.list.map(z => z.id));
  Lab.zones.list.forEach((zone, i) => {
    const b = Lab.zones.bounds(zone, width, height);
    const color = IRIS[i % IRIS.length];
    if (b.w > b.h * 1.2) {
      const r = Math.min(b.h * 0.4, b.w * 0.2);
      addPair(b.cx, b.cy, r, r * 1.25, color);
    } else {
      // tall or square object: one big cyclops eye
      eyes.push({ cx: b.cx, cy: b.cy, r: Math.min(b.w, b.h) * 0.4, px: 0, py: 0, vx: 0, vy: 0, color, shared: { blinkIn: random(1.5, 5), blink: 0, hurt: 0 } });
    }
  });
  if (!eyes.length) {
    const u = Math.min(width, height);
    addPair(width * 0.25, height * 0.4, u * 0.08, u * 0.1, IRIS[0]);
    addPair(width * 0.6, height * 0.62, u * 0.11, u * 0.14, IRIS[1]);
    addPair(width * 0.8, height * 0.3, u * 0.055, u * 0.07, IRIS[4]);
  }
}

function poke(eye) {
  if (eye.shared.hurt > 0) return;
  eye.shared.hurt = 1;
  Lab.sound.tone(520, 0.18, 'square', 0.05, 240);
  Lab.sound.noise(0.08, 0.06, 900, 1);
}

function updateEye(eye, dt, hands) {
  const s = eye.shared;

  // look at the nearest hand, or drift lazily when nobody is around
  let tx = 0, ty = 0, closeness = 0;
  let nearest = null, nd = Infinity;
  for (const hand of hands) {
    const d = Math.hypot(hand.palm.x - eye.cx, hand.palm.y - eye.cy);
    if (d < nd) { nd = d; nearest = hand; }
  }
  const maxOff = eye.r * 0.42;
  if (nearest) {
    const dx = nearest.palm.x - eye.cx, dy = nearest.palm.y - eye.cy;
    const reach = Math.min(maxOff, nd * 0.2);
    tx = dx / (nd || 1) * reach; ty = dy / (nd || 1) * reach;
    closeness = constrain(1 - nd / (Math.min(width, height) * 0.6), 0, 1);
    const hitting = nd < eye.r * 1.2 && (nearest.pinchStart || nearest.speed > 900);
    if (hitting) poke(eye);
  } else if (!asleep) {
    const t = millis() * 0.0004 + eye.cx * 0.01;
    tx = (noise(t) - 0.5) * maxOff * 1.6; ty = (noise(t + 40) - 0.5) * maxOff;
  }

  // damped spring
  const k = 120, damping = 11;
  eye.vx += ((tx - eye.px) * k - eye.vx * damping) * dt;
  eye.vy += ((ty - eye.py) * k - eye.vy * damping) * dt;
  eye.px += eye.vx * dt; eye.py += eye.vy * dt;
  eye.dilate = lerp(eye.dilate || 0, closeness, 0.08);

  return s;
}

function updateLids(dt) {
  const done = new Set();
  for (const eye of eyes) {
    const s = eye.shared;
    if (done.has(s)) continue;
    done.add(s);
    s.hurt = Math.max(0, s.hurt - dt * 1.1);
    s.blinkIn -= dt;
    if (s.blinkIn <= 0) { s.blinkIn = random(2, 6); s.blinkT = 0.16; }
    s.blinkT = Math.max(0, (s.blinkT || 0) - dt);
    let target = s.blinkT > 0 ? 1 : 0;
    if (s.hurt > 0.15) target = 1;
    if (asleep) target = 0.94;
    s.blink = lerp(s.blink, target, target > s.blink ? 0.5 : 0.22);
  }
}

function drawEye(eye) {
  const s = eye.shared, r = eye.r;
  const shakeX = s.hurt > 0.15 ? Math.sin(millis() * 0.09) * r * 0.06 * s.hurt : 0;
  const ctx = drawingContext;
  push();
  translate(eye.cx + shakeX, eye.cy);

  // everything is clipped to the eyeball so lids and iris never spill out
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.92, 0, 0, Math.PI * 2);
  ctx.clip();

  noStroke();
  fill(250, 248, 240);
  ellipse(0, 0, r * 2, r * 2);

  const ir = r * 0.52;
  fill(eye.color);
  circle(eye.px, eye.py, ir * 2);
  stroke(0, 60);
  strokeWeight(Math.max(1, r * 0.02));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TWO_PI;
    line(eye.px + Math.cos(a) * ir * 0.45, eye.py + Math.sin(a) * ir * 0.45, eye.px + Math.cos(a) * ir * 0.95, eye.py + Math.sin(a) * ir * 0.95);
  }
  noStroke();
  fill(10);
  const startled = s.startle > 0 ? 0.5 : 1;
  circle(eye.px, eye.py, ir * (0.75 + (eye.dilate || 0) * 0.55) * startled);
  fill(255, 235);
  circle(eye.px - ir * 0.3, eye.py - ir * 0.32, ir * 0.3);

  // lids: black shapes closing from the top and a little from the bottom
  fill(0);
  const lid = s.blink;
  rect(-r, -r, r * 2, r * 2 * lid * 0.72);
  rect(-r, r - r * 2 * lid * 0.3, r * 2, r * 2);
  ctx.restore();

  noFill();
  stroke(255);
  strokeWeight(Math.max(2, r * 0.05));
  if (lid < 0.9) ellipse(0, 0, r * 2, r * 1.84);
  else line(-r * 0.85, r * 0.42, r * 0.85, r * 0.42); // shut: just the lash line
  pop();
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  background(0);
  Lab.update(width, height);

  // rebuild if outlines were edited in another tab
  if (frameCount % 120 === 0) {
    const raw = localStorage.getItem('lab.zones') || '[]';
    let sig = zoneSignature;
    try { sig = JSON.stringify(JSON.parse(raw).map(z => z.id)); } catch (e) {}
    if (sig !== zoneSignature) buildEyes();
  }

  const hands = Lab.hands;
  if (hands.length) {
    if (asleep) {
      asleep = false;
      for (const e of eyes) { e.shared.startle = 0.7; e.shared.blink = 0; }
      Lab.sound.tone(700, 0.12, 'sine', 0.06, 1100);
    }
    lastSeenAt = millis();
  } else if (!asleep && millis() - lastSeenAt > 12000) {
    asleep = true;
    Lab.sound.tone(300, 0.6, 'sine', 0.04, 150);
  }

  for (const eye of eyes) updateEye(eye, dt, hands);
  updateLids(dt);
  const seen = new Set();
  for (const eye of eyes) { if (!seen.has(eye.shared)) { seen.add(eye.shared); eye.shared.startle = Math.max(0, (eye.shared.startle || 0) - dt); } }
  for (const eye of eyes) drawEye(eye);

  if (asleep) {
    noStroke();
    fill(255, 160);
    textFont('Fredoka');
    textAlign(CENTER, CENTER);
    const first = eyes[0];
    for (let i = 0; i < 3; i++) {
      const k = ((millis() * 0.0004 + i / 3) % 1);
      textSize(first.r * (0.3 + k * 0.4));
      fill(255, 200 * (1 - k));
      text('z', first.cx + first.r * (1.2 + k * 1.2), first.cy - first.r * (1 + k * 1.6));
    }
  }
}

function keyPressed() { if (key === 'r' || key === 'R') buildEyes(); }
