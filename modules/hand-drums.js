/**
 * HAND DRUMS — Virtual Beat Pad with Hand Tracking
 * Hit drum pads projected on the wall with your hands.
 * Each pad plays a different synthesized percussion sound.
 * Inspired by music + projection mapping mashups.
 * Technologies: p5.js, Google MediaPipe Hands, Web Audio API
 */

// ==========================================
// GLOBAL STATE
// ==========================================
let videoElement = null;
let mediaPipeHands = null;
let mediaPipeCamera = null;
let detectedHands = [];

let pads = [];
let currentKit = 'classic';
let gridLayout = '3x3'; // '3x3', '2x4', '4x2'
let totalHits = 0;

// Fingertip tracking for hit detection
let fingerStates = {}; // 'hand_finger' -> { wasIn: padIndex, cooldown }

let particles = [];
let ripples = [];

let audioCtx = null;

const PAD_COLORS = [
  '#ef4444', '#f97316', '#fbbf24',
  '#10b981', '#06b6d4', '#3b82f6',
  '#8b5cf6', '#ec4899', '#f43f5e'
];

const KIT_LABELS = {
  classic: ['Kick', 'Snare', 'Hi-Hat', 'Tom Hi', 'Tom Lo', 'Crash', 'Clap', 'Rim', 'Cowbell'],
  electronic: ['Bass', 'Snap', 'Tick', 'Zap', 'Bleep', 'Buzz', 'Pop', 'Chirp', 'Drop'],
  lofi: ['Thud', 'Brush', 'Tap', 'Knock', 'Shaker', 'Click', 'Bump', 'Swish', 'Ping']
};

// ==========================================
// SETUP
// ==========================================
function setup() {
  let container = document.getElementById('canvas-container');
  let w = container ? container.clientWidth : windowWidth;
  let h = container ? container.clientHeight : windowHeight;
  let canvas = createCanvas(w, h);
  canvas.parent('canvas-container');

  buildPadGrid();

  videoElement = document.createElement('video');
  videoElement.setAttribute('playsinline', '');
  videoElement.setAttribute('autoplay', '');
  videoElement.setAttribute('muted', '');
  videoElement.style.display = 'none';
  document.body.appendChild(videoElement);

  initMediaPipe();
}

function windowResized() {
  let container = document.getElementById('canvas-container');
  if (container) resizeCanvas(container.clientWidth, container.clientHeight);
  else resizeCanvas(windowWidth, windowHeight);
  buildPadGrid();
}

function initMediaPipe() {
  if (typeof Hands === 'undefined') return;

  mediaPipeHands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
  });

  mediaPipeHands.setOptions({
    maxNumHands: 2,
    modelComplexity: 0,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
  });

  mediaPipeHands.onResults((results) => {
    detectedHands = results.multiHandLandmarks || [];
  });

  if (typeof Camera !== 'undefined') {
    mediaPipeCamera = new Camera(videoElement, {
      onFrame: async () => {
        if (mediaPipeHands && videoElement.videoWidth > 0) {
          await mediaPipeHands.send({ image: videoElement });
        }
      },
      width: 640, height: 480
    });
    mediaPipeCamera.start().catch(() => {});
  }
}

// ==========================================
// PAD GRID
// ==========================================
function buildPadGrid() {
  pads = [];
  let cols, rows;
  if (gridLayout === '3x3') { cols = 3; rows = 3; }
  else if (gridLayout === '2x4') { cols = 4; rows = 2; }
  else { cols = 2; rows = 4; }

  let padCount = cols * rows;
  let margin = 30;
  let gap = 12;
  let totalW = width - margin * 2;
  let totalH = height - margin * 2 - 80; // toolbar + status
  let padW = (totalW - gap * (cols - 1)) / cols;
  let padH = (totalH - gap * (rows - 1)) / rows;
  let startX = margin;
  let startY = margin + 50;

  let labels = KIT_LABELS[currentKit] || KIT_LABELS.classic;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let idx = r * cols + c;
      if (idx >= 9) break;
      pads.push({
        x: startX + c * (padW + gap),
        y: startY + r * (padH + gap),
        w: padW, h: padH,
        color: PAD_COLORS[idx % PAD_COLORS.length],
        label: labels[idx] || 'Pad ' + (idx + 1),
        index: idx,
        hitAnim: 0, // 0-1, fades to 0
        lastHitTime: 0
      });
    }
  }
}

// ==========================================
// DRAW
// ==========================================
function draw() {
  background(8, 8, 15);

  // Faint camera
  if (videoElement && videoElement.readyState >= 2) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, 20);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
    pop();
  }

  renderPads();
  processHands();
  renderFingerCursors();
  updateParticles();
  renderParticles();
  updateRipples();
  renderRipples();
  updateStatus();
}

