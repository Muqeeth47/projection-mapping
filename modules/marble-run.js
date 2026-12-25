/**
 * MARBLE RUN: draw ramps in the air, marbles roll down them and play music on the way.
 *
 *   Pinch and move   draws a ramp (or drags a bell or the spout if you pinch one)
 *   Open hand        bats marbles around
 *   Fist             rubs out the ramps under it
 *
 * Physics: each marble is a circle. Every frame it is tested against every ramp segment
 * (closest point on the segment), pushed back out, and its velocity is reflected around the
 * surface normal with most of the bounce removed, which is what makes it roll instead of bounce.
 * A hard enough hit plucks a note; short ramps sound higher than long ones.
 */

const SCALE = [0, 2, 4, 7, 9];           // pentatonic: any mix of notes sounds fine together
const RAMP_COLORS = ['#7cc4ff', '#ff8fb1', '#ffe45c', '#7fe3a0', '#ffb061', '#c9a6ff'];
const MAX_MARBLES = 48;

let ramps = [];        // { pts: [{x, y}], color, flash, len }
let drawing = new Map();   // hand.id -> ramp being drawn
let dragging = new Map();  // hand.id -> { item, ox, oy }
let marbles = [];
let bells = [];
let spout = null;
let spawnTimer = 0;
let caught = 0;
let rampSeq = 0;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  starterScene();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }

function unit() { return Math.min(width, height) / 800; }
function noteFreq(step) {
  const octave = Math.floor(step / SCALE.length), semi = SCALE[((step % SCALE.length) + SCALE.length) % SCALE.length];
  return 261.63 * Math.pow(2, octave + semi / 12);
}

function starterScene() {
  ramps = []; marbles = []; bells = []; caught = 0;
  spout = { x: width * 0.14, y: height * 0.16, r: 22 * unit(), kind: 'spout' };
  addRamp([[0.08, 0.3], [0.2, 0.34], [0.4, 0.42]]);
  addRamp([[0.72, 0.5], [0.55, 0.58], [0.42, 0.62]]);
  for (const [x, y, n] of [[0.52, 0.36, 4], [0.3, 0.72, 2], [0.62, 0.8, 6]]) addBell(x * width, y * height, n);
}

function finishRamp(r) {
  r.len = 0;
  for (let i = 1; i < r.pts.length; i++) r.len += Lab.math.dist(r.pts[i - 1], r.pts[i]);
  // short ramp = high note, long ramp = low note
  r.note = Math.round(map(constrain(r.len / width, 0.03, 0.5), 0.03, 0.5, 11, 0));
}

function addRamp(norm) {
  const r = { pts: norm.map(p => ({ x: p[0] * width, y: p[1] * height })), color: RAMP_COLORS[rampSeq++ % RAMP_COLORS.length], flash: 0 };
  finishRamp(r);
  ramps.push(r);
  return r;
}

function addBell(x, y, note) {
  if (bells.length >= 12) bells.shift();
  bells.push({
    x: x !== undefined ? x : random(0.2, 0.8) * width,
    y: y !== undefined ? y : random(0.35, 0.85) * height,
    r: 26 * unit(), note: note !== undefined ? note : Math.floor(random(10)), flash: 0, kind: 'bell'
  });
}

function undoRamp() { if (ramps.length) { ramps.pop(); Lab.sound.tone(300, 0.1, 'triangle', 0.06, 180); } }

