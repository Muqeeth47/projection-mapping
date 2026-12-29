/**
 * SMART WALL NEON MARKER - DUAL DETECTION ENGINE (AI HAND-HELD PEN + COLOR TRACKER)
 * Technologies: Google MediaPipe Hands, HTML5 Canvas, Homography 3x3 Matrix, Web Audio API
 */

// ==========================================
// 1. GLOBAL STATE & CONFIG
// ==========================================
let videoElement = null;          // Hidden HTML video for MediaPipe & Vision
let mediaPipeHands = null;        // MediaPipe Hands instance
let mediaPipeCamera = null;       // MediaPipe Camera utils
let detectedHands = [];           // Latest hand landmarks from neural net

// Tracking Modes: 'hybrid' (Hand + Pen Tip Extension), 'hand' (Direct Fingertip), 'color' (Color Centroid)
let trackingMode = 'hybrid';

// Calibration (4 Corners in Camera space)
let calibrationPoints = [];
let isCalibrating = false;
let calibrationStep = 0;
let homographyMatrix = null;

// Drawing & Stroke State
let strokes = [];
let currentStroke = null;
let currentColor = '#00f0ff';
let brushSize = 12;
let isEraser = false;
let isTouching = false;
let isHovering = false;
let currentPenScreenPos = null;

// Target Color for color tracker
let targetColor = { r: 135, g: 206, b: 235 }; // Default: Hauser Baby Blue cap
let colorTolerance = 55;

let audioCtx = null;

// ==========================================
// 2. SETUP & LIFECYCLE
// ==========================================

function setup() {
  let container = document.getElementById('canvas-container');
  let w = container ? container.clientWidth : windowWidth;
  let h = container ? container.clientHeight : windowHeight;

  let canvas = createCanvas(w, h);
  canvas.parent('canvas-container');

  // Load saved calibration
  let savedCalib = localStorage.getItem('smart_wall_calibration');
  if (savedCalib) {
    try {
      calibrationPoints = JSON.parse(savedCalib);
      if (calibrationPoints.length === 4) computeHomographyMatrix();
    } catch (e) {
      calibrationPoints = [];
    }
  }

  // Create native HTML video element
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
  if (calibrationPoints.length === 4) computeHomographyMatrix();
}

function initMediaPipe() {
  if (typeof Hands === 'undefined') return;

  mediaPipeHands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
  });

  mediaPipeHands.setOptions({
    maxNumHands: 1,
    modelComplexity: 0, // Lite (60 FPS)
    minDetectionConfidence: 0.45,
    minTrackingConfidence: 0.45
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
      width: 640,
      height: 480
    });
    mediaPipeCamera.start().catch(() => {});
  }
}

// ==========================================
// 3. MAIN DRAW LOOP
// ==========================================

function draw() {
  clear();
  background(15, 23, 42); // Studio dark background

  // 1. Process Vision & Pen Detection
  processPenDetection();

  // 2. Render Calibration Overlay if active
  if (isCalibrating) {
    drawCalibrationWizard();
    return;
  }

  // 3. Render Permanent Neon Strokes
  renderNeonStrokes();

  // 4. Render Active In-Progress Stroke
  if (currentStroke && isTouching) {
    drawSingleNeonStroke(currentStroke);
  }

  // 5. Render Laser Guide Cursor & Tip Indicator
  if (isHovering && currentPenScreenPos) {
    drawLaserGuide(currentPenScreenPos.x, currentPenScreenPos.y, isTouching);
  }

  // 6. Draw Live Camera Preview & Tracking Marker on the Side Monitor Canvas
  drawMonitorPreview();
}

// ==========================================
// 4. PRECISE ONE-EURO ADAPTIVE JITTER FILTER & SMOOTHING
// ==========================================

