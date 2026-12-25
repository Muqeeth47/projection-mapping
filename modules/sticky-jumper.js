/**
 * STICKY JUMPER: real sticky notes on your wall become platforms for a projected character.
 *
 * How the real notes get into the game:
 *   1. Every 120 ms a small camera frame (192 x 108) is scanned for pixels close to the note colour (HSV match).
 *   2. Touching pixels are grouped into blobs (connected components in lab-core.js).
 *   3. Each blob's corners go through the camera-to-screen mapping, so the platform lands
 *      exactly where the paper note is on the wall.
 *   4. Blobs are matched to last scan's notes and eased toward their new spot, which hides flicker.
 *
 * No notes handy? Pinch (or drag with the mouse) to move the virtual notes, or hold out an open hand:
 * your palm is a platform too, so you can carry Pip around.
 */

const NOTE_PRESETS = [
  { name: 'yellow', h: 55 }, { name: 'pink', h: 330 }, { name: 'green', h: 115 },
  { name: 'blue', h: 205 }, { name: 'orange', h: 26 }, { name: 'off', h: -1 }
];
const VIRTUAL_COLORS = ['#ffe45c', '#ff8fb1', '#7fe3a0', '#7cc4ff', '#ffb061'];
const SCAN_W = 192, SCAN_H = 108, SCAN_EVERY = 120;

let presetIdx = 0;
let target = { h: 55, tol: 22, sMin: 0.35, vMin: 0.35, name: 'yellow' };
let virtualNotes = [];
let realNotes = [];
let handPlats = new Map();   // hand.id -> platform
let grabs = new Map();       // hand.id -> { note, ox, oy }
let pip = null;
let stars = [];
let bursts = [];
let level = 1;
let lastScan = 0;
let noteSeq = 0;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  resetGame();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }

function floorY() { return height - Math.max(70, height * 0.13); } // leaves room for the hint bar below
function pipR() { return constrain(height * 0.034, 16, 34); }

function resetGame() {
  level = 1;
  virtualNotes = [];
  noteSeq = 0;
  const spots = [[0.2, 0.74], [0.42, 0.56], [0.66, 0.42], [0.82, 0.66]];
  for (const s of spots) addNote(s[0] * width, s[1] * height);
  pip = { x: width * 0.1, y: floorY(), vy: 0, dir: 1, on: null, squash: 0, landedAt: 0 };
  spawnStars();
}

function addNote(x, y) {
  const w = constrain(width * 0.11, 90, 200);
  const note = {
    x: (x !== undefined ? x : random(0.15, 0.85) * width) - w / 2,
    y: y !== undefined ? y : random(0.3, 0.7) * height,
    w, h: w * 0.42, dx: 0, dy: 0, px: 0, py: 0,
    kind: 'virtual', color: VIRTUAL_COLORS[noteSeq++ % VIRTUAL_COLORS.length]
  };
  note.px = note.x; note.py = note.y;
  virtualNotes.push(note);
  if (virtualNotes.length > 9) virtualNotes.shift();
  Lab.sound.tone(520, 0.08, 'triangle', 0.08);
}

function spawnStars() {
  stars = [];
  const n = 2 + Math.min(level, 4);
  for (let i = 0; i < n; i++) {
    stars.push({ x: random(0.1, 0.9) * width, y: random(0.24, 0.7) * height, spin: random(TWO_PI), got: false });
  }
}

// ------------------------------------------------------------------ real note detection
function matchNote(r, g, b) {
  const hsv = Lab.vision.rgbToHsv(r, g, b);
  if (hsv[1] < target.sMin || hsv[2] < target.vMin) return false;
  let dh = Math.abs(hsv[0] - target.h);
  if (dh > 180) dh = 360 - dh;
  return dh < target.tol;
}

