/* Wall Weather — your wall comes alive with weather effects */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

// Weather state
let currentWeather = 'rain';
const WEATHERS = ['rain', 'thunder', 'snow', 'sunny', 'aurora'];
const WEATHER_LABELS = { rain: 'Rainy day', thunder: 'Thunderstorm', snow: 'Snowfall', sunny: 'Sunny skies', aurora: 'Aurora Borealis' };

// Rain / Thunder
let raindrops = [];
let puddles = [];
let lightningTimer = 0;
let lightningBolts = [];
let flashAlpha = 0;

// Snow
let snowflakes = [];
let snowAccum = 0;

// Sunny
let sunAngle = 0;
let dustMotes = [];
let flareBrightness = 0;

// Aurora
let auroraStars = [];
let auroraTime = 0;

// Hand tracking
let handPositions = []; // [{x, y}]
let swipeHistory = [];
let lastSwipeTime = 0;

// Audio
let audioCtx;
let rainNoiseNode = null;
let rainGainNode = null;
let windNoiseNode = null;
let windGainNode = null;

function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

// ===== AUDIO HELPERS =====
function startRainAmbient() {
  stopAllAmbient();
  const ctx = getAudio();
  const bufSize = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
  rainNoiseNode = ctx.createBufferSource();
  rainNoiseNode.buffer = buf;
  rainNoiseNode.loop = true;
  const filt = ctx.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = 1200;
  filt.Q.value = 0.5;
  rainGainNode = ctx.createGain();
  rainGainNode.gain.value = 0.04;
  rainNoiseNode.connect(filt).connect(rainGainNode).connect(ctx.destination);
  rainNoiseNode.start();
}

function startWindAmbient() {
  stopAllAmbient();
  const ctx = getAudio();
  const bufSize = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
  windNoiseNode = ctx.createBufferSource();
  windNoiseNode.buffer = buf;
  windNoiseNode.loop = true;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 600;
  windGainNode = ctx.createGain();
  windGainNode.gain.value = 0.03;
  windNoiseNode.connect(filt).connect(windGainNode).connect(ctx.destination);
  windNoiseNode.start();
}

function stopAllAmbient() {
  try { if (rainNoiseNode) { rainNoiseNode.stop(); rainNoiseNode.disconnect(); } } catch(e) {}
  try { if (windNoiseNode) { windNoiseNode.stop(); windNoiseNode.disconnect(); } } catch(e) {}
  rainNoiseNode = null; rainGainNode = null;
  windNoiseNode = null; windGainNode = null;
}

function playThunderCrack() {
  const ctx = getAudio();
  const bufSize = ctx.sampleRate * 1.2;
  const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    let env = Math.exp(-i / (ctx.sampleRate * 0.3));
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 200;
  const gain = ctx.createGain();
  gain.gain.value = 0.15;
  src.connect(filt).connect(gain).connect(ctx.destination);
  src.start();
}

function playBirdChirp() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  const t = ctx.currentTime;
  osc.frequency.setValueAtTime(2200, t);
  osc.frequency.linearRampToValueAtTime(3200, t + 0.05);
  osc.frequency.linearRampToValueAtTime(2600, t + 0.1);
  osc.frequency.linearRampToValueAtTime(3400, t + 0.15);
  osc.frequency.linearRampToValueAtTime(2800, t + 0.2);
  gain.gain.setValueAtTime(0.04, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.25);
}

function playTransition() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(400, ctx.currentTime);
  osc.frequency.linearRampToValueAtTime(700, ctx.currentTime + 0.12);
  gain.gain.setValueAtTime(0.06, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.25);
}

// ===== INIT HELPERS =====
function initRaindrops() {
  raindrops = [];
  for (let i = 0; i < 300; i++) {
    raindrops.push(makeRaindrop());
  }
  puddles = [];
}

function makeRaindrop() {
  return { x: Math.random() * W * 1.2, y: Math.random() * H - H, speed: 6 + Math.random() * 8, len: 12 + Math.random() * 22, alpha: 0.3 + Math.random() * 0.4, wind: -1 - Math.random() * 1.5 };
}

function initSnowflakes() {
  snowflakes = [];
  snowAccum = 0;
  for (let i = 0; i < 250; i++) {
    snowflakes.push(makeSnowflake());
  }
}

