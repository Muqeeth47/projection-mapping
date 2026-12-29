/* Virtual Window — project a window onto a blank wall showing different scenes */

let hands, camera, videoEl;
let handLandmarks = [];
let W, H;

// Scene state
let currentScene = 'rain';
let curtainOpenness = 1; // 0 = closed, 1 = open
let curtainTarget = 1;

// Window frame
const FRAME_THICK = 30;
const SILL_H = 18;

// Rain scene
let raindrops = [];
let rainStreaks = []; // streaks on "glass"
let buildings = [];

// Beach scene
let waves = [];
let palmTrees = [];
let birds = [];
let beachTime = 0;

// Space scene
let stars = [];
let shootingStars = [];
let nebulaClouds = [];

// Snow scene
let snowflakes = [];
let snowTrees = [];
let snowGround = [];

// Swipe detection
let swipeHistory = [];
const SWIPE_THRESHOLD = 0.25;

// Wipe detection (hand on glass)
let wipeTrails = [];

// Audio
let audioCtx;

function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playTransitionSound() {
  const ctx = getAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(300, ctx.currentTime);
  osc.frequency.linearRampToValueAtTime(600, ctx.currentTime + 0.15);
  gain.gain.setValueAtTime(0.08, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
  osc.connect(gain).connect(ctx.destination);
  osc.start(); osc.stop(ctx.currentTime + 0.3);
}

function playCurtainSound() {
  const ctx = getAudio();
  const buf = ctx.createBufferSource();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * 0.03 * (1 - i / data.length);
  }
  buf.buffer = buffer;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass'; filt.frequency.value = 800;
  buf.connect(filt).connect(ctx.destination);
  buf.start();
}

// ===== SCENE INITIALIZERS =====
function initRain() {
  raindrops = [];
  rainStreaks = [];
  buildings = [];
  for (let i = 0; i < 200; i++) {
    raindrops.push({ x: Math.random() * W, y: Math.random() * H, speed: 4 + Math.random() * 6, len: 10 + Math.random() * 20, alpha: 0.2 + Math.random() * 0.4 });
  }
  for (let i = 0; i < 8; i++) {
    const bw = 40 + Math.random() * 80;
    const bh = 80 + Math.random() * 200;
    buildings.push({ x: i * (W / 8) + Math.random() * 20, w: bw, h: bh, windows: [] });
    const b = buildings[buildings.length - 1];
    for (let wy = 0; wy < bh - 20; wy += 18) {
      for (let wx = 8; wx < bw - 12; wx += 16) {
        if (Math.random() > 0.3) b.windows.push({ x: wx, y: wy, lit: Math.random() > 0.4, flicker: Math.random() * 1000 });
      }
    }
  }
}

function initBeach() {
  waves = [];
  birds = [];
  palmTrees = [];
  beachTime = 0;
  for (let i = 0; i < 5; i++) {
    waves.push({ y: H * 0.55 + i * 15, amp: 5 + i * 2, freq: 0.01 + i * 0.003, speed: 0.02 + i * 0.005, phase: Math.random() * Math.PI * 2 });
  }
  for (let i = 0; i < 3; i++) {
    birds.push({ x: Math.random() * W, y: 60 + Math.random() * 80, speed: 0.5 + Math.random() * 0.8, wingPhase: Math.random() * Math.PI * 2 });
  }
  palmTrees.push({ x: W * 0.12, h: 160 }, { x: W * 0.88, h: 140 });
}

function initSpace() {
  stars = [];
  shootingStars = [];
  nebulaClouds = [];
  for (let i = 0; i < 300; i++) {
    stars.push({ x: Math.random() * W, y: Math.random() * H, size: Math.random() * 2 + 0.5, twinkle: Math.random() * Math.PI * 2, speed: 0.5 + Math.random() * 2 });
  }
  for (let i = 0; i < 4; i++) {
    nebulaClouds.push({ x: Math.random() * W, y: Math.random() * H * 0.6, r: 60 + Math.random() * 100, hue: Math.random() * 60 + 220, alpha: 0.03 + Math.random() * 0.04 });
  }
}

