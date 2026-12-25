/**
 * WALL BREAKER: brick breaker where the ball also bounces off the real things on your wall.
 *
 * Our take on @buildwbrendan's "real-life Brick Breaker". The outlines you drew in Wall Mapper
 * are solid: the ball reflects off the edge of your lamp, shelf or picture frame, and each one
 * lights up when struck. Projected bricks fill the space around them.
 *
 *   Move a hand left and right   steers the paddle
 *   Pinch (or click)             launches the ball
 *
 * The ball moves in small sub-steps and is reflected around the surface normal of whatever it
 * touched (v' = v - 2(v.n)n), then its speed is reset so the game never drifts faster or slower.
 */

const BRICK_COLORS = ['#ff8fb1', '#ffb061', '#ffe45c', '#7fe3a0', '#7cc4ff'];

let ball, paddle, bricks = [], bits = [];
let lives = 3, score = 0, level = 1;
let waiting = true;          // ball sits on the paddle until launched
let over = false;
let zoneHeat = new Map();

function setup() {
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('canvas-container');
  pixelDensity(1);
  Lab.start({ maxHands: 2 });
  newGame();
}

function windowResized() { resizeCanvas(windowWidth, windowHeight); buildBricks(); }
function unit() { return Math.min(width, height) / 800; }
function speed() { return (520 + level * 45) * unit(); }

function newGame() {
  lives = 3; score = 0; level = 1; over = false;
  paddle = { x: width / 2, y: height * 0.8, w: 150 * unit(), h: 16 * unit() };
  buildBricks();
  resetBall();
}

function resetBall() {
  waiting = true;
  ball = { x: paddle.x, y: paddle.y - 30 * unit(), vx: 0, vy: 0, r: 12 * unit() };
}

function buildBricks() {
  bricks = [];
  const cols = 10, rows = 3 + Math.min(level, 3);
  const gap = 8 * unit(), top = height * 0.2;
  const bw = (width - gap * (cols + 1)) / cols, bh = 26 * unit();
  Lab.zones.load(); // pick up outlines drawn since the page opened
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const b = { x: gap + c * (bw + gap), y: top + r * (bh + gap), w: bw, h: bh, color: BRICK_COLORS[r % BRICK_COLORS.length] };
      // leave room for real objects: no projected brick on top of an outlined one
      const blocked = Lab.zones.list.some(z => {
        const zb = Lab.zones.bounds(z, width, height);
        return b.x < zb.x + zb.w && b.x + b.w > zb.x && b.y < zb.y + zb.h && b.y + b.h > zb.y;
      });
      if (!blocked) bricks.push(b);
    }
  }
}

function launch() {
  if (over) { newGame(); return; }
  if (!waiting) return;
  waiting = false;
  const a = random(-0.5, 0.5) - HALF_PI;
  ball.vx = Math.cos(a) * speed(); ball.vy = Math.sin(a) * speed();
  Lab.sound.tone(440, 0.1, 'square', 0.04, 880);
}

function reflect(nx, ny) {
  const dot = ball.vx * nx + ball.vy * ny;
  if (dot < 0) { ball.vx -= 2 * dot * nx; ball.vy -= 2 * dot * ny; }
}

function burst(x, y, col, n) {
  for (let i = 0; i < n; i++) {
    const a = random(TWO_PI), v = random(80, 380) * unit();
    bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color: col });
  }
}

