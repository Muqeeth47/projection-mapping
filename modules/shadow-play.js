/**
 * SHADOW PLAY: your hand's shadow pushes boxes and balls around the wall.
 *
 *   Hand             its outline shoves any shape it touches, harder when it moves fast
 *   Mouse            the ring round the pointer pushes too; click to drop one shape
 *   Keys             B boxes, N balls, X mix, C clear, G gravity
 *
 * The hand outline is the engine's convex hull (hand.hull). Camera, tracking and sound
 * come from the shared engine in core/.
 */

const MAX_OBJECTS = 60;
const GRAVITY = 0.35;
const COLOURS = ['#00f0ff', '#19c8b9', '#ffb000', '#19e08c', '#ff0077', '#2b6cff'];
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

let physicsObjects = [];
let sparkParticles = [];
let gravityEnabled = true;
let shownCount = -1;
let lastCollisionSound = 0;

// ------------------------------------------------------------------ setup
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  spawnBatch('mix');
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// ------------------------------------------------------------------ frame
function draw() {
  Lab.update(width, height);
  background(6, 6, 16);

  for (const hand of Lab.hands) {
    if (hand.mouse && hand.pinchStart) spawnOne(hand.pinchPoint.x, hand.pinchPoint.y);
  }

  updatePhysics();
  resolveHandCollisions();

  renderHandShadows();
  renderPhysicsObjects();
  renderSparks();
  showStatus();
}

// ------------------------------------------------------------------ drawing
function tracePoly(poly) {
  beginShape();
  for (const pt of poly) vertex(pt.x, pt.y);
  endShape(CLOSE);
}

function renderHandShadows() {
  for (const hand of Lab.hands) {
    const poly = hand.hull;
    if (poly.length < 3) continue;

    push();
    strokeJoin(ROUND);
    noFill();                                         // soft purple edge: two wide faint strokes
    stroke(168, 85, 247, 18);
    strokeWeight(30);
    tracePoly(poly);
    stroke(168, 85, 247, 34);
    strokeWeight(14);
    tracePoly(poly);

    fill(5, 5, 20, 200);                              // the shadow itself
    stroke(168, 85, 247, 60);
    strokeWeight(2);
    tracePoly(poly);
    pop();

    if (hand.mouse) continue;                         // the mouse stand-in has no fingers to draw

    const pts = hand.pts;
    push();
    stroke(168, 85, 247, 120);
    strokeWeight(1.5);
    for (const [a, b] of BONES) line(pts[a].x, pts[a].y, pts[b].x, pts[b].y);
    fill(168, 85, 247, 200);
    noStroke();
    for (const tip of [4, 8, 12, 16, 20]) circle(pts[tip].x, pts[tip].y, 10);
    pop();
  }
}

function renderPhysicsObjects() {
  push();
  noFill();
  rectMode(CENTER);
  for (const obj of physicsObjects) {
    // glow: a wide faint stroke under the sharp one
    for (let pass = 0; pass < 2; pass++) {
      stroke(pass ? obj.color : obj.color + '38');
      strokeWeight(pass ? 1.5 : 7);
      if (obj.type === 'box') {
        push();
        translate(obj.x, obj.y);
        rotate(obj.angle);
        rect(0, 0, obj.w, obj.h, 4);
        pop();
      } else {
        circle(obj.x, obj.y, obj.r * 2);
      }
    }
  }
  pop();
}

function renderSparks() {
  push();
  noStroke();
  for (const s of sparkParticles) {
    fill(s.color + hex(Math.floor(s.life * 200), 2));
    circle(s.x, s.y, s.life * 5);
  }
  pop();
}

// ------------------------------------------------------------------ physics
function updatePhysics() {
  for (const obj of physicsObjects) {
    if (gravityEnabled) obj.vy += GRAVITY;
    obj.vx *= 0.995;
    obj.vy *= 0.995;
    obj.x += obj.vx;
    obj.y += obj.vy;
    if (obj.type === 'box') obj.angle += obj.angVel;
    obj.angVel *= 0.98;

    const hw = obj.type === 'box' ? obj.w / 2 : obj.r, hh = obj.type === 'box' ? obj.h / 2 : obj.r;
    if (obj.y + hh > height) {
      obj.y = height - hh;
      obj.vy *= -0.5;
      obj.vx *= 0.8;
      if (Math.abs(obj.vy) < 0.5) obj.vy = 0;
    }
    if (obj.x - hw < 0) { obj.x = hw; obj.vx *= -0.6; }
    if (obj.x + hw > width) { obj.x = width - hw; obj.vx *= -0.6; }
    if (obj.y - hh < 0) { obj.y = hh; obj.vy *= -0.6; }
  }
  resolveObjectCollisions();
  updateSparks();
}

function reach(obj) {
  return obj.type === 'box' ? Math.max(obj.w, obj.h) / 2 : obj.r;
}

