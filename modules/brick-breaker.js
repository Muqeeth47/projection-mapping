/**
 * BRICK BREAKER — Hand-Controlled Wall Game
 * Your hand is the paddle. Smash all the bricks projected on the wall.
 * Inspired by @buildwbrendan's interactive projection mapping games (Project 5).
 * Technologies: p5.js, Google MediaPipe Hands, 2D Physics
 */

// ==========================================
// GLOBAL STATE
// ==========================================
let videoElement = null;
let mediaPipeHands = null;
let mediaPipeCamera = null;
let detectedHands = [];

// Game state
let gameState = 'playing'; // 'playing', 'paused', 'won', 'lost'
let score = 0;
let lives = 3;
let level = 1;

// Paddle
let paddleX = 0;
let paddleY = 0;
let paddleW = 140;
let paddleH = 18;
let paddleTargetX = 0;

// Ball
let ball = null;

// Bricks
let bricks = [];
const BRICK_ROWS = 5;
const BRICK_COLS = 10;
const BRICK_PADDING = 6;

// Particles
let particles = [];
const MAX_PARTICLES = 100;

// Power-ups
let fallingPowerUps = [];

let audioCtx = null;

// Brick colors per row
const ROW_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'];

// ==========================================
// SETUP
// ==========================================
function setup() {
  let container = document.getElementById('canvas-container');
  let w = container ? container.clientWidth : windowWidth;
  let h = container ? container.clientHeight : windowHeight;
  let canvas = createCanvas(w, h);
  canvas.parent('canvas-container');

  videoElement = document.createElement('video');
  videoElement.setAttribute('playsinline', '');
  videoElement.setAttribute('autoplay', '');
  videoElement.setAttribute('muted', '');
  videoElement.style.display = 'none';
  document.body.appendChild(videoElement);

  initMediaPipe();
  resetGame();
}

function windowResized() {
  let container = document.getElementById('canvas-container');
  if (container) resizeCanvas(container.clientWidth, container.clientHeight);
  else resizeCanvas(windowWidth, windowHeight);
  generateBricks();
}

function initMediaPipe() {
  if (typeof Hands === 'undefined') return;

  mediaPipeHands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
  });

  mediaPipeHands.setOptions({
    maxNumHands: 1,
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
// BRICK GENERATION
// ==========================================
function generateBricks() {
  bricks = [];
  let rows = BRICK_ROWS + Math.min(level - 1, 3);
  let cols = BRICK_COLS;
  let topMargin = 80;
  let sideMargin = 30;
  let brickW = (width - sideMargin * 2 - (cols - 1) * BRICK_PADDING) / cols;
  let brickH = 24;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let hp = r < 2 ? 2 : 1; // top rows take 2 hits
      if (level >= 3 && r === 0) hp = 3;

      bricks.push({
        x: sideMargin + c * (brickW + BRICK_PADDING),
        y: topMargin + r * (brickH + BRICK_PADDING),
        w: brickW,
        h: brickH,
        hp: hp,
        maxHp: hp,
        color: ROW_COLORS[r % ROW_COLORS.length],
        alive: true
      });
    }
  }
}

// ==========================================
// MAIN DRAW LOOP
// ==========================================
function draw() {
  background(15, 15, 26);

  // Faint camera feed
  if (videoElement && videoElement.readyState >= 2) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, 25);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
    pop();
  }

  processHandInput();

  if (gameState === 'playing') {
    updateBall();
    updatePowerUps();
  }

  renderBricks();
  renderBall();
  renderPaddle();
  renderPowerUps();
  updateAndRenderParticles();

  if (gameState === 'won') renderWinOverlay();
  else if (gameState === 'lost') renderLoseOverlay();
  else if (gameState === 'paused') renderPauseOverlay();

  updateHUD();
}

// ==========================================
// HAND INPUT
// ==========================================
function processHandInput() {
  if (detectedHands.length > 0) {
    let lm = detectedHands[0];
    let palm = lm[9];
    paddleTargetX = (1 - palm.x) * width;
    paddleY = Math.min(palm.y * height, height - 40);
  } else if (mouseX > 0) {
    paddleTargetX = mouseX;
    paddleY = height - 50;
  }

  // Smooth paddle movement
  paddleX = lerp(paddleX, paddleTargetX, 0.3);
  paddleY = constrain(paddleY, height * 0.5, height - 30);
}

