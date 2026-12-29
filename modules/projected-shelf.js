/**
 * PROJECTED SHELF: shelves on the wall with things on them to grab, move and throw.
 *
 *   Pinch near a thing   picks it up (the nearest one within reach)
 *   Move while pinching  carries it
 *   Let go               drops it, or throws it if the hand was moving
 *
 * Keys: 1 2 3 shelf style, R put everything back.
 * Camera, tracking, the mouse fallback and sound all come from core/lab-core.js.
 */

let W, H;

let shelfStyle = 'modern';
const NUM_SHELVES = 4;
let shelves = [];

let objects = [];
let grabbedObj = null;
let grabHandId = null;       // Lab hand id that is holding grabbedObj
const GRAVITY = 0.35;
const FRICTION = 0.92;
const BOUNCE = 0.35;
const FLOOR_Y_OFFSET = 40;
const GRAB_REACH = 80;

let lastClinkAt = 0;
let shownStatus = '';

function playThud() { Lab.sound.tone(80, 0.15, 'sine', 0.15, 40); }

function playClink() {
  const now = performance.now();
  if (now - lastClinkAt < 60) return;   // a pile settling would otherwise ring every frame
  lastClinkAt = now;
  Lab.sound.tone(1200 + Math.random() * 600, 0.1, 'triangle', 0.06, 800);
}

function playWhoosh() { Lab.sound.noise(0.2, 0.08, 1500, 1); }

// ===== SHELF STYLES =====
const STYLES = {
  modern: {
    shelfColor: [240, 240, 245],
    shelfHighlight: [255, 255, 255],
    shelfShadow: [200, 200, 210],
    bracketColor: [180, 180, 190],
    bgTop: '#1a1a2e',
    bgBot: '#16213e',
    wallColor: [30, 30, 50],
    shelfThickness: 10,
    edgeGlow: null
  },
  rustic: {
    shelfColor: [140, 100, 60],
    shelfHighlight: [170, 130, 85],
    shelfShadow: [90, 65, 35],
    bracketColor: [60, 55, 50],
    bgTop: '#2a1f14',
    bgBot: '#1a140e',
    wallColor: [42, 32, 22],
    shelfThickness: 14,
    edgeGlow: null
  },
  neon: {
    shelfColor: [25, 25, 35],
    shelfHighlight: [35, 35, 50],
    shelfShadow: [15, 15, 20],
    bracketColor: [20, 20, 30],
    bgTop: '#050510',
    bgBot: '#080818',
    wallColor: [10, 10, 18],
    shelfThickness: 8,
    edgeGlow: [0, 240, 255]
  }
};

// ===== OBJECT TYPES =====
function createBook(x, y) {
  const colors = [[180,50,50],[50,80,160],[60,140,80],[180,140,40],[140,50,140],[50,140,140]];
  const c = colors[Math.floor(Math.random() * colors.length)];
  return { type: 'book', x, y, w: 14 + Math.random() * 10, h: 40 + Math.random() * 20, vx: 0, vy: 0, color: c, grounded: true, rotation: 0 };
}

function createTrophy(x, y) {
  return { type: 'trophy', x, y, w: 24, h: 45, vx: 0, vy: 0, color: [218, 165, 32], grounded: true, rotation: 0 };
}

function createPlant(x, y) {
  return { type: 'plant', x, y, w: 30, h: 45, vx: 0, vy: 0, color: [60, 140, 60], potColor: [160, 82, 45], grounded: true, rotation: 0 };
}

function createFrame(x, y) {
  const hues = [[200,180,160],[160,180,200],[180,160,180]];
  return { type: 'frame', x, y, w: 32, h: 38, vx: 0, vy: 0, color: hues[Math.floor(Math.random() * hues.length)], grounded: true, rotation: 0 };
}

function createClock(x, y) {
  return { type: 'clock', x, y, w: 34, h: 34, vx: 0, vy: 0, color: [240, 240, 240], grounded: true, rotation: 0 };
}

function createVase(x, y) {
  const hues = [[100,160,200],[200,100,120],[160,200,120]];
  return { type: 'vase', x, y, w: 22, h: 42, vx: 0, vy: 0, color: hues[Math.floor(Math.random() * hues.length)], grounded: true, rotation: 0 };
}

