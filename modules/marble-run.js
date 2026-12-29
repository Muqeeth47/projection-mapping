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
 *
 * Drawing budget: the board is painted once; marbles, bells and glows are pre-rendered sprites;
 * marbles and sparks live in fixed pools, so nothing is allocated while it runs.
 */

const SCALE = [0, 2, 4, 7, 9];           // pentatonic: any mix of notes sounds fine together
const RAMP_COLORS = ['#7cc4ff', '#ff8fb1', '#ffe45c', '#7fe3a0', '#ffb061', '#c9a6ff'];
const MAX_MARBLES = 48, MAX_SPARKS = 60, TAU = Math.PI * 2;
const { offscreen, radialSprite, rng } = Lab.fx;

let ramps = [];        // { pts: [{x, y}], color, flash, len }
let drawing = new Map();   // hand.id -> ramp being drawn
let dragging = new Map();  // hand.id -> { item, ox, oy }
const marbles = Array.from({ length: MAX_MARBLES }, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, r: 8, tint: 0, lastNote: 0, spin: 0, rolling: 0 }));
const sparks = Lab.fx.pool(MAX_SPARKS, () => ({ x: 0, y: 0, vx: 0, vy: 0, max: 1, tint: 0 }));
let ctx, board, shadowSprite, glowSprite, bellSprite, marbleSprites = [], glowSprites = [];
let rollHiss, rollLevel = 0, lastClick = 0;
let bells = [];
let spout = null;
let spawnTimer = 0;
let caught = 0;
let rampSeq = 0;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  rollHiss = Lab.sound.hiss(900);
  buildSprites();
  buildBoard();
  starterScene();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  buildBoard();
}

// ------------------------------------------------------------------ painted once
function hexRgb(hex) { return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); }

function buildSprites() {
  shadowSprite = radialSprite(64, [[0, 'rgba(0,0,0,0.6)'], [0.55, 'rgba(0,0,0,0.3)'], [1, 'rgba(0,0,0,0)']]);
  glowSprite = radialSprite(128, [[0, 'rgba(255,236,150,0.9)'], [0.4, 'rgba(255,220,90,0.3)'], [1, 'rgba(255,220,90,0)']]);
  marbleSprites = []; glowSprites = [];
  for (const hex of RAMP_COLORS) {
    // a glass marble: dark rim, bright body, a hot spot high on the left and bounce light low on the right
    const [r, g, b] = hexRgb(hex), c = offscreen(64, 64), k = c.getContext('2d');
    const body = k.createRadialGradient(24, 22, 2, 32, 32, 31);
    body.addColorStop(0, `rgb(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)})`);
    body.addColorStop(0.55, `rgb(${r},${g},${b})`);
    body.addColorStop(1, `rgb(${r * 0.32 | 0},${g * 0.32 | 0},${b * 0.32 | 0})`);
    k.fillStyle = body;
    k.beginPath(); k.arc(32, 32, 31, 0, TAU); k.fill();
    const low = k.createRadialGradient(42, 46, 0, 42, 46, 16);
    low.addColorStop(0, 'rgba(255,255,255,0.32)');
    low.addColorStop(1, 'rgba(255,255,255,0)');
    k.fillStyle = low;
    k.beginPath(); k.arc(32, 32, 31, 0, TAU); k.fill();
    k.fillStyle = 'rgba(255,255,255,0.9)';
    k.beginPath(); k.ellipse(22, 19, 7, 4.5, -0.6, 0, TAU); k.fill();
    marbleSprites.push(c);
    glowSprites.push(radialSprite(64, [[0, `rgba(${r},${g},${b},0.9)`], [0.4, `rgba(${r},${g},${b},0.3)`], [1, `rgba(${r},${g},${b},0)`]]));
  }
  // a brass bell seen from the front: rim, dome, shine
  bellSprite = offscreen(96, 96);
  const k = bellSprite.getContext('2d');
  const dome = k.createRadialGradient(36, 32, 4, 48, 48, 46);
  dome.addColorStop(0, '#fff3b0');
  dome.addColorStop(0.45, '#e9b63a');
  dome.addColorStop(1, '#6e4a0c');
  k.fillStyle = dome;
  k.beginPath(); k.arc(48, 48, 46, 0, TAU); k.fill();
  k.strokeStyle = 'rgba(70,44,6,0.8)'; k.lineWidth = 3;
  k.beginPath(); k.arc(48, 48, 30, 0, TAU); k.stroke();
  k.fillStyle = '#7a5410';
  k.beginPath(); k.arc(48, 48, 8, 0, TAU); k.fill();
  k.fillStyle = 'rgba(255,255,255,0.7)';
  k.beginPath(); k.ellipse(32, 28, 10, 5, -0.7, 0, TAU); k.fill();
}