class OneEuroFilter {
  constructor(minCutoff = 1.0, beta = 0.007, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  alpha(cutoff, dt) {
    let tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  filter(val, timestamp) {
    if (this.tPrev === null) {
      this.tPrev = timestamp;
      this.xPrev = val;
      this.dxPrev = 0;
      return val;
    }

    let dt = (timestamp - this.tPrev) / 1000.0;
    if (dt <= 0.0) dt = 0.001; // Avoid divide by zero

    let dx = (val - this.xPrev) / dt;
    let aD = this.alpha(this.dCutoff, dt);
    let dxHat = aD * dx + (1 - aD) * this.dxPrev;

    let cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    let a = this.alpha(cutoff, dt);
    let xHat = a * val + (1 - a) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = timestamp;

    return xHat;
  }

  reset() {
    this.xPrev = null;
    this.tPrev = null;
  }
}

// 1€ Filters for X and Y coordinate stabilization
const filterX = new OneEuroFilter(0.8, 0.015, 1.0);
const filterY = new OneEuroFilter(0.8, 0.015, 1.0);

let rawTipCamPos = null;
let smoothedScreenX = null;
let smoothedScreenY = null;

function processPenDetection() {
  rawTipCamPos = null;
  let now = performance.now();

  if (detectedHands.length > 0) {
    let hand = detectedHands[0];
    let wrist = hand[0];
    let indexMcp = hand[5]; // Index base knuckle
    let indexPip = hand[6]; // Index middle joint
    let indexTip = hand[8]; // Index tip
    let thumbTip = hand[4];
    let middleTip = hand[12];
    let middlePip = hand[10];
    let ringTip = hand[16];
    let ringPip = hand[14];
    let pinkyTip = hand[20];
    let pinkyPip = hand[18];

    // Check if other fingers are folded (Direct Single Pointed Index Finger Gesture)
    let isMiddleFolded = middleTip.y > middlePip.y - 0.02;
    let isRingFolded = ringTip.y > ringPip.y - 0.02;
    let isPinkyFolded = pinkyTip.y > pinkyPip.y - 0.02;
    let isSingleFingerPointing = isMiddleFolded && isRingFolded && isPinkyFolded;

    let rawX, rawY;

    if (isSingleFingerPointing) {
      // 1. Direct Pointing Finger Mode (Uses index fingertip directly with zero offset)
      rawX = indexTip.x * 640;
      rawY = indexTip.y * 480;
      // Drawing is active when pointing finger is extended forward
      let pinchDist = Math.hypot((indexTip.x - thumbTip.x) * 640, (indexTip.y - thumbTip.y) * 480);
      isTouching = pinchDist < 75 || (indexTip.y < indexPip.y);
    } else {
      // 2. Giant Pen in Hand Mode (Projects 17cm extension along grip axis)
      let dirX = (indexTip.x - indexPip.x) * 0.6 + (indexPip.x - indexMcp.x) * 0.4;
      let dirY = (indexTip.y - indexPip.y) * 0.6 + (indexPip.y - indexMcp.y) * 0.4;
      let len = Math.hypot(dirX, dirY) || 0.001;
      let extensionFactor = 1.65;

      rawX = (indexTip.x + (dirX / len) * (len * extensionFactor)) * 640;
      rawY = (indexTip.y + (dirY / len) * (len * extensionFactor)) * 480;

      let pinchDist = Math.hypot((indexTip.x - thumbTip.x) * 640, (indexTip.y - thumbTip.y) * 480);
      isTouching = pinchDist < 62;
    }

    // Apply adaptive 1-Euro jitter elimination
    let filteredX = filterX.filter(rawX, now);
    let filteredY = filterY.filter(rawY, now);

    rawTipCamPos = { x: filteredX, y: filteredY };
    isHovering = true;

  } else {
    filterX.reset();
    filterY.reset();

    if (mouseIsPressed) {
      rawTipCamPos = { x: (1 - mouseX / width) * 640, y: (mouseY / height) * 480 };
      isTouching = true;
      isHovering = true;
    } else {
      isHovering = false;
      isTouching = false;
      smoothedScreenX = null;
      smoothedScreenY = null;
      if (currentStroke) {
        strokes.push(currentStroke);
        currentStroke = null;
      }
      return;
    }
  }

  // Handle Calibration Step
  if (isCalibrating) {
    if (isTouching) handleCalibrationPoint(rawTipCamPos.x, rawTipCamPos.y);
    return;
  }

  // Map to Screen Canvas Coordinates using Homography
  let mapped = mapCameraToScreen(rawTipCamPos.x, rawTipCamPos.y);
  if (mapped) {
    // Deadzone filter on screen coordinates to eliminate sub-pixel hand tremors
    if (smoothedScreenX === null) {
      smoothedScreenX = mapped.x;
      smoothedScreenY = mapped.y;
    } else {
      let deltaDist = Math.hypot(mapped.x - smoothedScreenX, mapped.y - smoothedScreenY);
      if (deltaDist > 1.2) { // 1.2px deadzone threshold
        smoothedScreenX = lerp(smoothedScreenX, mapped.x, 0.45);
        smoothedScreenY = lerp(smoothedScreenY, mapped.y, 0.45);
      }
    }

    currentPenScreenPos = { x: smoothedScreenX, y: smoothedScreenY };
    handlePenInput(smoothedScreenX, smoothedScreenY, isTouching);
  }
}

// ==========================================
// 5. HOMOGRAPHY PERSPECTIVE TRANSFORMATION
// ==========================================

function computeHomographyMatrix() {
  if (calibrationPoints.length < 4) return;

  let src = calibrationPoints;
  let dst = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height }
  ];

