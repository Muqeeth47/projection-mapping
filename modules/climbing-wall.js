/* Climbing Wall — reach for projected holds to complete routes */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

// Difficulty & route
let difficulty = 'easy';
let holds = [];
let nextAvailable = 0; // index of lowest ungrabbed hold
let routeComplete = false;

// Timer
let timerEnabled = true;
let timerRunning = false;
let timerStart = 0;
let timerElapsed = 0;

// Celebration particles
let celebrationParticles = [];
let celebrationActive = false;
let celebrationTime = 0;

// Wall texture seed
let noiseSeedVal;

// Audio context
let audioCtx;
function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

// ===== DIFFICULTY SETTINGS =====
const DIFF = {
  easy:   { count: 12, baseRadius: 32, spacing: 0.85, label: 'Easy' },
  medium: { count: 16, baseRadius: 24, spacing: 0.75, label: 'Medium' },
  hard:   { count: 20, baseRadius: 18, spacing: 0.65, label: 'Hard' }
};

// ===== AUDIO =====
function playGrabSound() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(180, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.1);
  gain.gain.setValueAtTime(0.15, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.15);
}

function playCompletionFanfare() {
  const ctx = getAudio();
  const notes = [523.25, 659.25, 783.99, 1046.50]; // C5 E5 G5 C6
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ctx.currentTime + i * 0.12);
    gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + i * 0.12 + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + i * 0.12);
    osc.stop(ctx.currentTime + i * 0.12 + 0.5);
  });
}

// ===== ROUTE GENERATION =====
function generateRoute() {
  holds = [];
  routeComplete = false;
  celebrationActive = false;
  celebrationParticles = [];
  nextAvailable = 0;
  timerRunning = false;
  timerElapsed = 0;

  const cfg = DIFF[difficulty];
  const count = cfg.count;
  const margin = 80;
  const usableH = H - margin * 2 - 60; // leave room for toolbar/badge
  const stepY = usableH / (count - 1);

  let prevX = W / 2;

  for (let i = 0; i < count; i++) {
    const y = H - margin - i * stepY;
    // Lateral movement — wanders but stays in bounds
    const drift = (Math.random() - 0.5) * W * 0.35;
    let x = prevX + drift;
    x = Math.max(margin + 40, Math.min(W - margin - 40, x));
    prevX = x;

    // Hold type based on position & difficulty
    let type, radius, holdColor;
    if (difficulty === 'easy') {
      type = 'jug';
      radius = cfg.baseRadius + Math.random() * 10;
      holdColor = { r: 74, g: 222, b: 128 }; // green
    } else if (difficulty === 'medium') {
      type = i < count * 0.4 ? 'jug' : 'crimp';
      radius = type === 'jug' ? cfg.baseRadius + 6 : cfg.baseRadius;
      holdColor = type === 'jug' ? { r: 74, g: 222, b: 128 } : { r: 250, g: 204, b: 21 }; // green/yellow
    } else {
      if (i < count * 0.25) { type = 'jug'; holdColor = { r: 74, g: 222, b: 128 }; }
      else if (i < count * 0.6) { type = 'crimp'; holdColor = { r: 250, g: 204, b: 21 }; }
      else { type = 'sloper'; holdColor = { r: 248, g: 113, b: 113 }; }
      radius = type === 'jug' ? cfg.baseRadius + 8 : type === 'crimp' ? cfg.baseRadius : cfg.baseRadius - 4;
    }

    holds.push({
      x, y, radius,
      type, color: holdColor,
      grabbed: false,
      glowAnim: 0,
      pulsePhase: Math.random() * Math.PI * 2
    });
  }

  updateStatusUI();
}

// ===== DRAWING =====
function drawWallTexture() {
  // Subtle concrete/plaster wall
  background(45, 42, 50);
  noStroke();
  // Use deterministic noise for consistent texture
  noiseSeed(noiseSeedVal);
  for (let x = 0; x < W; x += 6) {
    for (let y = 0; y < H; y += 6) {
      let n = noise(x * 0.02, y * 0.02) * 30 - 15;
      fill(45 + n, 42 + n, 50 + n, 40);
      rect(x, y, 6, 6);
    }
  }
}

