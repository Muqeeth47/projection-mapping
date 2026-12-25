/* Fireplace — projected crackling fire with hand-controlled flames */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

// Flame settings
let flameSize = 'medium'; // 'low', 'medium', 'high'
let flameIntensity = 0.6; // 0-1, driven by flame size or hand height
let flameIntensityTarget = 0.6;

// Logs
let logs = [];
const MAX_LOGS = 5;

// Particles
let fireParticles = [];
let emberParticles = [];
let smokeParticles = [];

// Ambient glow
let glowFlicker = 0;

// Audio
let audioCtx;
let crackleTimer = 0;

// Hand tracking
let prevHandX = null;
let handBlowForce = 0; // horizontal blow intensity
let pinchCooldown = 0;

// ===== AUDIO =====
function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playCrackle() {
  const ctx = getAudio();
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.02));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = 1200 + Math.random() * 2000;
  filt.Q.value = 2;
  const gain = ctx.createGain();
  gain.gain.value = 0.04 + Math.random() * 0.06;
  src.connect(filt).connect(gain).connect(ctx.destination);
  src.start();
}

function playPop() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(800 + Math.random() * 400, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(100, ctx.currentTime + 0.06);
  gain.gain.setValueAtTime(0.1, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.1);
}

function playLogDrop() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(200, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.2);
  gain.gain.setValueAtTime(0.12, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.35);
}

// ===== LOGS =====
function initLogs() {
  logs = [];
  const baseY = H * 0.78;
  const cx = W / 2;
  logs.push({ x: cx - 40, y: baseY, w: 120, h: 22, angle: -0.1, hue: 25 });
  logs.push({ x: cx + 20, y: baseY - 8, w: 110, h: 20, angle: 0.15, hue: 18 });
}

function addLog() {
  if (logs.length >= MAX_LOGS) return;
  const cx = W / 2;
  const baseY = H * 0.78 - logs.length * 6;
  const offsetX = (Math.random() - 0.5) * 80;
  logs.push({
    x: cx + offsetX,
    y: baseY - Math.random() * 15,
    w: 90 + Math.random() * 40,
    h: 16 + Math.random() * 8,
    angle: (Math.random() - 0.5) * 0.3,
    hue: 15 + Math.random() * 20
  });
  document.getElementById('log-count').textContent = logs.length + ' log' + (logs.length !== 1 ? 's' : '');
  playLogDrop();
  flameIntensityTarget = Math.min(1, flameIntensityTarget + 0.08);
}

window.addLog = addLog;

// ===== FLAME SIZE =====
function setFlameSize(size) {
  flameSize = size;
  document.querySelectorAll('.tool-btn').forEach(b => {
    if (b.id && b.id.startsWith('flame-')) b.classList.remove('active');
  });
  const btn = document.getElementById('flame-' + size);
  if (btn) btn.classList.add('active');

  if (size === 'low') flameIntensityTarget = 0.3;
  else if (size === 'medium') flameIntensityTarget = 0.6;
  else flameIntensityTarget = 1.0;

  document.getElementById('fire-status').textContent =
    { low: 'Gentle embers', medium: 'Cozy warmth', high: 'Roaring blaze' }[size];
}

window.setFlameSize = setFlameSize;

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen();
  else document.exitFullscreen();
}
window.toggleFullscreen = toggleFullscreen;

// ===== FIREPLACE RENDERING =====
function drawFireplace() {
  // Back wall of fireplace (dark interior)
  noStroke();
  fill(15, 10, 8);
  rect(W * 0.18, H * 0.25, W * 0.64, H * 0.6, 8, 8, 0, 0);

  // Soot stains at the top
  for (let i = 0; i < 5; i++) {
    fill(10, 8, 6, 40);
    ellipse(W * 0.35 + i * W * 0.08, H * 0.27, 60 + Math.random() * 30, 40);
  }

  // Brick surround
  drawBricks();

  // Hearth floor
  fill(60, 50, 42);
  rect(W * 0.12, H * 0.82, W * 0.76, H * 0.06);
  fill(75, 62, 52);
  rect(W * 0.12, H * 0.82, W * 0.76, 4);

  // Mantle
  fill(55, 40, 30);
  rect(W * 0.1, H * 0.22, W * 0.8, H * 0.04, 3);
  fill(70, 52, 38);
  rect(W * 0.1, H * 0.22, W * 0.8, 3, 3);

  // Ash bed
  fill(45, 40, 38, 180);
  ellipse(W * 0.5, H * 0.81, W * 0.5, 16);
}