// ==========================================
// PAD RENDERING
// ==========================================
function renderPads() {
  push();
  for (let pad of pads) {
    pad.hitAnim *= 0.92;

    let baseAlpha = 0.15 + pad.hitAnim * 0.6;
    let c = color(pad.color);
    let r = red(c), g = green(c), b = blue(c);

    // Pad glow on hit
    if (pad.hitAnim > 0.05) {
      drawingContext.shadowColor = pad.color;
      drawingContext.shadowBlur = 30 + pad.hitAnim * 50;
    }

    // Background
    fill(r, g, b, baseAlpha * 255);
    stroke(r, g, b, (0.3 + pad.hitAnim * 0.7) * 255);
    strokeWeight(2 + pad.hitAnim * 2);
    rect(pad.x, pad.y, pad.w, pad.h, 16);

    drawingContext.shadowBlur = 0;

    // Scale animation on hit
    let scale = 1 + pad.hitAnim * 0.05;
    if (pad.hitAnim > 0.1) {
      let cx = pad.x + pad.w / 2;
      let cy = pad.y + pad.h / 2;
      let sw = pad.w * scale;
      let sh = pad.h * scale;
      noFill();
      stroke(r, g, b, pad.hitAnim * 150);
      strokeWeight(3);
      rect(cx - sw / 2, cy - sh / 2, sw, sh, 18);
    }

    // Label
    noStroke();
    fill(r, g, b, (0.5 + pad.hitAnim * 0.5) * 255);
    textFont('Fredoka');
    textSize(Math.min(pad.w * 0.15, 22));
    textAlign(CENTER, CENTER);
    text(pad.label, pad.x + pad.w / 2, pad.y + pad.h / 2);

    // Keyboard shortcut hint
    let keys = '123456789';
    fill(255, 255, 255, 30);
    textFont('JetBrains Mono');
    textSize(11);
    text(keys[pad.index] || '', pad.x + pad.w - 16, pad.y + 16);
  }
  pop();
}

// ==========================================
// HAND PROCESSING & HIT DETECTION
// ==========================================
function processHands() {
  let activeKeys = new Set();

  for (let hi = 0; hi < detectedHands.length; hi++) {
    let lm = detectedHands[hi];
    if (!lm) continue;

    // Check fingertips: index(8), middle(12), ring(16), pinky(20), thumb(4)
    let tips = [4, 8, 12, 16, 20];

    for (let tip of tips) {
      let fx = (1 - lm[tip].x) * width;
      let fy = lm[tip].y * height;
      let key = hi + '_' + tip;
      activeKeys.add(key);

      if (!fingerStates[key]) fingerStates[key] = { wasIn: -1, cooldown: 0 };
      let state = fingerStates[key];

      if (state.cooldown > 0) { state.cooldown--; continue; }

      let hitPad = -1;
      for (let i = 0; i < pads.length; i++) {
        let p = pads[i];
        if (fx >= p.x && fx <= p.x + p.w && fy >= p.y && fy <= p.y + p.h) {
          hitPad = i;
          break;
        }
      }

      if (hitPad >= 0 && state.wasIn !== hitPad) {
        triggerPad(hitPad, fx, fy);
        state.cooldown = 6;
      }
      state.wasIn = hitPad;
    }
  }

  // Clean up old finger states
  for (let k of Object.keys(fingerStates)) {
    if (!activeKeys.has(k)) delete fingerStates[k];
  }
}

function triggerPad(index, hitX, hitY) {
  let pad = pads[index];
  if (!pad) return;

  let now = millis();
  if (now - pad.lastHitTime < 80) return;
  pad.lastHitTime = now;

  pad.hitAnim = 1.0;
  totalHits++;

  initAudio();
  playDrumSound(index);

  // Spawn particles
  let c = color(pad.color);
  for (let i = 0; i < 12; i++) {
    let angle = random(TWO_PI);
    let speed = random(2, 8);
    particles.push({
      x: hitX || pad.x + pad.w / 2,
      y: hitY || pad.y + pad.h / 2,
      vx: cos(angle) * speed,
      vy: sin(angle) * speed,
      r: red(c), g: green(c), b: blue(c),
      life: 1.0, size: random(3, 7)
    });
  }

  // Ripple
  ripples.push({
    x: hitX || pad.x + pad.w / 2,
    y: hitY || pad.y + pad.h / 2,
    radius: 10, maxRadius: Math.max(pad.w, pad.h) * 0.8,
    color: pad.color, life: 1.0
  });
}