function drawHold(h, index) {
  const isGrabbed = h.grabbed;
  const isAvailable = !h.grabbed && index >= nextAvailable && index < nextAvailable + 3;
  const pulse = isAvailable ? (sin(frameCount * 0.06 + h.pulsePhase) + 1) * 0.5 : 0;

  push();
  translate(h.x, h.y);

  // Glow ring for available holds
  if (isAvailable) {
    noFill();
    stroke(h.color.r, h.color.g, h.color.b, 60 + pulse * 80);
    strokeWeight(3 + pulse * 2);
    ellipse(0, 0, h.radius * 2 + 16 + pulse * 8);
  }

  // Grabbed glow
  if (isGrabbed) {
    noFill();
    let glowAlpha = 100 * Math.max(0, 1 - (frameCount - h.glowAnim) * 0.02);
    if (glowAlpha > 5) {
      stroke(h.color.r, h.color.g, h.color.b, glowAlpha);
      strokeWeight(4);
      ellipse(0, 0, h.radius * 2 + 20);
    }
  }

  // Shadow beneath hold
  noStroke();
  fill(0, 0, 0, 50);
  ellipse(3, 4, h.radius * 2, h.radius * 1.8);

  // Hold body — radial gradient via layered circles
  for (let layer = 5; layer >= 0; layer--) {
    let t = layer / 5;
    let r = h.radius * (0.4 + t * 0.6);
    let bright = isGrabbed ? 1.4 : isAvailable ? 1.0 + pulse * 0.2 : 0.6;
    fill(
      Math.min(255, h.color.r * bright * (0.6 + t * 0.4)),
      Math.min(255, h.color.g * bright * (0.6 + t * 0.4)),
      Math.min(255, h.color.b * bright * (0.6 + t * 0.4)),
      200 + t * 55
    );
    ellipse(- t * 3, - t * 3, r * 2, r * 2);
  }

  // Highlight spot
  fill(255, 255, 255, isGrabbed ? 90 : 40);
  ellipse(-h.radius * 0.25, -h.radius * 0.3, h.radius * 0.6, h.radius * 0.5);

  // Start/end markers
  if (index === 0) {
    fill(255, 255, 255, 200);
    textAlign(CENTER, CENTER);
    textFont('Fredoka');
    textSize(11);
    text('START', 0, h.radius + 18);
  }
  if (index === holds.length - 1) {
    // Flag icon at top
    fill(255, 80, 80);
    noStroke();
    triangle(-6, -h.radius - 10, -6, -h.radius - 28, 10, -h.radius - 19);
    stroke(255);
    strokeWeight(2);
    line(-6, -h.radius - 8, -6, -h.radius - 30);
  }

  pop();
}

function drawRoute() {
  // Route line connecting holds (faint)
  stroke(255, 255, 255, 20);
  strokeWeight(1);
  noFill();
  beginShape();
  for (let h of holds) {
    vertex(h.x, h.y);
  }
  endShape();

  // Draw each hold
  for (let i = 0; i < holds.length; i++) {
    drawHold(holds[i], i);
  }
}

function drawCelebration() {
  if (!celebrationActive) return;

  // Update particles
  for (let p of celebrationParticles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.15; // gravity
    p.life -= 0.012;
    if (p.life > 0) {
      noStroke();
      fill(p.r, p.g, p.b, p.life * 255);
      ellipse(p.x, p.y, p.size * p.life);
    }
  }
  celebrationParticles = celebrationParticles.filter(p => p.life > 0);

  // "Route Complete" text
  celebrationTime += 0.016;
  let textAlpha = Math.min(1, celebrationTime * 2) * 255;
  let textScale = 1 + sin(celebrationTime * 3) * 0.05;

  push();
  translate(W / 2, H / 2);
  scale(textScale);
  textAlign(CENTER, CENTER);
  textFont('Fredoka');

  // Shadow
  fill(0, 0, 0, textAlpha * 0.4);
  textSize(52);
  text('Route Complete!', 3, 3);

  // Main text
  fill(74, 222, 128, textAlpha);
  textSize(52);
  text('Route Complete!', 0, 0);

  // Time
  fill(255, 255, 255, textAlpha * 0.8);
  textSize(24);
  text(formatTime(timerElapsed), 0, 40);
  pop();

  if (celebrationParticles.length === 0 && celebrationTime > 2) {
    celebrationActive = false;
  }
}