function drawBricks() {
  const left = W * 0.12;
  const right = W * 0.82;
  const top = H * 0.22;
  const bot = H * 0.82;
  const brickW = 32;
  const brickH = 16;

  // Left column
  for (let y = top; y < bot; y += brickH + 2) {
    let offset = ((y - top) / (brickH + 2)) % 2 === 0 ? 0 : brickW * 0.5;
    for (let x = left; x < left + W * 0.07; x += brickW + 2) {
      let bx = x + offset;
      let hueShift = noise(bx * 0.01, y * 0.01) * 20;
      fill(120 + hueShift, 60 + hueShift * 0.3, 45);
      rect(bx, y, brickW, brickH, 1);
      fill(100 + hueShift, 50 + hueShift * 0.3, 35, 60);
      rect(bx, y + brickH - 2, brickW, 2, 0, 0, 1, 1);
    }
  }

  // Right column
  for (let y = top; y < bot; y += brickH + 2) {
    let offset = ((y - top) / (brickH + 2)) % 2 === 0 ? 0 : brickW * 0.5;
    for (let x = right; x < right + W * 0.07; x += brickW + 2) {
      let bx = x + offset;
      let hueShift = noise(bx * 0.01, y * 0.01) * 20;
      fill(120 + hueShift, 60 + hueShift * 0.3, 45);
      rect(bx, y, brickW, brickH, 1);
      fill(100 + hueShift, 50 + hueShift * 0.3, 35, 60);
      rect(bx, y + brickH - 2, brickW, 2, 0, 0, 1, 1);
    }
  }

  // Top arch row
  for (let x = left; x < right + W * 0.07; x += brickW + 2) {
    let hueShift = noise(x * 0.01, top * 0.01) * 20;
    fill(120 + hueShift, 60 + hueShift * 0.3, 45);
    rect(x, top, brickW, brickH, 1);
  }
}

// ===== LOGS RENDERING =====
function drawLogs() {
  for (let i = 0; i < logs.length; i++) {
    let log = logs[i];
    push();
    translate(log.x, log.y);
    rotate(log.angle);

    // Log glow
    noStroke();
    let glowAlpha = flameIntensity * 80 + sin(frameCount * 0.05 + i) * 20;
    fill(255, 120, 20, glowAlpha);
    ellipse(0, 0, log.w + 30, log.h + 25);

    // Log body (dark wood with bark texture)
    fill(log.hue + 30, log.hue + 10, log.hue);
    rect(-log.w / 2, -log.h / 2, log.w, log.h, 4);

    // Bark lines
    stroke(log.hue + 10, log.hue, log.hue - 5, 100);
    strokeWeight(1);
    for (let lx = -log.w / 2 + 8; lx < log.w / 2 - 8; lx += 12) {
      line(lx, -log.h / 2 + 3, lx + 3, log.h / 2 - 3);
    }

    // Glowing cracks
    stroke(255, 150, 30, flameIntensity * 200);
    strokeWeight(1.5);
    for (let c = 0; c < 3; c++) {
      let cx = -log.w / 4 + c * log.w / 4;
      line(cx, -log.h / 4, cx + 5, log.h / 4);
    }

    // End circles (cross-section)
    noStroke();
    fill(log.hue + 20, log.hue + 5, log.hue - 5);
    ellipse(-log.w / 2, 0, log.h, log.h);
    ellipse(log.w / 2, 0, log.h, log.h);

    // Ring pattern on ends
    noFill();
    stroke(log.hue + 40, log.hue + 20, log.hue + 10, 60);
    strokeWeight(0.5);
    for (let r = 3; r < log.h / 2; r += 3) {
      ellipse(-log.w / 2, 0, r * 2, r * 2);
    }

    pop();
  }
}