function renderFingerCursors() {
  push();
  noStroke();
  for (let hi = 0; hi < detectedHands.length; hi++) {
    let lm = detectedHands[hi];
    if (!lm) continue;
    let tips = [4, 8, 12, 16, 20];
    for (let tip of tips) {
      let fx = (1 - lm[tip].x) * width;
      let fy = lm[tip].y * height;
      fill(255, 255, 255, 120);
      circle(fx, fy, 10);
      fill(255, 255, 255, 200);
      circle(fx, fy, 4);
    }
  }
  pop();
}

// ==========================================
// PARTICLES & RIPPLES
// ==========================================
function updateParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    let p = particles[i];
    p.x += p.vx; p.y += p.vy;
    p.vy += 0.1;
    p.life -= 0.025;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function renderParticles() {
  push();
  noStroke();
  for (let p of particles) {
    fill(p.r, p.g, p.b, p.life * 220);
    circle(p.x, p.y, p.size * p.life);
  }
  pop();
}

function updateRipples() {
  for (let i = ripples.length - 1; i >= 0; i--) {
    let r = ripples[i];
    r.radius += (r.maxRadius - r.radius) * 0.1;
    r.life -= 0.04;
    if (r.life <= 0) ripples.splice(i, 1);
  }
}

function renderRipples() {
  push();
  noFill();
  for (let r of ripples) {
    let c = color(r.color);
    stroke(red(c), green(c), blue(c), r.life * 120);
    strokeWeight(2 + r.life * 3);
    circle(r.x, r.y, r.radius * 2);
  }
  pop();
}

// ==========================================
// CONTROLS
// ==========================================
function setKit(kit) {
  currentKit = kit;
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('kit-' + kit);
  if (btn) btn.classList.add('active');
  buildPadGrid();
}

function toggleLayout() {
  if (gridLayout === '3x3') gridLayout = '2x4';
  else if (gridLayout === '2x4') gridLayout = '4x2';
  else gridLayout = '3x3';
  buildPadGrid();
}

function toggleFullscreen() {
  fullscreen(!fullscreen());
}

function keyPressed() {
  initAudio();
  let num = parseInt(key);
  if (num >= 1 && num <= 9) {
    triggerPad(num - 1);
  } else if (key === 'f' || key === 'F') toggleFullscreen();
}

function mousePressed() {
  initAudio();
  for (let i = 0; i < pads.length; i++) {
    let p = pads[i];
    if (mouseX >= p.x && mouseX <= p.x + p.w && mouseY >= p.y && mouseY <= p.y + p.h) {
      triggerPad(i, mouseX, mouseY);
      break;
    }
  }
}

// ==========================================
// STATUS
// ==========================================
function updateStatus() {
  let elem = document.getElementById('beat-status');
  let hitsElem = document.getElementById('hits-count');
  if (elem) {
    let n = detectedHands.length;
    elem.textContent = n > 0 ? n + ' hand' + (n > 1 ? 's' : '') + ' ready' : 'Show your hands!';
    elem.style.color = n > 0 ? '#f97316' : '#94a3b8';
  }
  if (hitsElem) hitsElem.textContent = totalHits + ' hits';
}

// ==========================================
// AUDIO — Synthesized Percussion
// ==========================================
function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playDrumSound(index) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  try {
    if (currentKit === 'classic') playClassicDrum(index, t);
    else if (currentKit === 'electronic') playElectronicDrum(index, t);
    else playLofiDrum(index, t);
  } catch (e) {}
}

function playClassicDrum(index, t) {
  switch (index) {
    case 0: synthKick(t); break;
    case 1: synthSnare(t); break;
    case 2: synthHiHat(t, false); break;
    case 3: synthTom(t, 300); break;
    case 4: synthTom(t, 180); break;
    case 5: synthHiHat(t, true); break;
    case 6: synthClap(t); break;
    case 7: synthRim(t); break;
    case 8: synthCowbell(t); break;
  }
}

function playElectronicDrum(index, t) {
  switch (index) {
    case 0: synthKick(t); break;
    case 1: synthSnap(t); break;
    case 2: synthTick(t); break;
    case 3: synthZap(t); break;
    case 4: synthBleep(t); break;
    case 5: synthBuzz(t); break;
    case 6: synthPop(t); break;
    case 7: synthChirp(t); break;
    case 8: synthDrop(t); break;
  }
}

function playLofiDrum(index, t) {
  switch (index) {
    case 0: synthKick(t); break;
    case 1: synthBrush(t); break;
    case 2: synthTick(t); break;
    case 3: synthRim(t); break;
    case 4: synthShaker(t); break;
    case 5: synthTick(t); break;
    case 6: synthTom(t, 120); break;
    case 7: synthBrush(t); break;
    case 8: synthBleep(t); break;
  }
}

