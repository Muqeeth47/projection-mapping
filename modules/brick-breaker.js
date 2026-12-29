/**
 * BRICK BREAKER: your hand is the paddle. Break every brick on the wall.
 *
 *   Move a hand   the paddle follows your palm, side to side and up and down in the lower half
 *   Pinch         goes to the next level, or starts again after the last life
 *
 * Camera, tracking, mouse fallback and sound come from the shared engine (core/lab-core.js).
 * Inspired by @buildwbrendan's projection mapping games.
 */

// ==========================================
// STATE
// ==========================================
let gameState = 'playing'; // 'playing', 'paused', 'won', 'lost'
let stateAt = 0;           // when the state last changed, so a held pinch cannot skip a screen
let score = 0;
let lives = 3;
let level = 1;

let paddleX = 0;
let paddleY = 0;
let paddleW = 140;
let paddleH = 18;
let paddleTargetX = 0;
let handOnPaddle = false;

let ball = null;
let ballGlow = null;

let bricks = [];
const BRICK_ROWS = 5;
const BRICK_COLS = 10;
const BRICK_PADDING = 6;

let particles = [];
const MAX_PARTICLES = 100;

let fallingPowerUps = [];
let lastStatus = '';

const ROW_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'];

// ==========================================
// SETUP
// ==========================================
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 1 });

  ballGlow = Lab.fx.radialSprite(96, [[0, 'rgba(0,240,255,0.55)'], [0.5, 'rgba(0,240,255,0.18)'], [1, 'rgba(0,240,255,0)']]);
  paddleX = paddleTargetX = width / 2;
  paddleY = height - 50;
  resetGame();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  // Lay the bricks out again for the new width, keeping which ones are broken.
  const old = bricks;
  generateBricks();
  if (old.length === bricks.length) {
    for (let i = 0; i < bricks.length; i++) { bricks[i].hp = old[i].hp; bricks[i].alive = old[i].alive; }
  }
}

// ==========================================
// BRICKS
// ==========================================
function generateBricks() {
  bricks = [];
  const rows = BRICK_ROWS + Math.min(level - 1, 3);
  const cols = BRICK_COLS;
  const topMargin = 80;
  const sideMargin = 30;
  const brickW = (width - sideMargin * 2 - (cols - 1) * BRICK_PADDING) / cols;
  const brickH = 24;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let hp = r < 2 ? 2 : 1; // the top rows take two hits
      if (level >= 3 && r === 0) hp = 3;

      const col = color(ROW_COLORS[r % ROW_COLORS.length]);
      bricks.push({
        x: sideMargin + c * (brickW + BRICK_PADDING),
        y: topMargin + r * (brickH + BRICK_PADDING),
        w: brickW,
        h: brickH,
        hp: hp,
        maxHp: hp,
        color: ROW_COLORS[r % ROW_COLORS.length],
        rgb: [red(col), green(col), blue(col)],
        alive: true
      });
    }
  }
}

// ==========================================
// DRAW LOOP
// ==========================================
function draw() {
  background(0);
  Lab.update(width, height);

  // Speeds were tuned per frame at 60 fps; `step` keeps them the same on slower machines.
  const step = Math.min(deltaTime / 16.667, 2);

  processHandInput();

  if (gameState === 'playing') {
    updateBall(step);
    updatePowerUps(step);
  }

  renderBricks();
  renderBall();
  renderPaddle();
  renderPowerUps();
  updateAndRenderParticles(step);
  renderScore();

  if (gameState === 'won') renderWinOverlay();
  else if (gameState === 'lost') renderLoseOverlay();
  else if (gameState === 'paused') renderPauseOverlay();

  updateHUD();
}

// ==========================================
// HAND INPUT
// ==========================================
function processHandInput() {
  const hand = Lab.hands[0];
  handOnPaddle = !!hand && !hand.mouse;

  if (hand) {
    if (hand.mouse) {
      paddleTargetX = Lab.pointer.x;
      paddleY = height - 50;
    } else {
      paddleTargetX = hand.pts[9].x;
      paddleY = Math.min(hand.pts[9].y, height - 40);
    }

    // A pinch moves on from the end-of-level and game-over screens.
    if (hand.pinchStart && millis() - stateAt > 800) {
      if (gameState === 'won') nextLevel();
      else if (gameState === 'lost') resetGame();
    }
  }

  paddleX = lerp(paddleX, paddleTargetX, 0.3);
  paddleY = constrain(paddleY, height * 0.5, height - 30);
}