function scanForNotes() {
  if (target.h < 0) { realNotes = []; return; }
  const frame = Lab.grabFrame(SCAN_W, SCAN_H);
  if (!frame) { realNotes = []; return; }
  const blobs = Lab.vision.findBlobs(frame.data, SCAN_W, SCAN_H, matchNote, 36).slice(0, 12);
  const now = millis();
  const seen = [];
  for (const b of blobs) {
    // Map the blob's four corners to the screen and take the box around them.
    const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(c => Lab.camToScreen(c[0], c[1]));
    const xs = corners.map(c => c[0] * width), ys = corners.map(c => c[1] * height);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    if (w * h > width * height * 0.2 || w < 12) continue; // a wall or a shirt, not a note
    seen.push({ x, y, w, h });
  }
  // Match each detection to the nearest known note so platforms keep their identity between scans.
  for (const n of realNotes) n.matched = false;
  for (const s of seen) {
    let best = null, bestD = width * 0.08;
    for (const n of realNotes) {
      if (n.matched) continue;
      const d = Math.hypot(n.tx + n.w / 2 - (s.x + s.w / 2), n.ty - s.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best) {
      best.matched = true; best.seenAt = now;
      best.tx = s.x; best.ty = s.y; best.tw = s.w; best.th = s.h;
    } else {
      realNotes.push({ x: s.x, y: s.y, w: s.w, h: s.h, tx: s.x, ty: s.y, tw: s.w, th: s.h, px: s.x, py: s.y, dx: 0, dy: 0, kind: 'real', seenAt: now, matched: true });
    }
  }
  realNotes = realNotes.filter(n => now - n.seenAt < 450); // survive a couple of missed scans
}

function sampleNoteColor() {
  const frame = Lab.grabFrame(64, 36);
  if (!frame) { setHint('Turn the camera on first, then hold a note in the middle of its view.'); return; }
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 14; y < 22; y++) for (let x = 28; x < 36; x++) {
    const i = (y * 64 + x) * 4;
    r += frame.data[i]; g += frame.data[i + 1]; b += frame.data[i + 2]; n++;
  }
  const hsv = Lab.vision.rgbToHsv(r / n, g / n, b / n);
  if (hsv[1] < 0.25) { setHint('That looked grey. Hold a colourful note right in the middle of the camera view and try again.'); return; }
  target = { h: hsv[0], tol: 18, sMin: Math.max(0.2, hsv[1] * 0.5), vMin: Math.max(0.2, hsv[2] * 0.45), name: 'your' };
  presetIdx = -1;
  updateColorButton();
  Lab.sound.tone(880, 0.1, 'sine', 0.08);
}

function cycleNoteColor() {
  presetIdx = (presetIdx + 1) % NOTE_PRESETS.length;
  const p = NOTE_PRESETS[presetIdx];
  target = { h: p.h, tol: 22, sMin: 0.35, vMin: 0.35, name: p.name };
  updateColorButton();
}

function updateColorButton() {
  const el = document.getElementById('note-color');
  if (el) el.textContent = target.h < 0 ? 'Real notes off' : 'Tracking ' + target.name + ' notes';
}

function setHint(text) {
  const el = document.getElementById('hint');
  if (el && el.textContent !== text) el.textContent = text;
}

// ------------------------------------------------------------------ platforms
function updatePlatforms(dt) {
  if (millis() - lastScan > SCAN_EVERY) { lastScan = millis(); scanForNotes(); }
  for (const n of realNotes) {
    n.x = lerp(n.x, n.tx, 0.35); n.y = lerp(n.y, n.ty, 0.35);
    n.w = lerp(n.w, n.tw, 0.35); n.h = lerp(n.h, n.th, 0.35);
  }

  // Pinch to pick up a virtual note; it follows the pinch until you let go.
  const live = new Set();
  for (const hand of Lab.hands) {
    live.add(hand.id);
    if (hand.pinchStart) {
      const p = hand.pinchPoint;
      let best = null, bestD = Infinity;
      for (const n of virtualNotes) {
        const cx = constrain(p.x, n.x, n.x + n.w), cy = constrain(p.y, n.y, n.y + n.h);
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d < bestD) { bestD = d; best = n; }
      }
      if (best && bestD < hand.size * 0.8 + 20) {
        grabs.set(hand.id, { note: best, ox: best.x - p.x, oy: best.y - p.y });
        Lab.sound.tone(660, 0.05, 'triangle', 0.06);
      }
    }
    const g = grabs.get(hand.id);
    if (g) {
      if (hand.pinch) {
        g.note.x = lerp(g.note.x, hand.pinchPoint.x + g.ox, 0.6);
        g.note.y = lerp(g.note.y, hand.pinchPoint.y + g.oy, 0.6);
      } else {
        grabs.delete(hand.id);
        Lab.sound.tone(440, 0.06, 'triangle', 0.06);
      }
    }

    // An open hand is a platform under the palm.
    if (hand.open && !hand.mouse) {
      let hp = handPlats.get(hand.id);
      const w = hand.size * 1.9, x = hand.palm.x - w / 2, y = hand.palm.y;
      if (!hp) { hp = { x, y, w, h: 10, px: x, py: y, dx: 0, dy: 0, kind: 'hand' }; handPlats.set(hand.id, hp); }
      hp.x = x; hp.y = y; hp.w = w;
    } else handPlats.delete(hand.id);
  }
  for (const id of [...grabs.keys()]) if (!live.has(id)) grabs.delete(id);
  for (const id of [...handPlats.keys()]) if (!live.has(id)) handPlats.delete(id);

  const all = virtualNotes.concat(realNotes, [...handPlats.values()]);
  for (const p of all) {
    p.y = constrain(p.y, height * 0.08, floorY() - 20);
    p.dx = p.x - p.px; p.dy = p.y - p.py;
    p.px = p.x; p.py = p.y;
  }
  return all;
}

