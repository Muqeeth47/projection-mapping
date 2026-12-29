/* Reactive Wallpaper — animated patterns that react to hand gestures */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

let currentPattern = 'waves';
let speedMult = 1;
let hueShift = 0;
let t = 0;

// Hand state
let handPoints = []; // [{x, y, vx, vy, open}]
let prevHandPos = [];

// Ambient audio
let audioCtx, droneOsc, droneGain;

function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  droneOsc = audioCtx.createOscillator();
  droneGain = audioCtx.createGain();
  droneOsc.type = 'sine';
  droneOsc.frequency.value = 80;
  droneGain.gain.value = 0.03;
  droneOsc.connect(droneGain).connect(audioCtx.destination);
  droneOsc.start();
}

function setDroneFreq(freq) {
  if (!droneOsc) return;
  droneOsc.frequency.linearRampToValueAtTime(freq, audioCtx.currentTime + 0.5);
}

// Galaxy stars (persistent)
let galaxyStars = [];

function initGalaxyStars() {
  galaxyStars = [];
  for (let i = 0; i < 200; i++) {
    galaxyStars.push({
      angle: Math.random() * TWO_PI,
      dist: Math.random() * Math.max(W, H) * 0.6,
      size: Math.random() * 2.5 + 0.5,
      twinkle: Math.random() * TWO_PI,
      armOffset: Math.floor(Math.random() * 4)
    });
  }
}

// ===== PATTERNS =====

function drawWaves() {
  background(0);
  noFill();
  strokeWeight(1.5);

  let layers = 20;
  for (let l = 0; l < layers; l++) {
    let baseY = (l / layers) * H;
    let hue = (hueShift + l * 12) % 360;
    stroke(hue, 70, 80, 0.5);

    beginShape();
    for (let x = 0; x <= W; x += 6) {
      let y = baseY;
      y += sin(x * 0.008 + t * 2 + l * 0.5) * 25;
      y += sin(x * 0.015 + t * 1.3 - l * 0.3) * 15;
      y += cos(x * 0.003 + t * 0.7) * 10;

      // Hand distortion
      for (let hp of handPoints) {
        let dx = x - hp.x;
        let dy = baseY - hp.y;
        let d = Math.sqrt(dx * dx + dy * dy);
        let strength = Math.max(0, 1 - d / 200);
        let speed = Math.sqrt(hp.vx * hp.vx + hp.vy * hp.vy);
        let mult = hp.open ? 1 : -1;
        y += strength * strength * (40 + speed * 0.5) * mult * sin(d * 0.05 + t * 3);
      }

      vertex(x, y);
    }
    endShape();
  }
}

function drawGeometric() {
  background(0);
  noStroke();

  let hexR = 35;
  let hexH = hexR * Math.sqrt(3);
  let cols = Math.ceil(W / (hexR * 1.5)) + 2;
  let rows = Math.ceil(H / hexH) + 2;

  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      let cx = c * hexR * 1.5;
      let cy = r * hexH + (c % 2 === 0 ? 0 : hexH / 2);

      let phase = sin(c * 0.3 + r * 0.2 + t * 1.5);
      let hue = (hueShift + c * 8 + r * 6 + phase * 30) % 360;
      let bri = 50 + phase * 20;
      let scl = 1;

      // Hand distortion — scale up near hand
      for (let hp of handPoints) {
        let d = dist(cx, cy, hp.x, hp.y);
        let strength = Math.max(0, 1 - d / 180);
        let speed = Math.sqrt(hp.vx * hp.vx + hp.vy * hp.vy);
        scl += strength * strength * (0.6 + speed * 0.01);
        hue = (hue + strength * 60) % 360;
        bri += strength * 30;
      }

      fill(hue, 65, Math.min(bri, 95), 0.7);

      push();
      translate(cx, cy);
      scale(scl);
      rotate(t * 0.3 + phase * 0.2);
      beginShape();
      for (let i = 0; i < 6; i++) {
        let a = TWO_PI / 6 * i - PI / 6;
        vertex(cos(a) * hexR * 0.45, sin(a) * hexR * 0.45);
      }
      endShape(CLOSE);
      pop();
    }
  }
}

function drawOrganic() {
  background(0);
  noStroke();
  let step = 10;

  for (let x = 0; x < W; x += step) {
    for (let y = 0; y < H; y += step) {
      let nx = x * 0.005;
      let ny = y * 0.005;
      let n = noise(nx + t * 0.3, ny + t * 0.2, t * 0.1);

      // Hand push
      let push = 0;
      for (let hp of handPoints) {
        let d = dist(x, y, hp.x, hp.y);
        let strength = Math.max(0, 1 - d / 200);
        let mult = hp.open ? -1 : 1;
        push += strength * strength * mult * 0.4;
      }

      n = constrain(n + push, 0, 1);

      let hue = (hueShift + n * 120 + x * 0.1) % 360;
      let sat = 50 + n * 30;
      let bri = n * 80 + 10;
      fill(hue, sat, bri, 0.85);
      rect(x, y, step, step);
    }
  }
}

