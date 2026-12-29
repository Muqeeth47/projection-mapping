/**
 * SHADOW PLAY — Interactive Shadow Physics Engine
 * Your hand shadow pushes, launches, and interacts with physics objects.
 * Inspired by @buildwbrendan's projection mapping "Shadows" series.
 * Technologies: p5.js, Google MediaPipe Hands, 2D Physics
 */

// ==========================================
// GLOBAL STATE
// ==========================================
let videoElement = null;
let mediaPipeHands = null;
let mediaPipeCamera = null;
let detectedHands = [];

// Physics objects
let physicsObjects = [];
const MAX_OBJECTS = 60;
const GRAVITY = 0.35;
let gravityEnabled = true;

// Hand shadow state (polygon vertices per hand)
let handShadows = []; // Array of { polygon: [{x,y}], palmX, palmY, prevPalmX, prevPalmY, velX, velY }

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

  videoElement = document.createElement('video');
  videoElement.setAttribute('playsinline', '');
  videoElement.setAttribute('autoplay', '');
  videoElement.setAttribute('muted', '');
  videoElement.style.display = 'none';
  document.body.appendChild(videoElement);

  initMediaPipe();
  spawnBatch('mix');
}

function windowResized() {
  let container = document.getElementById('canvas-container');
  if (container) resizeCanvas(container.clientWidth, container.clientHeight);
  else resizeCanvas(windowWidth, windowHeight);
}

function initMediaPipe() {
  if (typeof Hands === 'undefined') return;

  mediaPipeHands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
  });

  mediaPipeHands.setOptions({
    maxNumHands: 2,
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
// MAIN DRAW LOOP
// ==========================================
function draw() {
  background(10, 10, 26);

  // Faint camera feed in background
  if (videoElement && videoElement.readyState >= 2) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, 30);
    drawingContext.drawImage(videoElement, 0, 0, width, height);
    noTint();
    pop();
  }

  updateHandShadows();
  updatePhysics();
  resolveHandCollisions();

  renderHandShadows();
  renderPhysicsObjects();
  renderSparks();

  updateStatusBadge();
}

// ==========================================
// HAND SHADOW EXTRACTION
// ==========================================
function updateHandShadows() {
  let newShadows = [];

  for (let i = 0; i < detectedHands.length; i++) {
    let lm = detectedHands[i];
    if (!lm || lm.length === 0) continue;

    // Convert landmarks to screen coords (mirrored)
    let pts = [];
    for (let k = 0; k < lm.length; k++) {
      pts.push({ x: (1 - lm[k].x) * width, y: lm[k].y * height });
    }

    // Build hand shadow polygon using convex hull of key landmarks
    // Thumb: 1-4, Index: 5-8, Middle: 9-12, Ring: 13-16, Pinky: 17-20, Wrist: 0
    let hullPoints = [
      pts[0],  // wrist
      pts[1], pts[2], pts[3], pts[4],   // thumb
      pts[5], pts[6], pts[7], pts[8],   // index
      pts[9], pts[10], pts[11], pts[12], // middle
      pts[13], pts[14], pts[15], pts[16], // ring
      pts[17], pts[18], pts[19], pts[20]  // pinky
    ];

    let hull = convexHull(hullPoints);
    let palm = pts[9]; // palm center

    // Find previous shadow for velocity tracking
    let prevShadow = (i < handShadows.length) ? handShadows[i] : null;
    let velX = prevShadow ? (palm.x - prevShadow.palmX) : 0;
    let velY = prevShadow ? (palm.y - prevShadow.palmY) : 0;

    newShadows.push({
      polygon: hull,
      palmX: palm.x,
      palmY: palm.y,
      prevPalmX: prevShadow ? prevShadow.palmX : palm.x,
      prevPalmY: prevShadow ? prevShadow.palmY : palm.y,
      velX: velX,
      velY: velY,
      allPoints: pts
    });
  }

  handShadows = newShadows;
}

