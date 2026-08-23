/**
 * AR KEEP-UP PING PONG - DIRECT MEDIAPIPE AI ENGINE
 * Technologies: p5.js, Google MediaPipe Hands, Web Audio API
 */

// ==========================================
// GLOBAL STATE & SYSTEM VARIABLES
// ==========================================
let videoElement = null;      // Native HTML5 video element for MediaPipe camera feed
let mediaPipeCamera = null;   // MediaPipe Camera instance
let mediaPipeHands = null;    // MediaPipe Hands model instance
let detectedHands = [];       // Real-time detected hand landmarks
let isModelLoaded = false;    // Model loaded flag

// Game & Countdown States
let isGameActive = false;     // Playing vs Landing Screen
let isPaused = false;         // Pause state
let gameOver = false;         // Game state flag
let countdownNumber = 0;      // 3, 2, 1, 0 (0 = game in motion)
let countdownTimer = 0;       // Frame counter
let countdownPulse = 0;       // Scale pulse

// Balls (Strict limit: max 2 balls)
let balls = [];
const MAX_BALLS = 2;

let score = 0;                // Score count
let highScore = 0;            // Saved maximum score
let audioEnabled = true;      // Sound toggle

// Power-Ups State
let shieldActive = true;      // Floor safety net
let slowMoTimer = 0;          // Slow-motion frame countdown
let floatingPowerUps = [];    // Collectible power-up bubbles (Max 1 on screen)

// Hitbox & Particles
let particles = [];
const MAX_PARTICLES = 36;

let audioCtx = null;          // Web Audio API context

// Difficulty profiles
const DIFFICULTY_CONFIG = {
  easy: {
    name: "EASY",
    initialVy: 4.8,
    gravity: 0.16,
    hitMultiplier: 1.08,
    maxVy: -14,
    maxVx: 11,
    ballRadius: 19,
    color: "#10b981"
  },
  medium: {
    name: "MEDIUM",
    initialVy: 6.0,
    gravity: 0.20,
    hitMultiplier: 1.12,
    maxVy: -16,
    maxVx: 13,
    ballRadius: 18,
    color: "#0284c7"
  },
  hard: {
    name: "HARD",
    initialVy: 7.5,
    gravity: 0.26,
    hitMultiplier: 1.15,
    maxVy: -19,
    maxVx: 15,
    ballRadius: 16,
    color: "#e11d48"
  }
};

let currentDifficulty = "easy";

// Hand skeleton connections for the green tracking lines
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17]             // Palm base
];

// Paddle Landmark Indices (MediaPipe landmarks):
// 4: Thumb tip, 8: Index tip, 12: Middle tip, 16: Ring tip, 20: Pinky tip, 0: Wrist, 9: Palm center, 5: Index knuckle, 17: Pinky knuckle
const PADDLE_LANDMARK_INDICES = [0, 4, 5, 8, 9, 12, 16, 17, 20];

// Musical chords for milestones
const CHORD_PROGRESSIONS = [
  [523.25, 659.25, 783.99], // C5, E5, G5
  [587.33, 698.46, 880.00], // D5, F5, A5
  [659.25, 783.99, 987.77], // E5, G5, B5
  [698.46, 880.00, 1046.50],// F5, A5, C6
  [783.99, 987.77, 1174.66],// G5, B5, D6
  [880.00, 1046.50, 1318.51]// A5, C6, E6
];

// ==========================================
// 1. LIFECYCLE & MEDIAPIPE INITIALIZATION
// ==========================================

function setup() {
  let canvas = createCanvas(640, 480);
  canvas.parent('game-container');

  let savedScore = localStorage.getItem('ar_pingpong_highscore_' + currentDifficulty);
  if (savedScore) {
    highScore = parseInt(savedScore, 10) || 0;
  }
  updateHUDStats();

  videoElement = document.createElement('video');
  videoElement.setAttribute('playsinline', '');
  videoElement.setAttribute('autoplay', '');
  videoElement.setAttribute('muted', '');
  videoElement.style.display = 'none';
  document.body.appendChild(videoElement);

  initMediaPipeHands();
}