// ===== FIRE PARTICLES =====
function spawnFireParticles() {
  let spawnRate = Math.floor(flameIntensity * 6 * logs.length);
  for (let i = 0; i < spawnRate; i++) {
    let logIdx = Math.floor(Math.random() * logs.length);
    let log = logs[logIdx];
    let spawnX = log.x + (Math.random() - 0.5) * log.w * 0.8;
    let spawnY = log.y - log.h / 2;

    fireParticles.push({
      x: spawnX,
      y: spawnY,
      vx: (Math.random() - 0.5) * 1.5 + handBlowForce * 2,
      vy: -(1.5 + Math.random() * 3 * flameIntensity),
      size: 4 + Math.random() * 8 * flameIntensity,
      life: 1,
      decay: 0.008 + Math.random() * 0.012,
      hueOffset: Math.random() * 30
    });
  }

  // Cap particles
  if (fireParticles.length > 600) fireParticles.splice(0, fireParticles.length - 600);
}

function updateAndDrawFire() {
  noStroke();
  for (let i = fireParticles.length - 1; i >= 0; i--) {
    let p = fireParticles[i];
    p.x += p.vx + (Math.random() - 0.5) * 0.5;
    p.y += p.vy;
    p.vy -= 0.02; // upward acceleration
    p.vx *= 0.98;
    p.size *= 0.995;
    p.life -= p.decay;

    if (p.life <= 0 || p.size < 0.5) {
      fireParticles.splice(i, 1);
      continue;
    }

    // Color: yellow → orange → red → dark as life decreases
    let r, g, b, a;
    if (p.life > 0.7) {
      // Bright yellow/white core
      r = 255;
      g = 220 + (p.life - 0.7) * 100;
      b = 100 + (p.life - 0.7) * 200;
      a = p.life * 255;
    } else if (p.life > 0.4) {
      // Orange
      r = 255;
      g = 100 + p.life * 180;
      b = 20;
      a = p.life * 255;
    } else {
      // Red to dark
      r = 200 + p.life * 100;
      g = p.life * 80;
      b = 0;
      a = p.life * 200;
    }

    fill(r, g, b, a);
    ellipse(p.x, p.y, p.size, p.size * 1.3);
  }
}

// ===== EMBER PARTICLES =====
function spawnEmbers() {
  if (Math.random() > 0.1 * flameIntensity) return;
  let logIdx = Math.floor(Math.random() * logs.length);
  let log = logs[logIdx];
  emberParticles.push({
    x: log.x + (Math.random() - 0.5) * log.w * 0.6,
    y: log.y,
    vx: (Math.random() - 0.5) * 2,
    vy: -(2 + Math.random() * 3),
    size: 1.5 + Math.random() * 2.5,
    life: 1,
    decay: 0.015 + Math.random() * 0.01
  });
  if (emberParticles.length > 80) emberParticles.splice(0, 1);
}

function updateAndDrawEmbers() {
  noStroke();
  for (let i = emberParticles.length - 1; i >= 0; i--) {
    let e = emberParticles[i];
    e.x += e.vx + (Math.random() - 0.5) * 0.3;
    e.y += e.vy;
    e.vy += 0.03; // slight gravity pulls back down
    e.life -= e.decay;

    if (e.life <= 0) {
      emberParticles.splice(i, 1);
      continue;
    }

    let flicker = sin(frameCount * 0.3 + i * 7) > 0 ? 1 : 0.6;
    fill(255, 120 + e.life * 100, 20, e.life * 255 * flicker);
    ellipse(e.x, e.y, e.size);
  }
}