// ------------------------------------------------------------------ Pip
function updatePip(plats, dt) {
  const r = pipR();
  const G = height * 2.6;
  const JUMP = Math.sqrt(2 * G * height * 0.27);
  const speed = width * (0.13 + Math.min(level, 8) * 0.008);

  // Ride whatever Pip was standing on last frame.
  if (pip.on && plats.includes(pip.on)) { pip.x += pip.on.dx; pip.y += pip.on.dy; }

  const wasOn = pip.on;
  pip.vy += G * dt;
  pip.x += pip.dir * speed * (wasOn ? 1 : 1.5) * dt; // a little extra reach while in the air
  const prevY = pip.y;
  pip.y += pip.vy * dt;
  pip.on = null;

  if (pip.x < r) { pip.x = r; pip.dir = 1; }
  if (pip.x > width - r) { pip.x = width - r; pip.dir = -1; }

  // Platforms are one-way: Pip passes up through them and lands on top when falling.
  if (pip.vy >= 0) {
    let best = null;
    for (const p of plats) {
      if (pip.x < p.x - r * 0.3 || pip.x > p.x + p.w + r * 0.3) continue;
      const prevTop = p.y - p.dy;
      if (prevY <= prevTop + 10 && pip.y >= p.y && (!best || p.y < best.y)) best = p;
    }
    if (best) { pip.y = best.y; pip.on = best; }
    else if (pip.y >= floorY()) { pip.y = floorY(); pip.on = 'floor'; }
    if (pip.on) {
      if (pip.vy > G * 0.12) { pip.squash = 1; pip.landedAt = millis(); Lab.sound.tone(180, 0.06, 'sine', 0.05); }
      pip.vy = 0;
    }
  }

  if (pip.on && millis() - pip.landedAt > 180) {
    let jump = false;
    // Hop instead of walking off the end of a note.
    if (pip.on !== 'floor') {
      const ahead = pip.x + pip.dir * r * 0.5;
      if (ahead < pip.on.x || ahead > pip.on.x + pip.on.w) jump = true;
    }
    // Hop up when a higher platform is within reach in the direction of travel.
    if (!jump) {
      const x0 = pip.x + pip.dir * width * 0.03, x1 = pip.x + pip.dir * width * 0.12;
      const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
      for (const p of plats) {
        if (p === pip.on) continue;
        const rise = pip.y - p.y;
        if (rise > r * 0.8 && rise < height * 0.25 && p.x < hi && p.x + p.w > lo) { jump = true; break; }
      }
    }
    if (jump) {
      pip.vy = -JUMP;
      pip.on = null;
      pip.squash = -0.6;
      Lab.sound.tone(380, 0.12, 'square', 0.03, 620);
    }
  }
  pip.squash *= 0.86;

  for (const s of stars) {
    if (!s.got && Math.hypot(s.x - pip.x, s.y - (pip.y - r)) < r + height * 0.03) {
      s.got = true;
      Lab.sound.tone(784, 0.1, 'triangle', 0.1);
      Lab.sound.tone(1175, 0.18, 'triangle', 0.08);
      for (let i = 0; i < 14; i++) {
        const a = random(TWO_PI), v = random(80, 320);
        bursts.push({ x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color: '#ffe45c' });
      }
    }
  }
  if (stars.length && stars.every(s => s.got)) {
    level++;
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => Lab.sound.tone(f, 0.18, 'triangle', 0.09), i * 90));
    spawnStars();
  }
}