// ==========================================
// BALL PHYSICS
// ==========================================
function updateBall(step) {
  if (!ball) return;

  ball.x += ball.vx * step;
  ball.y += ball.vy * step;

  if (ball.x - ball.r < 0) {
    ball.x = ball.r;
    ball.vx = Math.abs(ball.vx);
    playTone(300, 0.05);
  }
  if (ball.x + ball.r > width) {
    ball.x = width - ball.r;
    ball.vx = -Math.abs(ball.vx);
    playTone(300, 0.05);
  }
  if (ball.y - ball.r < 0) {
    ball.y = ball.r;
    ball.vy = Math.abs(ball.vy);
    playTone(300, 0.05);
  }

  // Paddle
  const pLeft = paddleX - paddleW / 2;
  const pRight = paddleX + paddleW / 2;
  const pTop = paddleY - paddleH / 2;
  const pBottom = paddleY + paddleH / 2;

  if (ball.vy > 0 &&
      ball.y + ball.r > pTop && ball.y - ball.r < pBottom &&
      ball.x > pLeft && ball.x < pRight) {
    ball.y = pTop - ball.r;
    const hitOffset = (ball.x - paddleX) / (paddleW / 2);
    ball.vx = hitOffset * 7;
    ball.vy = -Math.abs(ball.vy);

    const speed = Math.hypot(ball.vx, ball.vy);
    const minSpeed = 5 + level * 0.5;
    if (speed < minSpeed) {
      const k = minSpeed / speed;
      ball.vx *= k;
      ball.vy *= k;
    }

    createSparks(ball.x, ball.y, 6);
    playTone(500, 0.08);
  }

  // Bricks
  for (const brick of bricks) {
    if (!brick.alive) continue;

    if (ball.x + ball.r > brick.x && ball.x - ball.r < brick.x + brick.w &&
        ball.y + ball.r > brick.y && ball.y - ball.r < brick.y + brick.h) {

      // Bounce off whichever side the ball overlaps least.
      const overlapLeft = (ball.x + ball.r) - brick.x;
      const overlapRight = (brick.x + brick.w) - (ball.x - ball.r);
      const overlapTop = (ball.y + ball.r) - brick.y;
      const overlapBottom = (brick.y + brick.h) - (ball.y - ball.r);

      const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
      if (minOverlap === overlapTop || minOverlap === overlapBottom) ball.vy *= -1;
      else ball.vx *= -1;

      brick.hp--;
      if (brick.hp <= 0) {
        brick.alive = false;
        score += 10 * level;
        createSparks(brick.x + brick.w / 2, brick.y + brick.h / 2, 10);
        playBrickBreakSound();

        // Some bricks drop a power-up.
        if (random() < 0.15) {
          const types = ['wide', 'speed', 'life'];
          fallingPowerUps.push({
            x: brick.x + brick.w / 2,
            y: brick.y + brick.h / 2,
            type: types[Math.floor(random(types.length))],
            vy: 2
          });
        }
      } else {
        playTone(400, 0.05);
      }

      break; // one brick a frame
    }
  }

  // Ball lost
  if (ball.y - ball.r > height) {
    lives--;
    if (lives <= 0) {
      setState('lost');
      playGameOverSound();
    } else {
      spawnBall();
      playTone(200, 0.2);
    }
  }

  // Level cleared
  if (gameState === 'playing' && bricks.every(b => !b.alive)) {
    level++;
    setState('won');
    playWinSound();
  }
}

function spawnBall() {
  ball = {
    x: width / 2,
    y: height * 0.6,
    r: 10,
    vx: random(-3, 3),
    vy: -(5 + level * 0.5)
  };
}