function drawGalaxy() {
  background(5, 80, 8);

  // Nebula glow
  noStroke();
  for (let i = 0; i < 3; i++) {
    let gx = W * 0.5 + cos(t * 0.2 + i * 2) * 100;
    let gy = H * 0.5 + sin(t * 0.15 + i * 1.5) * 80;
    let hue = (hueShift + 240 + i * 30) % 360;
    for (let r = 3; r >= 0; r--) {
      fill(hue, 60, 40, 0.02 * (4 - r));
      ellipse(gx, gy, (120 + r * 60) * 2);
    }
  }

  // Spiral arms
  let cx = W / 2;
  let cy = H / 2;

  // Hand gravity
  let gx = 0, gy = 0, gStr = 0;
  for (let hp of handPoints) {
    gx += hp.x;
    gy += hp.y;
    gStr++;
  }
  if (gStr > 0) { gx /= gStr; gy /= gStr; } else { gx = cx; gy = cy; }

  noStroke();
  for (let s of galaxyStars) {
    s.twinkle += 0.02;
    let armAngle = s.angle + s.armOffset * (TWO_PI / 4) + t * 0.15;
    let spiralAngle = armAngle + s.dist * 0.005;

    let sx = cx + cos(spiralAngle) * s.dist;
    let sy = cy + sin(spiralAngle) * s.dist * 0.6;

    // Pull toward hand
    if (gStr > 0) {
      let pull = Math.max(0, 1 - dist(sx, sy, gx, gy) / 250);
      sx = lerp(sx, gx, pull * pull * 0.3);
      sy = lerp(sy, gy, pull * pull * 0.3);
    }

    let tw = (sin(s.twinkle) + 1) * 0.5;
    let hue = (hueShift + 260 + s.dist * 0.15) % 360;
    fill(hue, 40, 70 + tw * 30, 0.7 + tw * 0.3);
    ellipse(sx, sy, s.size * (0.8 + tw * 0.4));
  }
}

// ===== GLOBALS =====

function setPattern(name) {
  if (name === currentPattern) return;
  currentPattern = name;
  initAudio();

  document.querySelectorAll('.tool-group:first-child .tool-btn').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('pat-' + name);
  if (btn) btn.classList.add('active');

  let labels = { waves: 'Waves', geometric: 'Geometric', organic: 'Organic', galaxy: 'Galaxy' };
  document.getElementById('pattern-status').textContent = labels[name] + ' — move your hands to distort';

  let freqs = { waves: 80, geometric: 110, organic: 65, galaxy: 55 };
  setDroneFreq(freqs[name] || 80);
}

function toggleSpeed() {
  speedMult = speedMult > 1 ? 0.5 : (speedMult < 1 ? 1 : 2);
  let btn = document.getElementById('speed-btn');
  if (speedMult > 1) { btn.textContent = 'Fast'; btn.classList.add('active'); }
  else if (speedMult < 1) { btn.textContent = 'Slow'; btn.classList.remove('active'); }
  else { btn.textContent = 'Normal'; btn.classList.remove('active'); }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen();
  else document.exitFullscreen();
}

window.setPattern = setPattern;
window.toggleSpeed = toggleSpeed;
window.toggleFullscreen = toggleFullscreen;

// ===== P5.JS =====

function setup() {
  let c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width; H = height;
  colorMode(HSB, 360, 100, 100, 1);
  initGalaxyStars();
  initMediaPipe();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width; H = height;
  initGalaxyStars();
}

function draw() {
  t += 0.016 * speedMult;
  hueShift = (hueShift + 0.15 * speedMult) % 360;

  // Update hand state
  handPoints = [];
  for (let i = 0; i < handLandmarks.length; i++) {
    let hand = handLandmarks[i];
    let palm = hand[9];
    let px = palm.x * W;
    let py = palm.y * H;

    let vx = 0, vy = 0;
    if (prevHandPos[i]) {
      vx = px - prevHandPos[i].x;
      vy = py - prevHandPos[i].y;
    }
    if (!prevHandPos[i]) prevHandPos[i] = {};
    prevHandPos[i].x = px;
    prevHandPos[i].y = py;

    // Detect open palm vs fist
    let fingerTips = [8, 12, 16, 20];
    let knuckles = [6, 10, 14, 18];
    let extended = 0;
    for (let f = 0; f < 4; f++) {
      if (hand[fingerTips[f]].y < hand[knuckles[f]].y) extended++;
    }
    let isOpen = extended >= 3;

    handPoints.push({ x: px, y: py, vx, vy, open: isOpen });
  }

  // Draw pattern
  if (currentPattern === 'waves') drawWaves();
  else if (currentPattern === 'geometric') drawGeometric();
  else if (currentPattern === 'organic') drawOrganic();
  else if (currentPattern === 'galaxy') drawGalaxy();

  // Draw hand cursors
  colorMode(HSB, 360, 100, 100, 1);
  noStroke();
  for (let hp of handPoints) {
    fill(0, 0, 100, 0.15);
    ellipse(hp.x, hp.y, 40, 40);
    fill(0, 0, 100, 0.5);
    ellipse(hp.x, hp.y, 10, 10);
  }
}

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

// Keyboard
document.addEventListener('keydown', e => {
  if (e.key === '1') setPattern('waves');
  if (e.key === '2') setPattern('geometric');
  if (e.key === '3') setPattern('organic');
  if (e.key === '4') setPattern('galaxy');
  if (e.key === 's' || e.key === 'S') toggleSpeed();
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
});

// Mouse fallback
document.addEventListener('mousemove', e => {
  if (handLandmarks.length === 0) {
    handPoints = [{ x: e.clientX, y: e.clientY, vx: 0, vy: 0, open: true }];
  }
});
