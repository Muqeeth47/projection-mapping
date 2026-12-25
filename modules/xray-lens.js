/**
 * X-RAY LENS: look inside your wall.
 *
 * Inspired by @buildwbrendan's "see through walls" build, where a tracked magnifying glass
 * reveals hidden wiring. Here your hand is the lens, and what is behind the wall is generated
 * fresh each time: studs, pipes, wiring, and a family of mice that keeps moving house.
 *
 *   Open hand            a round lens follows it
 *   Pinch with two hands a big lens stretches between them
 *   Find a mouse         hold the lens on it and it squeaks and runs somewhere new
 *
 * How the reveal works: the hidden layer is painted once into an offscreen buffer. Each frame
 * the canvas is clipped to the lens circles and the buffer is drawn through that clip, so the
 * wall stays black (no light from the projector) everywhere except inside a lens.
 */

let inner = null;            // offscreen picture of what is inside the wall
let pipes = [];
let mouse = null;
let found = 0;
let drips = [];
let leak = null;

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  buildWall();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); buildWall(); }
function unit() { return Math.min(width, height) / 800; }

/** A pipe is a random walk that only turns at right angles, like real plumbing. */
function makePipe(colorHex, thickness) {
  const u = unit(), step = 90 * u;
  let x = random() < 0.5 ? 0 : random(width), y = x === 0 ? random(height) : 0;
  let dir = x === 0 ? 0 : 1; // 0 = horizontal, 1 = vertical
  let sign = 1;
  const pts = [{ x, y }];
  for (let i = 0; i < 40 && x >= 0 && x <= width && y >= 0 && y <= height; i++) {
    const run = step * Math.floor(random(1, 5));
    if (dir === 0) x += run * sign; else y += run * sign;
    pts.push({ x, y });
    dir = 1 - dir;
    sign = random() < 0.75 ? 1 : -1;
  }
  return { pts, color: colorHex, thickness: thickness * u };
}

function buildWall() {
  const u = unit();
  inner = createGraphics(width, height);
  inner.pixelDensity(1);
  inner.background(12, 30, 52);

  // insulation texture
  inner.noStroke();
  for (let i = 0; i < 900; i++) {
    inner.fill(255, 170, 190, random(10, 34));
    inner.circle(random(width), random(height), random(10, 46) * u);
  }
  // studs every so often, with a cross brace
  inner.fill(196, 154, 108);
  const studGap = 200 * u;
  for (let x = studGap * 0.4; x < width; x += studGap) inner.rect(x, 0, 26 * u, height);
  inner.rect(0, height * 0.52, width, 22 * u);
  inner.stroke(150, 112, 74);
  inner.strokeWeight(2);
  for (let x = studGap * 0.4; x < width; x += studGap) for (let y = 30; y < height; y += 46 * u) inner.line(x + 6 * u, y, x + 20 * u, y + 12 * u);

  // plumbing
  pipes = [makePipe('#c7743a', 18), makePipe('#8fa3ad', 24), makePipe('#3f8f6b', 14), makePipe('#c7743a', 12)];
  for (const p of pipes) {
    inner.noFill();
    inner.strokeJoin(ROUND);
    inner.stroke(0, 90);
    inner.strokeWeight(p.thickness + 6 * u);
    inner.beginShape(); for (const q of p.pts) inner.vertex(q.x, q.y); inner.endShape();
    inner.stroke(p.color);
    inner.strokeWeight(p.thickness);
    inner.beginShape(); for (const q of p.pts) inner.vertex(q.x, q.y); inner.endShape();
    inner.stroke(255, 70);
    inner.strokeWeight(p.thickness * 0.25);
    inner.beginShape(); for (const q of p.pts) inner.vertex(q.x - p.thickness * 0.2, q.y - p.thickness * 0.2); inner.endShape();
    inner.noStroke();
    inner.fill(60);
    for (const q of p.pts.slice(1, -1)) inner.circle(q.x, q.y, p.thickness * 1.5); // elbow joints
  }

  // wiring: loose curves stapled to the studs
  inner.noFill();
  for (const col of ['#ffd23f', '#ff5c6c', '#f4f4f4']) {
    inner.stroke(col);
    inner.strokeWeight(4 * u);
    inner.beginShape();
    let y = random(height * 0.15, height * 0.85);
    for (let x = -40; x <= width + 120; x += 120 * u) { y += random(-70, 70) * u; inner.curveVertex(x, y); }
    inner.endShape();
  }

  // one joint is leaking
  const leaky = pipes[1].pts[Math.min(2, pipes[1].pts.length - 2)];
  leak = { x: constrain(leaky.x, 40, width - 40), y: constrain(leaky.y, 40, height * 0.8) };
  drips = [];
  moveMouse(true);
}