function makeSnowflake() {
  return { x: Math.random() * W, y: Math.random() * H - H * 0.5, size: 1.5 + Math.random() * 4, speed: 0.6 + Math.random() * 1.8, drift: (Math.random() - 0.5) * 0.6, wobble: Math.random() * Math.PI * 2, wobbleSpeed: 0.01 + Math.random() * 0.02 };
}

function initDustMotes() {
  dustMotes = [];
  for (let i = 0; i < 60; i++) {
    dustMotes.push({ x: Math.random() * W, y: Math.random() * H, size: 1 + Math.random() * 3, vx: (Math.random() - 0.5) * 0.3, vy: -0.1 + Math.random() * 0.2, alpha: 0.3 + Math.random() * 0.5, phase: Math.random() * Math.PI * 2 });
  }
}

function initAuroraStars() {
  auroraStars = [];
  for (let i = 0; i < 200; i++) {
    auroraStars.push({ x: Math.random() * W, y: Math.random() * H * 0.7, size: 0.5 + Math.random() * 2, twinkle: Math.random() * Math.PI * 2 });
  }
}

// ===== WEATHER RENDERERS =====
function drawRainSky() {
  let g = drawingContext.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2c3e50');
  g.addColorStop(0.4, '#4a5568');
  g.addColorStop(1, '#2d3748');
  drawingContext.fillStyle = g;
  drawingContext.fillRect(0, 0, W, H);
}

function drawRain(isThunder) {
  drawRainSky();

  // Clouds
  noStroke();
  fill(60, 65, 75, 200);
  for (let i = 0; i < 6; i++) {
    let cx = (i * W / 5) + sin(frameCount * 0.003 + i) * 20;
    let cy = 30 + sin(i * 1.2) * 20;
    ellipse(cx, cy, 200 + i * 30, 60 + i * 10);
    ellipse(cx + 50, cy - 10, 150, 50);
    ellipse(cx - 40, cy + 5, 120, 45);
  }

  // Rain
  stroke(160, 180, 210);
  strokeWeight(1.2);
  for (let r of raindrops) {
    let repelled = false;
    for (let hp of handPositions) {
      let d = dist(r.x, r.y, hp.x, hp.y);
      if (d < 80) {
        r.x += (r.x - hp.x) * 0.08;
        r.y += (r.y - hp.y) * 0.04;
        repelled = true;
      }
    }
    if (!repelled) {
      r.x += r.wind;
      r.y += r.speed;
    }

    let a = r.alpha * 255;
    stroke(160, 180, 210, a);
    line(r.x, r.y, r.x + r.wind * 2, r.y + r.len);

    if (r.y > H) {
      if (Math.random() < 0.3) {
        puddles.push({ x: r.x, y: H - 5 - Math.random() * 10, radius: 0, maxR: 8 + Math.random() * 12, alpha: 0.6 });
      }
      Object.assign(r, makeRaindrop());
      r.y = -r.len;
    }
  }

  // Puddle ripples
  noFill();
  for (let p of puddles) {
    p.radius += 0.5;
    p.alpha *= 0.97;
    stroke(160, 190, 220, p.alpha * 255);
    strokeWeight(1);
    ellipse(p.x, p.y, p.radius * 2, p.radius * 0.6);
  }
  puddles = puddles.filter(p => p.alpha > 0.05);

  // Thunder-specific
  if (isThunder) {
    lightningTimer--;
    if (lightningTimer <= 0) {
      lightningTimer = 120 + Math.floor(Math.random() * 240);
      flashAlpha = 255;
      generateLightning();
      playThunderCrack();
    }

    // Flash
    if (flashAlpha > 0) {
      noStroke();
      fill(255, 255, 255, flashAlpha);
      rect(0, 0, W, H);
      flashAlpha *= 0.85;
    }

    // Lightning bolts
    for (let bolt of lightningBolts) {
      stroke(200, 210, 255, bolt.alpha);
      strokeWeight(bolt.width);
      for (let i = 0; i < bolt.points.length - 1; i++) {
        line(bolt.points[i].x, bolt.points[i].y, bolt.points[i + 1].x, bolt.points[i + 1].y);
      }
      bolt.alpha *= 0.92;
    }
    lightningBolts = lightningBolts.filter(b => b.alpha > 5);
  }
}