// ------------------------------------------------------------------ hands
function handleHands(dt) {
  const live = new Set();
  for (const hand of Lab.hands) {
    live.add(hand.id);
    const p = hand.pinchPoint;

    if (hand.pinchStart) {
      // pinching a bell or the spout drags it; pinching empty wall starts a ramp
      let hit = null;
      for (const item of bells.concat([spout])) {
        if (Math.hypot(item.x - p.x, item.y - p.y) < item.r + 24) { hit = item; break; }
      }
      if (hit) dragging.set(hand.id, { item: hit, ox: hit.x - p.x, oy: hit.y - p.y });
      else {
        const r = { pts: [{ x: p.x, y: p.y }], color: RAMP_COLORS[rampSeq++ % RAMP_COLORS.length], flash: 0, len: 0, note: 5 };
        ramps.push(r);
        drawing.set(hand.id, r);
      }
    }

    const drag = dragging.get(hand.id);
    if (drag) {
      if (hand.pinch) { drag.item.x = p.x + drag.ox; drag.item.y = p.y + drag.oy; }
      else dragging.delete(hand.id);
    }

    const ramp = drawing.get(hand.id);
    if (ramp) {
      if (hand.pinch) {
        const last = ramp.pts[ramp.pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) > 14 * unit() && ramp.pts.length < 120) ramp.pts.push({ x: p.x, y: p.y });
      } else {
        drawing.delete(hand.id);
        if (ramp.pts.length < 2) ramps.splice(ramps.indexOf(ramp), 1);
        else { finishRamp(ramp); Lab.sound.tone(noteFreq(ramp.note), 0.15, 'triangle', 0.06); }
      }
    }

    if (hand.fist) {
      const before = ramps.length;
      ramps = ramps.filter(r => [...drawing.values()].includes(r) || !r.pts.some(q => Math.hypot(q.x - hand.palm.x, q.y - hand.palm.y) < hand.size));
      if (ramps.length < before) Lab.sound.noise(0.15, 0.07, 700, 1);
    }
  }
  // a hand that left the view finishes whatever it was doing
  for (const [id, ramp] of [...drawing]) {
    if (live.has(id)) continue;
    drawing.delete(id);
    if (ramp.pts.length < 2) ramps.splice(ramps.indexOf(ramp), 1); else finishRamp(ramp);
  }
  for (const id of [...dragging.keys()]) if (!live.has(id)) dragging.delete(id);
  while (ramps.length > 40) ramps.shift();
}

// ------------------------------------------------------------------ physics
function collideSegment(m, a, b, ramp, half) {
  const c = Lab.math.closestOnSegment(m.x, m.y, a.x, a.y, b.x, b.y);
  const minD = m.r + half;
  if (c.d >= minD) return;
  let nx, ny;
  if (c.d > 0.0001) { nx = (m.x - c.x) / c.d; ny = (m.y - c.y) / c.d; }
  else { nx = 0; ny = -1; }
  m.x = c.x + nx * minD; m.y = c.y + ny * minD;
  const vn = m.vx * nx + m.vy * ny;
  if (vn < 0) {
    m.vx -= 1.25 * vn * nx; m.vy -= 1.25 * vn * ny;   // 1 + restitution(0.25)
    m.vx *= 0.999; m.vy *= 0.999;
    if (-vn > 170 * unit() && millis() - m.lastNote > 90) {
      m.lastNote = millis();
      ramp.flash = 1;
      Lab.sound.tone(noteFreq(ramp.note), 0.35, 'triangle', Math.min(0.12, -vn / 6000 + 0.03));
    }
  }
}

function stepMarbles(dt) {
  const u = unit(), G = 1500 * u, half = 3 * u;
  for (const m of marbles) {
    m.vy += G * dt;
    m.x += m.vx * dt; m.y += m.vy * dt;

    for (const r of ramps) {
      for (let i = 1; i < r.pts.length; i++) collideSegment(m, r.pts[i - 1], r.pts[i], r, half);
    }

    for (const b of bells) {
      const d = Math.hypot(m.x - b.x, m.y - b.y), minD = m.r + b.r;
      if (d < minD && d > 0.001) {
        const nx = (m.x - b.x) / d, ny = (m.y - b.y) / d;
        m.x = b.x + nx * minD; m.y = b.y + ny * minD;
        const vn = m.vx * nx + m.vy * ny;
        if (vn < 0) {
          m.vx -= 1.7 * vn * nx; m.vy -= 1.7 * vn * ny;
          if (millis() - b.lastRing > 60 || !b.lastRing) {
            b.lastRing = millis(); b.flash = 1;
            Lab.sound.tone(noteFreq(b.note + 5), 0.9, 'sine', 0.12);
            Lab.sound.tone(noteFreq(b.note + 5) * 2.01, 0.5, 'sine', 0.04);
          }
        }
      }
    }

    // an open hand is a soft round bat that passes its own speed on
    for (const hand of Lab.hands) {
      if (hand.pinch) continue;
      const hr = hand.size * 0.8, d = Math.hypot(m.x - hand.palm.x, m.y - hand.palm.y), minD = m.r + hr;
      if (d < minD && d > 0.001) {
        const nx = (m.x - hand.palm.x) / d, ny = (m.y - hand.palm.y) / d;
        m.x = hand.palm.x + nx * minD; m.y = hand.palm.y + ny * minD;
        const rvx = m.vx - hand.vel.x, rvy = m.vy - hand.vel.y, vn = rvx * nx + rvy * ny;
        if (vn < 0) { m.vx -= 1.5 * vn * nx; m.vy -= 1.5 * vn * ny; }
      }
    }

    if (m.x < m.r) { m.x = m.r; m.vx = Math.abs(m.vx) * 0.5; }
    if (m.x > width - m.r) { m.x = width - m.r; m.vx = -Math.abs(m.vx) * 0.5; }
    const maxV = 2200 * u, sp = Math.hypot(m.vx, m.vy);
    if (sp > maxV) { m.vx *= maxV / sp; m.vy *= maxV / sp; }
  }

  // marbles knock into each other
  for (let i = 0; i < marbles.length; i++) {
    for (let j = i + 1; j < marbles.length; j++) {
      const a = marbles[i], b = marbles[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), minD = a.r + b.r;
      if (d >= minD || d < 0.001) continue;
      const nx = dx / d, ny = dy / d, overlap = (minD - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const imp = rel * 0.9;
        a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
      }
    }
  }

  for (let i = marbles.length - 1; i >= 0; i--) {
    if (marbles[i].y > height + 40) {
      marbles.splice(i, 1);
      caught++;
      Lab.sound.tone(140, 0.08, 'sine', 0.05, 90);
    }
  }
}

