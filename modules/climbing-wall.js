/**
 * CLIMBING WALL: reach for projected holds to finish a route.
 *
 *   Touch a hold     any fingertip or knuckle on a glowing hold grabs it
 *   Bottom to top    only the next three holds can be grabbed
 *   Mouse            hold the button down on a hold
 *
 * The wall texture is painted once into an offscreen canvas. Camera, tracking and sound
 * come from the shared engine in core/.
 */

const DIFF = {
  easy:   { count: 12, baseRadius: 32 },
  medium: { count: 16, baseRadius: 24 },
  hard:   { count: 20, baseRadius: 18 }
};
const GREEN = { r: 74, g: 222, b: 128 }, YELLOW = { r: 250, g: 204, b: 21 }, RED = { r: 248, g: 113, b: 113 };
const TIPS = [4, 8, 12, 16, 20];
const REACH = [4, 8, 12, 16, 20, 0, 5, 9, 13, 17];   // fingertips, wrist and knuckles

let difficulty = 'easy';
let holds = [];
let nextAvailable = 0;            // index of the lowest hold not yet grabbed
let routeComplete = false;

let timerEnabled = true;
let timerRunning = false;
let timerStart = 0;
let timerElapsed = 0;
let timedRun = false;             // the finished route has a time to show

let confetti = [];
let celebrationActive = false;
let celebrationTime = 0;

let wall = null;                  // offscreen: the wall texture
let wallSeed = 1;
let shownStatus = '';

// ------------------------------------------------------------------ sound
function playGrabSound() {
  Lab.sound.tone(180, 0.15, 'triangle', 0.15, 80);
}

function playCompletionFanfare() {
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    setTimeout(() => Lab.sound.tone(freq, 0.5, 'sine', 0.12), i * 120);
  });
}

// ------------------------------------------------------------------ route
function generateRoute() {
  holds = [];
  routeComplete = false;
  celebrationActive = false;
  confetti = [];
  nextAvailable = 0;
  timerRunning = false;
  timerElapsed = 0;
  timedRun = false;

  const cfg = DIFF[difficulty], count = cfg.count, margin = 80;
  const usableH = height - margin * 2 - 60;          // leave room for the toolbar and badge
  const stepY = usableH / (count - 1);
  let prevX = width / 2;

  for (let i = 0; i < count; i++) {
    const y = height - margin - i * stepY;
    let x = prevX + (Math.random() - 0.5) * width * 0.35;   // wanders sideways, stays in bounds
    x = Math.max(margin + 40, Math.min(width - margin - 40, x));
    prevX = x;

    let type, radius, colour;
    if (difficulty === 'easy') {
      type = 'jug';
      radius = cfg.baseRadius + Math.random() * 10;
      colour = GREEN;
    } else if (difficulty === 'medium') {
      type = i < count * 0.4 ? 'jug' : 'crimp';
      radius = type === 'jug' ? cfg.baseRadius + 6 : cfg.baseRadius;
      colour = type === 'jug' ? GREEN : YELLOW;
    } else {
      if (i < count * 0.25) { type = 'jug'; colour = GREEN; }
      else if (i < count * 0.6) { type = 'crimp'; colour = YELLOW; }
      else { type = 'sloper'; colour = RED; }
      radius = type === 'jug' ? cfg.baseRadius + 8 : type === 'crimp' ? cfg.baseRadius : cfg.baseRadius - 4;
    }

    holds.push({ x, y, radius, type, color: colour, grabbed: false, grabbedAt: 0, pulsePhase: Math.random() * Math.PI * 2 });
  }
}

// ------------------------------------------------------------------ drawing
/** Plaster wall, painted once. The edges fade to black so the projection has no hard frame. */
function buildWall() {
  wall = Lab.fx.offscreen(width, height);
  const g = wall.getContext('2d');
  g.fillStyle = 'rgb(45,42,50)';
  g.fillRect(0, 0, width, height);
  noiseSeed(wallSeed);
  for (let x = 0; x < width; x += 6) {
    for (let y = 0; y < height; y += 6) {
      const n = noise(x * 0.02, y * 0.02) * 30 - 15;
      g.fillStyle = `rgba(${(45 + n) | 0},${(42 + n) | 0},${(50 + n) | 0},0.157)`;
      g.fillRect(x, y, 6, 6);
    }
  }
  g.drawImage(Lab.fx.edgeShade(width, height), 0, 0);
}