function spawnCelebration() {
  celebrationActive = true;
  celebrationTime = 0;
  const colors = [
    { r: 74, g: 222, b: 128 },
    { r: 250, g: 204, b: 21 },
    { r: 248, g: 113, b: 113 },
    { r: 34, g: 211, b: 238 },
    { r: 168, g: 85, b: 247 },
    { r: 255, g: 255, b: 255 }
  ];
  for (let i = 0; i < 120; i++) {
    let c = colors[Math.floor(Math.random() * colors.length)];
    let angle = Math.random() * Math.PI * 2;
    let speed = 3 + Math.random() * 8;
    celebrationParticles.push({
      x: W / 2 + (Math.random() - 0.5) * 100,
      y: H / 2 + (Math.random() - 0.5) * 60,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      r: c.r, g: c.g, b: c.b,
      size: 4 + Math.random() * 8,
      life: 1
    });
  }
}

// ===== HAND INTERACTION =====
function checkHandGrabs() {
  if (handLandmarks.length === 0 || routeComplete) return;

  // Fingertip + palm landmarks to check
  const checkIndices = [4, 8, 12, 16, 20, 0, 5, 9, 13, 17];

  for (let hand of handLandmarks) {
    for (let li of checkIndices) {
      let lm = hand[li];
      let hx = lm.x * W;
      let hy = lm.y * H;

      for (let i = 0; i < holds.length; i++) {
        let h = holds[i];
        if (h.grabbed) continue;
        // Only allow grabbing if within the available window
        if (i < nextAvailable || i >= nextAvailable + 3) continue;

        let d = Math.sqrt((hx - h.x) ** 2 + (hy - h.y) ** 2);
        if (d < h.radius + 10) {
          h.grabbed = true;
          h.glowAnim = frameCount;
          playGrabSound();

          // Start timer on first grab
          if (!timerRunning && timerEnabled) {
            timerRunning = true;
            timerStart = millis();
          }

          // Advance nextAvailable past all grabbed holds
          while (nextAvailable < holds.length && holds[nextAvailable].grabbed) {
            nextAvailable++;
          }

          // Check completion
          if (nextAvailable >= holds.length) {
            routeComplete = true;
            timerRunning = false;
            timerElapsed = (millis() - timerStart) / 1000;
            playCompletionFanfare();
            spawnCelebration();
          }

          updateStatusUI();
          return; // one grab per frame
        }
      }
    }
  }
}

function drawHandCursors() {
  noStroke();
  for (let hand of handLandmarks) {
    // Draw all fingertips
    for (let li of [4, 8, 12, 16, 20]) {
      let lm = hand[li];
      let hx = lm.x * W;
      let hy = lm.y * H;
      fill(255, 255, 255, 40);
      ellipse(hx, hy, 18, 18);
      fill(255, 255, 255, 120);
      ellipse(hx, hy, 6, 6);
    }
  }
}

// ===== UI =====
function updateStatusUI() {
  let grabbed = holds.filter(h => h.grabbed).length;
  let total = holds.length;
  let pct = total > 0 ? Math.round((grabbed / total) * 100) : 0;

  let holdsEl = document.getElementById('holds-grabbed');
  let pctEl = document.getElementById('completion-pct');
  if (holdsEl) holdsEl.textContent = `${grabbed} / ${total} holds`;
  if (pctEl) pctEl.textContent = `${pct}%`;
}

function updateTimerUI() {
  if (!timerEnabled) {
    let el = document.getElementById('timer-display');
    if (el) el.textContent = '—';
    return;
  }
  let elapsed = timerRunning ? (millis() - timerStart) / 1000 : timerElapsed;
  let el = document.getElementById('timer-display');
  if (el) el.textContent = formatTime(elapsed);
}