  homographyMatrix = getPerspectiveTransform(src, dst);
}

function mapCameraToScreen(cx, cy) {
  if (!homographyMatrix) {
    // Uncalibrated mirrored linear mapping
    return {
      x: (1 - (cx / 640)) * width,
      y: (cy / 480) * height
    };
  }

  let H = homographyMatrix;
  let x = H[0] * cx + H[1] * cy + H[2];
  let y = H[3] * cx + H[4] * cy + H[5];
  let w = H[6] * cx + H[7] * cy + H[8];

  if (Math.abs(w) < 0.0001) return null;
  return { x: x / w, y: y / w };
}

function getPerspectiveTransform(src, dst) {
  let A = [];
  for (let i = 0; i < 4; i++) {
    let sx = src[i].x, sy = src[i].y;
    let dx = dst[i].x, dy = dst[i].y;
    A.push([-sx, -sy, -1, 0, 0, 0, sx * dx, sy * dx, dx]);
    A.push([0, 0, 0, -sx, -sy, -1, sx * dy, sy * dy, dy]);
  }
  return solve8x8(A);
}

function solve8x8(A) {
  let m = [];
  for (let i = 0; i < 8; i++) m.push(A[i].slice(0, 9));

  for (let i = 0; i < 8; i++) {
    let maxRow = i;
    for (let k = i + 1; k < 8; k++) {
      if (Math.abs(m[k][i]) > Math.abs(m[maxRow][i])) maxRow = k;
    }
    let tmp = m[i]; m[i] = m[maxRow]; m[maxRow] = tmp;

    if (Math.abs(m[i][i]) < 1e-8) continue;

    for (let k = i + 1; k < 8; k++) {
      let c = -m[k][i] / m[i][i];
      for (let j = i; j < 9; j++) {
        if (i === j) m[k][j] = 0;
        else m[k][j] += c * m[i][j];
      }
    }
  }

  let h = new Array(9);
  h[8] = 1;
  for (let i = 7; i >= 0; i--) {
    let sum = 0;
    for (let j = i + 1; j < 8; j++) sum += m[i][j] * h[j];
    h[i] = (-m[i][8] - sum) / m[i][i];
  }
  return h;
}

// ==========================================
// 6. CALIBRATION WIZARD
// ==========================================

function startCalibration() {
  calibrationPoints = [];
  calibrationStep = 0;
  isCalibrating = true;
  initAudio();
  playTone(523.25, 0.15);
}

function drawCalibrationWizard() {
  push();
  fill(15, 23, 42, 235);
  rect(0, 0, width, height);

  const targets = [
    { x: 45, y: 45, label: "1. Touch Top-Left Corner" },
    { x: width - 45, y: 45, label: "2. Touch Top-Right Corner" },
    { x: width - 45, y: height - 45, label: "3. Touch Bottom-Right Corner" },
    { x: 45, y: height - 45, label: "4. Touch Bottom-Left Corner" }
  ];

  let current = targets[calibrationStep];
  let pulse = sin(frameCount * 0.1) * 8;

  noFill();
  stroke(0, 240, 255, 200);
  strokeWeight(3);
  circle(current.x, current.y, 60 + pulse);

  fill(0, 240, 255);
  noStroke();
  circle(current.x, current.y, 16);

  textAlign(CENTER, CENTER);
  textFont('Fredoka');
  fill(255);
  textSize(32);
  text(current.label, width / 2, height / 2 - 20);

  textFont('JetBrains Mono');
  fill(148, 163, 184);
  textSize(14);
  text("Point your pen tip at the glowing target circle", width / 2, height / 2 + 25);
  pop();
}

function handleCalibrationPoint(camX, camY) {
  calibrationPoints.push({ x: camX, y: camY });
  calibrationStep++;
  playTone(600 + calibrationStep * 100, 0.12);

  if (calibrationStep >= 4) {
    isCalibrating = false;
    computeHomographyMatrix();
    localStorage.setItem('smart_wall_calibration', JSON.stringify(calibrationPoints));
    playTone(880, 0.25);
  }
}

// ==========================================
// 7. NEON STROKES & DRAWING
// ==========================================

