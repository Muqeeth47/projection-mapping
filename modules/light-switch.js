/**
 * LIGHT SWITCH: a wall switch that lights a drawn room.
 *
 *   Flick a fingertip up or down across the switch to turn the light on or off.
 *   Pinch the switch (or click it) to toggle it.
 *
 * Keys: Space or S toggles the light, 1 to 3 pick a room.
 */

// Light state
let lightOn = false;
let lightBrightness = 0; // 0 = dark, 1 = fully lit (animated)
let switchPosition = 0;  // 0 = down (off), 1 = up (on) (animated)

// Flick detection: recent fingertip heights per hand
let tipHistory = new Map(); // hand.id -> [{ y, time }]
const FLICK_HISTORY_SIZE = 8;
let lastFlickTime = 0;
const FLICK_COOLDOWN = 500;

// Scene
let currentScene = 'bedroom';

// Room furniture (generated per scene)
let roomElements = [];

// One cursor per hand this frame: { x, y }
let cursors = [];

// Switch plate position (center of screen)
let switchPlateX = 0;
let switchPlateY = 0;
let switchPlateW = 80;
let switchPlateH = 130;

// Dust particles (visible in light beams)
let dustParticles = [];

let edgeShade = null;

// ==========================================
// SETUP
// ==========================================
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });

  switchPlateX = width / 2;
  switchPlateY = height / 2;

  generateScene();
  generateDust();
  edgeShade = Lab.fx.edgeShade(width, height);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  switchPlateX = width / 2;
  switchPlateY = height / 2;
  generateScene();
  generateDust();
  edgeShade = Lab.fx.edgeShade(width, height);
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
  Lab.update(width, height);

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

  // Keep the edges of the lit room dark: a projector cannot throw black
  if (lightBrightness > 0.01) drawingContext.drawImage(edgeShade, 0, 0);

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
  textFont('Familjen Grotesk, system-ui, sans-serif');
  textSize(10);
  textAlign(CENTER, CENTER);
  text('On', cx, cy - 33);
  text('Off', cx, cy + 33);

  // Highlight when hand is near
  for (const c of cursors) {
    let d = Math.hypot(c.x - cx, c.y - cy);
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
  cursors = [];
  const now = millis();
  const live = new Set();

  for (const hand of Lab.hands) {
    live.add(hand.id);
    // The mouse stands in as a fingertip at the pointer itself.
    const tip = hand.mouse ? Lab.pointer : hand.index;
    const x = tip.x, y = tip.y;
    cursors.push({ x, y });

    const d = Math.hypot(x - switchPlateX, y - switchPlateY);

    // Pinch (or click) on the switch toggles it
    if (hand.pinchStart && d < 80 && now - lastFlickTime > FLICK_COOLDOWN) {
      flickSwitch(!lightOn);
      continue;
    }

    let history = tipHistory.get(hand.id);
    if (!history) { history = []; tipHistory.set(hand.id, history); }
    history.push({ y, time: now });
    if (history.length > FLICK_HISTORY_SIZE) history.shift();

    // A flick is a fast up or down move near the switch
    if (d < 120 && history.length >= 4 && now - lastFlickTime > FLICK_COOLDOWN) {
      const oldest = history[0];
      const newest = history[history.length - 1];
      const dy = newest.y - oldest.y;
      const dt = newest.time - oldest.time;

      if (dt > 0 && dt < 400 && Math.abs(dy) / dt > 0.3) {
        if (dy < -30 && !lightOn) flickSwitch(true);
        else if (dy > 30 && lightOn) flickSwitch(false);
      }
    }
  }

  for (const id of tipHistory.keys()) if (!live.has(id)) tipHistory.delete(id);
}

function flickSwitch(on) {
  lightOn = on;
  lastFlickTime = millis();
  playFlickSound(on);
  tipHistory.clear();
}

function renderHandCursor() {
  if (!cursors.length) return;

  push();
  noStroke();
  let near = false;
  for (const c of cursors) {
    // Finger dot
    fill(251, 191, 36, 150);
    circle(c.x, c.y, 14);
    fill(255, 255, 255, 200);
    circle(c.x, c.y, 6);
    if (Math.hypot(c.x - switchPlateX, c.y - switchPlateY) < 120) near = true;
  }

  // A small pointer by the switch shows which way to flick
  if (near) {
    fill(251, 191, 36, 110);
    const dir = lightOn ? 1 : -1;
    const ty = switchPlateY + dir * (switchPlateH / 2 + 16);
    triangle(switchPlateX - 9, ty, switchPlateX + 9, ty, switchPlateX, ty + dir * 12);
  }
  pop();
}

// ==========================================
// CONTROLS
// ==========================================
function setScene(scene) {
  currentScene = scene;
  generateScene();
  for (const name of ['bedroom', 'hallway', 'studio']) {
    const b = document.getElementById('scene-' + name);
    if (b) b.classList.toggle('active', name === scene);
  }
}

function keyPressed() {
  if (key === ' ' || key === 's' || key === 'S') {
    flickSwitch(!lightOn);
    return false;
  } else if (key === '1') setScene('bedroom');
  else if (key === '2') setScene('hallway');
  else if (key === '3') setScene('studio');
}

// ==========================================
// STATUS
// ==========================================
let shownStatus = '';
function updateStatus() {
  const text = lightOn ? 'Light is on' : 'Light is off';
  if (text === shownStatus) return;
  shownStatus = text;
  const elem = document.getElementById('light-status');
  if (elem) elem.textContent = text;
}

// ==========================================
// SOUND
// ==========================================
function playFlickSound(on) {
  // Mechanical click
  Lab.sound.tone(on ? 1200 : 800, 0.06, 'square', 0.1, 200);
  // Electrical hum when turning on
  if (on) setTimeout(() => Lab.sound.tone(120, 0.25, 'sine', 0.05), 50);
}