function initSnow() {
  snowflakes = [];
  snowTrees = [];
  for (let i = 0; i < 180; i++) {
    snowflakes.push({ x: Math.random() * W, y: Math.random() * H, size: 1 + Math.random() * 4, speed: 0.5 + Math.random() * 1.5, drift: Math.random() * 0.5 - 0.25, wobble: Math.random() * Math.PI * 2 });
  }
  for (let i = 0; i < 6; i++) {
    snowTrees.push({ x: 50 + i * (W / 6) + Math.random() * 40, h: 60 + Math.random() * 80, w: 30 + Math.random() * 25 });
  }
}

// ===== SCENE RENDERERS =====
function drawRainScene() {
  // Sky gradient - dark rainy evening
  let skyGrad = drawingContext.createLinearGradient(0, 0, 0, H);
  skyGrad.addColorStop(0, '#1a1a2e');
  skyGrad.addColorStop(0.5, '#2d2d44');
  skyGrad.addColorStop(1, '#1a1a2e');
  drawingContext.fillStyle = skyGrad;
  drawingContext.fillRect(0, 0, W, H);

  // Buildings silhouette
  for (let b of buildings) {
    fill(20, 22, 30);
    noStroke();
    rect(b.x, H - b.h, b.w, b.h);
    for (let w of b.windows) {
      let lit = w.lit && (sin(frameCount * 0.01 + w.flicker) > -0.8);
      fill(lit ? color(255, 220, 120, 180) : color(30, 32, 40));
      rect(b.x + w.x, H - b.h + w.y + 10, 10, 12);
    }
  }

  // Rain
  stroke(180, 200, 255, 80);
  strokeWeight(1);
  for (let r of raindrops) {
    line(r.x, r.y, r.x - 1, r.y + r.len);
    r.y += r.speed;
    r.x -= 0.5;
    if (r.y > H) { r.y = -r.len; r.x = Math.random() * W; }
  }

  // Glass streaks (from wiping)
  noStroke();
  for (let s of wipeTrails) {
    fill(180, 200, 255, s.alpha * 30);
    ellipse(s.x, s.y, s.size, s.size * 1.5);
    s.alpha *= 0.98;
    s.y += 0.3;
  }
  wipeTrails = wipeTrails.filter(s => s.alpha > 0.05);

  // Water droplets on glass
  if (frameCount % 30 === 0) {
    rainStreaks.push({ x: Math.random() * W, y: 0, speed: 0.3 + Math.random() * 0.5, size: 2 + Math.random() * 3 });
  }
  fill(180, 210, 255, 40);
  noStroke();
  for (let s of rainStreaks) {
    ellipse(s.x, s.y, s.size, s.size);
    s.y += s.speed;
  }
  rainStreaks = rainStreaks.filter(s => s.y < H);
}

function drawBeachScene() {
  beachTime += 0.016;

  // Sky
  let skyGrad = drawingContext.createLinearGradient(0, 0, 0, H * 0.55);
  skyGrad.addColorStop(0, '#ff7e5f');
  skyGrad.addColorStop(0.3, '#feb47b');
  skyGrad.addColorStop(0.7, '#ffcf8b');
  skyGrad.addColorStop(1, '#87ceeb');
  drawingContext.fillStyle = skyGrad;
  drawingContext.fillRect(0, 0, W, H * 0.55);

  // Sun
  noStroke();
  fill(255, 200, 50, 60);
  ellipse(W * 0.75, H * 0.2, 120, 120);
  fill(255, 220, 80, 100);
  ellipse(W * 0.75, H * 0.2, 80, 80);
  fill(255, 240, 150);
  ellipse(W * 0.75, H * 0.2, 50, 50);

  // Birds
  stroke(60, 40, 40);
  strokeWeight(1.5);
  noFill();
  for (let b of birds) {
    let wing = sin(beachTime * 4 + b.wingPhase) * 8;
    beginShape();
    vertex(b.x - 10, b.y + wing); vertex(b.x, b.y); vertex(b.x + 10, b.y + wing);
    endShape();
    b.x += b.speed;
    if (b.x > W + 20) b.x = -20;
  }

  // Ocean
  noStroke();
  for (let i = waves.length - 1; i >= 0; i--) {
    let w = waves[i];
    let alpha = 180 - i * 25;
    fill(30, 100 + i * 15, 180 + i * 10, alpha);
    beginShape();
    for (let x = 0; x <= W; x += 8) {
      let y = w.y + sin(x * w.freq + beachTime * w.speed * 60 + w.phase) * w.amp;
      vertex(x, y);
    }
    vertex(W, H); vertex(0, H);
    endShape(CLOSE);
  }

  // Beach sand
  let sandGrad = drawingContext.createLinearGradient(0, H * 0.72, 0, H);
  sandGrad.addColorStop(0, '#f5deb3');
  sandGrad.addColorStop(1, '#deb887');
  drawingContext.fillStyle = sandGrad;
  drawingContext.fillRect(0, H * 0.72, W, H * 0.28);

  // Palm trees
  for (let t of palmTrees) {
    // Trunk
    stroke(101, 67, 33);
    strokeWeight(8);
    noFill();
    beginShape();
    for (let i = 0; i <= 10; i++) {
      let py = H * 0.72 - i * (t.h / 10);
      let px = t.x + sin(i * 0.4) * 8;
      vertex(px, py);
    }
    endShape();
    // Fronds
    let topX = t.x + sin(4) * 8;
    let topY = H * 0.72 - t.h;
    stroke(34, 120, 34);
    strokeWeight(2);
    for (let f = 0; f < 6; f++) {
      let angle = (f / 6) * PI * 1.5 - PI * 0.25 + sin(beachTime + f) * 0.05;
      let fLen = 50 + Math.random() * 10;
      let ex = topX + cos(angle) * fLen;
      let ey = topY + sin(angle) * fLen * 0.5 + 10;
      noFill();
      bezier(topX, topY, topX + cos(angle) * 20, topY - 10, ex - cos(angle) * 15, ey - 5, ex, ey);
    }
  }
}

