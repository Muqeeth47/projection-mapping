/**
 * PING PONG: keep the ball in the air with your hands.
 *
 *   Any part of a hand   bats the ball up (fingertips have a slightly bigger hit area)
 *   Both hands together  a smash: a harder hit
 *   Pinch                starts the game, and starts a new one after a miss
 *
 * The game was tuned on a 640 x 480 field, so it still runs on one: FW x FH field units,
 * scaled by S to fill the window. Every speed, radius and distance below is in field units.
 * Camera, tracking, mouse fallback and sound come from the shared engine (core/lab-core.js).
 */

// ==========================================
// STATE
// ==========================================
let S = 1;                    // field units to canvas pixels
let FW = 640, FH = 480;       // field size in field units (never smaller than 640 x 480)

let isGameActive = false;     // false until the first start
let isPaused = false;
let gameOver = false;
let gameOverAt = 0;
let countdownNumber = 0;      // 3, 2, 1, then 0 while the ball is in play
let countdownPulse = 0;
let countdownStartTime = 0;
const COUNT_STEP_MS = 650;

let balls = [];
const MAX_BALLS = 2;

let score = 0;
let highScore = 0;

let shieldActive = true;      // one free bounce off the floor
let slowMoTimer = 0;          // frames (at 60 a second) of slow motion left
let floatingPowerUps = [];    // at most one on screen

let particles = [];
const MAX_PARTICLES = 36;

let ballGlow = null;          // soft sprite stamped under each ball
let lastStatus = '';

const DIFFICULTY_CONFIG = {
  easy:   { name: 'Easy',   initialVy: 4.8, gravity: 0.16, hitMultiplier: 1.08, maxVy: -14, maxVx: 11, ballRadius: 19 },
  medium: { name: 'Medium', initialVy: 6.0, gravity: 0.20, hitMultiplier: 1.12, maxVy: -16, maxVx: 13, ballRadius: 18 },
  hard:   { name: 'Hard',   initialVy: 7.5, gravity: 0.26, hitMultiplier: 1.15, maxVy: -19, maxVx: 15, ballRadius: 16 }
};

let currentDifficulty = 'easy';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

// Chords played every five hits
const CHORD_PROGRESSIONS = [
  [523.25, 659.25, 783.99],
  [587.33, 698.46, 880.00],
  [659.25, 783.99, 987.77],
  [698.46, 880.00, 1046.50],
  [783.99, 987.77, 1174.66],
  [880.00, 1046.50, 1318.51]
];

// ==========================================
// 1. SETUP
// ==========================================

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  layoutField();

  ballGlow = Lab.fx.radialSprite(128, [[0, 'rgba(90,190,255,0.6)'], [0.5, 'rgba(90,190,255,0.2)'], [1, 'rgba(90,190,255,0)']]);

  highScore = parseInt(localStorage.getItem('ar_pingpong_highscore_' + currentDifficulty), 10) || 0;
  updateHUDStats();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  layoutField();
}

function layoutField() {
  S = Math.min(width / 640, height / 480);
  FW = width / S;
  FH = height / S;
}

// ==========================================
// 2. DRAW LOOP
// ==========================================

function draw() {
  background(0);
  Lab.update(width, height);

  // Speeds were tuned per frame at 60 fps; `step` keeps them the same on slower machines.
  const step = Math.min(deltaTime / 16.667, 2.5);

  // A pinch starts the game, and starts a new one after a miss.
  if (Lab.hands.some(h => h.pinchStart)) {
    if (!isGameActive) startGameFromLanding();
    else if (gameOver && millis() - gameOverAt > 800) resetGame();
  }

  push();
  scale(S);

  processHandCollisions();

  if (isGameActive && !gameOver && !isPaused && countdownNumber === 0) {
    if (slowMoTimer > 0) slowMoTimer = Math.max(0, slowMoTimer - step);
    updateBallsPhysics(step);
  }

  if (isGameActive) {
    drawSafetyShield();
    updateAndDrawParticles(step);
    drawFloatingPowerUps(step);
    drawGlowingBalls();
  }

  if (!isGameActive) drawStartScreen();
  else if (countdownNumber > 0) handleCountdownStep();
  else if (isPaused) drawPauseOverlay();

  if (isGameActive) drawHUD();
  pop();

  updateHUDStats();
}

// ==========================================
// 3. COUNTDOWN (3, 2, 1 by the clock)
// ==========================================