function initMediaPipeHands() {
  if (typeof Hands === 'undefined') {
    return;
  }

  mediaPipeHands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
  });

  mediaPipeHands.setOptions({
    maxNumHands: 2,
    modelComplexity: 0,
    minDetectionConfidence: 0.45,
    minTrackingConfidence: 0.45
  });

  mediaPipeHands.onResults((results) => {
    isModelLoaded = true;
    detectedHands = results.multiHandLandmarks || [];

    let overlay = document.getElementById('loading-overlay');
    if (overlay && !overlay.classList.contains('hidden')) {
      overlay.classList.add('hidden');
    }
  });

  if (typeof Camera !== 'undefined') {
    mediaPipeCamera = new Camera(videoElement, {
      onFrame: async () => {
        if (mediaPipeHands && videoElement.videoWidth > 0) {
          await mediaPipeHands.send({ image: videoElement });
        }
      },
      width: 640,
      height: 480
    });
    mediaPipeCamera.start().catch(() => {});
  }
}

// ==========================================
// 2. CORE GAME LOOP (DRAW)
// ==========================================

function draw() {
  // A. VIDEO LAYER (Mirrored)
  push();
  translate(width, 0);
  scale(-1, 1);

  if (videoElement && videoElement.readyState >= 2) {
    tint(255, 235);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
  } else {
    background(241, 245, 249);
  }

  fill(255, 255, 255, 18);
  noStroke();
  rect(0, 0, width, height);

  if (!isGameActive || !isModelLoaded) {
    pop();
    if (isGameActive && !isModelLoaded) drawHUD();
    return;
  }

  // B. COMPUTER VISION & SKELETON
  processHandCollisions();

  // C. PHYSICS
  if (!gameOver && !isPaused && countdownNumber === 0) {
    updatePowerUpsAndSpawns();
    updateBallsPhysics();
  }

  // D. RENDERING
  drawSafetyShield();
  updateAndDrawParticles();
  drawFloatingPowerUps();
  drawGlowingBalls();

  pop(); // End mirrored transform

  // E. COUNTDOWN & PAUSE
  if (countdownNumber > 0) {
    handleCountdownStep();
  } else if (isPaused) {
    drawPauseOverlay();
  }

  // F. HUD
  drawHUD();

  if (frameCount % 10 === 0) {
    let fpsElem = document.getElementById('fps-display');
    if (fpsElem) fpsElem.innerText = Math.round(frameRate());
  }
}

// ==========================================
// 3. PRECISE TIMESTAMP-BASED 3-2-1 COUNTDOWN ENGINE
// ==========================================

let countdownStartTime = 0;
const COUNT_STEP_MS = 650; // Exactly 650ms per number (Total countdown = 1.95s flat!)

function startCountdown() {
  countdownNumber = 3;
  countdownStartTime = performance.now();
  countdownPulse = 1.5;
  playSynthTone(440, "sine", 0.08);
}

function handleCountdownStep() {
  let elapsed = performance.now() - countdownStartTime;
  
  // Calculate current number precisely from real elapsed clock time
  if (elapsed < COUNT_STEP_MS) {
    if (countdownNumber !== 3) {
      countdownNumber = 3;
      countdownPulse = 1.5;
      playSynthTone(440, "sine", 0.08);
    }
  } else if (elapsed < COUNT_STEP_MS * 2) {
    if (countdownNumber !== 2) {
      countdownNumber = 2;
      countdownPulse = 1.5;
      playSynthTone(550, "sine", 0.08);
    }
  } else if (elapsed < COUNT_STEP_MS * 3) {
    if (countdownNumber !== 1) {
      countdownNumber = 1;
      countdownPulse = 1.5;
      playSynthTone(660, "sine", 0.08);
    }
  } else {
    // Countdown complete!
    if (countdownNumber !== 0) {
      countdownNumber = 0;
      playSynthTone(880, "triangle", 0.15);
    }
    return;
  }

  // Smooth visual scale pulse
  countdownPulse = lerp(countdownPulse, 1.0, 0.18);

  push();
  textAlign(CENTER, CENTER);
  textFont('Fredoka');

  fill(15, 23, 42, 40);
  rect(0, 0, width, height);

  let displayText = countdownNumber;
  let textColor = countdownNumber === 1 ? [225, 29, 72] : [16, 185, 129];

  fill(textColor[0], textColor[1], textColor[2], 50);
  textSize(84 * countdownPulse + 10);
  text(displayText, width / 2, height / 2);

  fill(textColor[0], textColor[1], textColor[2]);
  textSize(84 * countdownPulse);
  text(displayText, width / 2, height / 2);

  textFont('JetBrains Mono');
  fill(15, 23, 42);
  textSize(14);
  text("GET READY!", width / 2, height / 2 + 65);
  pop();
}