function resolveObjectCollisions() {
  for (let i = 0; i < physicsObjects.length; i++) {
    for (let j = i + 1; j < physicsObjects.length; j++) {
      const a = physicsObjects[i], b = physicsObjects[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), minDist = reach(a) + reach(b);
      if (d >= minDist || d <= 0) continue;

      const nx = dx / d, ny = dy / d, overlap = minDist - d;
      a.x -= nx * overlap * 0.5; a.y -= ny * overlap * 0.5;
      b.x += nx * overlap * 0.5; b.y += ny * overlap * 0.5;

      const dvx = a.vx - b.vx, dvy = a.vy - b.vy, dot = dvx * nx + dvy * ny;
      if (dot <= 0) continue;
      a.vx -= dot * nx * 0.5; a.vy -= dot * ny * 0.5;
      b.vx += dot * nx * 0.5; b.vy += dot * ny * 0.5;

      const speed = Math.hypot(dvx, dvy);
      if (speed > 3 && sparkParticles.length < 200) {
        for (let k = 0; k < 4; k++) {
          sparkParticles.push({
            x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
            vx: (Math.random() - 0.5) * speed * 0.8,
            vy: (Math.random() - 0.5) * speed * 0.8,
            life: 1, color: a.color
          });
        }
      }
    }
  }
}

function updateSparks() {
  for (let i = sparkParticles.length - 1; i >= 0; i--) {
    const s = sparkParticles[i];
    s.x += s.vx; s.y += s.vy;
    s.vy += 0.15;
    s.life -= 0.04;
    if (s.life <= 0) sparkParticles.splice(i, 1);
  }
}

function polyTouchesCircle(poly, x, y, radius) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (Lab.math.closestOnSegment(x, y, a.x, a.y, b.x, b.y).d < radius) return true;
  }
  return false;
}

function resolveHandCollisions() {
  for (const hand of Lab.hands) {
    if (hand.mouse && hand.pinch) continue;           // a click drops a shape; let it fall
    const poly = hand.hull;
    if (poly.length < 3) continue;
    const velX = hand.vel.x / 60, velY = hand.vel.y / 60;   // px a second to px a frame

    for (const obj of physicsObjects) {
      if (!Lab.math.pointInPoly(obj.x, obj.y, poly) && !polyTouchesCircle(poly, obj.x, obj.y, reach(obj))) continue;

      // push the shape away from the palm, plus some of the hand's own speed
      const dx = obj.x - hand.palm.x, dy = obj.y - hand.palm.y, d = Math.hypot(dx, dy) || 1;
      obj.vx += (dx / d) * 8 + velX * 0.6;
      obj.vy += (dy / d) * 8 + velY * 0.6;
      if (obj.type === 'box') obj.angVel += (velX * 0.02) * (Math.random() > 0.5 ? 1 : -1);
      obj.x += (dx / d) * 3;                          // nudge it out of the shadow
      obj.y += (dy / d) * 3;
      playCollisionSound(d);
    }
  }
}

// ------------------------------------------------------------------ shapes
function addObject(obj) {
  if (physicsObjects.length >= MAX_OBJECTS) physicsObjects.shift();
  physicsObjects.push(obj);
}

function spawnBatch(type) {
  for (let i = 0; i < 12; i++) {
    const x = random(80, width - 80), y = random(30, height * 0.3);
    const colour = COLOURS[Math.floor(random(COLOURS.length))];
    const asBox = type === 'boxes' ? true : type === 'balls' ? false : random() > 0.5;
    if (asBox) {
      addObject({ type: 'box', x, y, w: random(25, 50), h: random(25, 50), vx: random(-2, 2), vy: random(0, 2), angle: random(TWO_PI), angVel: random(-0.05, 0.05), color: colour });
    } else {
      addObject({ type: 'ball', x, y, r: random(12, 28), vx: random(-2, 2), vy: random(0, 2), angle: 0, angVel: 0, color: colour });
    }
  }
  Lab.sound.tone(523, 0.1, 'sine', 0.1);
}

/** One shape, at rest, where the mouse clicked. */
function spawnOne(x, y) {
  const colour = COLOURS[Math.floor(random(4))];
  if (random() > 0.5) {
    addObject({ type: 'box', x, y, w: random(25, 45), h: random(25, 45), vx: 0, vy: 0, angle: random(TWO_PI), angVel: 0, color: colour });
  } else {
    addObject({ type: 'ball', x, y, r: random(12, 25), vx: 0, vy: 0, angle: 0, angVel: 0, color: colour });
  }
}

function clearObjects() {
  physicsObjects = [];
  Lab.sound.tone(300, 0.1, 'sine', 0.1);
}

function toggleGravity() {
  gravityEnabled = !gravityEnabled;
  const btn = document.getElementById('gravity-btn');
  if (btn) btn.classList.toggle('active', gravityEnabled);
  Lab.sound.tone(gravityEnabled ? 440 : 660, 0.1, 'sine', 0.1);
}

function keyPressed() {
  if (key === 'b' || key === 'B') spawnBatch('boxes');
  else if (key === 'n' || key === 'N') spawnBatch('balls');
  else if (key === 'x' || key === 'X') spawnBatch('mix');   // M belongs to the engine's mute
  else if (key === 'c' || key === 'C') clearObjects();
  else if (key === 'g' || key === 'G') toggleGravity();
}

function showStatus() {
  const n = physicsObjects.length;
  if (n === shownCount) return;                       // only touch the page when it changes
  shownCount = n;
  const el = document.getElementById('object-count');
  if (el) el.textContent = n + (n === 1 ? ' shape' : ' shapes');
}

// ------------------------------------------------------------------ sound
function playCollisionSound(d) {
  const now = performance.now();
  if (now - lastCollisionSound < 80) return;
  lastCollisionSound = now;
  Lab.sound.tone(constrain(map(d, 0, 200, 800, 300), 200, 800), 0.06, 'sine', 0.07);
}
