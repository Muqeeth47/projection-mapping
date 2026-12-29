/**
 * LIGHT SWITCH — Flick the Light On & Off
 * A virtual light switch projected on the wall. Swipe up/down to toggle.
 * The entire room scene transitions between light and dark states.
 * Inspired by @buildwbrendan's "How I Made a Light Switch" projection mapping.
 * Technologies: p5.js, Google MediaPipe Hands, Scene Rendering
 */

// ==========================================
// GLOBAL STATE
// ==========================================
let videoElement = null;
let mediaPipeHands = null;
let mediaPipeCamera = null;
let detectedHands = [];

// Light state
let lightOn = false;
let lightBrightness = 0; // 0 = dark, 1 = fully lit (animated)
let switchPosition = 0;  // 0 = down (off), 1 = up (on) (animated)

// Switch flick detection
let indexTipHistory = []; // last N index finger Y positions for swipe detection
const FLICK_HISTORY_SIZE = 8;
let lastFlickTime = 0;
const FLICK_COOLDOWN = 500;

// Scene
let currentScene = 'bedroom';

// Room furniture (generated per scene)
let roomElements = [];

// Hand cursor
let handCursorX = 0;
let handCursorY = 0;
let handVisible = false;

// Switch plate position (center of screen)
let switchPlateX = 0;
let switchPlateY = 0;
let switchPlateW = 80;
let switchPlateH = 130;

// Dust particles (visible in light beams)
let dustParticles = [];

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

  switchPlateX = width / 2;
  switchPlateY = height / 2;

  generateScene();
  generateDust();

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
  switchPlateX = width / 2;
  switchPlateY = height / 2;
  generateScene();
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
// SCENE GENERATION
// ==========================================
function generateScene() {
  roomElements = [];

  if (currentScene === 'bedroom') {
    // Bed
    roomElements.push({ type: 'rect', x: width * 0.1, y: height * 0.6, w: width * 0.35, h: height * 0.25, color: '#4a3728', label: 'Bed' });
    // Nightstand
    roomElements.push({ type: 'rect', x: width * 0.5, y: height * 0.65, w: width * 0.08, h: height * 0.2, color: '#5c4033', label: 'Table' });
    // Lamp on nightstand
    roomElements.push({ type: 'lamp', x: width * 0.54, y: height * 0.58, size: 40 });
    // Window
    roomElements.push({ type: 'window', x: width * 0.75, y: height * 0.2, w: width * 0.15, h: height * 0.3 });
    // Rug
    roomElements.push({ type: 'rug', x: width * 0.3, y: height * 0.88, w: width * 0.4, h: height * 0.08 });
  } else if (currentScene === 'hallway') {
    // Door
    roomElements.push({ type: 'door', x: width * 0.15, y: height * 0.25, w: width * 0.18, h: height * 0.6 });
    // Picture frame
    roomElements.push({ type: 'frame', x: width * 0.65, y: height * 0.2, w: width * 0.15, h: height * 0.2 });
    // Console table
    roomElements.push({ type: 'rect', x: width * 0.6, y: height * 0.55, w: width * 0.25, h: height * 0.08, color: '#5c4033', label: '' });
    // Coat hooks
    roomElements.push({ type: 'hooks', x: width * 0.42, y: height * 0.25 });
  } else if (currentScene === 'studio') {
    // Desk
    roomElements.push({ type: 'rect', x: width * 0.1, y: height * 0.55, w: width * 0.5, h: height * 0.06, color: '#3d3d3d', label: 'Desk' });
    // Monitor
    roomElements.push({ type: 'monitor', x: width * 0.3, y: height * 0.3, w: width * 0.2, h: height * 0.22 });
    // Chair
    roomElements.push({ type: 'rect', x: width * 0.25, y: height * 0.65, w: width * 0.12, h: height * 0.2, color: '#2d2d2d', label: '' });
    // Shelf
    roomElements.push({ type: 'rect', x: width * 0.7, y: height * 0.15, w: width * 0.2, h: height * 0.04, color: '#4a4a4a', label: '' });
    roomElements.push({ type: 'rect', x: width * 0.7, y: height * 0.3, w: width * 0.2, h: height * 0.04, color: '#4a4a4a', label: '' });
  }
}