// ==========================================
// BALL PHYSICS
// ==========================================
function updateBall() {
  if (!ball) return;

  ball.x += ball.vx;
  ball.y += ball.vy;

  // Wall collisions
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

  // Paddle collision
  let pLeft = paddleX - paddleW / 2;
  let pRight = paddleX + paddleW / 2;
  let pTop = paddleY - paddleH / 2;
  let pBottom = paddleY + paddleH / 2;

  if (ball.vy > 0 &&
      ball.y + ball.r > pTop && ball.y - ball.r < pBottom &&
      ball.x > pLeft && ball.x < pRight) {
    ball.y = pTop - ball.r;
    let hitOffset = (ball.x - paddleX) / (paddleW / 2);
    ball.vx = hitOffset * 7;
    ball.vy = -Math.abs(ball.vy);

    let speed = Math.hypot(ball.vx, ball.vy);
    let minSpeed = 5 + level * 0.5;
    if (speed < minSpeed) {
      let scale = minSpeed / speed;
      ball.vx *= scale;
      ball.vy *= scale;
    }

    createSparks(ball.x, ball.y, '#00f0ff', 6);
    playTone(500, 0.08);
  }

  // Brick collisions
  for (let brick of bricks) {
    if (!brick.alive) continue;

    if (ball.x + ball.r > brick.x && ball.x - ball.r < brick.x + brick.w &&
        ball.y + ball.r > brick.y && ball.y - ball.r < brick.y + brick.h) {

      // Determine collision side
      let overlapLeft = (ball.x + ball.r) - brick.x;
      let overlapRight = (brick.x + brick.w) - (ball.x - ball.r);
      let overlapTop = (ball.y + ball.r) - brick.y;
      let overlapBottom = (brick.y + brick.h) - (ball.y - ball.r);

      let minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
      if (minOverlap === overlapTop || minOverlap === overlapBottom) ball.vy *= -1;
      else ball.vx *= -1;

      brick.hp--;
      if (brick.hp <= 0) {
        brick.alive = false;
        score += 10 * level;
        createSparks(brick.x + brick.w / 2, brick.y + brick.h / 2, brick.color, 10);
        playBrickBreakSound();

        // Random power-up drop
        if (random() < 0.15) {
          let types = ['wide', 'speed', 'life'];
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

      break; // one collision per frame
    }
  }

  // Ball lost
  if (ball.y - ball.r > height) {
    lives--;
    if (lives <= 0) {
      gameState = 'lost';
      playGameOverSound();
    } else {
      spawnBall();
      playTone(200, 0.2);
    }
  }

  // Check win
  if (bricks.every(b => !b.alive)) {
    level++;
    gameState = 'won';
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
function updatePowerUps() {
  for (let i = fallingPowerUps.length - 1; i >= 0; i--) {
    let pu = fallingPowerUps[i];
    pu.y += pu.vy;

    // Paddle catch
    if (pu.y > paddleY - paddleH && pu.y < paddleY + paddleH &&
        pu.x > paddleX - paddleW / 2 && pu.x < paddleX + paddleW / 2) {
      if (pu.type === 'wide') paddleW = Math.min(paddleW + 30, 220);
      else if (pu.type === 'speed') { ball.vx *= 0.8; ball.vy *= 0.8; }
      else if (pu.type === 'life') lives = Math.min(lives + 1, 5);
      createSparks(pu.x, pu.y, '#10b981', 8);
      playTone(880, 0.12);
      fallingPowerUps.splice(i, 1);
      continue;
    }

    if (pu.y > height + 20) {
      fallingPowerUps.splice(i, 1);
    }
  }
}

function renderPowerUps() {
  push();
  for (let pu of fallingPowerUps) {
    let col = pu.type === 'wide' ? '#3b82f6' : pu.type === 'speed' ? '#f59e0b' : '#10b981';
    fill(col);
    stroke(255);
    strokeWeight(1.5);
    circle(pu.x, pu.y, 20);

    fill(255);
    noStroke();
    textAlign(CENTER, CENTER);
    textFont('JetBrains Mono');
    textSize(9);
    let label = pu.type === 'wide' ? 'W' : pu.type === 'speed' ? 'S' : '+1';
    text(label, pu.x, pu.y);
  }
  pop();
}

// ==========================================
// RENDERING
// ==========================================
function renderBricks() {
  push();
  for (let brick of bricks) {
    if (!brick.alive) continue;

    let alpha = brick.hp < brick.maxHp ? 0.6 : 1.0;
    let c = color(brick.color);

    // Glow
    drawingContext.shadowColor = brick.color;
    drawingContext.shadowBlur = 8;

    fill(red(c), green(c), blue(c), alpha * 255 * 0.4);
    stroke(red(c), green(c), blue(c), alpha * 255);
    strokeWeight(1.5);
    rect(brick.x, brick.y, brick.w, brick.h, 4);

    drawingContext.shadowBlur = 0;

    // Crack indicator for multi-hp bricks
    if (brick.hp < brick.maxHp && brick.hp > 0) {
      stroke(255, 255, 255, 80);
      strokeWeight(1);
      let cx = brick.x + brick.w / 2;
      let cy = brick.y + brick.h / 2;
      line(cx - 8, cy - 4, cx + 5, cy + 4);
      line(cx + 5, cy + 4, cx - 3, cy + 8);
    }
  }
  pop();
}

function renderBall() {
  if (!ball) return;
  push();
  drawingContext.shadowColor = '#00f0ff';
  drawingContext.shadowBlur = 15;

  fill(0, 240, 255, 60);
  noStroke();
  circle(ball.x, ball.y, ball.r * 2 + 10);

  fill(255);
  stroke(0, 240, 255);
  strokeWeight(2);
  circle(ball.x, ball.y, ball.r * 2);

  drawingContext.shadowBlur = 0;
  pop();
}

function renderPaddle() {
  push();
  drawingContext.shadowColor = '#00f0ff';
  drawingContext.shadowBlur = 12;

  fill(0, 240, 255, 40);
  noStroke();
  rectMode(CENTER);
  rect(paddleX, paddleY, paddleW + 8, paddleH + 8, 10);

  fill(255, 255, 255, 230);
  stroke(0, 240, 255);
  strokeWeight(2);
  rect(paddleX, paddleY, paddleW, paddleH, 8);

  drawingContext.shadowBlur = 0;
  pop();

  // Hand indicator
  if (detectedHands.length > 0) {
    push();
    noFill();
    stroke(0, 240, 255, 60);
    strokeWeight(1);
    circle(paddleX, paddleY, 50);
    pop();
  }
}

// ==========================================
// PARTICLES
// ==========================================
function createSparks(x, y, hexColor, count) {
  for (let i = 0; i < count; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    let angle = random(TWO_PI);
    let speed = random(2, 6);
    particles.push({
      x: x, y: y,
      vx: cos(angle) * speed, vy: sin(angle) * speed,
      life: 1.0, decay: random(0.03, 0.07),
      size: random(3, 6), color: hexColor
    });
  }
}

function updateAndRenderParticles() {
  push();
  noStroke();
  for (let i = particles.length - 1; i >= 0; i--) {
    let p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.1;
    p.life -= p.decay;

    if (p.life <= 0) {
      particles.splice(i, 1);
    } else {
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
  fill(15, 15, 26, 220);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(16, 185, 129);
  textSize(48);
  text('Level ' + (level - 1) + ' Clear!', width / 2, height / 2 - 30);

  textFont('JetBrains Mono');
  fill(255);
  textSize(16);
  text('Press Space for Level ' + level, width / 2, height / 2 + 30);
  pop();
}

function renderLoseOverlay() {
  push();
  fill(15, 15, 26, 220);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(239, 68, 68);
  textSize(48);
  text('Game Over', width / 2, height / 2 - 30);

  textFont('JetBrains Mono');
  fill(255);
  textSize(18);
  text('Score: ' + score, width / 2, height / 2 + 20);

  fill(148, 163, 184);
  textSize(13);
  text('Press Space to restart', width / 2, height / 2 + 55);
  pop();
}

function renderPauseOverlay() {
  push();
  fill(15, 15, 26, 180);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(0, 240, 255);
  textSize(44);
  text('Paused', width / 2, height / 2);
  pop();
}

// ==========================================
// GAME CONTROLS
// ==========================================
function resetGame() {
  initAudio();
  score = 0;
  lives = 3;
  level = 1;
  paddleW = 140;
  gameState = 'playing';
  fallingPowerUps = [];
  particles = [];
  generateBricks();
  spawnBall();
  updateHUD();
}

function nextLevel() {
  gameState = 'playing';
  paddleW = Math.max(paddleW - 10, 100);
  fallingPowerUps = [];
  generateBricks();
  spawnBall();
}

function togglePause() {
  if (gameState === 'playing') gameState = 'paused';
  else if (gameState === 'paused') gameState = 'playing';

  let label = document.getElementById('pause-label');
  if (label) label.innerText = gameState === 'paused' ? 'Resume' : 'Pause';
}

function toggleFullscreen() {
  let fs = fullscreen();
  fullscreen(!fs);
}

function keyPressed() {
  initAudio();
  if (key === ' ') {
    if (gameState === 'won') nextLevel();
    else if (gameState === 'lost') resetGame();
    else togglePause();
  } else if (key === 'p' || key === 'P') togglePause();
  else if (key === 'f' || key === 'F') toggleFullscreen();
  else if (key === 'r' || key === 'R') resetGame();
}

function mousePressed() { initAudio(); }

// ==========================================
// HUD
// ==========================================
function updateHUD() {
  let scoreElem = document.getElementById('score-display');
  let levelElem = document.getElementById('level-display');
  let livesElem = document.getElementById('lives-display');
  let bricksElem = document.getElementById('bricks-display');

  if (scoreElem) scoreElem.innerText = score;
  if (levelElem) levelElem.innerText = level;
  if (livesElem) livesElem.innerText = lives;
  if (bricksElem) bricksElem.innerText = bricks.filter(b => b.alive).length;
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

function playBrickBreakSound() {
  let freq = 600 + random(200);
  playTone(freq, 0.08);
}

function playWinSound() {
  if (!audioCtx) return;
  [523, 659, 784, 1047].forEach((f, i) => {
    setTimeout(() => playTone(f, 0.2), i * 100);
  });
}

function playGameOverSound() {
  if (!audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(80, audioCtx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.5);
  } catch (e) {}
}
