/**
 * BLOB BOP: critters pop out of the wall. Slap them before they duck back in.
 *
 * A hit needs two things: your hand over the blob, and your hand moving fast (a real swing).
 * Resting a hand on the wall does nothing, which keeps it a game of reflexes. A pinch or a
 * mouse click also counts, so it is playable without a camera.
 *
 *   Green blob   +10        Gold blob   +30, gone in a blink        Spiky blob   -20, leave it alone
 *
 * Chain hits without a miss to build a multiplier. No keyboard needed on the wall:
 * hold a hand on the big circle to start.
 */

const ROUND_SECONDS = 45;
const TYPES = {
  normal: { score: 10, life: 1.9, body: '#7fe3a0', dark: '#2f9e5b' },
  gold: { score: 30, life: 0.95, body: '#ffe45c', dark: '#d9a400' },
  spiky: { score: -20, life: 2.2, body: '#ff5c6c', dark: '#b3243a' }
};

let state = 'idle';          // idle | playing | over
let blobs = [];
let sparks = [];
let floaters = [];
let score = 0, best = 0, combo = 0, lastHitAt = 0;
let timeLeft = ROUND_SECONDS;
let spawnIn = 0;
let dwell = 0;               // how long a hand has rested on the start circle
let shake = 0;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  best = parseInt(localStorage.getItem('lab.blobbop.best') || '0', 10) || 0;
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }
function unit() { return Math.min(width, height) / 800; }

function startRound() {
  state = 'playing';
  blobs = []; sparks = []; floaters = [];
  score = 0; combo = 0; timeLeft = ROUND_SECONDS; spawnIn = 0.5; dwell = 0;
  [392, 523, 659].forEach((f, i) => setTimeout(() => Lab.sound.tone(f, 0.12, 'square', 0.05), i * 80));
}

function endRound() {
  state = 'over';
  dwell = 0;
  if (score > best) { best = score; try { localStorage.setItem('lab.blobbop.best', String(best)); } catch (e) {} }
  [659, 523, 392, 523].forEach((f, i) => setTimeout(() => Lab.sound.tone(f, 0.2, 'triangle', 0.08), i * 130));
}

function spawnBlob() {
  const u = unit();
  const progress = 1 - timeLeft / ROUND_SECONDS;
  const roll = Math.random();
  const type = roll < 0.14 + progress * 0.08 ? 'spiky' : roll < 0.3 ? 'gold' : 'normal';
  const r = random(46, 64) * u;
  // look for a free spot, away from the toolbar and from other blobs
  for (let attempt = 0; attempt < 12; attempt++) {
    const x = random(r * 1.5, width - r * 1.5), y = random(height * 0.24, height * 0.86);
    if (blobs.some(b => Math.hypot(b.x - x, b.y - y) < b.r + r + 20 * u)) continue;
    blobs.push({ x, y, r, type, age: 0, life: TYPES[type].life * (1 - progress * 0.35), hit: 0, seed: random(100) });
    Lab.sound.tone(type === 'spiky' ? 160 : 300 + Math.random() * 120, 0.07, 'sine', 0.04, type === 'spiky' ? 120 : 520);
    return;
  }
}

function hitBlob(b, hand) {
  const t = TYPES[b.type];
  b.hit = 0.0001;
  if (b.type === 'spiky') {
    combo = 0;
    score = Math.max(0, score + t.score);
    shake = 0.35;
    Lab.sound.tone(110, 0.3, 'sawtooth', 0.09, 60);
    floaters.push({ x: b.x, y: b.y - b.r, text: String(t.score), color: '#ff5c6c', life: 1 });
  } else {
    combo++;
    lastHitAt = millis();
    const mult = Math.min(5, 1 + Math.floor(combo / 3));
    score += t.score * mult;
    Lab.sound.noise(0.09, 0.12, 500, 1.2);
    Lab.sound.tone(330 + Math.min(combo, 12) * 40, 0.12, 'triangle', 0.09);
    floaters.push({ x: b.x, y: b.y - b.r, text: '+' + t.score * mult + (mult > 1 ? '  x' + mult : ''), color: t.body, life: 1 });
  }
  const dir = Math.atan2(hand.vel.y, hand.vel.x);
  for (let i = 0; i < 16; i++) {
    const a = hand.speed > 100 ? dir + random(-0.9, 0.9) : random(TWO_PI), v = random(150, 600) * unit();
    sparks.push({ x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color: t.body });
  }
}