function generateDust() {
  dustParticles = [];
  for (let i = 0; i < 50; i++) {
    dustParticles.push({
      x: random(width), y: random(height),
      vx: random(-0.2, 0.2), vy: random(-0.15, 0.15),
      size: random(1, 3)
    });
  }
}

// ==========================================
// MAIN DRAW LOOP
// ==========================================
function draw() {
  // Animate brightness
  let targetBrightness = lightOn ? 1.0 : 0.0;
  lightBrightness = lerp(lightBrightness, targetBrightness, 0.06);

  let targetSwitch = lightOn ? 1.0 : 0.0;
  switchPosition = lerp(switchPosition, targetSwitch, 0.15);

  // Background (dark to light transition)
  let bgR = lerp(10, 240, lightBrightness);
  let bgG = lerp(10, 235, lightBrightness);
  let bgB = lerp(15, 230, lightBrightness);
  background(bgR, bgG, bgB);

  // Faint camera feed
  if (videoElement && videoElement.readyState >= 2) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, 15);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
    pop();
  }

  // Wall texture
  renderWallTexture();

  // Room elements
  renderRoomElements();

  // Ceiling light fixture glow
  renderCeilingLight();

  // Dust particles (only visible when light is on)
  if (lightBrightness > 0.3) renderDust();

  // Light switch plate & toggle
  renderSwitch();

  // Hand tracking & flick detection
  processHands();
  renderHandCursor();

  updateStatus();
}

// ==========================================
// RENDERING
// ==========================================
function renderWallTexture() {
  // Subtle wall texture lines
  push();
  stroke(0, 0, 0, 8 + lightBrightness * 5);
  strokeWeight(0.5);
  for (let y = 0; y < height; y += 40) {
    line(0, y, width, y);
  }
  pop();
}