function startCountdown() {
  countdownNumber = 3;
  countdownStartTime = performance.now();
  countdownPulse = 1.5;
  Lab.sound.tone(440, 0.08, 'sine', 0.1);
}

function handleCountdownStep() {
  const elapsed = performance.now() - countdownStartTime;
  const want = elapsed < COUNT_STEP_MS ? 3 : elapsed < COUNT_STEP_MS * 2 ? 2 : elapsed < COUNT_STEP_MS * 3 ? 1 : 0;

  if (want !== countdownNumber) {
    countdownNumber = want;
    countdownPulse = 1.5;
    if (want === 0) Lab.sound.tone(880, 0.15, 'triangle', 0.1);
    else Lab.sound.tone(want === 2 ? 550 : want === 1 ? 660 : 440, 0.08, 'sine', 0.1);
  }
  if (countdownNumber === 0) return;

  countdownPulse = lerp(countdownPulse, 1.0, 0.18);

  push();
  noStroke();
  fill(0, 110);
  rect(0, 0, FW, FH);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  const col = countdownNumber === 1 ? [255, 92, 122] : [52, 211, 153];
  fill(col[0], col[1], col[2], 60);
  textSize(84 * countdownPulse + 10);
  text(countdownNumber, FW / 2, FH / 2);
  fill(col[0], col[1], col[2]);
  textSize(84 * countdownPulse);
  text(countdownNumber, FW / 2, FH / 2);

  textFont('Familjen Grotesk');
  fill(255);
  textSize(15);
  text('Get ready', FW / 2, FH / 2 + 68);
  pop();
}

// ==========================================
// 4. HANDS: skeleton and hit areas
// ==========================================

function processHandCollisions() {
  const hands = Lab.hands;
  if (!hands.length) return;

  // Field-space copies of each hand's points.
  const sets = hands.map(h => h.pts.map(p => ({ x: p.x / S, y: p.y / S })));

  // Two-hand smash: both palms close together.
  let isTwoHandSmash = false;
  if (hands.length >= 2 && !hands[0].mouse && !hands[1].mouse) {
    const a = sets[0][9], b = sets[1][9];
    if (Math.abs(a.y - b.y) < 80 && Math.abs(a.x - b.x) < 200) isTwoHandSmash = true;
  }

  for (let i = 0; i < hands.length; i++) {
    const points = sets[i];

    // The mouse is one round bat at the cursor.
    if (hands[i].mouse) {
      const node = { x: Lab.pointer.x / S, y: Lab.pointer.y / S };
      checkNodeCollisions(node, 32, true, false, 0);
      push();
      fill(16, 185, 129, 50);
      stroke(16, 185, 129, 200);
      strokeWeight(2);
      circle(node.x, node.y, 64);
      pop();
      continue;
    }

    const palmCenter = points[9];

    push();
    stroke(16, 185, 129, 200);
    strokeWeight(2.5);
    for (const [a, b] of HAND_CONNECTIONS) line(points[a].x, points[a].y, points[b].x, points[b].y);

    fill(16, 185, 129, 220);
    stroke(255, 255, 255, 240);
    strokeWeight(1.5);
    for (let k = 0; k < points.length; k++) {
      const isTip = (k === 4 || k === 8 || k === 12 || k === 16 || k === 20);
      circle(points[k].x, points[k].y, isTip ? 12 : 8);
    }

    fill(16, 185, 129, 100);
    noStroke();
    circle(palmCenter.x, palmCenter.y, 34);
    fill(255, 255, 255, 220);
    circle(palmCenter.x, palmCenter.y, 8);
    pop();

    checkNodeCollisions(palmCenter, 34, false, isTwoHandSmash, i);
    for (let k = 0; k < points.length; k++) {
      const isTip = (k === 4 || k === 8 || k === 12 || k === 16 || k === 20);
      checkNodeCollisions(points[k], isTip ? 22 : 18, isTip, isTwoHandSmash, i);
    }
  }
}

function checkNodeCollisions(contactNode, nodeRadius, isFingertip, isTwoHandSmash, handIndex) {
  if (!isGameActive || gameOver || isPaused || countdownNumber !== 0) return;

  for (const bObj of balls) {
    const d = dist(bObj.x, bObj.y, contactNode.x, contactNode.y);
    if (d < bObj.r + nodeRadius) {
      if (!bObj.lastHitTime || millis() - bObj.lastHitTime > 120) {
        bObj.lastHitTime = millis();
        executePaddleHit(bObj, contactNode, isFingertip, isTwoHandSmash, handIndex);
      }
    }
  }

  for (let u = floatingPowerUps.length - 1; u >= 0; u--) {
    const pUp = floatingPowerUps[u];
    if (dist(pUp.x, pUp.y, contactNode.x, contactNode.y) < pUp.r + nodeRadius) {
      activatePowerUp(pUp.type);
      floatingPowerUps.splice(u, 1);
    }
  }
}

