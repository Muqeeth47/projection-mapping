/**
 * LASER CAT: a cat that lives on your wall and cannot resist a red dot.
 *
 * Inspired by @buildwbrendan's digital cat, which chases a tracked laser pointer.
 * The cat here is drawn and animated from scratch.
 *
 *   Point a finger (or move the mouse)   the dot follows your fingertip
 *   Real laser pointer                    switch on "Track a real laser" and shine it at the wall
 *
 * The cat is a small state machine: sit -> stalk -> wiggle -> pounce -> sit, with a long chase
 * when the dot is far away and a nap when it has been gone for a while. If you outlined objects
 * in Wall Mapper, it walks over to the nearest one to sleep on top of it.
 *
 * Laser tracking: a laser dot is so bright it clips the camera sensor. Each scan takes the
 * brightest pixels in a small frame; if they form one tight spot (not a lamp or a window),
 * their centre is the dot, mapped to the wall like everything else.
 */

const SCAN_W = 160, SCAN_H = 90;

let cat = null;
let dot = null;              // { x, y, speed, seenAt }
let useLaser = false;
let lastScan = 0;
let caught = 0;
let puffs = [];

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 1 });
  cat = { x: width * 0.3, y: height * 0.7, vx: 0, vy: 0, state: 'sit', t: 0, facing: 1, walk: 0, tail: 0, jump: null };
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); }
function unit() { return Math.min(width, height) / 800; }

