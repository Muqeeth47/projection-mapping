/**
 * PORTAL — Interactive Projection Mapped Portal Effect
 * Pinch to open a swirling portal on the wall. See through to another dimension.
 * Inspired by @buildwbrendan's "Portals" projection mapping series (Project 10).
 * Technologies: p5.js, Google MediaPipe Hands, Particle Systems
 */

// ==========================================
// GLOBAL STATE
// ==========================================
let videoElement = null;
let mediaPipeHands = null;
let mediaPipeCamera = null;
let detectedHands = [];

// Portal state
let portals = []; // { x, y, radius, targetRadius, openness, particles[], theme }
const MAX_PORTALS = 3;

// Themes
const THEMES = {
  blue: { inner: '#1e1b4b', ring: '#4f46e5', glow: '#818cf8', particle: '#c7d2fe' },
  orange: { inner: '#431407', ring: '#f97316', glow: '#fb923c', particle: '#fed7aa' },
  green: { inner: '#022c22', ring: '#10b981', glow: '#34d399', particle: '#a7f3d0' }
};
let currentTheme = 'blue';

// Scenes (what you see "through" the portal)
const SCENES = ['starfield', 'ocean', 'fire', 'matrix'];
let currentSceneIdx = 0;

// Background ambient particles
let ambientParticles = [];

// Hand tracking
let handPinchState = [false, false]; // per hand
let handPositions = [null, null];

let audioCtx = null;

// ==========================================
// SETUP
// ==========================================
function setup() {
  let container = document.getElementById('canvas-container');
  let w = container ? container.clientWidth : windowWidth;
  let h = container ? container.clientHeight : windowHeight;
  let canvas = createCanvas(w, h);
  canvas.parent('canvas-container');

  // Seed ambient particles
  for (let i = 0; i < 80; i++) {
    ambientParticles.push({
      x: random(w), y: random(h),
      vx: random(-0.3, 0.3), vy: random(-0.3, 0.3),
      size: random(1, 3), alpha: random(30, 80)
    });
  }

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
// MAIN DRAW LOOP
// ==========================================
function draw() {
  background(5, 5, 16);

  // Faint camera feed
  if (videoElement && videoElement.readyState >= 2) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, 20);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
    pop();
  }

  updateAmbientParticles();
  processHands();
  updatePortals();

  renderAmbientParticles();
  renderPortals();
  renderHandIndicators();

  updateStatus();
}

// ==========================================
// HAND PROCESSING
// ==========================================
function processHands() {
  for (let i = 0; i < 2; i++) {
    if (i >= detectedHands.length) {
      handPositions[i] = null;
      if (handPinchState[i]) {
        handPinchState[i] = false;
      }
      continue;
    }

    let lm = detectedHands[i];
    let thumbTip = lm[4];
    let indexTip = lm[8];
    let palm = lm[9];

    let px = (1 - palm.x) * width;
    let py = palm.y * height;
    handPositions[i] = { x: px, y: py };

    // Pinch detection
    let pinchDist = Math.hypot(
      (thumbTip.x - indexTip.x) * width,
      (thumbTip.y - indexTip.y) * height
    );

    let wasPinching = handPinchState[i];
    handPinchState[i] = pinchDist < 50;

    // On pinch start, create or activate portal
    if (handPinchState[i] && !wasPinching) {
      openPortalAt(px, py);
    }
  }

  // Mouse fallback
  if (detectedHands.length === 0 && mouseIsPressed) {
    handPositions[0] = { x: mouseX, y: mouseY };
  }
}

// ==========================================
// PORTAL MANAGEMENT
// ==========================================
function openPortalAt(x, y) {
  initAudio();

  // Check if near existing portal
  for (let p of portals) {
    let d = Math.hypot(x - p.x, y - p.y);
    if (d < p.radius + 50) {
      p.targetRadius = p.targetRadius > 60 ? 0 : 120;
      playPortalSound(p.targetRadius > 0);
      return;
    }
  }

  // Create new portal
  if (portals.length >= MAX_PORTALS) {
    portals.shift();
  }

  portals.push({
    x: x, y: y,
    radius: 0,
    targetRadius: 120,
    openness: 0,
    theme: currentTheme,
    particles: [],
    rotation: 0,
    ripples: [],
    birthTime: millis()
  });

  playPortalSound(true);
}