function executePaddleHit(bObj, contactNode, isFingertip, isTwoHandSmash, handIndex) {
  const config = DIFFICULTY_CONFIG[currentDifficulty];

  // The ball gets faster as the score builds, up to 50% faster.
  const speedScaling = 1 + Math.min(score * 0.025, 0.5);
  const multiplier = (isTwoHandSmash ? config.hitMultiplier * 1.35 : config.hitMultiplier) * speedScaling;
  const newVy = -Math.max(Math.abs(bObj.vy), 6.5) * multiplier;
  bObj.vy = constrain(newVy, config.maxVy * 1.25, -6.5);

  const hitOffset = (bObj.x - contactNode.x) * 0.32;
  const passBonus = handIndex === 0 ? random(1.0, 2.5) : random(-2.5, -1.0);
  bObj.vx = constrain(bObj.vx * 0.85 + hitOffset + passBonus, -config.maxVx, config.maxVx);

  // Lift the ball clear of the hand so it cannot stick.
  bObj.y = contactNode.y - bObj.r - 5;

  score++;
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('ar_pingpong_highscore_' + currentDifficulty, highScore);
  }

  createSparkBurst(bObj.x, bObj.y);
  checkGuaranteedPowerUpSpawn();

  if (score % 5 === 0) playChordMilestone(score);
  else if (isTwoHandSmash) Lab.sound.tone(784, 0.18, 'sawtooth', 0.07);
  else Lab.sound.tone(440 + Math.min(score * 35, 750), 0.11, 'triangle', 0.1);
}

// ==========================================
// 5. POWER-UPS
// ==========================================

function checkGuaranteedPowerUpSpawn() {
  // One appears at 5, 10, 15, 20 and so on.
  if (score > 0 && score % 5 === 0 && floatingPowerUps.length === 0) {
    const types = ['multiball', 'slowmo', 'shield'];
    let chosenType = types[(Math.floor(score / 5) - 1) % types.length];

    if (chosenType === 'multiball' && balls.length >= MAX_BALLS) chosenType = 'slowmo';
    if (chosenType === 'shield' && shieldActive) chosenType = 'slowmo';

    floatingPowerUps.push({ x: random(90, FW - 90), y: random(90, 200), r: 24, type: chosenType, pulse: 0 });
    Lab.sound.tone(784, 0.15, 'sine', 0.08);
  }
}

function activatePowerUp(type) {
  createSparkBurst(FW / 2, FH / 2);

  if (type === 'multiball') {
    if (balls.length < MAX_BALLS) {
      const config = DIFFICULTY_CONFIG[currentDifficulty];
      balls.push({
        x: FW / 2 + random(-30, 30),
        y: 100,
        vx: random(-3, 3),
        vy: config.initialVy,
        r: config.ballRadius,
        gravity: config.gravity
      });
      playChordMilestone(10);
    }
  } else if (type === 'slowmo') {
    slowMoTimer = 240;
    Lab.sound.tone(659.25, 0.3, 'sine', 0.1);
  } else if (type === 'shield') {
    shieldActive = true;
    Lab.sound.tone(880, 0.25, 'triangle', 0.1);
  }
}

function drawFloatingPowerUps(step) {
  push();
  for (const p of floatingPowerUps) {
    p.pulse += 0.06 * step;
    const pulseScale = sin(p.pulse) * 3;

    noStroke();
    const col = p.type === 'multiball' ? [2, 132, 199] : p.type === 'slowmo' ? [245, 158, 11] : [16, 185, 129];
    fill(col[0], col[1], col[2], 70);
    circle(p.x, p.y, (p.r + pulseScale) * 2 + 10);

    fill(col[0], col[1], col[2]);
    stroke(255);
    strokeWeight(2);
    circle(p.x, p.y, (p.r + pulseScale) * 2);

    fill(255);
    noStroke();
    textAlign(CENTER, CENTER);
    textFont('Familjen Grotesk');
    textStyle(BOLD);
    textSize(11);
    text(p.type === 'multiball' ? '2x' : p.type === 'slowmo' ? 'Slow' : 'Shield', p.x, p.y);
  }
  pop();
}