function renderRoomElements() {
  let shadowAlpha = (1 - lightBrightness) * 0.6;
  let litAlpha = lightBrightness;

  push();
  for (let elem of roomElements) {
    if (elem.type === 'rect') {
      let c = color(elem.color);
      let r = lerp(red(c) * 0.2, red(c), litAlpha);
      let g = lerp(green(c) * 0.2, green(c), litAlpha);
      let b = lerp(blue(c) * 0.2, blue(c), litAlpha);

      // Shadow
      if (lightBrightness > 0.1) {
        fill(0, 0, 0, 40 * litAlpha);
        noStroke();
        rect(elem.x + 5, elem.y + 5, elem.w, elem.h, 4);
      }

      fill(r, g, b);
      stroke(0, 0, 0, 30);
      strokeWeight(1);
      rect(elem.x, elem.y, elem.w, elem.h, 4);

    } else if (elem.type === 'lamp') {
      // Table lamp
      let glowAlpha = lightBrightness * 200;

      // Lampshade
      fill(lerp(30, 200, litAlpha), lerp(25, 180, litAlpha), lerp(15, 120, litAlpha));
      stroke(0, 0, 0, 30);
      strokeWeight(1);
      let s = elem.size;
      triangle(elem.x - s * 0.6, elem.y + s * 0.3, elem.x + s * 0.6, elem.y + s * 0.3, elem.x, elem.y - s * 0.5);

      // Lamp glow
      if (lightOn) {
        noStroke();
        fill(255, 220, 100, glowAlpha * 0.3);
        circle(elem.x, elem.y, s * 3);
        fill(255, 240, 180, glowAlpha * 0.15);
        circle(elem.x, elem.y, s * 5);
      }

      // Base
      fill(lerp(20, 80, litAlpha));
      noStroke();
      rect(elem.x - 4, elem.y + s * 0.3, 8, s * 0.5);

    } else if (elem.type === 'window') {
      // Window (has moonlight when dark, daylight when bright)
      fill(lerp(20, 135, litAlpha), lerp(30, 190, litAlpha), lerp(60, 230, litAlpha));
      stroke(lerp(40, 180, litAlpha));
      strokeWeight(2);
      rect(elem.x, elem.y, elem.w, elem.h, 2);

      // Window panes
      stroke(lerp(40, 160, litAlpha));
      line(elem.x + elem.w / 2, elem.y, elem.x + elem.w / 2, elem.y + elem.h);
      line(elem.x, elem.y + elem.h / 2, elem.x + elem.w, elem.y + elem.h / 2);

      // Moonlight beam when dark
      if (lightBrightness < 0.5) {
        let moonAlpha = (1 - lightBrightness * 2) * 30;
        noStroke();
        fill(100, 140, 200, moonAlpha);
        beginShape();
        vertex(elem.x, elem.y + elem.h);
        vertex(elem.x + elem.w, elem.y + elem.h);
        vertex(elem.x + elem.w + 60, height);
        vertex(elem.x - 60, height);
        endShape(CLOSE);
      }

    } else if (elem.type === 'rug') {
      fill(lerp(25, 120, litAlpha), lerp(15, 60, litAlpha), lerp(15, 60, litAlpha));
      noStroke();
      rect(elem.x, elem.y, elem.w, elem.h, 8);

    } else if (elem.type === 'door') {
      fill(lerp(20, 100, litAlpha), lerp(15, 70, litAlpha), lerp(10, 50, litAlpha));
      stroke(0, 0, 0, 40);
      strokeWeight(1);
      rect(elem.x, elem.y, elem.w, elem.h, 3);

      // Door handle
      fill(lerp(40, 180, litAlpha), lerp(35, 160, litAlpha), lerp(20, 100, litAlpha));
      circle(elem.x + elem.w - 15, elem.y + elem.h * 0.5, 10);

    } else if (elem.type === 'frame') {
      fill(lerp(15, 60, litAlpha));
      stroke(lerp(30, 140, litAlpha), lerp(25, 110, litAlpha), lerp(15, 70, litAlpha));
      strokeWeight(3);
      rect(elem.x, elem.y, elem.w, elem.h, 2);

      // Picture content
      fill(lerp(20, 80, litAlpha), lerp(25, 100, litAlpha), lerp(30, 120, litAlpha));
      noStroke();
      rect(elem.x + 6, elem.y + 6, elem.w - 12, elem.h - 12);

    } else if (elem.type === 'hooks') {
      for (let i = 0; i < 3; i++) {
        fill(lerp(20, 120, litAlpha));
        noStroke();
        circle(elem.x + i * 30, elem.y, 6);
        rect(elem.x + i * 30 - 2, elem.y, 4, 12);
      }

    } else if (elem.type === 'monitor') {
      // Monitor frame
      fill(lerp(8, 30, litAlpha));
      stroke(lerp(20, 60, litAlpha));
      strokeWeight(2);
      rect(elem.x, elem.y, elem.w, elem.h, 4);

      // Screen glow
      if (lightBrightness < 0.5) {
        fill(30, 80, 140, (1 - lightBrightness * 2) * 100);
      } else {
        fill(20, 20, 30, 100);
      }
      noStroke();
      rect(elem.x + 4, elem.y + 4, elem.w - 8, elem.h - 8, 2);

      // Stand
      fill(lerp(10, 40, litAlpha));
      noStroke();
      rect(elem.x + elem.w / 2 - 5, elem.y + elem.h, 10, 20);
      rect(elem.x + elem.w / 2 - 20, elem.y + elem.h + 18, 40, 5, 2);
    }
  }
  pop();
}

