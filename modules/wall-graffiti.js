/**
 * WALL GRAFFITI: spray paint on a brick wall.
 *
 *   Fist               sprays where the index fingertip is
 *   Open hand          stops spraying and just aims
 *   Shake side to side rattles the can
 *   Mouse              hold the button to spray
 *
 * Keys: 1 to 5 colour, 6 7 8 spray size (small, medium, large), T stencil, C clean the wall.
 * Camera, tracking, the mouse fallback and sound all come from core/lab-core.js.
 */

let W, H;

let paintLayer;      // p5 graphics the paint builds up in
let wallTexture;     // brick wall, painted once per size, dark at the edges for the projector

const SPRAY_COLORS = [
  [239, 68, 68],   // red
  [59, 130, 246],  // blue
  [34, 197, 94],   // green
  [234, 179, 8],   // yellow
  [241, 245, 249]  // white
];
let currentColorIdx = 0;
let spraySize = 'M'; // S, M, L
const SIZE_SPREAD = { S: 12, M: 28, L: 50 };
const SIZE_DENSITY = { S: 15, M: 30, L: 50 };

let sprayCount = 0;
let stencilMode = false;
let stencilShape = 0; // 0=star,1=circle,2=arrow,3=heart
const STENCIL_NAMES = ['Star', 'Circle', 'Arrow', 'Heart'];
let clearing = false;
let clearAlpha = 255;

let drips = [];

// Shake detection, per hand id
const shakeHistory = new Map();   // hand.id -> [{ x, t }]
let shakeCooldown = 0;
let shakeShownUntil = 0;

let sprayHiss = null;

function playShakeSound() {
  for (let i = 0; i < 4; i++) setTimeout(() => Lab.sound.noise(0.04, 0.1, 2600, 0.6), i * 60);
}

function playDripSound() { Lab.sound.tone(600, 0.12, 'sine', 0.04, 200); }