/** The backboard: dark felt with a peg grid, fading to black at the edges. */
function buildBoard() {
  const w = width, h = height, u = unit(), r = rng(5);
  board = offscreen(w, h);
  const g = board.getContext('2d');
  const felt = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.hypot(w, h) * 0.6);
  felt.addColorStop(0, '#16202b');
  felt.addColorStop(0.7, '#0b1118');
  felt.addColorStop(1, '#000');
  g.fillStyle = felt;
  g.fillRect(0, 0, w, h);
  for (let i = 0, n = Math.round(w * h / 900); i < n; i++) {       // felt grain
    g.fillStyle = `rgba(255,255,255,${0.012 + r() * 0.02})`;
    g.fillRect(r() * w, r() * h, 1.5 * u, 1.5 * u);
  }
  const gap = 56 * u;
  for (let y = gap; y < h; y += gap) {
    for (let x = gap * ((Math.round(y / gap) % 2) ? 1 : 0.5); x < w; x += gap) {
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.beginPath(); g.arc(x + 1.5 * u, y + 2 * u, 2.6 * u, 0, TAU); g.fill();
      g.fillStyle = 'rgba(120,140,165,0.3)';
      g.beginPath(); g.arc(x, y, 1.8 * u, 0, TAU); g.fill();
    }
  }
  g.drawImage(Lab.fx.edgeShade(w, h, Math.min(w, h) * 0.1), 0, 0);
}

function unit() { return Math.min(width, height) / 800; }
function noteFreq(step) {
  const octave = Math.floor(step / SCALE.length), semi = SCALE[((step % SCALE.length) + SCALE.length) % SCALE.length];
  return 261.63 * Math.pow(2, octave + semi / 12);
}