function moveMouse(instant) {
  const to = { x: random(0.1, 0.9) * width, y: random(0.2, 0.85) * height };
  if (instant || !mouse) mouse = { x: to.x, y: to.y, tx: to.x, ty: to.y, seen: 0, facing: 1, run: 0 };
  else { mouse.tx = to.x; mouse.ty = to.y; mouse.run = 1; mouse.seen = 0; }
}

function lenses() {
  const out = [];
  const hands = Lab.hands;
  if (hands.length === 2 && hands[0].pinch && hands[1].pinch) {
    const a = hands[0].pinchPoint, b = hands[1].pinchPoint;
    out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: Math.max(60 * unit(), Math.hypot(a.x - b.x, a.y - b.y) / 2) });
    return out;
  }
  for (const hand of hands) out.push({ x: hand.palm.x, y: hand.palm.y, r: hand.mouse ? 120 * unit() : hand.size * (hand.open ? 1.7 : 1.1) });
  return out;
}

function drawMouse(u) {
  const m = mouse;
  push();
  translate(m.x, m.y);
  scale(m.facing * u, u);
  noStroke();
  stroke(230, 150, 160);
  strokeWeight(3);
  noFill();
  bezier(-22, 4, -44, 10, -40, -18, -58, -8 + Math.sin(millis() * 0.01) * 6); // tail
  noStroke();
  fill(176, 176, 186);
  ellipse(0, 0, 52, 32);
  ellipse(24, -4, 26, 22);
  fill(230, 150, 160);
  circle(22, -16, 14); circle(34, -14, 12);
  circle(38, -2, 5);
  fill(20);
  circle(29, -6, 4);
  if (m.run > 0) { stroke(176, 176, 186); strokeWeight(4); const k = Math.sin(millis() * 0.05) * 8; line(-10, 12, -10 + k, 22); line(12, 12, 12 - k, 22); }
  pop();
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  background(0);
  Lab.update(width, height);
  const ls = lenses();

  // mouse behaviour
  const dx = mouse.tx - mouse.x, dy = mouse.ty - mouse.y, d = Math.hypot(dx, dy);
  if (mouse.run > 0 && d > 6) {
    const v = 900 * u * dt;
    mouse.x += dx / d * Math.min(v, d); mouse.y += dy / d * Math.min(v, d);
    mouse.facing = dx < 0 ? -1 : 1;
  } else mouse.run = 0;
  const spotted = mouse.run === 0 && ls.some(l => Math.hypot(l.x - mouse.x, l.y - mouse.y) < l.r - 20 * u);
  mouse.seen = spotted ? mouse.seen + dt : 0;
  if (mouse.seen > 0.7) {
    found++;
    Lab.sound.tone(1800, 0.07, 'square', 0.05, 2600);
    setTimeout(() => Lab.sound.tone(2100, 0.07, 'square', 0.05, 2900), 90);
    moveMouse(false);
  }

  // the leak
  if (random() < dt * 3) drips.push({ x: leak.x + random(-3, 3), y: leak.y, vy: 0 });
  for (let i = drips.length - 1; i >= 0; i--) {
    const p = drips[i];
    p.vy += 900 * u * dt; p.y += p.vy * dt;
    if (p.y > height) drips.splice(i, 1);
  }

  if (ls.length) {
    const ctx = drawingContext;
    ctx.save();
    ctx.beginPath();
    for (const l of ls) { ctx.moveTo(l.x + l.r, l.y); ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2); }
    ctx.clip();
    image(inner, 0, 0);
    noStroke();
    fill(120, 200, 255);
    for (const p of drips) ellipse(p.x, p.y, 6 * u, 10 * u);
    drawMouse(u);
    ctx.restore();

    // lens rim with tick marks, like a scanner
    noFill();
    for (const l of ls) {
      stroke(255);
      strokeWeight(5 * u);
      circle(l.x, l.y, l.r * 2);
      stroke(124, 196, 255);
      strokeWeight(3 * u);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TWO_PI + millis() * 0.0003;
        line(l.x + Math.cos(a) * (l.r + 8 * u), l.y + Math.sin(a) * (l.r + 8 * u), l.x + Math.cos(a) * (l.r + 18 * u), l.y + Math.sin(a) * (l.r + 18 * u));
      }
    }
  }

  noStroke();
  fill(255);
  textFont('Fredoka');
  textSize(Math.max(20, 30 * u));
  textAlign(LEFT, BOTTOM);
  text('Mice found: ' + found, 24, height - 24);
}

function newWall() { found = 0; buildWall(); Lab.sound.noise(0.25, 0.08, 300, 0.6); }
function keyPressed() { if (key === 'n' || key === 'N') newWall(); }