// ===== SMOKE =====
function spawnSmoke() {
  if (Math.random() > 0.15 * flameIntensity) return;
  let cx = W / 2 + (Math.random() - 0.5) * 80;
  smokeParticles.push({
    x: cx,
    y: H * 0.35,
    vx: (Math.random() - 0.5) * 0.5,
    vy: -(0.3 + Math.random() * 0.6),
    size: 20 + Math.random() * 30,
    life: 1,
    decay: 0.005 + Math.random() * 0.005
  });
  if (smokeParticles.length > 40) smokeParticles.splice(0, 1);
}

function updateAndDrawSmoke() {
  noStroke();
  for (let i = smokeParticles.length - 1; i >= 0; i--) {
    let s = smokeParticles[i];
    s.x += s.vx;
    s.y += s.vy;
    s.size += 0.3;
    s.life -= s.decay;

    if (s.life <= 0) {
      smokeParticles.splice(i, 1);
      continue;
    }

    fill(80, 75, 70, s.life * 25);
    ellipse(s.x, s.y, s.size, s.size * 0.8);
  }
}

// ===== AMBIENT GLOW =====
function drawAmbientGlow() {
  glowFlicker = lerp(glowFlicker, noise(frameCount * 0.02) * 0.4 + 0.6, 0.1);
  let alpha = flameIntensity * glowFlicker * 40;

  // Warm glow on the surrounding "room"
  noStroke();

  // Bottom glow (floor reflection)
  let floorGrad = drawingContext.createRadialGradient(W / 2, H * 0.85, 50, W / 2, H * 0.85, W * 0.6);
  floorGrad.addColorStop(0, `rgba(255, 140, 40, ${alpha / 255})`);
  floorGrad.addColorStop(1, 'rgba(255, 140, 40, 0)');
  drawingContext.fillStyle = floorGrad;
  drawingContext.fillRect(0, H * 0.6, W, H * 0.4);

  // Side wall glow left
  let leftGrad = drawingContext.createRadialGradient(W * 0.2, H * 0.5, 30, W * 0.2, H * 0.5, W * 0.3);
  leftGrad.addColorStop(0, `rgba(255, 120, 30, ${alpha * 0.5 / 255})`);
  leftGrad.addColorStop(1, 'rgba(255, 120, 30, 0)');
  drawingContext.fillStyle = leftGrad;
  drawingContext.fillRect(0, 0, W * 0.4, H);

  // Side wall glow right
  let rightGrad = drawingContext.createRadialGradient(W * 0.8, H * 0.5, 30, W * 0.8, H * 0.5, W * 0.3);
  rightGrad.addColorStop(0, `rgba(255, 120, 30, ${alpha * 0.5 / 255})`);
  rightGrad.addColorStop(1, 'rgba(255, 120, 30, 0)');
  drawingContext.fillStyle = rightGrad;
  drawingContext.fillRect(W * 0.6, 0, W * 0.4, H);

  // Ceiling glow
  let ceilGrad = drawingContext.createRadialGradient(W / 2, H * 0.1, 20, W / 2, H * 0.1, W * 0.4);
  ceilGrad.addColorStop(0, `rgba(255, 100, 20, ${alpha * 0.3 / 255})`);
  ceilGrad.addColorStop(1, 'rgba(255, 100, 20, 0)');
  drawingContext.fillStyle = ceilGrad;
  drawingContext.fillRect(0, 0, W, H * 0.3);
}