// ===== INIT =====
function buildShelves() {
  shelves = [];
  const margin = 80;
  const usableH = H - margin * 2 - FLOOR_Y_OFFSET;
  const spacing = usableH / (NUM_SHELVES + 1);
  for (let i = 0; i < NUM_SHELVES; i++) {
    const sy = margin + spacing * (i + 1);
    shelves.push({ y: sy, x: W * 0.1, w: W * 0.8 });
  }
}

function spawnObjects() {
  objects = [];
  if (shelves.length === 0) return;
  const creators = [createBook, createBook, createBook, createTrophy, createPlant, createPlant, createFrame, createFrame, createClock, createVase, createVase, createBook];
  for (let i = 0; i < creators.length; i++) {
    const si = i % shelves.length;
    const shelf = shelves[si];
    const ox = shelf.x + 30 + (i * (shelf.w - 60) / creators.length) + Math.random() * 15;
    const obj = creators[i](ox, shelf.y);
    obj.y = shelf.y - obj.h;
    objects.push(obj);
  }
  grabbedObj = null;
  grabHandId = null;
  updateStatus();
}

function resetObjects() { spawnObjects(); }
window.resetObjects = resetObjects;

// ===== DRAWING OBJECTS =====
function drawObject(obj) {
  push();
  translate(obj.x + obj.w / 2, obj.y + obj.h / 2);

  if (obj === grabbedObj) {
    // glow when grabbed
    noStroke();
    fill(167, 139, 250, 40);
    ellipse(0, 0, obj.w + 20, obj.h + 20);
  }

  switch (obj.type) {
    case 'book': {
      noStroke();
      fill(obj.color[0], obj.color[1], obj.color[2]);
      rect(-obj.w / 2, -obj.h / 2, obj.w, obj.h, 1);
      // Spine detail
      fill(obj.color[0] * 0.7, obj.color[1] * 0.7, obj.color[2] * 0.7);
      rect(-obj.w / 2, -obj.h / 2, 3, obj.h);
      // Page edges
      fill(240, 235, 220);
      rect(-obj.w / 2 + 3, -obj.h / 2 + 2, obj.w - 5, 2);
      rect(-obj.w / 2 + 3, obj.h / 2 - 4, obj.w - 5, 2);
      break;
    }
    case 'trophy': {
      noStroke();
      // Pedestal
      fill(obj.color[0] * 0.8, obj.color[1] * 0.8, obj.color[2] * 0.8);
      rect(-8, obj.h / 2 - 10, 16, 10, 1);
      rect(-5, obj.h / 2 - 14, 10, 4);
      // Stem
      fill(obj.color[0], obj.color[1], obj.color[2]);
      rect(-2, -5, 4, obj.h / 2 - 5);
      // Cup
      fill(obj.color[0], obj.color[1], obj.color[2]);
      arc(0, -8, 20, 22, PI, 0, CHORD);
      // Shine
      fill(255, 255, 200, 80);
      ellipse(-3, -12, 4, 8);
      break;
    }
    case 'plant': {
      noStroke();
      // Pot
      fill(obj.potColor[0], obj.potColor[1], obj.potColor[2]);
      quad(-10, 2, 10, 2, 8, obj.h / 2, -8, obj.h / 2);
      fill(obj.potColor[0] * 0.85, obj.potColor[1] * 0.85, obj.potColor[2] * 0.85);
      rect(-11, 0, 22, 5, 1);
      // Foliage
      fill(obj.color[0], obj.color[1], obj.color[2]);
      ellipse(0, -8, 22, 20);
      fill(obj.color[0] + 20, obj.color[1] + 30, obj.color[2] + 10);
      ellipse(-5, -12, 14, 12);
      ellipse(6, -6, 12, 14);
      ellipse(-2, -16, 10, 10);
      break;
    }
    case 'frame': {
      // Outer frame
      stroke(120, 100, 80);
      strokeWeight(3);
      fill(obj.color[0], obj.color[1], obj.color[2]);
      rect(-obj.w / 2, -obj.h / 2, obj.w, obj.h, 2);
      // Inner mat
      noStroke();
      fill(240, 235, 225);
      rect(-obj.w / 2 + 4, -obj.h / 2 + 4, obj.w - 8, obj.h - 8);
      // The photo: simple abstract shapes
      fill(120, 180, 220);
      rect(-obj.w / 2 + 6, -obj.h / 2 + 6, obj.w - 12, obj.h - 16);
      fill(80, 140, 80);
      ellipse(0, 4, 14, 10);
      fill(200, 180, 60);
      ellipse(6, -6, 6, 6);
      break;
    }
    case 'clock': {
      let r = obj.w / 2 - 2;
      // Body
      stroke(80);
      strokeWeight(2);
      fill(obj.color[0], obj.color[1], obj.color[2]);
      ellipse(0, 0, r * 2);
      // Tick marks
      stroke(60);
      strokeWeight(1);
      for (let a = 0; a < 12; a++) {
        let ang = a * (TWO_PI / 12) - HALF_PI;
        line(cos(ang) * (r - 3), sin(ang) * (r - 3), cos(ang) * (r - 6), sin(ang) * (r - 6));
      }
      // Hands (animated)
      let sec = (millis() * 0.0012) % TWO_PI;
      let min = sec / 12;
      stroke(30);
      strokeWeight(2);
      line(0, 0, cos(min - HALF_PI) * (r * 0.5), sin(min - HALF_PI) * (r * 0.5));
      strokeWeight(1);
      stroke(180, 0, 0);
      line(0, 0, cos(sec - HALF_PI) * (r * 0.65), sin(sec - HALF_PI) * (r * 0.65));
      // Center dot
      noStroke();
      fill(30);
      ellipse(0, 0, 3);
      break;
    }
    case 'vase': {
      noStroke();
      fill(obj.color[0], obj.color[1], obj.color[2]);
      beginShape();
      vertex(-6, obj.h / 2);
      bezierVertex(-10, obj.h / 4, -10, -obj.h / 6, -4, -obj.h / 3);
      vertex(-3, -obj.h / 2 + 2);
      vertex(3, -obj.h / 2 + 2);
      vertex(4, -obj.h / 3);
      bezierVertex(10, -obj.h / 6, 10, obj.h / 4, 6, obj.h / 2);
      endShape(CLOSE);
      // Rim
      fill(obj.color[0] * 0.85, obj.color[1] * 0.85, obj.color[2] * 0.85);
      ellipse(0, -obj.h / 2 + 3, 8, 4);
      // Highlight
      fill(255, 255, 255, 40);
      ellipse(-3, 0, 4, obj.h * 0.5);
      break;
    }
  }
  pop();
}