function drawHold(h, index, now) {
  const isGrabbed = h.grabbed;
  const isAvailable = !h.grabbed && index >= nextAvailable && index < nextAvailable + 3;
  const pulse = isAvailable ? (Math.sin(now * 0.0036 + h.pulsePhase) + 1) * 0.5 : 0;

  push();
  translate(h.x, h.y);

  if (isAvailable) {                                  // ring round the holds you can reach for
    noFill();
    stroke(h.color.r, h.color.g, h.color.b, 60 + pulse * 80);
    strokeWeight(3 + pulse * 2);
    ellipse(0, 0, h.radius * 2 + 16 + pulse * 8);
  }

  if (isGrabbed) {                                    // a ring that fades after the grab
    const glowAlpha = 100 * Math.max(0, 1 - (now - h.grabbedAt) / 830);
    if (glowAlpha > 5) {
      noFill();
      stroke(h.color.r, h.color.g, h.color.b, glowAlpha);
      strokeWeight(4);
      ellipse(0, 0, h.radius * 2 + 20);
    }
  }

  noStroke();
  fill(0, 0, 0, 50);
  ellipse(3, 4, h.radius * 2, h.radius * 1.8);

  // hold body: layered circles, lighter toward the top left
  const bright = isGrabbed ? 1.4 : isAvailable ? 1.0 + pulse * 0.2 : 0.6;
  for (let layer = 5; layer >= 0; layer--) {
    const t = layer / 5, r = h.radius * (0.4 + t * 0.6), k = bright * (0.6 + t * 0.4);
    fill(Math.min(255, h.color.r * k), Math.min(255, h.color.g * k), Math.min(255, h.color.b * k), 200 + t * 55);
    ellipse(-t * 3, -t * 3, r * 2, r * 2);
  }

  fill(255, 255, 255, isGrabbed ? 90 : 40);
  ellipse(-h.radius * 0.25, -h.radius * 0.3, h.radius * 0.6, h.radius * 0.5);

  if (index === 0) {
    fill(255, 255, 255, 200);
    textAlign(CENTER, CENTER);
    textFont('Fredoka');
    textSize(12);
    text('Start', 0, h.radius + 18);
  }
  if (index === holds.length - 1) {                   // flag on the top hold
    fill(255, 80, 80);
    noStroke();
    triangle(-6, -h.radius - 10, -6, -h.radius - 28, 10, -h.radius - 19);
    stroke(255);
    strokeWeight(2);
    line(-6, -h.radius - 8, -6, -h.radius - 30);
  }

  pop();
}

function drawRoute(now) {
  stroke(255, 255, 255, 20);
  strokeWeight(1);
  noFill();
  beginShape();
  for (const h of holds) vertex(h.x, h.y);
  endShape();
  for (let i = 0; i < holds.length; i++) drawHold(holds[i], i, now);
}

function spawnCelebration() {
  celebrationActive = true;
  celebrationTime = 0;
  const colours = [GREEN, YELLOW, RED, { r: 34, g: 211, b: 238 }, { r: 168, g: 85, b: 247 }, { r: 255, g: 255, b: 255 }];
  const count = Lab.fx.scaled(120, 50);
  for (let i = 0; i < count; i++) {
    const c = colours[Math.floor(Math.random() * colours.length)];
    const angle = Math.random() * Math.PI * 2, speed = 3 + Math.random() * 8;
    confetti.push({
      x: width / 2 + (Math.random() - 0.5) * 100,
      y: height / 2 + (Math.random() - 0.5) * 60,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      r: c.r, g: c.g, b: c.b,
      size: 4 + Math.random() * 8,
      life: 1
    });
  }
}

function drawCelebration(dt) {
  if (!celebrationActive) return;
  const k = dt * 60;                                  // speeds below are per 60 fps frame

  noStroke();
  for (const p of confetti) {
    p.x += p.vx * k;
    p.y += p.vy * k;
    p.vy += 0.15 * k;
    p.life -= 0.012 * k;
    if (p.life > 0) {
      fill(p.r, p.g, p.b, p.life * 255);
      ellipse(p.x, p.y, p.size * p.life);
    }
  }
  confetti = confetti.filter(p => p.life > 0);

  celebrationTime += dt;
  const textAlpha = Math.min(1, celebrationTime * 2) * 255;

  push();
  translate(width / 2, height / 2);
  scale(1 + Math.sin(celebrationTime * 3) * 0.05);
  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  textSize(52);
  fill(0, 0, 0, textAlpha * 0.4);
  text('Route complete', 3, 3);
  fill(74, 222, 128, textAlpha);
  text('Route complete', 0, 0);
  if (timedRun) {
    fill(255, 255, 255, textAlpha * 0.8);
    textSize(24);
    text(formatTime(timerElapsed), 0, 44);
  }
  pop();

  if (confetti.length === 0 && celebrationTime > 2) celebrationActive = false;
}