function drawSafetyShield() {
  if (!shieldActive) return;
  push();
  stroke(16, 185, 129, 200);
  strokeWeight(5);
  line(10, FH - 10, FW - 10, FH - 10);

  fill(16, 185, 129, 45);
  noStroke();
  rect(10, FH - 16, FW - 20, 10, 4);
  pop();
}

// ==========================================
// 6. BALL PHYSICS
// ==========================================

function updateBallsPhysics(step) {
  const timeScale = (slowMoTimer > 0 ? 0.55 : 1.0) * step;

  for (let i = balls.length - 1; i >= 0; i--) {
    const bObj = balls[i];

    bObj.vy += bObj.gravity * timeScale;
    bObj.x += bObj.vx * timeScale;
    bObj.y += bObj.vy * timeScale;

    if (bObj.x - bObj.r <= 0) {
      bObj.x = bObj.r;
      bObj.vx = Math.abs(bObj.vx) * 0.98;
      playWallSound();
    }
    if (bObj.x + bObj.r >= FW) {
      bObj.x = FW - bObj.r;
      bObj.vx = -Math.abs(bObj.vx) * 0.98;
      playWallSound();
    }
    if (bObj.y - bObj.r <= 0) {
      bObj.y = bObj.r;
      bObj.vy = Math.abs(bObj.vy) * 0.98;
      playWallSound();
    }

    // The shield gives one bounce off the floor, then it is used up.
    if (shieldActive && bObj.y + bObj.r >= FH - 14) {
      bObj.y = FH - 14 - bObj.r;
      bObj.vy = -Math.abs(bObj.vy) * 1.05;
      shieldActive = false;
      createSparkBurst(bObj.x, FH - 14);
      Lab.sound.tone(523.25, 0.2, 'sine', 0.1);
    }

    if (bObj.y - bObj.r > FH) {
      balls.splice(i, 1);
      if (balls.length === 0) handleGameOver();
    }
  }
}

function drawGlowingBalls() {
  const ctx = drawingContext;
  push();
  for (const bObj of balls) {
    const glowR = bObj.r * (slowMoTimer > 0 ? 3.2 : 2.4);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(ballGlow, bObj.x - glowR, bObj.y - glowR, glowR * 2, glowR * 2);
    ctx.globalCompositeOperation = 'source-over';

    fill(255);
    stroke(90, 190, 255, 200);
    strokeWeight(1.5);
    circle(bObj.x, bObj.y, bObj.r * 2);
  }
  pop();
}

// ==========================================
// 7. PARTICLES
// ==========================================

function createSparkBurst(x, y) {
  for (let i = 0; i < 8; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    const angle = random(TWO_PI);
    const speed = random(2, 5.5);
    particles.push({
      x, y,
      vx: cos(angle) * speed,
      vy: sin(angle) * speed,
      life: 1.0,
      decay: random(0.05, 0.09),
      size: random(3, 5)
    });
  }
}

function updateAndDrawParticles(step) {
  push();
  noStroke();
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.life -= p.decay * step;

    if (p.life <= 0) particles.splice(i, 1);
    else {
      fill(255, 255, 255, p.life * 255);
      circle(p.x, p.y, p.size * p.life);
    }
  }
  pop();
}

// ==========================================
// 8. SCORE AND OVERLAYS
// ==========================================

function drawHUD() {
  push();
  noStroke();
  textAlign(LEFT, TOP);
  textFont('Fredoka');
  fill(255);
  textSize(22);
  text('Score ' + score, 16, 14);

  textFont('Familjen Grotesk');
  textSize(12);
  if (slowMoTimer > 0) { fill(245, 158, 11); text('Slow motion', 16, 42); }
  else { fill(150, 205, 255); text(DIFFICULTY_CONFIG[currentDifficulty].name + ', best ' + highScore, 16, 42); }

  if (gameOver) {
    fill(0, 215);
    rect(0, 0, FW, FH);

    textAlign(CENTER, CENTER);
    textFont('Fredoka');
    fill(255, 92, 122);
    textSize(42);
    text('Game over', FW / 2, FH / 2 - 50);

    fill(255);
    textSize(22);
    text('Score ' + score, FW / 2, FH / 2);

    textFont('Familjen Grotesk');
    if (score >= highScore && score > 0) {
      fill(120, 200, 255);
      textSize(14);
      text('New best score', FW / 2, FH / 2 + 30);
    }

    fill(200);
    textSize(13);
    text('Pinch or press Space to play again', FW / 2, FH / 2 + 65);
  }
  pop();
}