function drawSpaceScene() {
  background(5, 5, 15);

  // Nebula clouds
  noStroke();
  for (let n of nebulaClouds) {
    for (let layer = 3; layer >= 0; layer--) {
      let r = n.r + layer * 30;
      let a = n.alpha * (4 - layer) * 255;
      let h = n.hue + layer * 10;
      fill(
        128 + 80 * cos(radians(h)),
        128 + 80 * cos(radians(h + 120)),
        128 + 80 * cos(radians(h + 240)),
        a
      );
      ellipse(n.x, n.y, r * 2, r * 1.5);
    }
  }

  // Stars
  noStroke();
  for (let s of stars) {
    let tw = (sin(frameCount * 0.03 + s.twinkle) + 1) * 0.5;
    let a = 120 + tw * 135;
    fill(220, 230, 255, a);
    ellipse(s.x, s.y, s.size * (0.7 + tw * 0.3));
  }

  // Shooting stars
  if (frameCount % 120 === 0 && shootingStars.length < 3) {
    shootingStars.push({ x: Math.random() * W * 0.5, y: Math.random() * H * 0.3, vx: 4 + Math.random() * 3, vy: 2 + Math.random() * 2, life: 1 });
  }
  for (let s of shootingStars) {
    stroke(255, 255, 255, s.life * 255);
    strokeWeight(2);
    line(s.x, s.y, s.x - s.vx * 15, s.y - s.vy * 15);
    s.x += s.vx;
    s.y += s.vy;
    s.life -= 0.015;
  }
  shootingStars = shootingStars.filter(s => s.life > 0);

  // Earth at bottom
  noStroke();
  fill(30, 80, 180, 60);
  arc(W * 0.5, H + W * 0.3, W * 1.2, W * 0.8, PI, 0);
  fill(40, 130, 80, 40);
  arc(W * 0.45, H + W * 0.32, W * 0.5, W * 0.4, PI, 0);
}