// Synthesizer functions
function synthKick(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(30, t + 0.15);
  gain.gain.setValueAtTime(0.8, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.2);
}

function synthSnare(t) {
  // Noise burst + tone
  let bufferSize = audioCtx.sampleRate * 0.1;
  let buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  let data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.5;
  let noise = audioCtx.createBufferSource();
  noise.buffer = buffer;
  let noiseGain = audioCtx.createGain();
  noiseGain.gain.setValueAtTime(0.5, t);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  noise.connect(noiseGain); noiseGain.connect(audioCtx.destination);
  noise.start(t); noise.stop(t + 0.12);

  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(200, t);
  gain.gain.setValueAtTime(0.3, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.08);
}

function synthHiHat(t, open) {
  let bufferSize = audioCtx.sampleRate * (open ? 0.2 : 0.05);
  let buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  let data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.3;
  let noise = audioCtx.createBufferSource();
  noise.buffer = buffer;

  let filter = audioCtx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(8000, t);

  let gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.3, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + (open ? 0.2 : 0.05));

  noise.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
  noise.start(t); noise.stop(t + (open ? 0.2 : 0.05));
}

function synthTom(t, freq) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.2);
  gain.gain.setValueAtTime(0.5, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.25);
}

function synthClap(t) {
  for (let i = 0; i < 3; i++) {
    let delay = i * 0.01;
    let bufferSize = audioCtx.sampleRate * 0.02;
    let buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    let data = buffer.getChannelData(0);
    for (let j = 0; j < bufferSize; j++) data[j] = (Math.random() * 2 - 1) * 0.4;
    let noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    let gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.4, t + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.08);
    noise.connect(gain); gain.connect(audioCtx.destination);
    noise.start(t + delay); noise.stop(t + delay + 0.08);
  }
}

function synthRim(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(800, t);
  gain.gain.setValueAtTime(0.2, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.03);
}

function synthCowbell(t) {
  let osc1 = audioCtx.createOscillator();
  let osc2 = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc1.type = 'square'; osc1.frequency.setValueAtTime(587, t);
  osc2.type = 'square'; osc2.frequency.setValueAtTime(845, t);
  gain.gain.setValueAtTime(0.15, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  osc1.connect(gain); osc2.connect(gain); gain.connect(audioCtx.destination);
  osc1.start(t); osc2.start(t);
  osc1.stop(t + 0.12); osc2.stop(t + 0.12);
}

function synthSnap(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(1800, t);
  osc.frequency.exponentialRampToValueAtTime(600, t + 0.02);
  gain.gain.setValueAtTime(0.4, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.04);
}

function synthTick(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(4000, t);
  gain.gain.setValueAtTime(0.15, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.015);
}

function synthZap(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(1200, t);
  osc.frequency.exponentialRampToValueAtTime(50, t + 0.1);
  gain.gain.setValueAtTime(0.2, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.1);
}

function synthBleep(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, t);
  gain.gain.setValueAtTime(0.2, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.08);
}

function synthBuzz(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(120, t);
  gain.gain.setValueAtTime(0.15, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.15);
}

function synthPop(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(400, t);
  osc.frequency.exponentialRampToValueAtTime(100, t + 0.05);
  gain.gain.setValueAtTime(0.5, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.06);
}

function synthChirp(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(300, t);
  osc.frequency.exponentialRampToValueAtTime(2000, t + 0.06);
  gain.gain.setValueAtTime(0.2, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.08);
}

function synthDrop(t) {
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(800, t);
  osc.frequency.exponentialRampToValueAtTime(40, t + 0.3);
  gain.gain.setValueAtTime(0.4, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.35);
}

function synthBrush(t) {
  let bufferSize = audioCtx.sampleRate * 0.08;
  let buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  let data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.15;
  let noise = audioCtx.createBufferSource();
  noise.buffer = buffer;
  let filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.setValueAtTime(3000, t); filter.Q.setValueAtTime(1, t);
  let gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.3, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  noise.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
  noise.start(t); noise.stop(t + 0.08);
}

function synthShaker(t) {
  let bufferSize = audioCtx.sampleRate * 0.06;
  let buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  let data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.2;
  let noise = audioCtx.createBufferSource();
  noise.buffer = buffer;
  let filter = audioCtx.createBiquadFilter();
  filter.type = 'highpass'; filter.frequency.setValueAtTime(6000, t);
  let gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.25, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  noise.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
  noise.start(t); noise.stop(t + 0.06);
}
