/* Wall Graffiti — spray paint on a brick wall with hand gestures */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

// Paint layer (offscreen buffer)
let paintLayer;
let wallTexture;

// Spray settings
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

// State
let isSpraying = false;
let sprayCount = 0;
let stencilMode = false;
let stencilShape = 0; // 0=star,1=circle,2=arrow,3=heart
const STENCIL_NAMES = ['Star', 'Circle', 'Arrow', 'Heart'];
let clearing = false;
let clearAlpha = 255;

// Drips
let drips = [];

// Shake detection
let handXHistory = [];
let shakeDetected = false;
let shakeCooldown = 0;

// Audio
let audioCtx;
let sprayNoiseNode = null;
let sprayGainNode = null;

// Mouse fallback
let mouseDown = false;

function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function startSpraySound() {
  const ctx = getAudio();
  if (sprayNoiseNode) return;

  const bufSize = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

  sprayNoiseNode = ctx.createBufferSource();
  sprayNoiseNode.buffer = buf;
  sprayNoiseNode.loop = true;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.value = 4000;
  bandpass.Q.value = 0.8;

  sprayGainNode = ctx.createGain();
  sprayGainNode.gain.value = 0.06;

  sprayNoiseNode.connect(bandpass).connect(sprayGainNode).connect(ctx.destination);
  sprayNoiseNode.start();
}

function stopSpraySound() {
  if (sprayNoiseNode) {
    try { sprayNoiseNode.stop(); } catch (e) {}
    sprayNoiseNode.disconnect();
    sprayNoiseNode = null;
    sprayGainNode = null;
  }
}

function playShakeSound() {
  const ctx = getAudio();
  for (let i = 0; i < 4; i++) {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.04, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * 0.12;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.1, ctx.currentTime + i * 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.06 + 0.04);
    src.connect(g).connect(ctx.destination);
    src.start(ctx.currentTime + i * 0.06);
  }
}

function playDripSound() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(600, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.08);
  g.gain.setValueAtTime(0.04, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
  osc.connect(g).connect(ctx.destination);
  osc.start(); osc.stop(ctx.currentTime + 0.12);
}

// ===== WALL TEXTURE =====
function generateWallTexture() {
  wallTexture = createGraphics(W, H);
  wallTexture.loadPixels();

  const brickH = 28;
  const brickW = 60;
  const mortarW = 3;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let row = Math.floor(y / (brickH + mortarW));
      let offsetX = (row % 2 === 0) ? 0 : brickW / 2;
      let bx = (x + offsetX) % (brickW + mortarW);
      let by = y % (brickH + mortarW);

      let isMortar = bx >= brickW || by >= brickH;

      let r, g, b;
      if (isMortar) {
        let base = 90 + Math.random() * 15;
        r = base; g = base - 5; b = base - 8;
      } else {
        let base = 130 + Math.random() * 25;
        let rowTint = (row * 17) % 30 - 15;
        r = base + rowTint + 15;
        g = base + rowTint - 10;
        b = base + rowTint - 25;
        // surface noise
        let noise = Math.random() * 12 - 6;
        r += noise; g += noise; b += noise;
      }

      let idx = (y * W + x) * 4;
      wallTexture.pixels[idx] = Math.max(0, Math.min(255, r));
      wallTexture.pixels[idx + 1] = Math.max(0, Math.min(255, g));
      wallTexture.pixels[idx + 2] = Math.max(0, Math.min(255, b));
      wallTexture.pixels[idx + 3] = 255;
    }
  }
  wallTexture.updatePixels();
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
  if (sprayCount % 10 === 0) {
    document.getElementById('spray-count').textContent = sprayCount + ' sprays';
  }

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

// ===== FIST DETECTION =====
function isFist(landmarks) {
  // fingertips: 8,12,16,20; corresponding MCPs: 5,9,13,17
  const tips = [8, 12, 16, 20];
  const mcps = [5, 9, 13, 17];
  let curled = 0;
  for (let i = 0; i < tips.length; i++) {
    if (landmarks[tips[i]].y > landmarks[mcps[i]].y) curled++;
  }
  return curled >= 3;
}

// ===== SHAKE DETECTION =====
function detectShake(hand) {
  let palmX = hand[9].x * W;
  handXHistory.push({ x: palmX, t: millis() });
  if (handXHistory.length > 15) handXHistory.shift();

  if (handXHistory.length < 8) return false;

  let reversals = 0;
  for (let i = 2; i < handXHistory.length; i++) {
    let d1 = handXHistory[i - 1].x - handXHistory[i - 2].x;
    let d2 = handXHistory[i].x - handXHistory[i - 1].x;
    if (d1 * d2 < 0 && Math.abs(d2) > 5) reversals++;
  }

  let dt = handXHistory[handXHistory.length - 1].t - handXHistory[0].t;
  return reversals >= 4 && dt < 600;
}

// ===== HAND INTERACTION =====
function handleHands() {
  if (handLandmarks.length === 0) {
    if (isSpraying) { isSpraying = false; stopSpraySound(); }
    return;
  }

  for (let hand of handLandmarks) {
    let indexX = hand[8].x * W;
    let indexY = hand[8].y * H;

    // Shake detection
    if (shakeCooldown > 0) shakeCooldown--;
    if (detectShake(hand) && shakeCooldown <= 0) {
      shakeDetected = true;
      shakeCooldown = 60;
      playShakeSound();
    }

    // Fist → spray
    if (isFist(hand)) {
      if (!isSpraying) { isSpraying = true; startSpraySound(); }
      sprayAt(indexX, indexY);
    } else {
      if (isSpraying) { isSpraying = false; stopSpraySound(); }
    }
  }
}