function renderCeilingLight() {
  if (lightBrightness < 0.05) return;

  push();
  noStroke();
  // Light cone from ceiling
  let cx = width / 2;
  let coneAlpha = lightBrightness * 25;

  fill(255, 240, 200, coneAlpha);
  beginShape();
  vertex(cx - 20, 0);
  vertex(cx + 20, 0);
  vertex(cx + width * 0.4, height);
  vertex(cx - width * 0.4, height);
  endShape(CLOSE);

  // Fixture
  fill(lerp(20, 200, lightBrightness));
  rect(cx - 25, 0, 50, 10, 3);

  // Bulb glow
  fill(255, 240, 180, lightBrightness * 200);
  circle(cx, 15, 20);
  fill(255, 250, 220, lightBrightness * 80);
  circle(cx, 15, 50);
  pop();
}

function renderDust() {
  push();
  noStroke();
  for (let p of dustParticles) {
    p.x += p.vx + sin(frameCount * 0.01 + p.y * 0.01) * 0.3;
    p.y += p.vy;
    if (p.x < 0) p.x = width;
    if (p.x > width) p.x = 0;
    if (p.y < 0) p.y = height;
    if (p.y > height) p.y = 0;

    let alpha = lightBrightness * 60;
    fill(255, 255, 230, alpha);
    circle(p.x, p.y, p.size);
  }
  pop();
}

function renderSwitch() {
  push();
  let cx = switchPlateX;
  let cy = switchPlateY;
  let pw = switchPlateW;
  let ph = switchPlateH;

  // Switch plate
  let plateBright = lerp(30, 235, lightBrightness);
  fill(plateBright);
  stroke(lerp(20, 180, lightBrightness));
  strokeWeight(2);
  rectMode(CENTER);
  rect(cx, cy, pw, ph, 8);

  // Plate screws
  fill(lerp(40, 160, lightBrightness));
  noStroke();
  circle(cx, cy - ph / 2 + 12, 6);
  circle(cx, cy + ph / 2 - 12, 6);

  // Toggle switch slot
  fill(lerp(15, 100, lightBrightness));
  stroke(lerp(10, 80, lightBrightness));
  strokeWeight(1);
  rect(cx, cy, 30, 50, 4);

  // Toggle position (animated)
  let toggleY = lerp(cy + 14, cy - 14, switchPosition);
  let toggleColor = lightOn ?
    color(lerp(100, 250, lightBrightness), lerp(80, 220, lightBrightness), lerp(20, 100, lightBrightness)) :
    color(lerp(40, 180, lightBrightness));

  fill(toggleColor);
  stroke(lerp(30, 160, lightBrightness));
  strokeWeight(1.5);
  rect(cx, toggleY, 24, 22, 4);

  // Toggle grip lines
  stroke(lerp(60, 200, lightBrightness));
  strokeWeight(0.8);
  line(cx - 6, toggleY - 3, cx + 6, toggleY - 3);
  line(cx - 6, toggleY, cx + 6, toggleY);
  line(cx - 6, toggleY + 3, cx + 6, toggleY + 3);

  // ON/OFF labels
  fill(lerp(60, 180, lightBrightness));
  noStroke();
  textFont('JetBrains Mono');
  textSize(9);
  textAlign(CENTER, CENTER);
  text('ON', cx, cy - 32);
  text('OFF', cx, cy + 32);

  // Highlight when hand is near
  if (handVisible) {
    let d = Math.hypot(handCursorX - cx, handCursorY - cy);
    if (d < 100) {
      noFill();
      stroke(251, 191, 36, map(d, 0, 100, 150, 0));
      strokeWeight(3);
      rect(cx, cy, pw + 10, ph + 10, 12);
    }
  }

  pop();
}