function generateLightning() {
  let x = W * 0.2 + Math.random() * W * 0.6;
  let points = [{ x, y: 0 }];
  let y = 0;
  while (y < H * 0.7) {
    y += 15 + Math.random() * 25;
    x += (Math.random() - 0.5) * 40;
    points.push({ x, y });
    // Branch
    if (Math.random() < 0.25 && points.length > 2) {
      let branchPts = [{ x, y }];
      let bx = x, by = y;
      for (let b = 0; b < 3 + Math.floor(Math.random() * 4); b++) {
        bx += (Math.random() - 0.5) * 30 + 10;
        by += 10 + Math.random() * 15;
        branchPts.push({ x: bx, y: by });
      }
      lightningBolts.push({ points: branchPts, alpha: 200, width: 1 });
    }
  }
  lightningBolts.push({ points, alpha: 255, width: 2.5 });
}

function drawSnow() {
  // Sky gradient
  let g = drawingContext.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#4a6a8a');
  g.addColorStop(0.5, '#7a9ab8');
  g.addColorStop(1, '#c0d4e4');
  drawingContext.fillStyle = g;
  drawingContext.fillRect(0, 0, W, H);

  // Distant hills
  noStroke();
  fill(190, 205, 220);
  beginShape();
  vertex(0, H * 0.6);
  for (let x = 0; x <= W; x += 25) vertex(x, H * 0.55 + sin(x * 0.007) * 35 + cos(x * 0.012) * 20);
  vertex(W, H); vertex(0, H);
  endShape(CLOSE);

  // Ground
  fill(230, 238, 245);
  rect(0, H * 0.75, W, H * 0.25);

  // Accumulated snow
  snowAccum = min(snowAccum + 0.005, H * 0.08);
  fill(240, 245, 250);
  beginShape();
  for (let x = 0; x <= W; x += 15) {
    vertex(x, H - snowAccum + sin(x * 0.03 + frameCount * 0.002) * 3);
  }
  vertex(W, H); vertex(0, H);
  endShape(CLOSE);

  // Snowflakes
  noStroke();
  for (let s of snowflakes) {
    let repelled = false;
    for (let hp of handPositions) {
      let d = dist(s.x, s.y, hp.x, hp.y);
      if (d < 70) {
        s.x += (s.x - hp.x) * 0.06;
        s.y += (s.y - hp.y) * 0.03;
        repelled = true;
      }
    }
    if (!repelled) {
      s.wobble += s.wobbleSpeed;
      s.x += s.drift + sin(s.wobble) * 0.5;
      s.y += s.speed;
    }
    fill(255, 255, 255, 200);
    ellipse(s.x, s.y, s.size);
    // Sparkle
    if (s.size > 3 && sin(frameCount * 0.1 + s.wobble) > 0.8) {
      fill(255, 255, 255, 255);
      ellipse(s.x, s.y, s.size * 0.5);
    }
    if (s.y > H - snowAccum) {
      Object.assign(s, makeSnowflake());
      s.y = -5;
    }
    if (s.x < -10) s.x = W + 10;
    if (s.x > W + 10) s.x = -10;
  }
}