function drawStartScreen() {
  push();
  noStroke();
  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(255);
  textSize(40);
  text('Ping Pong', FW / 2, FH / 2 - 46);

  textFont('Familjen Grotesk');
  fill(210);
  textSize(15);
  text('Keep the ball in the air with your hands.', FW / 2, FH / 2);
  text('Bring both hands together for a smash.', FW / 2, FH / 2 + 22);

  fill(52, 211, 153);
  textSize(15);
  text('Pinch or press Space to start', FW / 2, FH / 2 + 62);
  pop();
}

function drawPauseOverlay() {
  push();
  noStroke();
  fill(0, 190);
  rect(0, 0, FW, FH);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(120, 200, 255);
  textSize(44);
  text('Paused', FW / 2, FH / 2 - 25);

  textFont('Familjen Grotesk');
  fill(255);
  textSize(14);
  text('Press Space or Enter to carry on', FW / 2, FH / 2 + 25);
  pop();
}

function updateHUDStats() {
  const textNow = 'Score ' + score + ', best ' + highScore + ', shield ' + (shieldActive ? 'ready' : 'used');
  if (textNow === lastStatus) return;
  lastStatus = textNow;
  const el = document.getElementById('pp-status');
  if (el) el.textContent = textNow;
}

function setButton(id, iconName, label) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.innerHTML = '<i data-lucide="' + iconName + '" class="lucide-icon"></i><span>' + label + '</span>';
  Lab.paintIcons();
}

// ==========================================
// 9. GAME CONTROLS
// ==========================================

function selectDifficulty(level) {
  if (!DIFFICULTY_CONFIG[level]) return;
  currentDifficulty = level;
  document.querySelectorAll('[data-level]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-level') === level);
  });
  highScore = parseInt(localStorage.getItem('ar_pingpong_highscore_' + currentDifficulty), 10) || 0;
  // Ball speed and size belong to the level, so a change mid-game starts a new game.
  if (isGameActive) resetGame();
}

function startGameFromLanding() {
  isGameActive = true;
  isPaused = false;
  setButton('reset-btn', 'rotate-ccw', 'Restart');
  resetGame();
}

function togglePause() {
  if (!isGameActive || gameOver) return;
  isPaused = !isPaused;
  setButton('pause-btn', isPaused ? 'play' : 'pause', isPaused ? 'Resume' : 'Pause');
  // Coming back from a pause gets the 3, 2, 1 again.
  if (!isPaused) startCountdown();
}

function resetGame() {
  const config = DIFFICULTY_CONFIG[currentDifficulty];
  balls = [{
    x: FW / 2,
    y: 90,
    vx: random(-2.5, 2.5),
    vy: config.initialVy,
    r: config.ballRadius,
    gravity: config.gravity
  }];

  score = 0;
  gameOver = false;
  isPaused = false;
  shieldActive = true;
  slowMoTimer = 0;
  floatingPowerUps = [];
  particles = [];
  setButton('pause-btn', 'pause', 'Pause');
  startCountdown();
}

function handleGameOver() {
  gameOver = true;
  gameOverAt = millis();
  playGameOverSound();
}

/** The Start / Restart button. */
function manualReset() {
  if (!isGameActive) startGameFromLanding();
  else resetGame();
}

// ==========================================
// 10. KEYS (F, H, M, P and Esc belong to the engine)
// ==========================================

function keyPressed() {
  if (key === ' ') {
    if (!isGameActive) startGameFromLanding();
    else if (isPaused) togglePause();
    else resetGame();
    return false;
  } else if (keyCode === ENTER) {
    togglePause();
  } else if (key === '1') selectDifficulty('easy');
  else if (key === '2') selectDifficulty('medium');
  else if (key === '3') selectDifficulty('hard');
}

// ==========================================
// 11. SOUND
// ==========================================

function playChordMilestone(scoreValue) {
  const notes = CHORD_PROGRESSIONS[Math.floor((scoreValue / 5) - 1) % CHORD_PROGRESSIONS.length];
  for (const f of notes) Lab.sound.tone(f, 0.35, 'sine', 0.06);
}

function playWallSound() {
  Lab.sound.tone(220, 0.08, 'sine', 0.08);
}

function playGameOverSound() {
  Lab.sound.tone(320, 0.5, 'sawtooth', 0.1, 80);
}