function draw() {
  const frameDt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  background(0);
  Lab.update(width, height);
  handleHands(frameDt);

  spawnTimer -= frameDt;
  if (spawnTimer <= 0 && marbles.length < MAX_MARBLES) {
    spawnTimer = 0.85;
    marbles.push({
      x: spout.x + random(-3, 3), y: spout.y + spout.r, vx: random(20, 70) * u, vy: 0,
      r: random(8, 12) * u, color: random(RAMP_COLORS), lastNote: 0
    });
  }

  // small time steps stop fast marbles tunnelling through thin ramps
  const steps = 3;
  for (let s = 0; s < steps; s++) stepMarbles(frameDt / steps);

  // ramps
  noFill();
  strokeCap(ROUND);
  strokeJoin(ROUND);
  for (const r of ramps) {
    r.flash = Math.max(0, r.flash - frameDt * 4);
    stroke(lerpColor(color(r.color), color(255), r.flash));
    strokeWeight((6 + r.flash * 5) * u);
    beginShape();
    for (const p of r.pts) vertex(p.x, p.y);
    endShape();
  }

  // bells
  for (const b of bells) {
    b.flash = Math.max(0, b.flash - frameDt * 3);
    noFill();
    stroke(255, 228, 92);
    strokeWeight(4 * u);
    circle(b.x, b.y, b.r * 2 + b.flash * 14 * u);
    noStroke();
    fill(255, 228, 92, 60 + b.flash * 195);
    circle(b.x, b.y, b.r * 1.3);
  }

  // spout
  noStroke();
  fill(255);
  rectMode(CENTER);
  rect(spout.x, spout.y, spout.r * 2.2, spout.r * 1.3, 8 * u);
  rect(spout.x, spout.y + spout.r * 0.8, spout.r * 1.1, spout.r * 0.7, 0, 0, 6 * u, 6 * u);
  rectMode(CORNER);

  // marbles
  for (const m of marbles) {
    fill(m.color);
    circle(m.x, m.y, m.r * 2);
    fill(255, 200);
    circle(m.x - m.r * 0.3, m.y - m.r * 0.3, m.r * 0.5);
  }

  // hands
  noFill();
  for (const hand of Lab.hands) {
    if (hand.pinch) { fill(255); noStroke(); circle(hand.pinchPoint.x, hand.pinchPoint.y, 14 * u); noFill(); }
    else { stroke(255, hand.fist ? 220 : 110); strokeWeight(3); circle(hand.palm.x, hand.palm.y, hand.size * (hand.fist ? 2 : 1.6)); }
  }

  noStroke();
  fill(255);
  textFont('Fredoka');
  textSize(Math.max(20, height * 0.04));
  textAlign(LEFT, BOTTOM);
  text('Marbles home: ' + caught, 24, height - 24);
}

function keyPressed() {
  if (key === 'z' || key === 'Z') undoRamp();
  else if (key === 'b' || key === 'B') addBell();
  else if (key === 'c' || key === 'C') { ramps = []; drawing.clear(); }
  else if (key === 'r' || key === 'R') starterScene();
}