function drawSunny() {
  // Sky gradient
  let g = drawingContext.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1e90ff');
  g.addColorStop(0.5, '#87ceeb');
  g.addColorStop(1, '#b0e0e6');
  drawingContext.fillStyle = g;
  drawingContext.fillRect(0, 0, W, H);

  // Green ground
  let gg = drawingContext.createLinearGradient(0, H * 0.75, 0, H);
  gg.addColorStop(0, '#5cb85c');
  gg.addColorStop(1, '#3a7d44');
  drawingContext.fillStyle = gg;
  drawingContext.fillRect(0, H * 0.75, W, H * 0.25);

  // Fluffy clouds
  noStroke();
  fill(255, 255, 255, 200);
  for (let i = 0; i < 4; i++) {
    let cx = ((i * W / 3) + frameCount * 0.15 + i * 100) % (W + 200) - 100;
    let cy = 100 + i * 40 + sin(i * 2) * 20;
    ellipse(cx, cy, 120, 50);
    ellipse(cx + 30, cy - 15, 80, 40);
    ellipse(cx - 25, cy - 8, 90, 35);
  }

  // Sun
  sunAngle += 0.005;
  let sunX = W * 0.78;
  let sunY = H * 0.18;
  // Rays
  for (let i = 0; i < 12; i++) {
    let angle = sunAngle + (i / 12) * TWO_PI;
    let inner = 45;
    let outer = 80 + sin(frameCount * 0.03 + i) * 15;
    let x1 = sunX + cos(angle) * inner;
    let y1 = sunY + sin(angle) * inner;
    let x2 = sunX + cos(angle) * outer;
    let y2 = sunY + sin(angle) * outer;
    stroke(255, 220, 50, 60);
    strokeWeight(6);
    line(x1, y1, x2, y2);
  }
  // Sun body
  noStroke();
  fill(255, 220, 50, 40);
  ellipse(sunX, sunY, 110, 110);
  fill(255, 230, 80, 80);
  ellipse(sunX, sunY, 80, 80);
  fill(255, 240, 120);
  ellipse(sunX, sunY, 55, 55);

  // Lens flare from hand near sun
  flareBrightness *= 0.92;
  for (let hp of handPositions) {
    let d = dist(hp.x, hp.y, sunX, sunY);
    if (d < 150) flareBrightness = min(flareBrightness + 0.08, 1);
  }
  if (flareBrightness > 0.05) {
    noStroke();
    let fa = flareBrightness * 120;
    fill(255, 240, 180, fa);
    ellipse(sunX, sunY, 160, 160);
    // Flare circles
    for (let i = 1; i <= 4; i++) {
      let fx = lerp(sunX, W * 0.3, i * 0.2);
      let fy = lerp(sunY, H * 0.7, i * 0.2);
      fill(255, 220, 100, fa * 0.3 / i);
      ellipse(fx, fy, 30 + i * 10, 30 + i * 10);
    }
  }

  // Dust motes
  noStroke();
  for (let m of dustMotes) {
    m.phase += 0.015;
    m.x += m.vx + sin(m.phase) * 0.15;
    m.y += m.vy + cos(m.phase * 0.7) * 0.1;
    let a = m.alpha * (0.7 + sin(m.phase * 2) * 0.3) * 255;
    fill(255, 250, 220, a);
    ellipse(m.x, m.y, m.size);
    if (m.x < -10) m.x = W + 10;
    if (m.x > W + 10) m.x = -10;
    if (m.y < -10 || m.y > H + 10) { m.y = Math.random() * H; m.x = Math.random() * W; }
  }

  // Random bird chirp
  if (frameCount % 300 === 0 && Math.random() < 0.5) playBirdChirp();
}

function drawAurora() {
  background(8, 10, 25);

  // Stars
  noStroke();
  for (let s of auroraStars) {
    let tw = (sin(frameCount * 0.02 + s.twinkle) + 1) * 0.5;
    fill(220, 230, 255, 80 + tw * 175);
    ellipse(s.x, s.y, s.size * (0.6 + tw * 0.4));
  }

  // Aurora ribbons
  auroraTime += 0.008;
  noFill();
  drawingContext.globalCompositeOperation = 'screen';
  for (let band = 0; band < 5; band++) {
    let baseY = H * 0.15 + band * 35;
    let hue = (band * 50 + auroraTime * 30) % 360;
    for (let layer = 0; layer < 3; layer++) {
      beginShape();
      for (let x = 0; x <= W; x += 4) {
        let wave1 = sin(x * 0.005 + auroraTime * 2 + band * 0.8) * (40 + band * 10);
        let wave2 = sin(x * 0.012 + auroraTime * 1.3 + band * 1.5) * 20;
        let wave3 = sin(x * 0.002 + auroraTime * 0.7) * 30;
        let y = baseY + wave1 + wave2 + wave3 + layer * 5;
        let r, g, b;
        if (hue < 120) { r = 30; g = 180 + band * 15; b = 80 + layer * 20; }
        else if (hue < 240) { r = 60 + layer * 10; g = 100; b = 200 + band * 10; }
        else { r = 150 + band * 15; g = 50; b = 180 + layer * 15; }
        let a = (30 - layer * 8) * (0.7 + sin(x * 0.01 + auroraTime) * 0.3);
        stroke(r, g, b, max(0, a));
        strokeWeight(2 + (2 - layer));
        vertex(x, y);
      }
      endShape();
    }
  }
  drawingContext.globalCompositeOperation = 'source-over';

  // Ground silhouette
  noStroke();
  fill(5, 8, 15);
  beginShape();
  vertex(0, H);
  for (let x = 0; x <= W; x += 20) {
    vertex(x, H * 0.82 + sin(x * 0.01) * 15 + cos(x * 0.025) * 8);
  }
  vertex(W, H);
  endShape(CLOSE);

  // Tree silhouettes
  fill(5, 8, 15);
  for (let i = 0; i < 10; i++) {
    let tx = i * (W / 9) + sin(i * 3) * 20;
    let th = 30 + Math.abs(sin(i * 1.7)) * 50;
    let ty = H * 0.82 + sin(tx * 0.01) * 15 - th;
    triangle(tx - 12, ty + th, tx + 12, ty + th, tx, ty);
    triangle(tx - 10, ty + th * 0.6, tx + 10, ty + th * 0.6, tx, ty - 5);
  }
}