function convexHull(points) {
  if (points.length < 3) return points.slice();

  let sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  let lower = [];
  for (let p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  let upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    let p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// ==========================================
// RENDERING
// ==========================================
function renderHandShadows() {
  for (let shadow of handShadows) {
    let poly = shadow.polygon;
    if (poly.length < 3) continue;

    // Large dark shadow (projected)
    push();
    drawingContext.shadowColor = 'rgba(168, 85, 247, 0.3)';
    drawingContext.shadowBlur = 40;

    fill(5, 5, 20, 200);
    stroke(168, 85, 247, 60);
    strokeWeight(2);
    beginShape();
    for (let pt of poly) vertex(pt.x, pt.y);
    endShape(CLOSE);

    drawingContext.shadowBlur = 0;
    pop();

    // Finger skeleton lines
    let pts = shadow.allPoints;
    push();
    stroke(168, 85, 247, 120);
    strokeWeight(1.5);
    let connections = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [0,9],[9,10],[10,11],[11,12],
      [0,13],[13,14],[14,15],[15,16],
      [0,17],[17,18],[18,19],[19,20],
      [5,9],[9,13],[13,17]
    ];
    for (let [a, b] of connections) {
      if (pts[a] && pts[b]) line(pts[a].x, pts[a].y, pts[b].x, pts[b].y);
    }

    // Fingertip glow dots
    fill(168, 85, 247, 200);
    noStroke();
    for (let tip of [4, 8, 12, 16, 20]) {
      if (pts[tip]) circle(pts[tip].x, pts[tip].y, 10);
    }
    pop();
  }
}

function renderPhysicsObjects() {
  push();
  for (let obj of physicsObjects) {
    let alpha = obj.life > 0.9 ? map(obj.life, 1.0, 0.9, 0, 255) : 255;
    if (obj.life < 0.1) alpha = map(obj.life, 0.1, 0, 255, 0);

    if (obj.type === 'box') {
      push();
      translate(obj.x, obj.y);
      rotate(obj.angle);

      // Glow
      drawingContext.shadowColor = obj.color + '80';
      drawingContext.shadowBlur = 12;

      fill(obj.color + hex(Math.floor(alpha * 0.3), 2));
      stroke(obj.color);
      strokeWeight(1.5);
      rectMode(CENTER);
      rect(0, 0, obj.w, obj.h, 4);

      drawingContext.shadowBlur = 0;
      pop();
    } else {
      // Glow
      push();
      drawingContext.shadowColor = obj.color + '80';
      drawingContext.shadowBlur = 12;

      fill(obj.color + hex(Math.floor(alpha * 0.3), 2));
      stroke(obj.color);
      strokeWeight(1.5);
      circle(obj.x, obj.y, obj.r * 2);

      drawingContext.shadowBlur = 0;
      pop();
    }
  }
  pop();
}

// ==========================================
// PHYSICS ENGINE
// ==========================================
let sparkParticles = [];

function updatePhysics() {
  let timeScale = 1;

  for (let i = physicsObjects.length - 1; i >= 0; i--) {
    let obj = physicsObjects[i];

    if (gravityEnabled) obj.vy += GRAVITY * timeScale;

    obj.vx *= 0.995;
    obj.vy *= 0.995;

    obj.x += obj.vx * timeScale;
    obj.y += obj.vy * timeScale;

    if (obj.type === 'box') obj.angle += obj.angVel * timeScale;
    obj.angVel *= 0.98;

    let bottom = obj.type === 'box' ? obj.y + obj.h / 2 : obj.y + obj.r;
    if (bottom > height) {
      if (obj.type === 'box') obj.y = height - obj.h / 2;
      else obj.y = height - obj.r;
      obj.vy *= -0.5;
      obj.vx *= 0.8;
      if (Math.abs(obj.vy) < 0.5) obj.vy = 0;
    }

    let left = obj.type === 'box' ? obj.x - obj.w / 2 : obj.x - obj.r;
    let right = obj.type === 'box' ? obj.x + obj.w / 2 : obj.x + obj.r;

    if (left < 0) {
      if (obj.type === 'box') obj.x = obj.w / 2;
      else obj.x = obj.r;
      obj.vx *= -0.6;
    }
    if (right > width) {
      if (obj.type === 'box') obj.x = width - obj.w / 2;
      else obj.x = width - obj.r;
      obj.vx *= -0.6;
    }

    let top = obj.type === 'box' ? obj.y - obj.h / 2 : obj.y - obj.r;
    if (top < 0) {
      if (obj.type === 'box') obj.y = obj.h / 2;
      else obj.y = obj.r;
      obj.vy *= -0.6;
    }
  }

  resolveObjectCollisions();
  updateSparks();
}

function resolveObjectCollisions() {
  for (let i = 0; i < physicsObjects.length; i++) {
    for (let j = i + 1; j < physicsObjects.length; j++) {
      let a = physicsObjects[i], b = physicsObjects[j];
      let ra = a.type === 'box' ? Math.max(a.w, a.h) / 2 : a.r;
      let rb = b.type === 'box' ? Math.max(b.w, b.h) / 2 : b.r;
      let dx = b.x - a.x, dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      let minDist = ra + rb;

      if (dist < minDist && dist > 0) {
        let nx = dx / dist, ny = dy / dist;
        let overlap = minDist - dist;
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;

        let dvx = a.vx - b.vx, dvy = a.vy - b.vy;
        let dot = dvx * nx + dvy * ny;
        if (dot > 0) {
          a.vx -= dot * nx * 0.5;
          a.vy -= dot * ny * 0.5;
          b.vx += dot * nx * 0.5;
          b.vy += dot * ny * 0.5;

          let speed = Math.hypot(dvx, dvy);
          if (speed > 3) {
            for (let k = 0; k < 4; k++) {
              sparkParticles.push({
                x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
                vx: (Math.random() - 0.5) * speed * 0.8,
                vy: (Math.random() - 0.5) * speed * 0.8,
                life: 1.0, color: a.color
              });
            }
          }
        }
      }
    }
  }
}

function updateSparks() {
  for (let i = sparkParticles.length - 1; i >= 0; i--) {
    let s = sparkParticles[i];
    s.x += s.vx; s.y += s.vy;
    s.vy += 0.15;
    s.life -= 0.04;
    if (s.life <= 0) sparkParticles.splice(i, 1);
  }
}

function renderSparks() {
  push();
  noStroke();
  for (let s of sparkParticles) {
    fill(s.color + hex(Math.floor(s.life * 200), 2));
    circle(s.x, s.y, s.life * 5);
  }
  pop();
}

function resolveHandCollisions() {
  for (let shadow of handShadows) {
    let poly = shadow.polygon;
    if (poly.length < 3) continue;

    for (let obj of physicsObjects) {
      let objCenter = { x: obj.x, y: obj.y };
      let objRadius = obj.type === 'box' ? Math.max(obj.w, obj.h) / 2 : obj.r;

      if (pointInPolygon(objCenter, poly) || polygonCircleOverlap(poly, objCenter, objRadius)) {
        // Push object away from palm center
        let dx = obj.x - shadow.palmX;
        let dy = obj.y - shadow.palmY;
        let d = Math.hypot(dx, dy) || 1;

        let pushForce = 8;
        obj.vx += (dx / d) * pushForce + shadow.velX * 0.6;
        obj.vy += (dy / d) * pushForce + shadow.velY * 0.6;

        if (obj.type === 'box') {
          obj.angVel += (shadow.velX * 0.02) * (Math.random() > 0.5 ? 1 : -1);
        }

        // Nudge out of shadow
        obj.x += (dx / d) * 3;
        obj.y += (dy / d) * 3;

        playCollisionSound(d);
      }
    }
  }
}

function pointInPolygon(pt, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    let xi = polygon[i].x, yi = polygon[i].y;
    let xj = polygon[j].x, yj = polygon[j].y;
    let intersect = ((yi > pt.y) !== (yj > pt.y)) &&
      (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonCircleOverlap(polygon, center, radius) {
  for (let i = 0; i < polygon.length; i++) {
    let a = polygon[i];
    let b = polygon[(i + 1) % polygon.length];
    let closest = closestPointOnSegment(center, a, b);
    let d = Math.hypot(center.x - closest.x, center.y - closest.y);
    if (d < radius) return true;
  }
  return false;
}

function closestPointOnSegment(p, a, b) {
  let abx = b.x - a.x, aby = b.y - a.y;
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby);
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + t * abx, y: a.y + t * aby };
}

// ==========================================
// OBJECT SPAWNING
// ==========================================
function spawnBatch(type) {
  initAudio();
  let count = 12;
  let colors = ['#00f0ff', '#a855f7', '#f59e0b', '#10b981', '#ff0077', '#3b82f6'];

  for (let i = 0; i < count; i++) {
    if (physicsObjects.length >= MAX_OBJECTS) physicsObjects.shift();

    let x = random(80, width - 80);
    let y = random(30, height * 0.3);
    let color = colors[Math.floor(random(colors.length))];

    let spawnType;
    if (type === 'boxes') spawnType = 'box';
    else if (type === 'balls') spawnType = 'ball';
    else spawnType = random() > 0.5 ? 'box' : 'ball';

    if (spawnType === 'box') {
      physicsObjects.push({
        type: 'box',
        x: x, y: y,
        w: random(25, 50), h: random(25, 50),
        vx: random(-2, 2), vy: random(0, 2),
        angle: random(TWO_PI),
        angVel: random(-0.05, 0.05),
        color: color,
        life: 1.0
      });
    } else {
      physicsObjects.push({
        type: 'ball',
        x: x, y: y,
        r: random(12, 28),
        vx: random(-2, 2), vy: random(0, 2),
        angle: 0, angVel: 0,
        color: color,
        life: 1.0
      });
    }
  }

  playTone(523, 0.1);
}

function clearObjects() {
  physicsObjects = [];
  playTone(300, 0.1);
}

function toggleGravity() {
  gravityEnabled = !gravityEnabled;
  let btn = document.getElementById('gravity-btn');
  if (btn) {
    btn.classList.toggle('active', !gravityEnabled);
  }
  playTone(gravityEnabled ? 440 : 660, 0.1);
}

function toggleFullscreen() {
  let fs = fullscreen();
  fullscreen(!fs);
}

// ==========================================
// INPUT
// ==========================================
function keyPressed() {
  initAudio();
  if (key === 'b' || key === 'B') spawnBatch('boxes');
  else if (key === 'n' || key === 'N') spawnBatch('balls');
  else if (key === 'm' || key === 'M') spawnBatch('mix');
  else if (key === 'c' || key === 'C') clearObjects();
  else if (key === 'g' || key === 'G') toggleGravity();
  else if (key === 'f' || key === 'F') toggleFullscreen();
}

function mousePressed() {
  initAudio();
  // Spawn a single object at mouse
  if (physicsObjects.length >= MAX_OBJECTS) physicsObjects.shift();
  let color = ['#00f0ff', '#a855f7', '#f59e0b', '#10b981'][Math.floor(random(4))];
  if (random() > 0.5) {
    physicsObjects.push({
      type: 'box', x: mouseX, y: mouseY,
      w: random(25, 45), h: random(25, 45),
      vx: 0, vy: 0, angle: random(TWO_PI), angVel: 0,
      color: color, life: 1.0
    });
  } else {
    physicsObjects.push({
      type: 'ball', x: mouseX, y: mouseY,
      r: random(12, 25), vx: 0, vy: 0,
      angle: 0, angVel: 0, color: color, life: 1.0
    });
  }
}

// ==========================================
// STATUS
// ==========================================
function updateStatusBadge() {
  let countElem = document.getElementById('object-count');
  let handElem = document.getElementById('hand-status');
  if (countElem) countElem.innerText = physicsObjects.length + ' objects';
  if (handElem) {
    let n = handShadows.length;
    handElem.innerText = n === 0 ? 'No hands detected' : n + ' hand' + (n > 1 ? 's' : '') + ' tracked';
    handElem.style.color = n > 0 ? '#a855f7' : '#94a3b8';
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

function playTone(freq, duration) {
  if (!audioCtx) return;
  try {
    let osc = audioCtx.createOscillator();
    let gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (e) {}
}

let lastCollisionSound = 0;
function playCollisionSound(dist) {
  let now = performance.now();
  if (now - lastCollisionSound < 80) return;
  lastCollisionSound = now;
  let freq = map(dist, 0, 200, 800, 300);
  playTone(freq, 0.06);
}