// ==========================================
// HAND PROCESSING & FLICK DETECTION
// ==========================================
function processHands() {
  if (detectedHands.length > 0) {
    let lm = detectedHands[0];
    let indexTip = lm[8];

    handCursorX = (1 - indexTip.x) * width;
    handCursorY = indexTip.y * height;
    handVisible = true;

    // Track index finger Y for flick detection
    indexTipHistory.push({ y: handCursorY, time: millis() });
    if (indexTipHistory.length > FLICK_HISTORY_SIZE) indexTipHistory.shift();

    // Detect flick (rapid Y movement near the switch)
    let d = Math.hypot(handCursorX - switchPlateX, handCursorY - switchPlateY);
    if (d < 120 && indexTipHistory.length >= 4) {
      let now = millis();
      if (now - lastFlickTime > FLICK_COOLDOWN) {
        let oldest = indexTipHistory[0];
        let newest = indexTipHistory[indexTipHistory.length - 1];
        let dy = newest.y - oldest.y;
        let dt = newest.time - oldest.time;

        if (dt > 0 && dt < 400) {
          let speed = Math.abs(dy) / dt;
          if (speed > 0.3) { // fast enough flick
            if (dy < -30 && !lightOn) {
              flickSwitch(true);
            } else if (dy > 30 && lightOn) {
              flickSwitch(false);
            }
          }
        }
      }
    }
  } else {
    handVisible = false;
    indexTipHistory = [];

    // Mouse fallback
    if (mouseIsPressed) {
      handCursorX = mouseX;
      handCursorY = mouseY;
      handVisible = true;
    }
  }
}

function flickSwitch(on) {
  lightOn = on;
  lastFlickTime = millis();
  initAudio();
  playFlickSound(on);
  indexTipHistory = [];
}

function renderHandCursor() {
  if (!handVisible) return;

  push();
  noStroke();

  // Finger dot
  fill(251, 191, 36, 150);
  circle(handCursorX, handCursorY, 14);
  fill(255, 255, 255, 200);
  circle(handCursorX, handCursorY, 6);

  // Direction hint arrows near switch
  let d = Math.hypot(handCursorX - switchPlateX, handCursorY - switchPlateY);
  if (d < 120) {
    fill(251, 191, 36, 80);
    textAlign(CENTER, CENTER);
    textFont('Fredoka');
    textSize(16);
    if (lightOn) {
      text('↓', switchPlateX, switchPlateY + 55);
    } else {
      text('↑', switchPlateX, switchPlateY - 55);
    }
  }
  pop();
}

// ==========================================
// CONTROLS
// ==========================================
function setScene(scene) {
  currentScene = scene;
  generateScene();
}

function toggleFullscreen() {
  let fs = fullscreen();
  fullscreen(!fs);
}

function keyPressed() {
  initAudio();
  if (key === ' ' || key === 's' || key === 'S') {
    flickSwitch(!lightOn);
  } else if (key === 'f' || key === 'F') toggleFullscreen();
  else if (key === '1') setScene('bedroom');
  else if (key === '2') setScene('hallway');
  else if (key === '3') setScene('studio');
}

function mousePressed() {
  initAudio();
  let d = Math.hypot(mouseX - switchPlateX, mouseY - switchPlateY);
  if (d < 80) {
    flickSwitch(!lightOn);
  }
}

// ==========================================
// STATUS
// ==========================================
function updateStatus() {
  let elem = document.getElementById('light-status');
  if (elem) {
    elem.innerText = lightOn ?
      'Lights ON - Flick down to turn off' :
      'Lights OFF - Flick the switch up!';
    elem.style.color = lightOn ? '#fbbf24' : '#94a3b8';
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

function playFlickSound(on) {
  if (!audioCtx) return;
  try {
    // Mechanical click sound
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 1200 : 800, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(200, audioCtx.currentTime + 0.04);
    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.06);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.06);

    // Electrical hum when turning on
    if (on) {
      let hum = audioCtx.createOscillator();
      let humGain = audioCtx.createGain();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(120, audioCtx.currentTime);
      humGain.gain.setValueAtTime(0.05, audioCtx.currentTime + 0.05);
      humGain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
      hum.connect(humGain);
      humGain.connect(audioCtx.destination);
      hum.start(audioCtx.currentTime + 0.05);
      hum.stop(audioCtx.currentTime + 0.3);
    }
  } catch (e) {}
}