// ==========================================
// POWER-UPS
// ==========================================
function updatePowerUps(step) {
  for (let i = fallingPowerUps.length - 1; i >= 0; i--) {
    const pu = fallingPowerUps[i];
    pu.y += pu.vy * step;

    // Caught by the paddle
    if (pu.y > paddleY - paddleH && pu.y < paddleY + paddleH &&
        pu.x > paddleX - paddleW / 2 && pu.x < paddleX + paddleW / 2) {
      if (pu.type === 'wide') paddleW = Math.min(paddleW + 30, 220);
      else if (pu.type === 'speed') { if (ball) { ball.vx *= 0.8; ball.vy *= 0.8; } }
      else if (pu.type === 'life') lives = Math.min(lives + 1, 5);
      createSparks(pu.x, pu.y, 8);
      playTone(880, 0.12);
      fallingPowerUps.splice(i, 1);
      continue;
    }

    if (pu.y > height + 20) fallingPowerUps.splice(i, 1);
  }
}

function renderPowerUps() {
  push();
  for (const pu of fallingPowerUps) {
    const col = pu.type === 'wide' ? '#3b82f6' : pu.type === 'speed' ? '#f59e0b' : '#10b981';
    fill(col);
    stroke(255);
    strokeWeight(1.5);
    circle(pu.x, pu.y, 20);

    fill(255);
    noStroke();
    textAlign(CENTER, CENTER);
    textFont('Familjen Grotesk');
    textStyle(BOLD);
    textSize(10);
    text(pu.type === 'wide' ? 'W' : pu.type === 'speed' ? 'S' : '+1', pu.x, pu.y);
  }
  pop();
}

// ==========================================
// RENDERING
// ==========================================
function renderBricks() {
  push();
  for (const brick of bricks) {
    if (!brick.alive) continue;

    const alpha = brick.hp < brick.maxHp ? 0.6 : 1.0;
    const [r, g, b] = brick.rgb;

    // Soft halo: a wider, fainter outline instead of a blur.
    noFill();
    stroke(r, g, b, alpha * 60);
    strokeWeight(6);
    rect(brick.x, brick.y, brick.w, brick.h, 4);

    fill(r, g, b, alpha * 255 * 0.4);
    stroke(r, g, b, alpha * 255);
    strokeWeight(1.5);
    rect(brick.x, brick.y, brick.w, brick.h, 4);

    // A crack on bricks that have taken a hit
    if (brick.hp < brick.maxHp && brick.hp > 0) {
      stroke(255, 255, 255, 80);
      strokeWeight(1);
      const cx = brick.x + brick.w / 2;
      const cy = brick.y + brick.h / 2;
      line(cx - 8, cy - 4, cx + 5, cy + 4);
      line(cx + 5, cy + 4, cx - 3, cy + 8);
    }
  }
  pop();
}

function renderBall() {
  if (!ball) return;
  const ctx = drawingContext;
  const glowR = ball.r * 3.2;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(ballGlow, ball.x - glowR, ball.y - glowR, glowR * 2, glowR * 2);
  ctx.globalCompositeOperation = 'source-over';

  push();
  fill(255);
  stroke(0, 240, 255);
  strokeWeight(2);
  circle(ball.x, ball.y, ball.r * 2);
  pop();
}

function renderPaddle() {
  push();
  rectMode(CENTER);
  noStroke();
  fill(0, 240, 255, 22);
  rect(paddleX, paddleY, paddleW + 20, paddleH + 20, 16);
  fill(0, 240, 255, 45);
  rect(paddleX, paddleY, paddleW + 8, paddleH + 8, 10);

  fill(255, 255, 255, 230);
  stroke(0, 240, 255);
  strokeWeight(2);
  rect(paddleX, paddleY, paddleW, paddleH, 8);
  pop();

  // A ring shows that a hand is holding the paddle
  if (handOnPaddle) {
    push();
    noFill();
    stroke(0, 240, 255, 70);
    strokeWeight(1);
    circle(paddleX, paddleY, 50);
    pop();
  }
}

function renderScore() {
  push();
  noStroke();
  fill(255);
  textFont('Fredoka');
  textSize(Math.max(18, height * 0.03));
  textAlign(LEFT, BOTTOM);
  text('Score ' + score + '   Lives ' + lives + '   Level ' + (gameState === 'won' ? level - 1 : level), 20, height - 16);
  pop();
}