// ===== P5.JS =====
function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width; H = height;
  paintLayer = createGraphics(W, H);
  paintLayer.clear();
  generateWallTexture();
  initMediaPipe();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  let oldPaint = paintLayer;
  W = width; H = height;
  paintLayer = createGraphics(W, H);
  paintLayer.image(oldPaint, 0, 0);
  generateWallTexture();
}

function draw() {
  // Draw wall
  image(wallTexture, 0, 0);

  // Clearing animation
  if (clearing) {
    clearAlpha -= 6;
    if (clearAlpha <= 0) {
      paintLayer.clear();
      clearing = false;
      clearAlpha = 255;
      drips = [];
    } else {
      tint(255, clearAlpha);
    }
  }

  // Draw paint
  image(paintLayer, 0, 0);
  noTint();

  // Update and draw drips
  paintLayer.noStroke();
  for (let d of drips) {
    d.y += d.speed;
    d.alpha -= 0.3;
    paintLayer.fill(d.col[0], d.col[1], d.col[2], Math.max(0, d.alpha * 0.3));
    paintLayer.ellipse(d.x + (Math.random() - 0.5) * 0.5, d.y, d.size, d.size + 1);
  }
  drips = drips.filter(d => d.alpha > 0 && d.y < H);

  // Hand interaction
  handleHands();

  // Draw stencil outline if stencil mode
  if (stencilMode && handLandmarks.length > 0) {
    let hand = handLandmarks[0];
    let cx = hand[8].x * W;
    let cy = hand[8].y * H;
    drawStencilOutline(cx, cy);
  }

  // Draw hand cursor
  noStroke();
  for (let hand of handLandmarks) {
    let ix = hand[8].x * W;
    let iy = hand[8].y * H;
    let fist = isFist(hand);

    // Spray can cursor
    if (fist) {
      fill(SPRAY_COLORS[currentColorIdx][0], SPRAY_COLORS[currentColorIdx][1], SPRAY_COLORS[currentColorIdx][2], 100);
      let s = SIZE_SPREAD[spraySize] * 2;
      ellipse(ix, iy, s, s);
    }
    fill(255, 255, 255, fist ? 200 : 80);
    ellipse(ix, iy, fist ? 10 : 16, fist ? 10 : 16);
  }

  // Mouse spraying
  if (mouseDown && handLandmarks.length === 0) {
    if (!isSpraying) { isSpraying = true; startSpraySound(); }
    sprayAt(mouseX, mouseY);
  }

  // Shake indicator
  if (shakeDetected) {
    fill(255, 255, 255, 200);
    noStroke();
    textFont('Fredoka');
    textSize(20);
    textAlign(CENTER);
    text('SHAKE!', W / 2, H / 2);
    shakeDetected = false;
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

// ===== GLOBALS =====
function setSprayColor(idx) {
  currentColorIdx = idx;
  document.querySelectorAll('.color-swatch').forEach((el, i) => {
    el.classList.toggle('active', i === idx);
  });
}

function setSpraySize(size) {
  spraySize = size;
  ['S', 'M', 'L'].forEach(s => {
    document.getElementById('size-' + s).classList.toggle('active', s === size);
  });
}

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
  let btn = document.getElementById('stencil-btn');
  if (stencilMode) {
    btn.classList.add('active');
    btn.textContent = STENCIL_NAMES[stencilShape];
    document.getElementById('graffiti-mode').textContent = 'Stencil: ' + STENCIL_NAMES[stencilShape];
  } else {
    btn.classList.remove('active');
    btn.textContent = 'Stencil';
    document.getElementById('graffiti-mode').textContent = 'Free Spray';
  }
}

function clearWall() {
  clearing = true;
  clearAlpha = 255;
}

window.setSprayColor = setSprayColor;
window.setSpraySize = setSpraySize;
window.toggleStencil = toggleStencil;
window.clearWall = clearWall;

// Mouse fallback
document.addEventListener('mousedown', () => { mouseDown = true; });
document.addEventListener('mouseup', () => {
  mouseDown = false;
  if (isSpraying && handLandmarks.length === 0) { isSpraying = false; stopSpraySound(); }
});

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  if (e.key >= '1' && e.key <= '5') setSprayColor(parseInt(e.key) - 1);
  if (e.key === 'c' || e.key === 'C') clearWall();
  if (e.key === 't' || e.key === 'T') toggleStencil();
  if (e.key === 's') setSpraySize('S');
  if (e.key === 'm') setSpraySize('M');
  if (e.key === 'l') setSpraySize('L');
});

// ===== MEDIAPIPE =====
function initMediaPipe() {
  videoEl = document.createElement('video');
  videoEl.setAttribute('playsinline', '');
  videoEl.style.display = 'none';
  document.body.appendChild(videoEl);

  hands = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${f}` });
  hands.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
  hands.onResults(results => {
    handLandmarks = results.multiHandLandmarks || [];
  });

  camera = new Camera(videoEl, {
    onFrame: async () => { await hands.send({ image: videoEl }); },
    width: 640, height: 480
  });
  camera.start();
}