// ===== WALL TEXTURE =====
function generateWallTexture() {
  wallTexture = Lab.fx.offscreen(W, H);
  const g = wallTexture.getContext('2d');
  const img = g.createImageData(W, H);
  const px = img.data;
  const rnd = Lab.fx.rng(7);

  const brickH = 28;
  const brickW = 60;
  const mortarW = 3;

  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / (brickH + mortarW));
    const offsetX = (row % 2 === 0) ? 0 : brickW / 2;
    const by = y % (brickH + mortarW);
    const rowTint = (row * 17) % 30 - 15;
    for (let x = 0; x < W; x++) {
      const bx = (x + offsetX) % (brickW + mortarW);
      const isMortar = bx >= brickW || by >= brickH;

      let r, gg, b;
      if (isMortar) {
        const base = 90 + rnd() * 15;
        r = base; gg = base - 5; b = base - 8;
      } else {
        const base = 130 + rnd() * 25;
        const grain = rnd() * 12 - 6;
        r = base + rowTint + 15 + grain;
        gg = base + rowTint - 10 + grain;
        b = base + rowTint - 25 + grain;
      }

      const idx = (y * W + x) * 4;
      px[idx] = Math.max(0, Math.min(255, r));
      px[idx + 1] = Math.max(0, Math.min(255, gg));
      px[idx + 2] = Math.max(0, Math.min(255, b));
      px[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // A projector cannot throw black, so the wall fades out before it reaches the edge of the picture.
  g.drawImage(Lab.fx.edgeShade(W, H), 0, 0);
}

// ===== STENCIL SHAPES =====
function isInsideStencil(px, py, cx, cy) {
  let dx = px - cx, dy = py - cy;
  let stSize = 60;

  switch (stencilShape) {
    case 0: { // star
      let angle = Math.atan2(dy, dx);
      let dist = Math.sqrt(dx * dx + dy * dy);
      let r = stSize * (0.5 + 0.5 * Math.abs(Math.cos(angle * 2.5)));
      return dist < r;
    }
    case 1: // circle
      return (dx * dx + dy * dy) < stSize * stSize;
    case 2: { // arrow pointing right
      if (Math.abs(dy) < 20 && dx > -stSize && dx < stSize * 0.4) return true;
      if (dx >= stSize * 0.2 && dx < stSize) {
        let arrowHalf = (stSize - dx) * 0.8;
        return Math.abs(dy) < arrowHalf;
      }
      return false;
    }
    case 3: { // heart
      let ax = dx / stSize, ay = -dy / stSize + 0.3;
      let v = ax * ax + ay * ay - 1;
      return (v * v * v - ax * ax * ay * ay * ay) < 0;
    }
  }
  return false;
}

// ===== SPRAY LOGIC =====
function sprayAt(x, y) {
  if (clearing) return;

  let spread = SIZE_SPREAD[spraySize];
  let density = SIZE_DENSITY[spraySize];
  let col = SPRAY_COLORS[currentColorIdx];

  paintLayer.noStroke();

  for (let i = 0; i < density; i++) {
    let angle = Math.random() * Math.PI * 2;
    let radius = Math.random() * spread;
    // gaussian-ish distribution: prefer center
    radius *= Math.random();
    let px = x + Math.cos(angle) * radius;
    let py = y + Math.sin(angle) * radius;

    if (stencilMode && !isInsideStencil(px, py, x, y)) continue;

    let hueJitter = (Math.random() - 0.5) * 20;
    let r = Math.max(0, Math.min(255, col[0] + hueJitter));
    let g = Math.max(0, Math.min(255, col[1] + hueJitter));
    let b = Math.max(0, Math.min(255, col[2] + hueJitter));
    let a = 30 + Math.random() * 40;

    paintLayer.fill(r, g, b, a);
    let dotSize = 1 + Math.random() * 3;
    paintLayer.ellipse(px, py, dotSize, dotSize);
  }

  sprayCount++;
  if (sprayCount % 10 === 0) showSprayCount();

  // Check for drip opportunity
  if (Math.random() < 0.008 * density / 30) {
    drips.push({
      x: x + (Math.random() - 0.5) * spread,
      y: y,
      speed: 0.3 + Math.random() * 0.6,
      col: [...col],
      alpha: 180,
      size: 2 + Math.random() * 2
    });
    playDripSound();
  }
}

function showSprayCount() {
  const el = document.getElementById('spray-count');
  if (el) el.textContent = sprayCount ? sprayCount + ' sprays' : '';
}

// ===== HANDS =====
/** Where a hand aims: the index fingertip, or the cursor itself for the mouse. */
function aimPoint(hand) {
  return hand.mouse ? { x: Lab.pointer.x, y: Lab.pointer.y } : hand.index;
}

/** A closed hand sprays. The engine's `fist` goes false when thumb and finger touch, so count fingers instead. */
function isSpraying(hand) {
  return hand.mouse ? hand.pinch : hand.extended === 0;
}

function detectShake(hand) {
  let hist = shakeHistory.get(hand.id);
  if (!hist) { hist = []; shakeHistory.set(hand.id, hist); }
  hist.push({ x: hand.pts[9].x, t: millis() });
  if (hist.length > 15) hist.shift();
  if (hist.length < 8) return false;

  let reversals = 0;
  for (let i = 2; i < hist.length; i++) {
    const d1 = hist[i - 1].x - hist[i - 2].x;
    const d2 = hist[i].x - hist[i - 1].x;
    if (d1 * d2 < 0 && Math.abs(d2) > 5) reversals++;
  }
  return reversals >= 4 && hist[hist.length - 1].t - hist[0].t < 600;
}

function handleHands() {
  let anySpray = false;
  if (shakeCooldown > 0) shakeCooldown--;

  for (const id of shakeHistory.keys()) {
    if (!Lab.hands.some(h => h.id === id)) shakeHistory.delete(id);
  }

  for (const hand of Lab.hands) {
    if (!hand.mouse && detectShake(hand) && shakeCooldown <= 0) {
      shakeCooldown = 60;
      shakeShownUntil = millis() + 600;
      shakeHistory.set(hand.id, []);
      playShakeSound();
    }

    if (isSpraying(hand)) {
      const p = aimPoint(hand);
      sprayAt(p.x, p.y);
      anySpray = true;
    }
  }

  if (!sprayHiss) sprayHiss = Lab.sound.hiss(4000);
  sprayHiss.level(anySpray && !clearing ? 0.06 : 0);
}

// ===== P5.JS =====
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  W = width; H = height;
  paintLayer = createGraphics(W, H);
  paintLayer.clear();
  generateWallTexture();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  const oldPaint = paintLayer;
  W = width; H = height;
  paintLayer = createGraphics(W, H);
  paintLayer.image(oldPaint, 0, 0);
  oldPaint.remove();
  generateWallTexture();
}