// ------------------------------------------------------------------ hands
/** Grab the reachable hold under this point, if there is one. */
function tryGrab(x, y) {
  for (let i = nextAvailable; i < holds.length && i < nextAvailable + 3; i++) {
    const h = holds[i];
    if (h.grabbed) continue;
    if (Math.hypot(x - h.x, y - h.y) >= h.radius + 10) continue;

    h.grabbed = true;
    h.grabbedAt = millis();
    playGrabSound();

    if (!timerRunning && timerEnabled) {              // the clock starts on the first grab
      timerRunning = true;
      timerStart = millis();
    }
    while (nextAvailable < holds.length && holds[nextAvailable].grabbed) nextAvailable++;

    if (nextAvailable >= holds.length) {
      routeComplete = true;
      timedRun = timerRunning;
      if (timerRunning) timerElapsed = (millis() - timerStart) / 1000;
      timerRunning = false;
      playCompletionFanfare();
      spawnCelebration();
    }
    return true;
  }
  return false;
}

function checkHandGrabs() {
  if (routeComplete) return;
  for (const hand of Lab.hands) {
    if (hand.mouse) {
      if (hand.pinch && tryGrab(hand.pinchPoint.x, hand.pinchPoint.y)) return;
      continue;
    }
    for (const li of REACH) {
      if (tryGrab(hand.pts[li].x, hand.pts[li].y)) return;   // one grab a frame
    }
  }
}

function drawHandCursors() {
  for (const hand of Lab.hands) {
    if (hand.mouse) {
      noFill();
      stroke(255, 255, 255, 150);
      strokeWeight(2);
      ellipse(hand.pinchPoint.x, hand.pinchPoint.y, hand.pinch ? 12 : 20);
      continue;
    }
    noStroke();
    for (const li of TIPS) {
      const p = hand.pts[li];
      fill(255, 255, 255, 40);
      ellipse(p.x, p.y, 18, 18);
      fill(255, 255, 255, 120);
      ellipse(p.x, p.y, 6, 6);
    }
  }
}

// ------------------------------------------------------------------ page
function formatTime(sec) {
  if (sec < 60) return sec.toFixed(1) + 's';
  return Math.floor(sec / 60) + 'm ' + (sec % 60).toFixed(1) + 's';
}

function showStatus() {
  const grabbed = holds.filter(h => h.grabbed).length, total = holds.length;
  const pct = total > 0 ? Math.round((grabbed / total) * 100) : 0;
  const elapsed = timerRunning ? (millis() - timerStart) / 1000 : timerElapsed;
  const text = grabbed + ' of ' + total + ' holds, ' + pct + '%, ' + (timerEnabled ? formatTime(elapsed) : 'timer off');
  if (text === shownStatus) return;                   // only touch the page when it changes
  shownStatus = text;
  const el = document.getElementById('climb-status');
  if (el) el.textContent = text;
}

function setDifficulty(diff) {
  if (!DIFF[diff]) return;
  difficulty = diff;
  for (const name in DIFF) {
    const btn = document.getElementById('diff-' + name);
    if (btn) btn.classList.toggle('active', name === diff);
  }
  generateRoute();
}

function newRoute() {
  generateRoute();
}

function toggleTimer() {
  timerEnabled = !timerEnabled;
  const btn = document.getElementById('timer-btn');
  if (btn) btn.classList.toggle('active', timerEnabled);
}

// ------------------------------------------------------------------ p5
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  wallSeed = Math.floor(Math.random() * 10000);
  buildWall();
  generateRoute();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  buildWall();
  generateRoute();
}

function draw() {
  const dt = Math.min(0.05, deltaTime / 1000), now = millis();
  Lab.update(width, height);

  drawingContext.drawImage(wall, 0, 0);
  checkHandGrabs();
  drawRoute(now);
  drawHandCursors();
  drawCelebration(dt);
  showStatus();
}

function keyPressed() {
  if (key === '1') setDifficulty('easy');
  else if (key === '2') setDifficulty('medium');
  else if (key === '3') setDifficulty('hard');
  else if (key === 'n' || key === 'N') newRoute();
  else if (key === 't' || key === 'T') toggleTimer();
}