function updatePortals() {
  for (let i = portals.length - 1; i >= 0; i--) {
    let p = portals[i];

    // Animate radius
    p.radius = lerp(p.radius, p.targetRadius, 0.08);
    p.openness = p.radius / 120;
    p.rotation += 0.02;

    // Remove closed portals
    if (p.targetRadius === 0 && p.radius < 2) {
      portals.splice(i, 1);
      continue;
    }

    // Spawn swirl particles
    if (p.openness > 0.2 && random() < 0.4) {
      let angle = random(TWO_PI);
      let dist = p.radius * random(0.8, 1.5);
      p.particles.push({
        x: p.x + cos(angle) * dist,
        y: p.y + sin(angle) * dist,
        angle: angle,
        dist: dist,
        speed: random(0.02, 0.06),
        life: 1.0,
        decay: random(0.01, 0.03),
        size: random(2, 5)
      });
    }

    // Update swirl particles (spiral inward)
    for (let j = p.particles.length - 1; j >= 0; j--) {
      let pt = p.particles[j];
      pt.angle += pt.speed;
      pt.dist *= 0.985; // spiral inward
      pt.x = p.x + cos(pt.angle) * pt.dist;
      pt.y = p.y + sin(pt.angle) * pt.dist;
      pt.life -= pt.decay;
      if (pt.life <= 0 || pt.dist < 5) {
        p.particles.splice(j, 1);
      }
    }

    // Ripple effects when hand is near
    for (let h of handPositions) {
      if (!h) continue;
      let d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d < p.radius * 1.5 && random() < 0.1) {
        p.ripples.push({ radius: 0, maxRadius: p.radius * 0.8, alpha: 200 });
      }
    }

    for (let r = p.ripples.length - 1; r >= 0; r--) {
      p.ripples[r].radius += 2;
      p.ripples[r].alpha -= 4;
      if (p.ripples[r].alpha <= 0) p.ripples.splice(r, 1);
    }
  }
}

// ==========================================
// RENDERING
// ==========================================
function renderPortals() {
  for (let p of portals) {
    if (p.radius < 1) continue;
    let theme = THEMES[p.theme];

    push();
    translate(p.x, p.y);

    // Outer glow
    drawingContext.shadowColor = theme.glow;
    drawingContext.shadowBlur = 40 * p.openness;

    // Event horizon ring (rotating)
    noFill();
    for (let ring = 3; ring >= 0; ring--) {
      let r = p.radius + ring * 8;
      let alpha = map(ring, 0, 3, 200, 30) * p.openness;
      stroke(theme.ring + hex(Math.floor(alpha), 2));
      strokeWeight(3 - ring * 0.5);

      beginShape();
      for (let a = 0; a < TWO_PI; a += 0.1) {
        let wobble = sin(a * 3 + p.rotation * 2 + ring) * (4 + ring * 2) * p.openness;
        let rx = cos(a) * (r + wobble);
        let ry = sin(a) * (r + wobble);
        vertex(rx, ry);
      }
      endShape(CLOSE);
    }

    drawingContext.shadowBlur = 0;

    // Inner portal (the "other dimension")
    push();
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.arc(0, 0, p.radius * 0.95, 0, Math.PI * 2);
    drawingContext.clip();

    renderInnerScene(p);

    drawingContext.restore();
    pop();

    // Swirl particles
    noStroke();
    for (let pt of p.particles) {
      fill(theme.particle + hex(Math.floor(pt.life * 180), 2));
      circle(pt.x - p.x, pt.y - p.y, pt.size);
    }

    // Ripples
    noFill();
    for (let r of p.ripples) {
      stroke(theme.glow + hex(Math.floor(r.alpha), 2));
      strokeWeight(2);
      circle(0, 0, r.radius * 2);
    }

    pop();
  }
}

function renderInnerScene(portal) {
  let scene = SCENES[currentSceneIdx];
  let t = (millis() - portal.birthTime) * 0.001;
  let r = portal.radius;

  if (scene === 'starfield') {
    fill(5, 5, 30);
    noStroke();
    rect(-r, -r, r * 2, r * 2);

    fill(255, 255, 255);
    for (let i = 0; i < 40; i++) {
      let sx = sin(i * 73.7 + t * 0.5) * r * 0.9;
      let sy = cos(i * 127.3 + t * 0.3) * r * 0.9;
      let sz = (sin(i * 31.1 + t) + 1) * 2 + 1;
      circle(sx, sy, sz);
    }

    // Nebula glow
    fill(79, 70, 229, 30);
    circle(sin(t * 0.2) * r * 0.3, cos(t * 0.3) * r * 0.3, r * 0.8);
    fill(168, 85, 247, 20);
    circle(cos(t * 0.15) * r * 0.4, sin(t * 0.25) * r * 0.2, r * 0.6);

  } else if (scene === 'ocean') {
    // Deep ocean
    fill(5, 20, 50);
    rect(-r, -r, r * 2, r * 2);

    noFill();
    for (let wave = 0; wave < 8; wave++) {
      stroke(0, 150 + wave * 12, 255, 40 + wave * 10);
      strokeWeight(2);
      beginShape();
      for (let x = -r; x <= r; x += 8) {
        let y = sin(x * 0.03 + t * 2 + wave * 0.8) * (15 + wave * 5) + (wave - 4) * 20;
        vertex(x, y);
      }
      endShape();
    }

    // Fish-like dots
    fill(0, 240, 255, 120);
    noStroke();
    for (let i = 0; i < 6; i++) {
      let fx = sin(i * 50 + t * (1 + i * 0.2)) * r * 0.7;
      let fy = cos(i * 80 + t * 0.5) * r * 0.5;
      circle(fx, fy, 4);
    }

  } else if (scene === 'fire') {
    fill(20, 5, 0);
    rect(-r, -r, r * 2, r * 2);

    noStroke();
    for (let i = 0; i < 30; i++) {
      let fx = sin(i * 47 + t) * r * 0.6;
      let fy = r * 0.5 - abs(sin(i * 23 + t * 3)) * r;
      let sz = (sin(i * 13 + t * 2) + 1) * 10 + 5;
      let red = 255;
      let green = map(sin(i * 7 + t * 2), -1, 1, 80, 200);
      fill(red, green, 0, 100);
      circle(fx, fy, sz);
    }

    fill(255, 200, 50, 40);
    circle(0, r * 0.2, r);

  } else if (scene === 'matrix') {
    fill(0, 5, 0);
    rect(-r, -r, r * 2, r * 2);

    fill(0, 255, 65);
    textFont('JetBrains Mono');
    textSize(12);
    textAlign(CENTER, CENTER);
    for (let col = 0; col < 8; col++) {
      let x = (col - 3.5) * 25;
      for (let row = 0; row < 10; row++) {
        let y = ((row * 20 + t * 60 + col * 30) % (r * 2)) - r;
        let ch = String.fromCharCode(0x30A0 + Math.floor(sin(col * 50 + row * 30 + t) * 46 + 46));
        let alpha = map(y, -r, r, 255, 30);
        fill(0, 255, 65, alpha);
        text(ch, x, y);
      }
    }
  }
}