function draw() {
  Lab.update(width, height);
  const ctx = drawingContext;

  ctx.drawImage(wallTexture, 0, 0);

  // Cleaning the wall: the paint fades out, then the layer is wiped
  if (clearing) {
    clearAlpha -= 6;
    if (clearAlpha <= 0) {
      paintLayer.clear();
      clearing = false;
      clearAlpha = 255;
      drips = [];
    }
  }

  ctx.save();
  ctx.globalAlpha = clearing ? clearAlpha / 255 : 1;
  ctx.drawImage(paintLayer.elt, 0, 0, W, H);
  ctx.restore();

  // Drips run down and leave their trail in the paint
  paintLayer.noStroke();
  for (const d of drips) {
    d.y += d.speed;
    d.alpha -= 0.3;
    paintLayer.fill(d.col[0], d.col[1], d.col[2], Math.max(0, d.alpha * 0.3));
    paintLayer.ellipse(d.x + (Math.random() - 0.5) * 0.5, d.y, d.size, d.size + 1);
  }
  drips = drips.filter(d => d.alpha > 0 && d.y < H);

  handleHands();

  if (stencilMode && Lab.hands.length > 0) {
    const p = aimPoint(Lab.hands[0]);
    drawStencilOutline(p.x, p.y);
  }

  // Spray can cursor: a dot where the paint lands, with the spray width round it while spraying
  noStroke();
  const col = SPRAY_COLORS[currentColorIdx];
  for (const hand of Lab.hands) {
    const p = aimPoint(hand);
    const on = isSpraying(hand);
    if (on) {
      fill(col[0], col[1], col[2], 100);
      const s = SIZE_SPREAD[spraySize] * 2;
      ellipse(p.x, p.y, s, s);
    }
    fill(255, 255, 255, on ? 200 : 80);
    ellipse(p.x, p.y, on ? 10 : 16, on ? 10 : 16);
  }

  if (millis() < shakeShownUntil) {
    fill(255, 255, 255, 200);
    noStroke();
    textFont('Fredoka');
    textSize(20);
    textAlign(CENTER);
    text('Shake', W / 2, H / 2);
  }
}

function drawStencilOutline(cx, cy) {
  noFill();
  stroke(255, 255, 255, 120);
  strokeWeight(1.5);
  let s = 60;

  switch (stencilShape) {
    case 0: { // star
      beginShape();
      for (let i = 0; i < 10; i++) {
        let angle = (i / 10) * TWO_PI - HALF_PI;
        let r = i % 2 === 0 ? s : s * 0.45;
        vertex(cx + cos(angle) * r, cy + sin(angle) * r);
      }
      endShape(CLOSE);
      break;
    }
    case 1:
      ellipse(cx, cy, s * 2, s * 2);
      break;
    case 2: { // arrow
      beginShape();
      vertex(cx - s, cy - 18); vertex(cx + s * 0.2, cy - 18);
      vertex(cx + s * 0.2, cy - s * 0.6); vertex(cx + s, cy);
      vertex(cx + s * 0.2, cy + s * 0.6); vertex(cx + s * 0.2, cy + 18);
      vertex(cx - s, cy + 18);
      endShape(CLOSE);
      break;
    }
    case 3: { // heart
      beginShape();
      for (let a = 0; a < TWO_PI; a += 0.05) {
        let r = s * 0.8;
        let hx = r * 16 * pow(sin(a), 3) / 16;
        let hy = -r * (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 16;
        vertex(cx + hx, cy + hy);
      }
      endShape(CLOSE);
      break;
    }
  }
  noStroke();
}

// ===== CONTROLS =====
function setSprayColor(idx) {
  if (!SPRAY_COLORS[idx]) return;
  currentColorIdx = idx;
  SPRAY_COLORS.forEach((c, i) => {
    const el = document.getElementById('color-' + i);
    if (el) el.classList.toggle('active', i === idx);
  });
}

function setSpraySize(size) {
  if (!SIZE_SPREAD[size]) return;
  spraySize = size;
  ['S', 'M', 'L'].forEach(s => {
    const el = document.getElementById('size-' + s);
    if (el) el.classList.toggle('active', s === size);
  });
}

/** Steps through star, circle, arrow, heart, then back to free spray. */
function toggleStencil() {
  if (!stencilMode) {
    stencilMode = true;
    stencilShape = 0;
  } else {
    stencilShape++;
    if (stencilShape >= STENCIL_NAMES.length) {
      stencilMode = false;
      stencilShape = 0;
    }
  }
  const btn = document.getElementById('stencil-btn');
  const label = document.getElementById('stencil-label');
  const mode = document.getElementById('graffiti-mode');
  if (btn) btn.classList.toggle('active', stencilMode);
  if (label) label.textContent = stencilMode ? STENCIL_NAMES[stencilShape] : 'Stencil';
  if (mode) mode.textContent = stencilMode ? STENCIL_NAMES[stencilShape] + ' stencil' : 'Free spray';
}

function clearWall() {
  clearing = true;
  clearAlpha = 255;
}

window.setSprayColor = setSprayColor;
window.setSpraySize = setSpraySize;
window.toggleStencil = toggleStencil;
window.clearWall = clearWall;

// Size keys moved from S, M, L to 6, 7, 8: the engine uses M for mute.
function keyPressed() {
  if (key.length === 1 && key >= '1' && key <= '5') setSprayColor(parseInt(key, 10) - 1);
  else if (key === '6') setSpraySize('S');
  else if (key === '7') setSpraySize('M');
  else if (key === '8') setSpraySize('L');
  else if (key === 'c' || key === 'C') clearWall();
  else if (key === 't' || key === 'T') toggleStencil();
}