// ===== SHELF RENDERING =====
function drawShelves() {
  const s = STYLES[shelfStyle];
  const thick = s.shelfThickness;

  for (let shelf of shelves) {
    // Shadow under shelf
    noStroke();
    for (let i = 5; i >= 1; i--) {
      fill(0, 0, 0, 8 * i);
      rect(shelf.x + 2, shelf.y + i * 2, shelf.w - 4, 3);
    }

    // Shelf body
    fill(s.shelfColor[0], s.shelfColor[1], s.shelfColor[2]);
    rect(shelf.x, shelf.y - thick, shelf.w, thick, 2);

    // Top highlight
    fill(s.shelfHighlight[0], s.shelfHighlight[1], s.shelfHighlight[2], 120);
    rect(shelf.x + 2, shelf.y - thick, shelf.w - 4, 3, 1);

    // Bottom shadow line
    fill(s.shelfShadow[0], s.shelfShadow[1], s.shelfShadow[2]);
    rect(shelf.x, shelf.y - 2, shelf.w, 2);

    // Brackets
    fill(s.bracketColor[0], s.bracketColor[1], s.bracketColor[2]);
    const bracketW = 6;
    const bracketH = 18;
    const bracketInset = 40;

    if (shelfStyle === 'rustic') {
      // L-shaped iron brackets
      rect(shelf.x + bracketInset, shelf.y, bracketW, bracketH);
      rect(shelf.x + bracketInset, shelf.y, bracketH, bracketW);
      rect(shelf.x + shelf.w - bracketInset - bracketW, shelf.y, bracketW, bracketH);
      rect(shelf.x + shelf.w - bracketInset - bracketH, shelf.y, bracketH, bracketW);
    } else if (shelfStyle === 'modern') {
      // Minimal pin brackets
      rect(shelf.x + bracketInset, shelf.y, 3, 12);
      rect(shelf.x + shelf.w - bracketInset - 3, shelf.y, 3, 12);
    }

    // Neon glow: wide faint strokes under a thin bright one
    if (s.edgeGlow) {
      const [gr, gg, gb] = s.edgeGlow;
      noFill();
      stroke(gr, gg, gb, 22);
      strokeWeight(14);
      line(shelf.x, shelf.y - 1, shelf.x + shelf.w, shelf.y - 1);
      stroke(gr, gg, gb, 55);
      strokeWeight(6);
      line(shelf.x, shelf.y - 1, shelf.x + shelf.w, shelf.y - 1);
      stroke(gr, gg, gb, 200);
      strokeWeight(1.5);
      line(shelf.x, shelf.y - 1, shelf.x + shelf.w, shelf.y - 1);
      noStroke();
    }
  }
}