function stepBall(dt) {
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;

  if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); Lab.sound.tone(300, 0.04, 'sine', 0.04); }
  if (ball.x > width - ball.r) { ball.x = width - ball.r; ball.vx = -Math.abs(ball.vx); Lab.sound.tone(300, 0.04, 'sine', 0.04); }
  const ceiling = height * 0.1;
  if (ball.y < ceiling + ball.r) { ball.y = ceiling + ball.r; ball.vy = Math.abs(ball.vy); }

  // paddle: where the ball lands on it decides the angle it leaves at
  if (ball.vy > 0 && ball.y + ball.r >= paddle.y && ball.y - ball.r <= paddle.y + paddle.h && Math.abs(ball.x - paddle.x) < paddle.w / 2 + ball.r) {
    const offset = constrain((ball.x - paddle.x) / (paddle.w / 2), -1, 1);
    const a = -HALF_PI + offset * 1.05;
    ball.vx = Math.cos(a) * speed(); ball.vy = Math.sin(a) * speed();
    ball.y = paddle.y - ball.r;
    Lab.sound.tone(520, 0.06, 'triangle', 0.07);
  }

  // projected bricks
  for (let i = bricks.length - 1; i >= 0; i--) {
    const b = bricks[i];
    const cx = constrain(ball.x, b.x, b.x + b.w), cy = constrain(ball.y, b.y, b.y + b.h);
    const d = Math.hypot(ball.x - cx, ball.y - cy);
    if (d >= ball.r) continue;
    if (d > 0.001) reflect((ball.x - cx) / d, (ball.y - cy) / d); else ball.vy = -ball.vy;
    burst(b.x + b.w / 2, b.y + b.h / 2, b.color, 8);
    bricks.splice(i, 1);
    score += 10;
    Lab.sound.tone(660 + (i % 5) * 60, 0.08, 'triangle', 0.07);
    break;
  }

  // real objects
  const hit = Lab.zones.collideCircle(ball, width, height);
  if (hit) {
    reflect(hit.nx, hit.ny);
    if ((zoneHeat.get(hit.zone.id) || 0) < 0.6) {
      score += 5;
      Lab.sound.tone(196, 0.25, 'sine', 0.1);
      Lab.sound.noise(0.06, 0.06, 400, 1);
    }
    zoneHeat.set(hit.zone.id, 1);
  }

  // keep the speed constant and never let the ball go nearly horizontal
  let sp = Math.hypot(ball.vx, ball.vy) || 1;
  ball.vx *= speed() / sp; ball.vy *= speed() / sp;
  if (Math.abs(ball.vy) < speed() * 0.18) {
    ball.vy = (ball.vy < 0 ? -1 : 1) * speed() * 0.18;
    sp = Math.hypot(ball.vx, ball.vy);
    ball.vx *= speed() / sp; ball.vy *= speed() / sp;
  }

  if (ball.y > height + ball.r * 2) {
    lives--;
    Lab.sound.tone(200, 0.4, 'sawtooth', 0.07, 70);
    if (lives <= 0) { over = true; waiting = true; ball.vx = ball.vy = 0; }
    else resetBall();
  }
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000);
  const u = unit();
  background(0);
  Lab.update(width, height);

  // paddle follows the first hand in view
  const hand = Lab.hands[0];
  if (hand) {
    paddle.x = lerp(paddle.x, constrain(hand.palm.x, paddle.w / 2, width - paddle.w / 2), 0.35);
    if (hand.pinchStart) launch();
  }

  if (waiting && !over) { ball.x = paddle.x; ball.y = paddle.y - ball.r - 2; }
  else if (!over) for (let i = 0; i < 4; i++) stepBall(dt / 4);

  if (!over && bricks.length === 0) {
    level++;
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => Lab.sound.tone(f, 0.15, 'triangle', 0.08), i * 80));
    buildBricks();
    resetBall();
  }

  // real objects: outline always, fill while lit
  for (const zone of Lab.zones.list) {
    const h = Math.max(0, (zoneHeat.get(zone.id) || 0) - dt * 1.6);
    zoneHeat.set(zone.id, h);
    stroke(255, 120 + 135 * h);
    strokeWeight(3 * u);
    if (h > 0.01) fill(255, 228, 92, 230 * h); else noFill();
    beginShape();
    for (const p of Lab.zones.px(zone, width, height)) vertex(p.x, p.y);
    endShape(CLOSE);
  }

  noStroke();
  for (const b of bricks) { fill(b.color); rect(b.x, b.y, b.w, b.h, 5 * u); }

  for (let i = bits.length - 1; i >= 0; i--) {
    const s = bits[i];
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 700 * u * dt; s.life -= dt * 2;
    if (s.life <= 0) { bits.splice(i, 1); continue; }
    const c = color(s.color); c.setAlpha(255 * s.life);
    fill(c);
    rect(s.x, s.y, 8 * u * s.life + 2, 8 * u * s.life + 2);
  }

  fill(255);
  rect(paddle.x - paddle.w / 2, paddle.y, paddle.w, paddle.h, paddle.h / 2);
  if (!over) circle(ball.x, ball.y, ball.r * 2);

  // HUD
  textFont('Fredoka');
  textSize(30 * u);
  textAlign(LEFT, BOTTOM);
  text('Score ' + score + '    Level ' + level, 24 * u, height - 20 * u);
  textAlign(RIGHT, BOTTOM);
  text('Balls ' + Math.max(0, lives), width - 24 * u, height - 20 * u);
  textAlign(CENTER, CENTER);
  if (over) { textSize(60 * u); text('Out of balls', width / 2, height * 0.5); textSize(26 * u); text('Pinch to play again', width / 2, height * 0.5 + 56 * u); }
  else if (waiting) { textSize(26 * u); text('Pinch to launch', width / 2, height * 0.62); }
}

function mousePressed(e) { if (e && e.target && e.target.tagName === 'CANVAS' && !Lab.hands.some(h => !h.mouse)) launch(); }
function keyPressed() {
  if (key === ' ') launch();
  else if (key === 'r' || key === 'R') newGame();
}