// ==========================================
// 4. COMPUTER VISION: GREEN SKELETON & TWO-HAND PASSING
// ==========================================

function processHandCollisions() {
  // Mobile / Mouse touch paddle fallback
  if (mouseIsPressed && (!detectedHands || detectedHands.length === 0)) {
    let touchNode = { x: width - mouseX, y: mouseY };
    checkNodeCollisions(touchNode, 32, true, false, 0);
    push();
    fill(16, 185, 129, 40);
    stroke(16, 185, 129, 180);
    strokeWeight(2);
    circle(touchNode.x, touchNode.y, 64);
    pop();
  }

  if (!detectedHands || detectedHands.length === 0) return;

  // Detect Two-Hand Smash (both hands close together)
  let isTwoHandSmash = false;
  if (detectedHands.length >= 2) {
    let h1 = detectedHands[0];
    let h2 = detectedHands[1];
    if (h1 && h2 && h1[9] && h2[9]) {
      let yDiff = Math.abs(h1[9].y - h2[9].y) * height;
      let xDist = Math.abs(h1[9].x - h2[9].x) * width;
      if (yDiff < 80 && xDist < 200) {
        isTwoHandSmash = true;
      }
    }
  }

  for (let i = 0; i < detectedHands.length; i++) {
    let landmarks = detectedHands[i];
    if (!landmarks || landmarks.length === 0) continue;

    let points = [];
    for (let k = 0; k < landmarks.length; k++) {
      points.push({
        x: landmarks[k].x * width,
        y: landmarks[k].y * height
      });
    }

    let palmCenter = points[9] || points[0];

    // 1. Draw Vibrant Glowing Green Hand Skeleton Lines
    push();
    stroke(16, 185, 129, 190); // Neon Green
    strokeWeight(2.5);
    for (let c = 0; c < HAND_CONNECTIONS.length; c++) {
      let [idxA, idxB] = HAND_CONNECTIONS[c];
      let ptA = points[idxA];
      let ptB = points[idxB];
      if (ptA && ptB) {
        line(ptA.x, ptA.y, ptB.x, ptB.y);
      }
    }

    // Draw glowing green landmark joint points
    fill(16, 185, 129, 220);
    stroke(255, 255, 255, 240);
    strokeWeight(1.5);
    for (let k = 0; k < points.length; k++) {
      let pt = points[k];
      let isTip = (k === 4 || k === 8 || k === 12 || k === 16 || k === 20);
      circle(pt.x, pt.y, isTip ? 12 : 8);
    }

    // Palm Center Indicator
    fill(16, 185, 129, 100);
    noStroke();
    circle(palmCenter.x, palmCenter.y, 34);
    fill(255, 255, 255, 220);
    circle(palmCenter.x, palmCenter.y, 8);
    pop();

    // 2. Process Hitboxes for Two-Hand Bouncing & Omni-Directional Passing
    checkNodeCollisions(palmCenter, 34, false, isTwoHandSmash, i);

    for (let k = 0; k < points.length; k++) {
      let pt = points[k];
      let isTip = (k === 4 || k === 8 || k === 12 || k === 16 || k === 20);
      let hitRadius = isTip ? 22 : 18;
      checkNodeCollisions(pt, hitRadius, isTip, isTwoHandSmash, i);
    }
  }
}

