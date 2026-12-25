/**
 * SAND FALL: coloured sand pours down the wall and piles up on your hands.
 *
 * The sand is a cellular automaton on a coarse grid. Each grain looks at the cell below it:
 * empty -> fall; blocked -> try to slide diagonally; water also spreads sideways.
 * Your hand's outline (the convex hull of its 21 landmarks) is rasterised into the same grid
 * as solid cells every frame, so grains land on it, pile up and spill off the edges.
 *
 *   Open hand   catches and pushes sand
 *   Pinch       pours a stream from your fingertips
 */

const EMPTY = 0, SAND = 1, WATER = 2;

let cols = 0, rows = 0, cell = 6;
let kind, tint, solid;         // per-cell material, colour (packed RGBA), hand mask
let buffer, bufCtx, image, pixels32;
let gravity = 1;               // 1 = down, -1 = up
let material = SAND;
let draining = 0;              // seconds of drain left
let grainCount = 0;
let hiss = null;
let hueClock = 0;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  hiss = Lab.sound.hiss(3200);
  buildGrid();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); buildGrid(); }

function buildGrid() {
  cell = Math.max(4, Math.round(Math.min(width, height) / 150));
  cols = Math.ceil(width / cell);
  rows = Math.ceil(height / cell);
  kind = new Uint8Array(cols * rows);
  tint = new Uint32Array(cols * rows);
  solid = new Uint8Array(cols * rows);
  buffer = document.createElement('canvas');
  buffer.width = cols; buffer.height = rows;
  bufCtx = buffer.getContext('2d');
  image = bufCtx.createImageData(cols, rows);
  pixels32 = new Uint32Array(image.data.buffer);
  grainCount = 0;
}

/** HSV (h in degrees) to a packed little-endian RGBA pixel. */
function pack(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return (255 << 24) | (Math.round(f(1) * 255) << 16) | (Math.round(f(3) * 255) << 8) | Math.round(f(5) * 255);
}

function grainColor(type) {
  if (type === WATER) return pack(195 + Math.random() * 20, 0.75, 0.75 + Math.random() * 0.25);
  return pack((hueClock + Math.random() * 14) % 360, 0.72, 0.78 + Math.random() * 0.22);
}

function addGrain(x, y, type) {
  if (x < 0 || x >= cols || y < 0 || y >= rows) return;
  const i = y * cols + x;
  if (kind[i] !== EMPTY || solid[i]) return;
  kind[i] = type;
  tint[i] = grainColor(type);
}

// ------------------------------------------------------------------ hands into the grid
function stampHands() {
  solid.fill(0);
  for (const hand of Lab.hands) {
    if (hand.pinch) {
      // pinching hands pour instead of blocking
      const gx = Math.floor(hand.pinchPoint.x / cell), gy = Math.floor(hand.pinchPoint.y / cell);
      for (let k = 0; k < 6; k++) addGrain(gx + Math.floor(Math.random() * 5) - 2, gy + gravity * (1 + (k % 2)), material);
      continue;
    }
    const poly = hand.hull.map(p => ({ x: p.x / cell, y: p.y / cell }));
    if (poly.length < 3) continue;
    let x0 = cols, x1 = 0, y0 = rows, y1 = 0;
    for (const p of poly) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(cols - 1, Math.ceil(x1));
    y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(rows - 1, Math.ceil(y1));
    // which way the hand is moving, in whole cells, so displaced sand is shoved that way
    const pushX = Math.sign(Math.round(hand.vel.x / 200)), pushY = Math.sign(Math.round(hand.vel.y / 200));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!Lab.math.pointInPoly(x + 0.5, y + 0.5, poly)) continue;
        const i = y * cols + x;
        solid[i] = 1;
        if (kind[i] !== EMPTY) displace(x, y, pushX, pushY);
      }
    }
  }
}

/** A grain is inside a hand: move it to the nearest free cell in the push direction, else upward. */
function displace(x, y, pushX, pushY) {
  const i = y * cols + x;
  const tries = [[pushX, pushY], [pushX, -gravity], [0, -gravity], [-pushX || 1, -gravity], [pushX || -1, 0]];
  for (const [dx, dy] of tries) {
    if (!dx && !dy) continue;
    for (let step = 1; step <= 14; step++) {
      const nx = x + dx * step, ny = y + dy * step;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) break;
      const j = ny * cols + nx;
      if (kind[j] === EMPTY && !solid[j]) {
        kind[j] = kind[i]; tint[j] = tint[i]; kind[i] = EMPTY;
        return;
      }
    }
  }
  kind[i] = EMPTY; // boxed in on every side: the grain is squeezed out of existence
}