function drawSnowScene() {
  // Sky
  let skyGrad = drawingContext.createLinearGradient(0, 0, 0, H);
  skyGrad.addColorStop(0, '#4a6274');
  skyGrad.addColorStop(0.6, '#8fa8b8');
  skyGrad.addColorStop(1, '#c8d8e4');
  drawingContext.fillStyle = skyGrad;
  drawingContext.fillRect(0, 0, W, H);

  // Distant hills
  noStroke();
  fill(200, 215, 225);
  beginShape();
  vertex(0, H * 0.65);
  for (let x = 0; x <= W; x += 30) {
    vertex(x, H * 0.6 + sin(x * 0.008) * 30 + cos(x * 0.015) * 15);
  }
  vertex(W, H); vertex(0, H);
  endShape(CLOSE);

  // Snow ground
  fill(235, 240, 245);
  beginShape();
  vertex(0, H * 0.72);
  for (let x = 0; x <= W; x += 20) {
    vertex(x, H * 0.7 + sin(x * 0.02) * 8);
  }
  vertex(W, H); vertex(0, H);
  endShape(CLOSE);

  // Trees
  for (let t of snowTrees) {
    // Trunk
    fill(80, 60, 40);
    rect(t.x - 4, H * 0.7 - 10, 8, 30);
    // Snow-covered foliage
    fill(40, 80, 50);
    for (let layer = 0; layer < 4; layer++) {
      let ly = H * 0.7 - 10 - layer * (t.h / 4);
      let lw = t.w * (1 - layer * 0.2);
      triangle(t.x - lw, ly, t.x + lw, ly, t.x, ly - t.h / 4);
    }
    // Snow on tree
    fill(230, 240, 250, 180);
    for (let layer = 0; layer < 4; layer++) {
      let ly = H * 0.7 - 10 - layer * (t.h / 4);
      let lw = t.w * (1 - layer * 0.2) * 0.8;
      triangle(t.x - lw, ly, t.x + lw, ly, t.x, ly - t.h / 6);
    }
  }

  // Snowflakes
  noStroke();
  for (let s of snowflakes) {
    fill(255, 255, 255, 180);
    s.wobble += 0.02;
    s.x += s.drift + sin(s.wobble) * 0.3;
    s.y += s.speed;
    ellipse(s.x, s.y, s.size);
    if (s.y > H) { s.y = -5; s.x = Math.random() * W; }
    if (s.x < 0) s.x = W;
    if (s.x > W) s.x = 0;
  }
}

// ===== WINDOW FRAME & CURTAINS =====
function drawWindowFrame() {
  // Frame shadow
  noStroke();
  fill(0, 0, 0, 40);
  rect(-4, -4, W + 8, H + 8);

  // Outer frame
  fill(60, 50, 40);
  rect(0, 0, W, FRAME_THICK); // top
  rect(0, H - FRAME_THICK - SILL_H, W, FRAME_THICK + SILL_H); // bottom + sill
  rect(0, 0, FRAME_THICK, H); // left
  rect(W - FRAME_THICK, 0, FRAME_THICK, H); // right

  // Inner frame highlight
  fill(90, 75, 60);
  rect(FRAME_THICK - 4, FRAME_THICK - 4, W - (FRAME_THICK - 4) * 2, 4);
  rect(FRAME_THICK - 4, FRAME_THICK - 4, 4, H - FRAME_THICK * 2 + 8);
  rect(W - FRAME_THICK, FRAME_THICK - 4, 4, H - FRAME_THICK * 2 + 8);

  // Cross dividers
  fill(60, 50, 40);
  rect(W / 2 - 3, FRAME_THICK, 6, H - FRAME_THICK * 2 - SILL_H);
  rect(FRAME_THICK, H * 0.45, W - FRAME_THICK * 2, 6);

  // Sill
  fill(80, 68, 55);
  rect(-10, H - SILL_H - 4, W + 20, SILL_H + 8);
  fill(100, 85, 70);
  rect(-10, H - SILL_H - 4, W + 20, 4);
}

function drawCurtains() {
  if (curtainOpenness >= 0.99) return;

  let curtainW = (W / 2) * (1 - curtainOpenness);

  // Left curtain
  let cGrad = drawingContext.createLinearGradient(0, 0, curtainW, 0);
  cGrad.addColorStop(0, '#8b2252');
  cGrad.addColorStop(0.5, '#a0334d');
  cGrad.addColorStop(1, '#6b1a3a');
  drawingContext.fillStyle = cGrad;
  drawingContext.fillRect(FRAME_THICK, FRAME_THICK, curtainW, H - FRAME_THICK * 2 - SILL_H);

  // Curtain folds
  for (let i = 0; i < curtainW; i += 20) {
    let foldAlpha = sin(i * 0.15) * 30;
    fill(255, 255, 255, max(0, foldAlpha));
    rect(FRAME_THICK + i, FRAME_THICK, 10, H - FRAME_THICK * 2 - SILL_H);
  }

  // Right curtain
  drawingContext.fillStyle = cGrad;
  drawingContext.fillRect(W - FRAME_THICK - curtainW, FRAME_THICK, curtainW, H - FRAME_THICK * 2 - SILL_H);

  for (let i = 0; i < curtainW; i += 20) {
    let foldAlpha = sin(i * 0.15) * 30;
    fill(255, 255, 255, max(0, foldAlpha));
    rect(W - FRAME_THICK - curtainW + i, FRAME_THICK, 10, H - FRAME_THICK * 2 - SILL_H);
  }
}