// ===== HAND INTERACTION =====
function processHands() {
  handPositions = [];
  if (handLandmarks.length === 0) return;

  for (let hand of handLandmarks) {
    let palmX = hand[9].x * W;
    let palmY = hand[9].y * H;
    handPositions.push({ x: palmX, y: palmY });

    // Swipe detection
    let iy = hand[8].y * H;
    swipeHistory.push({ y: iy, t: millis() });
    if (swipeHistory.length > 12) swipeHistory.shift();

    if (swipeHistory.length >= 6 && millis() - lastSwipeTime > 800) {
      let first = swipeHistory[0];
      let last = swipeHistory[swipeHistory.length - 1];
      let dt = last.t - first.t;
      let dy = last.y - first.y;
      if (dt > 0 && dt < 500 && abs(dy) > 100 && abs(dy / dt) > 0.25) {
        let idx = WEATHERS.indexOf(currentWeather);
        if (dy < 0) idx = (idx + 1) % WEATHERS.length;
        else idx = (idx - 1 + WEATHERS.length) % WEATHERS.length;
        setWeather(WEATHERS[idx]);
        swipeHistory = [];
        lastSwipeTime = millis();
      }
    }
  }
}

function drawHandCursors() {
  noStroke();
  for (let hp of handPositions) {
    fill(255, 255, 255, 40);
    ellipse(hp.x, hp.y, 30, 30);
    fill(255, 255, 255, 120);
    ellipse(hp.x, hp.y, 10, 10);
  }
}

// ===== SCENE MANAGEMENT =====
function setWeather(name) {
  if (!WEATHERS.includes(name)) return;
  if (name === currentWeather) return;
  currentWeather = name;
  playTransition();

  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('w-' + name);
  if (btn) btn.classList.add('active');
  let statusEl = document.getElementById('weather-status');
  if (statusEl) statusEl.textContent = WEATHER_LABELS[name] || name;

  // Start appropriate ambient audio
  if (name === 'rain' || name === 'thunder') startRainAmbient();
  else if (name === 'snow') startWindAmbient();
  else stopAllAmbient();

  // Reset state
  lightningTimer = 60 + Math.floor(Math.random() * 120);
  lightningBolts = [];
  flashAlpha = 0;
  flareBrightness = 0;
}
window.setWeather = setWeather;

// ===== P5.JS =====
function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width; H = height;
  initRaindrops();
  initSnowflakes();
  initDustMotes();
  initAuroraStars();
  initMediaPipe();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width; H = height;
  initRaindrops();
  initSnowflakes();
  initDustMotes();
  initAuroraStars();
}

function draw() {
  processHands();

  switch (currentWeather) {
    case 'rain': drawRain(false); break;
    case 'thunder': drawRain(true); break;
    case 'snow': drawSnow(); break;
    case 'sunny': drawSunny(); break;
    case 'aurora': drawAurora(); break;
  }

  drawHandCursors();
}

// ===== MEDIAPIPE =====
function initMediaPipe() {
  videoEl = document.createElement('video');
  videoEl.setAttribute('playsinline', '');
  videoEl.style.display = 'none';
  document.body.appendChild(videoEl);

  hands = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
  hands.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
  hands.onResults(results => { handLandmarks = results.multiHandLandmarks || []; });

  camera = new Camera(videoEl, {
    onFrame: async () => { await hands.send({ image: videoEl }); },
    width: 640, height: 480
  });
  camera.start();
}

// Keyboard fallback
document.addEventListener('keydown', e => {
  if (e.key === '1') setWeather('rain');
  if (e.key === '2') setWeather('thunder');
  if (e.key === '3') setWeather('snow');
  if (e.key === '4') setWeather('sunny');
  if (e.key === '5') setWeather('aurora');
});