function checkNodeCollisions(contactNode, nodeRadius, isFingertip, isTwoHandSmash, handIndex) {
  if (isGameActive && !gameOver && !isPaused && countdownNumber === 0) {
    for (let b = 0; b < balls.length; b++) {
      let bObj = balls[b];
      let d = dist(bObj.x, bObj.y, contactNode.x, contactNode.y);
      let minDistance = bObj.r + nodeRadius;

      // Allow hitting the ball in ANY direction (including side passes between left & right hands)
      // Only cooldown if struck in the exact same frame
      if (d < minDistance) {
        if (!bObj.lastHitTime || millis() - bObj.lastHitTime > 120) {
          bObj.lastHitTime = millis();
          executePaddleHit(bObj, contactNode, isFingertip, isTwoHandSmash, handIndex);
        }
      }
    }

    for (let u = floatingPowerUps.length - 1; u >= 0; u--) {
      let pUp = floatingPowerUps[u];
      let dUp = dist(pUp.x, pUp.y, contactNode.x, contactNode.y);
      if (dUp < pUp.r + nodeRadius) {
        activatePowerUp(pUp.type);
        floatingPowerUps.splice(u, 1);
      }
    }
  }
}

/**
 * Rebound physics supporting full two-hand passing & side deflections
 */
function executePaddleHit(bObj, contactNode, isFingertip, isTwoHandSmash, handIndex) {
  const config = DIFFICULTY_CONFIG[currentDifficulty];

  // Upward punch with progressive speed scaling (+8% per bounce)
  let speedScaling = 1 + Math.min(score * 0.025, 0.5); // Up to +50% speed increase as score builds!
  let multiplier = (isTwoHandSmash ? config.hitMultiplier * 1.35 : config.hitMultiplier) * speedScaling;
  let newVy = -Math.max(Math.abs(bObj.vy), 6.5) * multiplier;
  bObj.vy = constrain(newVy, config.maxVy * 1.25, -6.5);

  // Dynamic horizontal rebound calculation
  let hitOffset = (bObj.x - contactNode.x) * 0.32;
  let passBonus = handIndex === 0 ? random(1.0, 2.5) : random(-2.5, -1.0);
  bObj.vx = constrain(bObj.vx * 0.85 + hitOffset + passBonus, -config.maxVx, config.maxVx);

  // Offset ball from hand contact point to prevent stickiness
  bObj.y = contactNode.y - bObj.r - 5;

  score++;
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('ar_pingpong_highscore_' + currentDifficulty, highScore);
  }
  updateHUDStats();

  createSparkBurst(bObj.x, bObj.y, isTwoHandSmash ? "#f59e0b" : "#10b981");

  // Check guaranteed power-up spawn on score milestones
  checkGuaranteedPowerUpSpawn();

  if (score % 5 === 0) {
    playChordMilestone(score);
  } else if (isTwoHandSmash) {
    playSynthTone(784, "sawtooth", 0.18);
  } else {
    playSynthTone(440 + Math.min(score * 35, 750), "triangle", 0.11);
  }
}

// ==========================================
// 5. POWER-UP SYSTEMS
// ==========================================

function checkGuaranteedPowerUpSpawn() {
  // Guaranteed spawn at score = 5, 10, 15, 20...
  if (score > 0 && score % 5 === 0 && floatingPowerUps.length === 0) {
    const types = ["multiball", "slowmo", "shield"];
    let chosenType = types[(Math.floor(score / 5) - 1) % types.length];

    if (chosenType === "multiball" && balls.length >= MAX_BALLS) chosenType = "slowmo";
    if (chosenType === "shield" && shieldActive) chosenType = "slowmo";

    floatingPowerUps.push({
      x: random(90, width - 90),
      y: random(90, 200),
      r: 24,
      type: chosenType,
      pulse: 0
    });
    // Announce powerup spawn with a chime
    playSynthTone(784, "sine", 0.15);
  }
}

function updatePowerUpsAndSpawns() {
  if (slowMoTimer > 0) {
    slowMoTimer--;
  }
}

function activatePowerUp(type) {
  createSparkBurst(width / 2, height / 2, "#10b981");

  if (type === "multiball") {
    if (balls.length < MAX_BALLS) {
      const config = DIFFICULTY_CONFIG[currentDifficulty];
      balls.push({
        x: width / 2 + random(-30, 30),
        y: 100,
        vx: random(-3, 3),
        vy: config.initialVy,
        r: config.ballRadius,
        gravity: config.gravity
      });
      playChordMilestone(10);
    }
  } else if (type === "slowmo") {
    slowMoTimer = 240;
    playSynthTone(659.25, "sine", 0.3);
  } else if (type === "shield") {
    shieldActive = true;
    updateHUDStats();
    playSynthTone(880, "triangle", 0.25);
  }
}