function handOnCircle(x, y, r) {
  return Lab.hands.some(h => Math.hypot(h.palm.x - x, h.palm.y - y) < r && (!h.mouse || h.pinch));
}

// ------------------------------------------------------------------ drawing
function drawBlob(b) {
  const t = TYPES[b.type];
  // pop in with a little overshoot, squash flat when hit, sink away when time is up
  let s;
  if (b.hit) s = Math.max(0, 1 - b.hit * 5);
  else if (b.age < 0.22) { const k = b.age / 0.22; s = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2); }
  else if (b.age > b.life - 0.18) s = Math.max(0, (b.life - b.age) / 0.18);
  else s = 1;
  const wob = Math.sin(millis() * 0.008 + b.seed) * 0.05;
  const r = b.r;

  push();
  translate(b.x, b.y);
  scale(s * (1 + wob), s * (1 - wob) * (b.hit ? 0.6 : 1));
  noStroke();
  if (b.type === 'spiky') {
    fill(t.dark);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TWO_PI + millis() * 0.001;
      triangle(Math.cos(a - 0.2) * r * 0.85, Math.sin(a - 0.2) * r * 0.85, Math.cos(a + 0.2) * r * 0.85, Math.sin(a + 0.2) * r * 0.85, Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3);
    }
  }
  fill(t.body);
  ellipse(0, 0, r * 2, r * 1.85);
  fill(255, 90);
  ellipse(-r * 0.35, -r * 0.45, r * 0.55, r * 0.35);
  // face
  fill(255);
  ellipse(-r * 0.32, -r * 0.1, r * 0.42, r * 0.5);
  ellipse(r * 0.32, -r * 0.1, r * 0.42, r * 0.5);
  fill(20);
  ellipse(-r * 0.3, -r * 0.06, r * 0.18, r * 0.22);
  ellipse(r * 0.34, -r * 0.06, r * 0.18, r * 0.22);
  stroke(20);
  strokeWeight(Math.max(2, r * 0.07));
  noFill();
  if (b.type === 'spiky') {
    line(-r * 0.55, -r * 0.5, -r * 0.15, -r * 0.34);
    line(r * 0.55, -r * 0.5, r * 0.15, -r * 0.34);
    arc(0, r * 0.52, r * 0.5, r * 0.3, PI, TWO_PI);
  } else arc(0, r * 0.3, r * 0.55, r * 0.4, 0.15, PI - 0.15);
  pop();
}