// ===== PHYSICS =====
function updatePhysics() {
  const floorY = H - FLOOR_Y_OFFSET;

  for (let obj of objects) {
    if (obj === grabbedObj) continue;

    // Apply gravity
    obj.vy += GRAVITY;
    obj.vx *= FRICTION;

    obj.x += obj.vx;
    obj.y += obj.vy;

    obj.grounded = false;

    // Check shelf collisions (land on top)
    for (let shelf of shelves) {
      const thick = STYLES[shelfStyle].shelfThickness;
      const shelfTop = shelf.y - thick;
      const objBottom = obj.y + obj.h;
      const prevBottom = objBottom - obj.vy;

      if (obj.x + obj.w > shelf.x && obj.x < shelf.x + shelf.w) {
        // Landing on top
        if (prevBottom <= shelfTop + 2 && objBottom >= shelfTop && obj.vy > 0) {
          obj.y = shelfTop - obj.h;
          if (Math.abs(obj.vy) > 2) playThud();
          obj.vy = -obj.vy * BOUNCE;
          if (Math.abs(obj.vy) < 1) { obj.vy = 0; obj.grounded = true; }
          obj.vx *= 0.8;
        }
        // Hitting bottom of shelf
        if (obj.y < shelf.y && obj.y + obj.h > shelf.y - thick && obj.vy < 0) {
          obj.y = shelf.y;
          obj.vy = Math.abs(obj.vy) * BOUNCE;
        }
      }
    }

    // Floor collision
    if (obj.y + obj.h > floorY) {
      obj.y = floorY - obj.h;
      if (Math.abs(obj.vy) > 2) playThud();
      obj.vy = -obj.vy * BOUNCE;
      if (Math.abs(obj.vy) < 1) { obj.vy = 0; obj.grounded = true; }
      obj.vx *= 0.8;
    }

    // Wall collision
    if (obj.x < 0) { obj.x = 0; obj.vx = Math.abs(obj.vx) * 0.5; }
    if (obj.x + obj.w > W) { obj.x = W - obj.w; obj.vx = -Math.abs(obj.vx) * 0.5; }
    if (obj.y < 0) { obj.y = 0; obj.vy = Math.abs(obj.vy) * 0.3; }
  }

  // Object-to-object collisions
  for (let i = 0; i < objects.length; i++) {
    if (objects[i] === grabbedObj) continue;
    for (let j = i + 1; j < objects.length; j++) {
      if (objects[j] === grabbedObj) continue;
      resolveCollision(objects[i], objects[j]);
    }
  }
}

function resolveCollision(a, b) {
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);

  if (overlapX <= 0 || overlapY <= 0) return;

  const speed = Math.abs(a.vx - b.vx) + Math.abs(a.vy - b.vy);
  if (speed > 1) playClink();

  if (overlapX < overlapY) {
    const push = overlapX / 2;
    if (a.x < b.x) { a.x -= push; b.x += push; }
    else { a.x += push; b.x -= push; }
    const temp = a.vx;
    a.vx = b.vx * 0.5;
    b.vx = temp * 0.5;
  } else {
    const push = overlapY / 2;
    if (a.y < b.y) { a.y -= push; b.y += push; }
    else { a.y += push; b.y -= push; }
    const temp = a.vy;
    a.vy = b.vy * 0.5;
    b.vy = temp * 0.5;
  }
}