// ------------------------------------------------------------------ the automaton
function stepSand() {
  let moved = 0, count = 0;
  const g = gravity;
  for (let n = 0; n < rows; n++) {
    const y = g > 0 ? rows - 1 - n : n;      // start at the end grains fall towards
    const ny = y + g;
    const leftToRight = Math.random() < 0.5; // alternate scan direction so piles stay symmetrical
    for (let m = 0; m < cols; m++) {
      const x = leftToRight ? m : cols - 1 - m;
      const i = y * cols + x;
      const t = kind[i];
      if (t === EMPTY) continue;
      count++;
      if (solid[i]) continue;
      if (ny < 0 || ny >= rows) {
        if (draining > 0) { kind[i] = EMPTY; moved++; }
        continue;
      }
      const below = ny * cols + x;
      let to = -1;
      if (kind[below] === EMPTY && !solid[below]) to = below;
      else if (t === SAND && kind[below] === WATER) {
        // sand sinks through water: swap them
        kind[below] = SAND; kind[i] = WATER;
        const c = tint[below]; tint[below] = tint[i]; tint[i] = c;
        moved++;
        continue;
      } else {
        const d = Math.random() < 0.5 ? 1 : -1;
        for (const dx of [d, -d]) {
          const sx = x + dx;
          if (sx < 0 || sx >= cols) continue;
          const diag = ny * cols + sx;
          if (kind[diag] === EMPTY && !solid[diag]) { to = diag; break; }
        }
        if (to < 0 && t === WATER) {
          for (const dx of [d, -d]) {
            const sx = x + dx;
            if (sx < 0 || sx >= cols) continue;
            const side = y * cols + sx;
            if (kind[side] === EMPTY && !solid[side]) { to = side; break; }
          }
        }
      }
      if (to >= 0) { kind[to] = t; tint[to] = tint[i]; kind[i] = EMPTY; moved++; }
    }
  }
  grainCount = count;
  return moved;
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  background(0);
  Lab.update(width, height);
  hueClock = (hueClock + dt * 14) % 360;

  // two spouts wander along the top (or the bottom, when gravity is flipped)
  const t = millis() * 0.0004;
  const spoutY = gravity > 0 ? 0 : rows - 1;
  for (const phase of [0, 2.4]) {
    const sx = Math.floor((0.5 + 0.38 * Math.sin(t + phase) * Math.cos(t * 0.6 + phase)) * cols);
    for (let k = 0; k < 3; k++) addGrain(sx + Math.floor(Math.random() * 5) - 2, spoutY, material);
  }

  stampHands();
  let moved = stepSand();
  moved += stepSand(); // two steps a frame: grains fall at a lively speed

  // start draining before the wall fills up completely
  if (draining > 0) draining -= dt;
  else if (grainCount > cols * rows * 0.4) draining = 5;

  for (let i = 0; i < kind.length; i++) pixels32[i] = kind[i] ? tint[i] : 0xff000000;
  bufCtx.putImageData(image, 0, 0);
  drawingContext.imageSmoothingEnabled = false;
  drawingContext.drawImage(buffer, 0, 0, cols * cell, rows * cell);

  // faint outline so you can see what the sand thinks your hand is
  noFill();
  stroke(255, 70);
  strokeWeight(2);
  for (const hand of Lab.hands) {
    if (hand.pinch) continue;
    beginShape();
    for (const p of hand.hull) vertex(p.x, p.y);
    endShape(CLOSE);
  }

  hiss.level(Math.min(0.12, moved / 22000));
}

// ------------------------------------------------------------------ controls
function setMaterial(name) {
  material = name === 'water' ? WATER : SAND;
  document.getElementById('mat-sand').classList.toggle('active', material === SAND);
  document.getElementById('mat-water').classList.toggle('active', material === WATER);
}

function flipGravity() {
  gravity = -gravity;
  draining = 0;
  Lab.sound.tone(gravity > 0 ? 500 : 250, 0.25, 'sine', 0.08, gravity > 0 ? 250 : 500);
}

function emptyWall() {
  kind.fill(0);
  Lab.sound.noise(0.3, 0.08, 1800, 0.5);
}

function keyPressed() {
  if (key === '1') setMaterial('sand');
  else if (key === '2') setMaterial('water');
  else if (key === 'g' || key === 'G') flipGravity();
  else if (key === 'c' || key === 'C') emptyWall();
}