function starterScene() {
  ramps = []; bells = []; caught = 0;
  for (const m of marbles) m.alive = false;
  sparks.clear();
  showCount();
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
      let rubbed = false;
      for (let i = ramps.length - 1; i >= 0; i--) {
        const r = ramps[i];
        if (isBeingDrawn(r)) continue;
        for (const q of r.pts) {
          if (Math.hypot(q.x - hand.palm.x, q.y - hand.palm.y) < hand.size) {
            burst(q.x, q.y, 6, RAMP_COLORS.indexOf(r.color), 160);
            ramps.splice(i, 1); rubbed = true;
            break;
          }
        }
      }
      if (rubbed) Lab.sound.noise(0.15, 0.07, 700, 1);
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

function isBeingDrawn(ramp) {
  for (const r of drawing.values()) if (r === ramp) return true;
  return false;
}

function showCount() {
  const el = document.getElementById('marble-count');
  if (el) el.textContent = 'Marbles home: ' + caught;
}

function burst(x, y, n, tint, speed) {
  const u = unit();
  for (let i = 0; i < n; i++) {
    const p = sparks.spawn(), a = Math.random() * TAU, v = (0.3 + Math.random() * 0.7) * speed * u;
    p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v - 60 * u;
    p.max = p.life = 0.25 + Math.random() * 0.3; p.tint = tint < 0 ? 2 : tint;
  }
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
  m.rolling = 1;
  if (vn < 0) {
    m.vx -= 1.25 * vn * nx; m.vy -= 1.25 * vn * ny;   // 1 + restitution(0.25)
    m.vx *= 0.999; m.vy *= 0.999;
    if (-vn > 170 * unit() && millis() - m.lastNote > 90) {
      m.lastNote = millis();
      ramp.flash = 1;
      burst(c.x, c.y, 3, RAMP_COLORS.indexOf(ramp.color), 140);
      Lab.sound.tone(noteFreq(ramp.note), 0.35, 'triangle', Math.min(0.12, -vn / 6000 + 0.03));
      Lab.sound.noise(0.03, Math.min(0.05, -vn / 20000), 2600, 2);   // the knock under the note
    }
  }
}

function stepMarbles(dt) {
  const u = unit(), G = 1500 * u, half = 3 * u;
  for (const m of marbles) {
    if (!m.alive) continue;
    m.rolling = 0;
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
            burst(m.x, m.y, 5, 2, 220);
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
        if (vn < 0) {
          m.vx -= 1.5 * vn * nx; m.vy -= 1.5 * vn * ny;
          if (-vn > 400 * u && millis() - lastClick > 60) { lastClick = millis(); Lab.sound.noise(0.05, 0.05, 500, 1.2); }
        }
      }
    }

    if (m.x < m.r) { m.x = m.r; m.vx = Math.abs(m.vx) * 0.5; }
    if (m.x > width - m.r) { m.x = width - m.r; m.vx = -Math.abs(m.vx) * 0.5; }
    const maxV = 2200 * u, sp = Math.hypot(m.vx, m.vy);
    if (sp > maxV) { m.vx *= maxV / sp; m.vy *= maxV / sp; }
    m.spin += m.vx * dt / m.r;
    if (m.rolling) rollLevel = Math.max(rollLevel, Math.min(1, sp / (700 * u)));
  }

  // marbles knock into each other
  for (let i = 0; i < marbles.length; i++) {
    for (let j = i + 1; j < marbles.length; j++) {
      const a = marbles[i], b = marbles[j];
      if (!a.alive || !b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), minD = a.r + b.r;
      if (d >= minD || d < 0.001) continue;
      const nx = dx / d, ny = dy / d, overlap = (minD - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const imp = rel * 0.9;
        a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
        if (-rel > 220 * unit() && millis() - lastClick > 45) {            // glass on glass
          lastClick = millis();
          Lab.sound.noise(0.025, Math.min(0.06, -rel / 12000), 3800, 4);
        }
      }
    }
  }

  for (const m of marbles) {
    if (m.alive && m.y > height + 40) {
      m.alive = false;
      caught++;
      showCount();
      Lab.sound.tone(140, 0.08, 'sine', 0.05, 90);
    }
  }
}

function spawnMarble(u) {
  for (const m of marbles) {
    if (m.alive) continue;
    m.alive = true;
    m.x = spout.x + random(-3, 3); m.y = spout.y + spout.r; m.vx = random(20, 70) * u; m.vy = 0;
    m.r = random(8, 12) * u; m.tint = Math.floor(random(RAMP_COLORS.length)); m.lastNote = 0; m.spin = 0;
    Lab.sound.tone(520 + m.tint * 40, 0.05, 'sine', 0.025, 380);
    return;
  }
}

function strokeRamp(r) {
  ctx.beginPath();
  ctx.moveTo(r.pts[0].x, r.pts[0].y);
  for (let i = 1; i < r.pts.length; i++) ctx.lineTo(r.pts[i].x, r.pts[i].y);
  ctx.stroke();
}