function drawFloatingPowerUps() {
  push();
  for (let i = 0; i < floatingPowerUps.length; i++) {
    let p = floatingPowerUps[i];
    p.pulse += 0.06;
    let pulseScale = sin(p.pulse) * 3;

    noStroke();
    let col = p.type === "multiball" ? [2, 132, 199] : p.type === "slowmo" ? [245, 158, 11] : [16, 185, 129];
    fill(col[0], col[1], col[2], 60);
    circle(p.x, p.y, (p.r + pulseScale) * 2 + 10);

    fill(col[0], col[1], col[2]);
    stroke(255);
    strokeWeight(2);
    circle(p.x, p.y, (p.r + pulseScale) * 2);

    fill(255);
    noStroke();
    textAlign(CENTER, CENTER);
    textFont('JetBrains Mono');
    textSize(11);
    let label = p.type === "multiball" ? "2X" : p.type === "slowmo" ? "SLOW" : "SHLD";
    text(label, p.x, p.y);
  }
  pop();
}

function drawSafetyShield() {
  if (!shieldActive) return;
  push();
  stroke(16, 185, 129, 180);
  strokeWeight(5);
  line(10, height - 10, width - 10, height - 10);

  fill(16, 185, 129, 35);
  noStroke();
  rect(10, height - 16, width - 20, 10, 4);
  pop();
}

// ==========================================
// 6. BALL PHYSICS ENGINE
// ==========================================

function updateBallsPhysics() {
  const timeScale = slowMoTimer > 0 ? 0.55 : 1.0;

  for (let i = balls.length - 1; i >= 0; i--) {
    let bObj = balls[i];

    bObj.vy += bObj.gravity * timeScale;
    bObj.x += bObj.vx * timeScale;
    bObj.y += bObj.vy * timeScale;

    // Left Wall
    if (bObj.x - bObj.r <= 0) {
      bObj.x = bObj.r;
      bObj.vx = Math.abs(bObj.vx) * 0.98;
      playWallSound();
    }

    // Right Wall
    if (bObj.x + bObj.r >= width) {
      bObj.x = width - bObj.r;
      bObj.vx = -Math.abs(bObj.vx) * 0.98;
      playWallSound();
    }

    // Ceiling
    if (bObj.y - bObj.r <= 0) {
      bObj.y = bObj.r;
      bObj.vy = Math.abs(bObj.vy) * 0.98;
      playWallSound();
    }

    // Safety Shield Bounce at bottom
    if (shieldActive && bObj.y + bObj.r >= height - 14) {
      bObj.y = height - 14 - bObj.r;
      bObj.vy = -Math.abs(bObj.vy) * 1.05;
      shieldActive = false;
      updateHUDStats();
      createSparkBurst(bObj.x, height - 14, "#10b981");
      playSynthTone(523.25, "sine", 0.2);
    }

    // Floor Lose condition
    if (bObj.y - bObj.r > height) {
      balls.splice(i, 1);
      if (balls.length === 0) {
        handleGameOver();
      }
    }
  }
}

function drawGlowingBalls() {
  push();
  for (let i = 0; i < balls.length; i++) {
    let bObj = balls[i];

    noStroke();
    fill(0, 0, 0, 22);
    circle(bObj.x + 2, bObj.y + 4, bObj.r * 2 + 16);

    fill(2, 132, 199, slowMoTimer > 0 ? 90 : 40);
    circle(bObj.x, bObj.y, bObj.r * 2 + (slowMoTimer > 0 ? 14 : 8));

    fill(255, 255, 255);
    stroke(15, 23, 42, 70);
    strokeWeight(1.5);
    circle(bObj.x, bObj.y, bObj.r * 2);

    fill(255, 255, 255, 230);
    noStroke();
    circle(bObj.x - bObj.r * 0.3, bObj.y - bObj.r * 0.3, bObj.r * 0.6);
  }
  pop();
}