// ------------------------------------------------------------------ drawing
function drawPlatforms(plats) {
  for (const p of plats) {
    if (p.kind === 'virtual') {
      noStroke();
      fill(p.color);
      rect(p.x, p.y, p.w, p.h, 4);
      fill(0, 40);
      triangle(p.x + p.w, p.y + p.h, p.x + p.w - p.h * 0.4, p.y + p.h, p.x + p.w, p.y + p.h * 0.6);
    } else if (p.kind === 'real') {
      // Only an outline: filling it would wash out the real paper note with projector light.
      noFill();
      stroke(255);
      strokeWeight(3);
      rect(p.x - 4, p.y - 4, p.w + 8, p.h + 8, 6);
      stroke('#7fe3a0');
      line(p.x, p.y - 4, p.x + p.w, p.y - 4);
    } else {
      stroke('#7cc4ff');
      strokeWeight(6);
      line(p.x, p.y, p.x + p.w, p.y);
    }
  }
}

function drawStar(x, y, r, spin) {
  push();
  translate(x, y);
  rotate(spin);
  beginShape();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = -HALF_PI + (i * PI) / 5;
    vertex(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  endShape(CLOSE);
  pop();
}

function drawPip() {
  const r = pipR();
  const sx = 1 + pip.squash * 0.25, sy = 1 - pip.squash * 0.25;
  const step = pip.on ? Math.sin(millis() * 0.02) : 0;
  push();
  translate(pip.x, pip.y);
  noStroke();
  fill('#ff8fb1');
  ellipse(-r * 0.4 + step * r * 0.2, -r * 0.08, r * 0.5, r * 0.3);
  ellipse(r * 0.4 - step * r * 0.2, -r * 0.08, r * 0.5, r * 0.3);
  scale(sx, sy);
  fill('#ff5c8a');
  ellipse(0, -r, r * 2, r * 2);
  fill(255);
  ellipse(pip.dir * r * 0.28 - r * 0.28, -r * 1.15, r * 0.5, r * 0.6);
  ellipse(pip.dir * r * 0.28 + r * 0.28, -r * 1.15, r * 0.5, r * 0.6);
  fill(20);
  ellipse(pip.dir * r * 0.4 - r * 0.28, -r * 1.12, r * 0.22, r * 0.28);
  ellipse(pip.dir * r * 0.4 + r * 0.28, -r * 1.12, r * 0.22, r * 0.28);
  pop();
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  background(0);
  Lab.update(width, height);

  const plats = updatePlatforms(dt);
  updatePip(plats, dt);

  // floor
  stroke(90);
  strokeWeight(3);
  line(0, floorY(), width, floorY());

  drawPlatforms(plats);

  noStroke();
  for (const s of stars) {
    if (s.got) continue;
    s.spin += dt * 1.2;
    fill('#ffe45c');
    drawStar(s.x, s.y + Math.sin(millis() * 0.003 + s.x) * 6, height * 0.03, s.spin);
  }

  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 500 * dt; b.life -= dt * 1.6;
    if (b.life <= 0) { bursts.splice(i, 1); continue; }
    fill(255, 228, 92, b.life * 255);
    circle(b.x, b.y, 8 * b.life + 2);
  }

  drawPip();
  Lab.drawHands(drawingContext);

  // score, big enough to read from across the room
  noStroke();
  fill(255);
  textFont('Fredoka');
  textSize(Math.max(20, height * 0.04));
  textAlign(LEFT, TOP);
  const got = stars.filter(s => s.got).length;
  text('Level ' + level + '   Stars ' + got + '/' + stars.length, 24, height * 0.13);

  if (frameCount % 20 === 0) {
    if (target.h < 0) setHint('Pinch a note to move it. Hold out an open hand to carry Pip.');
    else setHint(realNotes.length
      ? realNotes.length + (realNotes.length === 1 ? ' real note' : ' real notes') + ' found. Move them to build Pip a path to the stars.'
      : 'Stick ' + target.name + ' notes on the wall, or pinch the projected ones. Open hand carries Pip.');
  }
}

function keyPressed() {
  if (key === 'n' || key === 'N') addNote();
  else if (key === 'c' || key === 'C') cycleNoteColor();
  else if (key === 's' || key === 'S') sampleNoteColor();
  else if (key === 'r' || key === 'R') resetGame();
}