// ==========================================
// PARTICLES
// ==========================================
function createSparks(x, y, count) {
  for (let i = 0; i < count; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    const angle = random(TWO_PI);
    const speed = random(2, 6);
    particles.push({
      x: x, y: y,
      vx: cos(angle) * speed, vy: sin(angle) * speed,
      life: 1.0, decay: random(0.03, 0.07),
      size: random(3, 6)
    });
  }
}

function updateAndRenderParticles(step) {
  push();
  noStroke();
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.vy += 0.1 * step;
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
// OVERLAYS
// ==========================================
function renderWinOverlay() {
  push();
  noStroke();
  fill(0, 215);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(16, 185, 129);
  textSize(48);
  text('Level ' + (level - 1) + ' clear', width / 2, height / 2 - 30);

  textFont('Familjen Grotesk');
  fill(255);
  textSize(18);
  text('Pinch or press Space for level ' + level, width / 2, height / 2 + 30);
  pop();
}

function renderLoseOverlay() {
  push();
  noStroke();
  fill(0, 215);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(239, 68, 68);
  textSize(48);
  text('Game over', width / 2, height / 2 - 30);

  textFont('Familjen Grotesk');
  fill(255);
  textSize(20);
  text('Score ' + score, width / 2, height / 2 + 20);

  fill(190);
  textSize(15);
  text('Pinch or press Space to play again', width / 2, height / 2 + 55);
  pop();
}

function renderPauseOverlay() {
  push();
  noStroke();
  fill(0, 180);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(0, 240, 255);
  textSize(44);
  text('Paused', width / 2, height / 2);

  textFont('Familjen Grotesk');
  fill(255);
  textSize(16);
  text('Press Space or Enter to carry on', width / 2, height / 2 + 44);
  pop();
}

// ==========================================
// GAME CONTROLS
// ==========================================
function setState(next) {
  gameState = next;
  stateAt = millis();
  const label = document.getElementById('pause-label');
  if (label) label.textContent = gameState === 'paused' ? 'Resume' : 'Pause';
}

function resetGame() {
  score = 0;
  lives = 3;
  level = 1;
  paddleW = 140;
  setState('playing');
  fallingPowerUps = [];
  particles = [];
  generateBricks();
  spawnBall();
  updateHUD();
}

function nextLevel() {
  setState('playing');
  paddleW = Math.max(paddleW - 10, 100);
  fallingPowerUps = [];
  generateBricks();
  spawnBall();
}

function togglePause() {
  if (gameState === 'playing') setState('paused');
  else if (gameState === 'paused') setState('playing');
}

// F, H, M, P and Esc belong to the engine, so pause is Space or Enter.
function keyPressed() {
  if (key === ' ') {
    if (gameState === 'won') nextLevel();
    else if (gameState === 'lost') resetGame();
    else togglePause();
    return false;
  } else if (keyCode === ENTER) togglePause();
  else if (key === 'r' || key === 'R') resetGame();
}

// ==========================================
// STATUS BADGE
// ==========================================
function updateHUD() {
  let left = 0;
  for (const b of bricks) if (b.alive) left++;
  const textNow = 'Score ' + score + ', level ' + (gameState === 'won' ? level - 1 : level) + ', lives ' + lives + ', bricks left ' + left;
  if (textNow === lastStatus) return;
  lastStatus = textNow;
  const el = document.getElementById('bb-status');
  if (el) el.textContent = textNow;
}

// ==========================================
// SOUND
// ==========================================
function playTone(freq, dur) {
  Lab.sound.tone(freq, dur, 'sine', 0.08);
}

function playBrickBreakSound() {
  playTone(600 + random(200), 0.08);
}

function playWinSound() {
  [523, 659, 784, 1047].forEach((f, i) => {
    setTimeout(() => playTone(f, 0.2), i * 100);
  });
}

function playGameOverSound() {
  Lab.sound.tone(300, 0.5, 'sawtooth', 0.1, 80);
}