// ==========================================
// 7. PARTICLES
// ==========================================

function createSparkBurst(x, y, hexColor) {
  let count = 8;
  for (let i = 0; i < count; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    let angle = random(TWO_PI);
    let speed = random(2, 5.5);
    particles.push({
      x: x,
      y: y,
      vx: cos(angle) * speed,
      vy: sin(angle) * speed,
      life: 1.0,
      decay: random(0.05, 0.09),
      size: random(3, 5),
      color: hexColor
    });
  }
}

function updateAndDrawParticles() {
  push();
  noStroke();
  for (let i = particles.length - 1; i >= 0; i--) {
    let p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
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
// 8. HUD & OVERLAYS
// ==========================================

function drawHUD() {
  push();

  // Top Left Score & Status Badge
  fill(255, 255, 255, 235);
  stroke(15, 23, 42, 25);
  strokeWeight(1);
  rect(12, 12, 195, 54, 10);

  fill(15, 23, 42);
  noStroke();
  textFont('JetBrains Mono');
  textSize(16);
  textAlign(LEFT, TOP);
  text("SCORE: " + score, 22, 18);

  fill(slowMoTimer > 0 ? 245 : 2, slowMoTimer > 0 ? 158 : 132, slowMoTimer > 0 ? 11 : 199);
  textSize(10);
  textFont('JetBrains Mono');
  let statusStr = isModelLoaded ? "● " + DIFFICULTY_CONFIG[currentDifficulty].name : "○ WARMING UP...";
  if (slowMoTimer > 0) statusStr = "⚡ SLOW-MO ACTIVE";
  text(statusStr, 22, 42);

  // GAME OVER MODAL
  if (gameOver) {
    fill(248, 250, 252, 245);
    rect(0, 0, width, height);

    textAlign(CENTER, CENTER);
    textFont('Fredoka');
    fill(225, 29, 72);
    textSize(42);
    text("Game Over", width / 2, height / 2 - 50);

    fill(15, 23, 42);
    textFont('JetBrains Mono');
    textSize(20);
    text("FINAL SCORE: " + score, width / 2, height / 2);

    if (score >= highScore && score > 0) {
      fill(2, 132, 199);
      textSize(13);
      text("★ NEW HIGH SCORE! ★", width / 2, height / 2 + 30);
    }

    fill(100, 116, 139);
    textFont('JetBrains Mono');
    textSize(11);
    text("Press [ Spacebar ] or Click Reset to Play Again", width / 2, height / 2 + 65);
  }
  pop();
}

function drawPauseOverlay() {
  push();
  fill(248, 250, 252, 210);
  rect(0, 0, width, height);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(2, 132, 199);
  textSize(44);
  text("Paused", width / 2, height / 2 - 25);

  textFont('JetBrains Mono');
  fill(15, 23, 42);
  textSize(13);
  text("Click Resume or Press [ P / Space ]", width / 2, height / 2 + 25);
  pop();
}

function updateHUDStats() {
  let highElem = document.getElementById('high-score-display');
  let scoreElem = document.getElementById('live-bounces-display');
  let modeElem = document.getElementById('mode-display');
  let shieldElem = document.getElementById('shield-display');

  if (highElem) highElem.innerText = highScore;
  if (scoreElem) scoreElem.innerText = score;
  if (modeElem) {
    modeElem.innerText = DIFFICULTY_CONFIG[currentDifficulty].name;
    modeElem.style.color = DIFFICULTY_CONFIG[currentDifficulty].color;
  }
  if (shieldElem) {
    shieldElem.innerText = shieldActive ? "ACTIVE" : "DEPLETED";
    shieldElem.style.color = shieldActive ? "#10b981" : "#94a3b8";
  }
}

// ==========================================
// 9. GAME CONTROLS & LIFECYCLE
// ==========================================

function selectDifficulty(level) {
  if (DIFFICULTY_CONFIG[level]) {
    currentDifficulty = level;
    document.querySelectorAll('.diff-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-level') === level);
    });

    let saved = localStorage.getItem('ar_pingpong_highscore_' + currentDifficulty);
    highScore = saved ? (parseInt(saved, 10) || 0) : 0;
    updateHUDStats();
  }
}