function formatTime(sec) {
  if (sec < 60) return sec.toFixed(1) + 's';
  let m = Math.floor(sec / 60);
  let s = (sec % 60).toFixed(1);
  return `${m}m ${s}s`;
}

// ===== GLOBAL CONTROLS =====
function setDifficulty(diff) {
  difficulty = diff;
  document.querySelectorAll('[id^="diff-"]').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('diff-' + diff);
  if (btn) btn.classList.add('active');
  generateRoute();
}

function newRoute() {
  generateRoute();
}

function toggleTimer() {
  timerEnabled = !timerEnabled;
  let btn = document.getElementById('timer-btn');
  if (btn) btn.classList.toggle('active', timerEnabled);
}

window.setDifficulty = setDifficulty;
window.newRoute = newRoute;
window.toggleTimer = toggleTimer;

// ===== P5.JS =====
let wallTextureBuffer;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width;
  H = height;
  noiseSeedVal = Math.floor(Math.random() * 10000);

  // Pre-render wall texture into a buffer
  wallTextureBuffer = createGraphics(W, H);
  renderWallTexture();

  generateRoute();
  initMediaPipe();

  // Mark timer button active by default
  let btn = document.getElementById('timer-btn');
  if (btn) btn.classList.add('active');
}

function renderWallTexture() {
  wallTextureBuffer.background(45, 42, 50);
  wallTextureBuffer.noStroke();
  wallTextureBuffer.noiseSeed(noiseSeedVal);
  for (let x = 0; x < W; x += 6) {
    for (let y = 0; y < H; y += 6) {
      let n = wallTextureBuffer.noise(x * 0.02, y * 0.02) * 30 - 15;
      wallTextureBuffer.fill(45 + n, 42 + n, 50 + n, 40);
      wallTextureBuffer.rect(x, y, 6, 6);
    }
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width;
  H = height;
  wallTextureBuffer = createGraphics(W, H);
  renderWallTexture();
  generateRoute();
}

function draw() {
  // Draw cached wall texture
  image(wallTextureBuffer, 0, 0);

  // Draw route and holds
  drawRoute();

  // Hand interaction
  checkHandGrabs();
  drawHandCursors();

  // Timer update
  updateTimerUI();

  // Celebration overlay
  drawCelebration();
}

// ===== MEDIAPIPE =====
function initMediaPipe() {
  videoEl = document.createElement('video');
  videoEl.setAttribute('playsinline', '');
  videoEl.style.display = 'none';
  document.body.appendChild(videoEl);

  hands = new Hands({
    locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${f}`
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

// ===== KEYBOARD / MOUSE FALLBACK =====
document.addEventListener('keydown', e => {
  if (e.key === '1') setDifficulty('easy');
  if (e.key === '2') setDifficulty('medium');
  if (e.key === '3') setDifficulty('hard');
  if (e.key === 'n' || e.key === 'N') newRoute();
  if (e.key === 't' || e.key === 'T') toggleTimer();
  if (e.key === 'f' || e.key === 'F') {
    if (window.toggleFullscreen) window.toggleFullscreen();
  }
});

// Mouse click to grab holds
document.addEventListener('click', e => {
  if (routeComplete) return;
  let mx = e.clientX;
  let my = e.clientY;
  for (let i = 0; i < holds.length; i++) {
    let h = holds[i];
    if (h.grabbed) continue;
    if (i < nextAvailable || i >= nextAvailable + 3) continue;
    let d = Math.sqrt((mx - h.x) ** 2 + (my - h.y) ** 2);
    if (d < h.radius + 10) {
      h.grabbed = true;
      h.glowAnim = frameCount;
      playGrabSound();
      if (!timerRunning && timerEnabled) {
        timerRunning = true;
        timerStart = millis();
      }
      while (nextAvailable < holds.length && holds[nextAvailable].grabbed) {
        nextAvailable++;
      }
      if (nextAvailable >= holds.length) {
        routeComplete = true;
        timerRunning = false;
        timerElapsed = (millis() - timerStart) / 1000;
        playCompletionFanfare();
        spawnCelebration();
      }
      updateStatusUI();
      break;
    }
  }
});