// ------------------------------------------------------------------ finding the dot
function scanForLaser() {
  const frame = Lab.grabFrame(SCAN_W, SCAN_H);
  if (!frame) return null;
  const d = frame.data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(d[i], d[i + 1], d[i + 2]); if (v > max) max = v; }
  if (max < 235) return null; // nothing bright enough to be a laser
  let sx = 0, sy = 0, n = 0, x0 = SCAN_W, x1 = 0, y0 = SCAN_H, y1 = 0;
  for (let y = 0; y < SCAN_H; y++) for (let x = 0; x < SCAN_W; x++) {
    const i = (y * SCAN_W + x) * 4;
    if (Math.max(d[i], d[i + 1], d[i + 2]) >= max - 8) {
      sx += x; sy += y; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  // a laser dot is tiny and compact; a lamp or a bright window is neither
  if (n === 0 || n > 60 || x1 - x0 > 12 || y1 - y0 > 12) return null;
  const s = Lab.camToScreen((sx / n + 0.5) / SCAN_W, (sy / n + 0.5) / SCAN_H);
  return { x: s[0] * width, y: s[1] * height };
}

function updateDot(dt) {
  let p = null;
  if (useLaser) {
    if (millis() - lastScan > 50) { lastScan = millis(); const found = scanForLaser(); if (found) p = found; else if (dot && millis() - dot.seenAt < 200) p = { x: dot.x, y: dot.y }; }
    else if (dot) p = { x: dot.x, y: dot.y };
  } else if (Lab.hands.length) {
    p = { x: Lab.hands[0].index.x, y: Lab.hands[0].index.y };
  }
  if (!p) { if (dot && millis() - dot.seenAt > 400) dot = null; return; }
  if (!dot) dot = { x: p.x, y: p.y, speed: 0, seenAt: millis() };
  const moved = Math.hypot(p.x - dot.x, p.y - dot.y);
  dot.speed = lerp(dot.speed, moved / dt, 0.3);
  dot.x = p.x; dot.y = p.y;
  if (moved > 0.5 || !useLaser) dot.seenAt = millis();
}

// ------------------------------------------------------------------ the cat's brain
function setState(s) { cat.state = s; cat.t = 0; }

function moveToward(tx, ty, speed, dt) {
  const dx = tx - cat.x, dy = ty - cat.y, d = Math.hypot(dx, dy);
  if (d < 2) return d;
  const step = Math.min(d, speed * dt);
  cat.x += dx / d * step; cat.y += dy / d * step;
  if (Math.abs(dx) > 4) cat.facing = dx < 0 ? -1 : 1;
  cat.walk += step * 0.06;
  return d;
}

function napSpot() {
  // the top of the nearest outlined object, if there are any
  let best = null, bd = Infinity;
  for (const zone of Lab.zones.list) {
    const b = Lab.zones.bounds(zone, width, height);
    const d = Math.hypot(b.cx - cat.x, b.y - cat.y);
    if (d < bd) { bd = d; best = { x: b.cx, y: b.y - 4 }; }
  }
  return best;
}

function updateCat(dt) {
  const u = unit();
  cat.t += dt;
  cat.tail += dt * (cat.state === 'wiggle' ? 16 : cat.state === 'sleep' ? 0.8 : 3);
  const dist = dot ? Math.hypot(dot.x - cat.x, dot.y - cat.y) : Infinity;

  switch (cat.state) {
    case 'sit':
      if (dot) { if (dist > 420 * u) setState('chase'); else if (dist > 70 * u) setState('stalk'); }
      else if (cat.t > 9) { cat.nap = napSpot(); setState(cat.nap ? 'toBed' : 'sleep'); }
      break;
    case 'stalk': // creep closer, belly low
      if (!dot) { setState('sit'); break; }
      if (dist > 480 * u) { setState('chase'); break; }
      if (dist < 230 * u && dot.speed < 260) { setState('wiggle'); break; }
      moveToward(dot.x, dot.y, 150 * u, dt);
      break;
    case 'chase':
      if (!dot) { setState('sit'); break; }
      if (dist < 240 * u) { setState('stalk'); break; }
      moveToward(dot.x, dot.y, 620 * u, dt);
      break;
    case 'wiggle': // the wind-up before a pounce
      if (!dot) { setState('sit'); break; }
      cat.facing = dot.x < cat.x ? -1 : 1;
      if (dist > 320 * u) { setState('stalk'); break; }
      if (cat.t > 0.55) {
        cat.jump = { x0: cat.x, y0: cat.y, x1: dot.x, y1: dot.y, t: 0, dur: 0.32 };
        Lab.sound.noise(0.12, 0.05, 1600, 0.8);
        setState('pounce');
      }
      break;
    case 'pounce': {
      const j = cat.jump;
      j.t += dt / j.dur;
      const k = Math.min(1, j.t);
      cat.x = lerp(j.x0, j.x1, k);
      cat.y = lerp(j.y0, j.y1, k) - Math.sin(k * Math.PI) * 90 * u; // the arc of the leap
      if (k >= 1) {
        const got = dot && Math.hypot(dot.x - cat.x, dot.y - cat.y) < 60 * u;
        if (got) {
          caught++;
          Lab.sound.tone(700, 0.12, 'triangle', 0.08, 1300);
          Lab.sound.tone(1300, 0.2, 'triangle', 0.05, 900);
        }
        for (let i = 0; i < 8; i++) puffs.push({ x: cat.x + random(-20, 20) * u, y: cat.y + random(-6, 6) * u, r: random(6, 16) * u, life: 1 });
        setState(got ? 'proud' : 'sit');
      }
      break;
    }
    case 'proud':
      if (cat.t > 0.9) setState('sit');
      break;
    case 'toBed':
      if (dot) { setState('stalk'); break; }
      if (moveToward(cat.nap.x, cat.nap.y, 140 * u, dt) < 4) setState('sleep');
      break;
    case 'sleep':
      if (dot && (dot.speed > 80 || dist < 200 * u)) { Lab.sound.tone(500, 0.15, 'sine', 0.05, 800); setState('sit'); }
      break;
  }
  cat.x = constrain(cat.x, 40 * u, width - 40 * u);
  cat.y = constrain(cat.y, height * 0.14, height - 30 * u);
}

// ------------------------------------------------------------------ drawing
function drawCat() {
  const u = unit();
  const st = cat.state;
  const moving = st === 'stalk' || st === 'chase' || st === 'toBed';
  const crouch = st === 'stalk' || st === 'wiggle' ? 0.72 : 1;
  const fur = color('#ff9a3c'), dark = color('#d9701a');

  push();
  translate(cat.x, cat.y);
  scale(cat.facing * u, u);
  noStroke();

  if (st === 'sleep') {
    // curled up: a breathing loaf with the tail wrapped around
    const breathe = 1 + Math.sin(millis() * 0.002) * 0.04;
    fill(fur);
    ellipse(0, -22, 110 * breathe, 56 * breathe);
    fill(dark);
    for (const x of [-22, 0, 22]) rect(x - 4, -48, 8, 18, 4);
    fill(fur);
    circle(40, -26, 44);
    triangle(26, -42, 34, -62, 44, -44); triangle(42, -46, 54, -62, 58, -40);
    stroke(dark); strokeWeight(3); noFill();
    arc(34, -24, 10, 6, 0, PI); arc(50, -24, 10, 6, 0, PI);
    stroke(fur); strokeWeight(12);
    arc(-6, -8, 110, 30, 0.2, PI - 0.1);
    pop();
    return;
  }

  if (st === 'wiggle') rotate(Math.sin(millis() * 0.04) * 0.07);
  if (st === 'pounce') rotate(-0.35);

  // tail
  stroke(fur); strokeWeight(11); noFill();
  const sway = Math.sin(cat.tail) * 16;
  bezier(-44, -34 * crouch, -70, -40 * crouch, -78 + sway * 0.4, -78 * crouch, -66 + sway, -98 * crouch);

  // legs
  stroke(dark); strokeWeight(10);
  const legLen = 30 * crouch;
  const swing = i => (moving ? Math.sin(cat.walk + i * Math.PI) * 14 : st === 'pounce' ? (i % 2 ? 22 : -22) : 0);
  for (const [phase, x] of [[0, -30], [1, -18], [1, 22], [0, 34]]) line(x, -legLen, x + swing(phase), 0);

  // body with stripes
  noStroke();
  fill(fur);
  ellipse(0, -legLen - 16, 104, 50);
  fill(dark);
  for (const x of [-26, -8, 10]) rect(x - 4, -legLen - 40, 8, 20, 4);

  // head
  const hx = 50, hy = -legLen - 30 + (st === 'sit' || st === 'proud' ? -10 : 0);
  fill(fur);
  circle(hx, hy, 50);
  triangle(hx - 22, hy - 12, hx - 16, hy - 40, hx - 2, hy - 20);
  triangle(hx + 2, hy - 20, hx + 16, hy - 40, hx + 22, hy - 12);
  fill(255, 190, 200);
  triangle(hx - 16, hy - 16, hx - 14, hy - 32, hx - 6, hy - 20);
  triangle(hx + 6, hy - 20, hx + 14, hy - 32, hx + 16, hy - 16);

  // eyes follow the dot; pupils go huge just before the pounce
  let lx = 0, ly = 0;
  if (dot) {
    const dx = (dot.x - cat.x) * cat.facing, dy = dot.y - cat.y - hy * u, d = Math.hypot(dx, dy) || 1;
    lx = dx / d * 3; ly = dy / d * 3;
  }
  if (st === 'proud') {
    stroke(40); strokeWeight(3); noFill();
    arc(hx - 9, hy - 2, 10, 8, PI, TWO_PI); arc(hx + 11, hy - 2, 10, 8, PI, TWO_PI);
  } else {
    fill(200, 240, 120);
    ellipse(hx - 9, hy - 2, 13, 14); ellipse(hx + 11, hy - 2, 13, 14);
    fill(20);
    const pw = st === 'wiggle' || st === 'pounce' ? 10 : 4;
    ellipse(hx - 9 + lx, hy - 2 + ly, pw, 11); ellipse(hx + 11 + lx, hy - 2 + ly, pw, 11);
  }
  noStroke();
  fill(255, 140, 160);
  triangle(hx - 2, hy + 7, hx + 4, hy + 7, hx + 1, hy + 11);
  stroke(255, 200); strokeWeight(1.5);
  line(hx + 8, hy + 9, hx + 30, hy + 5); line(hx + 8, hy + 12, hx + 30, hy + 14);
  line(hx - 6, hy + 9, hx - 28, hy + 5); line(hx - 6, hy + 12, hx - 28, hy + 14);
  pop();
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  background(0);
  Lab.update(width, height);
  updateDot(dt);
  updateCat(dt);

  // outlined objects, faintly, so the cat's perches make sense
  noFill();
  stroke(255, 60);
  strokeWeight(2);
  for (const zone of Lab.zones.list) { beginShape(); for (const p of Lab.zones.px(zone, width, height)) vertex(p.x, p.y); endShape(CLOSE); }

  noStroke();
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    p.life -= dt * 2.5; p.r += 30 * u * dt;
    if (p.life <= 0) { puffs.splice(i, 1); continue; }
    fill(255, 120 * p.life);
    circle(p.x, p.y, p.r * 2);
  }

  drawCat();

  // with a real laser the dot is already on the wall; otherwise we project one
  if (dot && !useLaser) {
    noStroke();
    fill(255, 40, 40, 90);
    circle(dot.x, dot.y, 34 * u);
    fill(255, 60, 60);
    circle(dot.x, dot.y, 16 * u);
  }

  if (cat.state === 'sleep') {
    textFont('Fredoka');
    textAlign(CENTER, CENTER);
    for (let i = 0; i < 3; i++) {
      const k = (millis() * 0.0004 + i / 3) % 1;
      fill(255, 200 * (1 - k));
      textSize((16 + k * 22) * u);
      text('z', cat.x + cat.facing * (60 + k * 40) * u, cat.y - (70 + k * 70) * u);
    }
  }

  noStroke();
  fill(255);
  textFont('Fredoka');
  textSize(Math.max(20, 30 * u));
  textAlign(LEFT, BOTTOM);
  text('Pounces landed: ' + caught, 24, height - 24);
}

function toggleLaser() {
  useLaser = !useLaser;
  dot = null;
  document.getElementById('laser-toggle').classList.toggle('active', useLaser);
  document.getElementById('hint').textContent = useLaser
    ? 'Shine a laser pointer at the wall. Dim the room so the dot is the brightest thing the camera sees.'
    : 'Point a finger and the dot follows it. Hold it still and the cat pounces.';
}

function keyPressed() { if (key === 'l' || key === 'L') toggleLaser(); }