function handlePenInput(x, y, touching) {
  if (touching) {
    if (!currentStroke) {
      currentStroke = {
        points: [{ x, y }],
        color: currentColor,
        size: brushSize,
        isEraser: isEraser
      };
      playTone(400, 0.04);
    } else {
      let lastPt = currentStroke.points[currentStroke.points.length - 1];
      if (dist(lastPt.x, lastPt.y, x, y) > 4) {
        currentStroke.points.push({ x, y });
      }
    }
  } else {
    if (currentStroke) {
      strokes.push(currentStroke);
      currentStroke = null;
    }
  }
}

function renderNeonStrokes() {
  for (let i = 0; i < strokes.length; i++) {
    drawSingleNeonStroke(strokes[i]);
  }
}

function drawSingleNeonStroke(strokeObj) {
  let pts = strokeObj.points;
  if (!pts || pts.length < 2) return;

  push();
  if (strokeObj.isEraser) {
    stroke(15, 23, 42);
    strokeWeight(strokeObj.size * 2.5);
    strokeCap(ROUND);
    strokeJoin(ROUND);
    noFill();
    beginShape();
    for (let i = 0; i < pts.length; i++) vertex(pts[i].x, pts[i].y);
    endShape();
  } else {
    // 1. Soft Outer Neon Glow
    noFill();
    stroke(strokeObj.color);
    drawingContext.shadowColor = strokeObj.color;
    drawingContext.shadowBlur = 18;
    strokeWeight(strokeObj.size + 4);
    strokeCap(ROUND);
    strokeJoin(ROUND);
    beginShape();
    for (let i = 0; i < pts.length; i++) vertex(pts[i].x, pts[i].y);
    endShape();

    // 2. Crisp Solid Center Core
    drawingContext.shadowBlur = 0;
    stroke(255, 255, 255, 230);
    strokeWeight(strokeObj.size * 0.38);
    beginShape();
    for (let i = 0; i < pts.length; i++) vertex(pts[i].x, pts[i].y);
    endShape();
  }
  pop();
}

function drawLaserGuide(x, y, touching) {
  push();
  noStroke();
  if (touching) {
    fill(255, 255, 255, 220);
    circle(x, y, brushSize * 1.3);
  } else {
    fill(0, 240, 255, 70);
    circle(x, y, 22);
    fill(255, 255, 255, 240);
    circle(x, y, 6);
  }
  pop();
}

// ==========================================
// 8. SIDE MONITOR PREVIEW CANVAS
// ==========================================

function drawMonitorPreview() {
  let previewCanvas = document.getElementById('monitor-canvas');
  if (!previewCanvas || !videoElement || videoElement.readyState < 2) return;

  let ctx = previewCanvas.getContext('2d');
  let cw = previewCanvas.width;
  let ch = previewCanvas.height;

  // Draw Mirrored Camera Video
  ctx.save();
  ctx.translate(cw, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoElement, 0, 0, cw, ch);
  ctx.restore();

  // Draw Detected Hand / Pen Tip Overlay on Monitor
  if (rawTipCamPos) {
    let screenTipX = (1 - (rawTipCamPos.x / 640)) * cw;
    let screenTipY = (rawTipCamPos.y / 480) * ch;

    ctx.beginPath();
    ctx.arc(screenTipX, screenTipY, 8, 0, Math.PI * 2);
    ctx.fillStyle = isTouching ? '#10b981' : '#00f0ff';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

// ==========================================
// 9. CONTROLS & WEB AUDIO
// ==========================================

function setNeonColor(hex) {
  currentColor = hex;
  isEraser = false;
}

function toggleEraser() {
  isEraser = !isEraser;
}

function clearCanvasStrokes() {
  strokes = [];
  currentStroke = null;
  initAudio();
  playTone(300, 0.1);
}

function toggleFullscreenMode() {
  let fs = fullscreen();
  fullscreen(!fs);
}

function keyPressed() {
  initAudio();
  if (key === 'c' || key === 'C') clearCanvasStrokes();
  else if (key === 'e' || key === 'E') toggleEraser();
  else if (key === 'f' || key === 'F') toggleFullscreenMode();
  else if (key === ' ') startCalibration();
  else if (key === '1') setNeonColor('#00f0ff');
  else if (key === '2') setNeonColor('#ff0077');
  else if (key === '3') setNeonColor('#10b981');
  else if (key === '4') setNeonColor('#f59e0b');
  else if (key === '5') setNeonColor('#ffffff');
}

function initAudio() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(freq, duration = 0.1) {
  if (!audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {}
}