function drawStartCircle(label, sub) {
  const u = unit(), cx = width / 2, cy = height * 0.58, r = 110 * u;
  const on = handOnCircle(cx, cy, r);
  dwell = on ? dwell + deltaTime / 1000 : Math.max(0, dwell - deltaTime / 500);
  noFill();
  stroke(255, 80);
  strokeWeight(8 * u);
  circle(cx, cy, r * 2);
  stroke('#7fe3a0');
  arc(cx, cy, r * 2, r * 2, -HALF_PI, -HALF_PI + TWO_PI * Math.min(1, dwell / 0.8));
  noStroke();
  fill(255);
  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  textSize(34 * u);
  text(label, cx, cy - 6 * u);
  textSize(18 * u);
  fill(255, 170);
  text(sub, cx, cy + 30 * u);
  if (dwell >= 0.8) startRound();
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  background(0);
  Lab.update(width, height);

  push();
  if (shake > 0) { shake -= dt; translate(random(-10, 10) * shake * 3, random(-10, 10) * shake * 3); }

  if (state === 'playing') {
    timeLeft -= dt;
    spawnIn -= dt;
    const progress = 1 - timeLeft / ROUND_SECONDS;
    if (spawnIn <= 0 && blobs.filter(b => !b.hit).length < 3 + Math.floor(progress * 3)) {
      spawnBlob();
      spawnIn = lerp(0.85, 0.36, progress) * random(0.7, 1.3);
    }
    if (combo && millis() - lastHitAt > 2500) combo = 0;

    for (const b of blobs) {
      if (b.hit) continue;
      for (const hand of Lab.hands) {
        const swing = hand.speed > 330 * u || hand.pinchStart;
        const reach = b.r + hand.size * 0.55;
        if (swing && (Math.hypot(hand.palm.x - b.x, hand.palm.y - b.y) < reach || Math.hypot(hand.index.x - b.x, hand.index.y - b.y) < b.r)) {
          hitBlob(b, hand);
          break;
        }
      }
    }
    if (timeLeft <= 0) endRound();
  }

  for (let i = blobs.length - 1; i >= 0; i--) {
    const b = blobs[i];
    b.age += dt;
    if (b.hit) { b.hit += dt; if (b.hit > 0.2) { blobs.splice(i, 1); continue; } }
    else if (b.age > b.life) {
      if (b.type !== 'spiky' && state === 'playing') combo = 0; // it got away
      blobs.splice(i, 1);
      continue;
    }
    drawBlob(b);
  }

  noStroke();
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 900 * u * dt; s.life -= dt * 2;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    const c = color(s.color); c.setAlpha(255 * s.life);
    fill(c);
    circle(s.x, s.y, (4 + 10 * s.life) * u);
  }

  textFont('Fredoka');
  textAlign(CENTER, CENTER);
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.y -= 70 * u * dt; f.life -= dt * 1.1;
    if (f.life <= 0) { floaters.splice(i, 1); continue; }
    const c = color(f.color); c.setAlpha(255 * Math.min(1, f.life * 2));
    fill(c);
    textSize(34 * u);
    text(f.text, f.x, f.y);
  }
  pop();

  // HUD
  noStroke();
  textFont('Fredoka');
  if (state === 'playing') {
    fill(255, 40);
    rect(0, height - 10 * u, width, 10 * u);
    fill(timeLeft < 8 ? '#ff5c6c' : '#7fe3a0');
    rect(0, height - 10 * u, width * Math.max(0, timeLeft / ROUND_SECONDS), 10 * u);
    fill(255);
    textAlign(LEFT, TOP);
    textSize(56 * u);
    text(score, 28 * u, height * 0.12);
    const mult = Math.min(5, 1 + Math.floor(combo / 3));
    if (mult > 1) { fill('#ffe45c'); textSize(26 * u); text('x' + mult + ' streak', 30 * u, height * 0.12 + 62 * u); }
    textAlign(RIGHT, TOP);
    fill(255);
    textSize(40 * u);
    text(Math.ceil(timeLeft), width - 28 * u, height * 0.12);
  } else {
    fill(255);
    textAlign(CENTER, CENTER);
    if (state === 'over') {
      textSize(72 * u);
      text(score, width / 2, height * 0.26);
      textSize(24 * u);
      fill(255, 190);
      text(score >= best && score > 0 ? 'New best score' : 'Best so far: ' + best, width / 2, height * 0.26 + 58 * u);
      drawStartCircle('Again', 'hold a hand here');
    } else {
      textSize(46 * u);
      text('Slap the blobs. Skip the spiky ones.', width / 2, height * 0.28);
      drawStartCircle('Start', 'hold a hand here');
    }
  }

  Lab.drawHands(drawingContext);
}

function keyPressed() {
  if (key === ' ' && state !== 'playing') startRound();
  else if ((key === 'r' || key === 'R')) startRound();
}