// ===== HAND INTERACTION =====
function handleHandInteraction() {
  if (handLandmarks.length === 0) return;

  for (let hand of handLandmarks) {
    let indexTip = hand[8];
    let thumbTip = hand[4];
    let palmX = hand[9].x * W;
    let palmY = hand[9].y * H;
    let ix = indexTip.x * W;
    let iy = indexTip.y * H;

    // Wipe glass effect (rain scene)
    if (currentScene === 'rain') {
      wipeTrails.push({ x: ix, y: iy, size: 30 + Math.random() * 15, alpha: 1 });
      // Clear raindrops near hand
      for (let r of raindrops) {
        let d = dist(r.x, r.y, ix, iy);
        if (d < 60) { r.y = -r.len; r.x = Math.random() * W; }
      }
    }

    // Swipe detection for scene change
    swipeHistory.push({ x: ix, y: iy, t: millis() });
    if (swipeHistory.length > 10) swipeHistory.shift();
    if (swipeHistory.length >= 5) {
      let first = swipeHistory[0];
      let last = swipeHistory[swipeHistory.length - 1];
      let dt = last.t - first.t;
      let dx = last.x - first.x;
      if (dt > 0 && dt < 500 && abs(dx / dt) > SWIPE_THRESHOLD && abs(dx) > 100) {
        let scenes = ['rain', 'beach', 'space', 'snow'];
        let idx = scenes.indexOf(currentScene);
        if (dx < 0) idx = (idx + 1) % scenes.length;
        else idx = (idx - 1 + scenes.length) % scenes.length;
        setScene(scenes[idx]);
        swipeHistory = [];
      }
    }

    // Pinch to toggle curtains
    let pinchDist = dist(thumbTip.x * W, thumbTip.y * H, ix, iy);
    if (pinchDist < 40) {
      curtainTarget = curtainTarget > 0.5 ? 0 : 1;
      playCurtainSound();
    }
  }
}

// ===== GLOBALS =====
function setScene(name) {
  if (name === currentScene) return;
  currentScene = name;
  playTransitionSound();

  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  let btn = document.getElementById('scene-' + name);
  if (btn) btn.classList.add('active');
  document.getElementById('window-status').textContent =
    { rain: 'Rainy city evening', beach: 'Sunset beach', space: 'Deep space', snow: 'Winter wonderland' }[name];

  if (name === 'rain') initRain();
  else if (name === 'beach') initBeach();
  else if (name === 'space') initSpace();
  else if (name === 'snow') initSnow();
}

function toggleCurtains() {
  curtainTarget = curtainTarget > 0.5 ? 0 : 1;
  playCurtainSound();
}

window.setScene = setScene;
window.toggleCurtains = toggleCurtains;

// ===== P5.JS =====
function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  W = width; H = height;
  initRain();
  initBeach();
  initSpace();
  initSnow();
  initMediaPipe();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width; H = height;
  initRain(); initBeach(); initSpace(); initSnow();
}

function draw() {
  // Animate curtains
  curtainOpenness = lerp(curtainOpenness, curtainTarget, 0.05);

  // Draw current scene
  push();
  // Clip to window interior
  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.rect(FRAME_THICK, FRAME_THICK, W - FRAME_THICK * 2, H - FRAME_THICK * 2 - SILL_H);
  drawingContext.clip();

  if (currentScene === 'rain') drawRainScene();
  else if (currentScene === 'beach') drawBeachScene();
  else if (currentScene === 'space') drawSpaceScene();
  else if (currentScene === 'snow') drawSnowScene();

  drawingContext.restore();
  pop();

  // Draw curtains
  drawCurtains();

  // Draw window frame on top
  drawWindowFrame();

  // Hand interaction
  handleHandInteraction();

  // Draw hand cursors
  noStroke();
  for (let hand of handLandmarks) {
    let ix = hand[8].x * W;
    let iy = hand[8].y * H;
    fill(255, 255, 255, 60);
    ellipse(ix, iy, 20, 20);
    fill(255, 255, 255, 150);
    ellipse(ix, iy, 8, 8);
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

// Keyboard fallback
document.addEventListener('keydown', e => {
  if (e.key === '1') setScene('rain');
  if (e.key === '2') setScene('beach');
  if (e.key === '3') setScene('space');
  if (e.key === '4') setScene('snow');
  if (e.key === 'c') toggleCurtains();
});