function renderHandIndicators() {
  push();
  noFill();
  for (let i = 0; i < 2; i++) {
    let h = handPositions[i];
    if (!h) continue;

    let pinching = handPinchState[i];
    if (pinching) {
      stroke(79, 70, 229, 180);
      strokeWeight(3);
      circle(h.x, h.y, 30);
      fill(79, 70, 229, 60);
      noStroke();
      circle(h.x, h.y, 20);
    } else {
      stroke(255, 255, 255, 60);
      strokeWeight(1);
      circle(h.x, h.y, 16);
    }
  }
  pop();
}

function updateAmbientParticles() {
  for (let p of ambientParticles) {
    p.x += p.vx;
    p.y += p.vy;
    if (p.x < 0) p.x = width;
    if (p.x > width) p.x = 0;
    if (p.y < 0) p.y = height;
    if (p.y > height) p.y = 0;

    // Pull toward portals
    for (let portal of portals) {
      if (portal.openness < 0.3) continue;
      let d = Math.hypot(p.x - portal.x, p.y - portal.y);
      if (d < 300 && d > 20) {
        let pull = (portal.openness * 0.3) / d;
        p.vx += (portal.x - p.x) * pull;
        p.vy += (portal.y - p.y) * pull;
      }
    }

    // Dampen
    p.vx *= 0.98;
    p.vy *= 0.98;
  }
}

function renderAmbientParticles() {
  push();
  noStroke();
  for (let p of ambientParticles) {
    fill(255, 255, 255, p.alpha);
    circle(p.x, p.y, p.size);
  }
  pop();
}

// ==========================================
// CONTROLS
// ==========================================
function setPortalTheme(theme) {
  currentTheme = theme;
  document.querySelectorAll('[id^="theme-"]').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('theme-' + theme);
  if (btn) btn.classList.add('active');
}

function cycleScene() {
  currentSceneIdx = (currentSceneIdx + 1) % SCENES.length;
  updateStatus();
  initAudio();
  playTone(660, 0.12);
}

function toggleFullscreen() {
  let fs = fullscreen();
  fullscreen(!fs);
}

function keyPressed() {
  initAudio();
  if (key === 'w' || key === 'W') cycleScene();
  else if (key === 'f' || key === 'F') toggleFullscreen();
  else if (key === '1') setPortalTheme('blue');
  else if (key === '2') setPortalTheme('orange');
  else if (key === '3') setPortalTheme('green');
  else if (key === 'c' || key === 'C') { portals = []; }
}

function mousePressed() {
  initAudio();
  openPortalAt(mouseX, mouseY);
}

// ==========================================
// STATUS
// ==========================================
function updateStatus() {
  let statusElem = document.getElementById('portal-status');
  let sceneElem = document.getElementById('scene-name');

  if (statusElem) {
    let n = portals.filter(p => p.openness > 0.1).length;
    statusElem.innerText = n > 0 ? n + ' portal' + (n > 1 ? 's' : '') + ' open' : 'Pinch to open portal';
  }

  if (sceneElem) {
    let names = { starfield: 'Starfield', ocean: 'Deep Ocean', fire: 'Inferno', matrix: 'Matrix' };
    sceneElem.innerText = names[SCENES[currentSceneIdx]];
  }
}

// ==========================================
// AUDIO
// ==========================================
function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(freq, dur) {
  if (!audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}

function playPortalSound(opening) {
  if (!audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = 'sine';
    let startFreq = opening ? 200 : 600;
    let endFreq = opening ? 600 : 200;
    osc.frequency.setValueAtTime(startFreq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.35);
  } catch (e) {}
}