function draw() {
  const frameDt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  ctx = drawingContext;
  Lab.update(width, height);
  handleHands(frameDt);

  spawnTimer -= frameDt;
  if (spawnTimer <= 0) { spawnTimer = 0.85; spawnMarble(u); }

  // small time steps stop fast marbles tunnelling through thin ramps
  rollLevel *= Math.exp(-frameDt * 8);
  const steps = 3;
  for (let s = 0; s < steps; s++) stepMarbles(frameDt / steps);
  rollHiss.level(rollLevel * 0.05);

  ctx.globalAlpha = 1;
  ctx.drawImage(board, 0, 0);
  const sx = 5 * u, sy = 8 * u;                    // everything throws its shadow down and to the right

  // ramps: shadow, coloured rail, a light line along the top edge
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 7 * u;
  ctx.setTransform(1, 0, 0, 1, sx, sy);
  for (const r of ramps) strokeRamp(r);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const r of ramps) {
    r.flash = Math.max(0, r.flash - frameDt * 4);
    if (r.flash > 0.02) {                          // a struck ramp glows wide for a moment
      ctx.globalAlpha = r.flash * 0.35;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 20 * u;
      strokeRamp(r);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = r.color;
    ctx.lineWidth = (6 + r.flash * 4) * u;
    strokeRamp(r);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.6 * u;
  ctx.setTransform(1, 0, 0, 1, 0, -1.8 * u);
  for (const r of ramps) strokeRamp(r);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // bells
  for (const b of bells) {
    b.flash = Math.max(0, b.flash - frameDt * 3);
    const R = b.r * (1 + b.flash * 0.12);
    ctx.drawImage(shadowSprite, b.x + sx - R * 1.3, b.y + sy - R * 1.3, R * 2.6, R * 2.6);
    if (b.flash > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = b.flash;
      ctx.drawImage(glowSprite, b.x - R * 2.6, b.y - R * 2.6, R * 5.2, R * 5.2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(bellSprite, b.x - R, b.y - R, R * 2, R * 2);
  }

  // spout: a hopper with a short pipe
  ctx.drawImage(shadowSprite, spout.x + sx - spout.r * 1.6, spout.y + sy - spout.r * 1.2, spout.r * 3.2, spout.r * 2.6);
  ctx.fillStyle = '#c9d3df';
  ctx.beginPath();
  ctx.roundRect(spout.x - spout.r * 1.1, spout.y - spout.r * 0.65, spout.r * 2.2, spout.r * 1.3, 8 * u);
  ctx.fill();
  ctx.fillStyle = '#8e9aab';
  ctx.beginPath();
  ctx.roundRect(spout.x - spout.r * 0.55, spout.y + spout.r * 0.45, spout.r * 1.1, spout.r * 0.7, [0, 0, 6 * u, 6 * u]);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(spout.x - spout.r * 0.9, spout.y - spout.r * 0.5, spout.r * 1.8, 2.5 * u);

  // marbles: contact shadow, then the glass ball turned by how far it has rolled
  for (const m of marbles) {
    if (!m.alive) continue;
    ctx.drawImage(shadowSprite, m.x + sx * 0.6 - m.r * 1.4, m.y + sy * 0.6 - m.r * 1.4, m.r * 2.8, m.r * 2.8);
  }
  for (const m of marbles) {
    if (!m.alive) continue;
    const c = Math.cos(m.spin * 0.25) * m.r / 32, s = Math.sin(m.spin * 0.25) * m.r / 32;
    ctx.setTransform(c, s, -s, c, m.x, m.y);
    ctx.drawImage(marbleSprites[m.tint], -32, -32);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // sparks
  ctx.globalCompositeOperation = 'lighter';
  for (const p of sparks.items) {
    if (p.life <= 0) continue;
    p.life -= frameDt;
    p.vy += 500 * u * frameDt;
    p.x += p.vx * frameDt; p.y += p.vy * frameDt;
    const k = Math.max(0, p.life / p.max), size = (3 + 7 * k) * u;
    ctx.globalAlpha = k;
    ctx.drawImage(glowSprites[p.tint], p.x - size, p.y - size, size * 2, size * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // hands: a dot where a pinch draws, a ring for the bat or the eraser
  for (const hand of Lab.hands) {
    if (hand.pinch) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(hand.pinchPoint.x, hand.pinchPoint.y, 7 * u, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = hand.fist ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(hand.palm.x, hand.palm.y, hand.size * (hand.fist ? 1 : 0.8), 0, TAU); ctx.stroke();
    }
  }
}

function keyPressed() {
  if (key === 'z' || key === 'Z') undoRamp();
  else if (key === 'b' || key === 'B') addBell();
  else if (key === 'c' || key === 'C') { ramps.length = 0; drawing.clear(); }
  else if (key === 'r' || key === 'R') starterScene();
}