// ===== HAND INTERACTION =====
function handleHands() {
  if (pinchCooldown > 0) pinchCooldown--;
  handBlowForce *= 0.9;

  if (handLandmarks.length === 0) {
    prevHandX = null;
    return;
  }

  for (let hand of handLandmarks) {
    let palmY = hand[9].y; // normalized 0-1
    let palmX = hand[9].x * W;
    let thumbTip = hand[4];
    let indexTip = hand[8];

    // Hand height controls flame intensity
    let heightIntensity = map(palmY, 0.8, 0.2, 0.2, 1.0);
    heightIntensity = constrain(heightIntensity, 0.2, 1.0);
    flameIntensityTarget = heightIntensity;

    // Update flame size label
    if (heightIntensity < 0.4) {
      updateSizeButtons('low');
    } else if (heightIntensity < 0.7) {
      updateSizeButtons('medium');
    } else {
      updateSizeButtons('high');
    }

    // Pinch gesture to add log
    let pinchDist = dist(thumbTip.x * W, thumbTip.y * H, indexTip.x * W, indexTip.y * H);
    if (pinchDist < 40 && pinchCooldown <= 0) {
      addLog();
      pinchCooldown = 30;
    }

    // Blow / wave detection
    if (prevHandX !== null) {
      let dx = palmX - prevHandX;
      if (abs(dx) > 8) {
        handBlowForce = dx * 0.05;
      }
    }
    prevHandX = palmX;
  }
}

function updateSizeButtons(size) {
  document.querySelectorAll('.tool-btn').forEach(b => {
    if (b.id && b.id.startsWith('flame-')) b.classList.remove('active');
  });
  let btn = document.getElementById('flame-' + size);
  if (btn) btn.classList.add('active');
  document.getElementById('fire-status').textContent =
    { low: 'Gentle embers', medium: 'Cozy warmth', high: 'Roaring blaze' }[size];
}

// ===== AUDIO LOOP =====
function handleCrackleAudio() {
  crackleTimer--;
  if (crackleTimer <= 0) {
    if (flameIntensity > 0.2) playCrackle();
    crackleTimer = Math.floor(10 + Math.random() * 40 / flameIntensity);

    // Occasional pop
    if (Math.random() < 0.15 * flameIntensity) {
      setTimeout(playPop, Math.random() * 200);
    }
  }
}

// ===== P5.JS =====
function setup() {
  let c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width;
  H = height;
  initLogs();
  initMediaPipe();
  crackleTimer = 30;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width;
  H = height;
  initLogs();
}

function draw() {
  background(10, 6, 4);

  // Ease flame intensity
  flameIntensity = lerp(flameIntensity, flameIntensityTarget, 0.05);

  // Ambient glow (drawn first, behind everything)
  drawAmbientGlow();

  // Smoke (behind fireplace structure)
  spawnSmoke();
  updateAndDrawSmoke();

  // Fireplace structure
  drawFireplace();

  // Logs
  drawLogs();

  // Fire particles
  spawnFireParticles();
  updateAndDrawFire();

  // Embers
  spawnEmbers();
  updateAndDrawEmbers();

  // Hand interaction
  handleHands();

  // Audio
  handleCrackleAudio();

  // Hand cursor
  noStroke();
  for (let hand of handLandmarks) {
    let ix = hand[8].x * W;
    let iy = hand[8].y * H;
    fill(255, 180, 60, 60);
    ellipse(ix, iy, 24, 24);
    fill(255, 200, 100, 160);
    ellipse(ix, iy, 8, 8);
  }
}

// ===== MEDIAPIPE =====
function initMediaPipe() {
  videoEl = document.createElement('video');
  videoEl.setAttribute('playsinline', '');
  videoEl.style.display = 'none';
  document.body.appendChild(videoEl);

  hands = new Hands({
    locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
  });
  hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.5
  });
  hands.onResults(results => {
    handLandmarks = results.multiHandLandmarks || [];
  });

  camera = new Camera(videoEl, {
    onFrame: async () => { await hands.send({ image: videoEl }); },
    width: 640,
    height: 480
  });
  camera.start();
}

// Keyboard fallback
document.addEventListener('keydown', e => {
  if (e.key === '1') setFlameSize('low');
  if (e.key === '2') setFlameSize('medium');
  if (e.key === '3') setFlameSize('high');
  if (e.key === 'l' || e.key === 'L') addLog();
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
});