function startGameFromLanding() {
  initAudio();
  isGameActive = true;
  isPaused = false;
  if (window.location.hash !== '#/pingpong') {
    window.location.hash = '#/pingpong';
  }
  let landing = document.getElementById('landing-screen');
  if (landing) landing.classList.add('hidden');

  resetGame(true);
}

function returnToHome() {
  isGameActive = false;
  gameOver = false;
  isPaused = false;
  if (window.location.hash !== '#/home') {
    window.location.hash = '#/home';
  }

  let landing = document.getElementById('landing-screen');
  if (landing) landing.classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function togglePause() {
  if (!isGameActive || gameOver) return;
  initAudio();
  isPaused = !isPaused;

  let pauseBtn = document.getElementById('pause-btn');
  if (pauseBtn) {
    pauseBtn.innerHTML = isPaused
      ? '<i data-lucide="play" class="lucide-icon"></i> <span>Resume</span>'
      : '<i data-lucide="pause" class="lucide-icon"></i> <span>Pause</span>';
    if (window.lucide) lucide.createIcons();
  }

  // When resuming from pause, trigger the 3-2-1 countdown!
  if (!isPaused) {
    startCountdown();
  }
}

function resetGame(playSound = true) {
  const config = DIFFICULTY_CONFIG[currentDifficulty];
  balls = [{
    x: width / 2,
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
  updateHUDStats();

  let pauseBtn = document.getElementById('pause-btn');
  if (pauseBtn) {
    pauseBtn.innerHTML = '<i data-lucide="pause" class="lucide-icon"></i> <span>Pause</span>';
  }

  startCountdown();

  if (window.lucide) lucide.createIcons();
}

function handleGameOver() {
  gameOver = true;
  playGameOverSound();
}

function manualReset() {
  initAudio();
  resetGame(true);
}

// ==========================================
// 10. INPUT LISTENERS
// ==========================================

function keyPressed() {
  initAudio();
  if (key === ' ') {
    if (!isGameActive) {
      startGameFromLanding();
    } else if (isPaused) {
      togglePause();
    } else {
      resetGame(true);
    }
  } else if (key === 'p' || key === 'P') {
    togglePause();
  } else if (key === 'm' || key === 'M') {
    toggleAudio();
  } else if (key === 'Escape') {
    returnToHome();
  }
}

function mousePressed() {
  initAudio();
}

function touchStarted() {
  initAudio();
}

// ==========================================
// 11. WEB AUDIO API SYNTHESIZER
// ==========================================

function initAudio() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function toggleAudio() {
  audioEnabled = !audioEnabled;
  let btnElem = document.getElementById('audio-toggle-btn');
  if (btnElem) {
    btnElem.innerHTML = audioEnabled 
      ? '<i data-lucide="volume-2" class="lucide-icon"></i> <span id="audio-text">Sound</span>'
      : '<i data-lucide="volume-x" class="lucide-icon"></i> <span id="audio-text">Mute</span>';
    if (window.lucide) lucide.createIcons();
  }
}

function playSynthTone(freq, type = "triangle", duration = 0.1) {
  if (!audioEnabled || !audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {
    console.warn("Audio synth notice:", e);
  }
}

function playChordMilestone(scoreValue) {
  if (!audioEnabled || !audioCtx) return;
  try {
    let chordIndex = Math.floor((scoreValue / 5) - 1) % CHORD_PROGRESSIONS.length;
    let notes = CHORD_PROGRESSIONS[chordIndex];

    for (let i = 0; i < notes.length; i++) {
      let osc = audioCtx.createOscillator();
      let gain = audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(notes[i], audioCtx.currentTime);

      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + 0.35);
    }
  } catch (e) {
    console.warn("Chord synth notice:", e);
  }
}

function playWallSound() {
  playSynthTone(220, "sine", 0.08);
}

function playGameOverSound() {
  if (!audioEnabled || !audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(320, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(80, audioCtx.currentTime + 0.5);

    gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.5);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + 0.5);
  } catch (e) {
    console.warn("Audio game over notice:", e);
  }
}