// ===== HAND INTERACTION =====
function handleHands() {
  const handsNow = Lab.hands;

  if (grabbedObj) {
    const holder = handsNow.find(h => h.id === grabHandId);
    if (!holder || !holder.pinch) releaseObject(holder);
    else {
      grabbedObj.x = holder.pinchPoint.x - grabbedObj.w / 2;
      grabbedObj.y = holder.pinchPoint.y - grabbedObj.h / 2;
    }
  }

  if (grabbedObj) return;

  for (const hand of handsNow) {
    if (!hand.pinch) continue;
    const p = hand.pinchPoint;
    let closest = null;
    let closestDist = GRAB_REACH;
    for (const obj of objects) {
      const d = dist(p.x, p.y, obj.x + obj.w / 2, obj.y + obj.h / 2);
      if (d < closestDist) { closest = obj; closestDist = d; }
    }
    if (closest) {
      grabbedObj = closest;
      grabHandId = hand.id;
      grabbedObj.vx = 0;
      grabbedObj.vy = 0;
      grabbedObj.x = p.x - grabbedObj.w / 2;
      grabbedObj.y = p.y - grabbedObj.h / 2;
      updateStatus();
      break;
    }
  }
}

/** Let go. The hand's speed (pixels a second from the engine) becomes the throw, in pixels a frame. */
function releaseObject(hand) {
  if (!grabbedObj) return;
  const vx = hand ? hand.vel.x / 60 : 0;
  const vy = hand ? hand.vel.y / 60 : 0;
  grabbedObj.vx = vx * 0.8;
  grabbedObj.vy = vy * 0.8;
  if (Math.hypot(vx, vy) > 8) playWhoosh();
  grabbedObj = null;
  grabHandId = null;
  updateStatus();
}

function updateStatus() {
  const text = grabbedObj ? 'Holding the ' + grabbedObj.type : objects.length + ' things on the shelves';
  if (text === shownStatus) return;
  shownStatus = text;
  const el = document.getElementById('shelf-status');
  if (el) el.textContent = text;
}

// ===== STYLE =====
function setStyle(name) {
  if (!STYLES[name]) return;
  shelfStyle = name;
  document.querySelectorAll('[id^="style-"]').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('style-' + name);
  if (btn) btn.classList.add('active');
}
window.setStyle = setStyle;

// ===== P5.JS =====
function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  Lab.start({ maxHands: 2 });
  W = width; H = height;
  buildShelves();
  spawnObjects();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  W = width; H = height;
  buildShelves();
  spawnObjects();
}

function draw() {
  Lab.update(width, height);

  // Wall colour for the chosen style
  const s = STYLES[shelfStyle];
  const bgGrad = drawingContext.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, s.bgTop);
  bgGrad.addColorStop(1, s.bgBot);
  drawingContext.fillStyle = bgGrad;
  drawingContext.fillRect(0, 0, W, H);

  // Floor line
  stroke(255, 255, 255, 20);
  strokeWeight(1);
  line(0, H - FLOOR_Y_OFFSET, W, H - FLOOR_Y_OFFSET);

  drawShelves();
  updatePhysics();
  handleHands();

  // Higher things first, so lower ones overlap them
  objects.sort((a, b) => a.y - b.y);
  for (const obj of objects) drawObject(obj);

  drawHandMarkers();
}

/** Thumb and finger dots that close into one dot on a pinch. The mouse only shows the pinch dot. */
function drawHandMarkers() {
  noStroke();
  for (const hand of Lab.hands) {
    if (hand.pinch) {
      const p = hand.pinchPoint;
      fill(167, 139, 250, 80);
      ellipse(p.x, p.y, 24, 24);
      fill(167, 139, 250, 200);
      ellipse(p.x, p.y, 8, 8);
    } else if (!hand.mouse) {
      const t = hand.pts[4], i = hand.pts[8];
      fill(255, 255, 255, 40);
      ellipse(t.x, t.y, 10);
      ellipse(i.x, i.y, 10);
      stroke(255, 255, 255, 20);
      strokeWeight(1);
      line(t.x, t.y, i.x, i.y);
      noStroke();
    }
  }
}

function keyPressed() {
  if (key === 'r' || key === 'R') resetObjects();
  else if (key === '1') setStyle('modern');
  else if (key === '2') setStyle('rustic');
  else if (key === '3') setStyle('neon');
}
