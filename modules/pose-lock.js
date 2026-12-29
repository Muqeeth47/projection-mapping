/**
 * POSE LOCK: outlines appear on the wall; fit your hands into them before the ring runs out.
 *
 * After @buildwbrendan's body-in-outline trigger, where standing inside a projected outline
 * sets something off. This version needs no body tracker: each outline asks for a hand in a
 * given place making a given shape (open, fist or pinch). Hold every outline at once and the
 * round locks in.
 *
 *   Open hand, fist, pinch   match the picture inside each outline
 *   Two hands                rounds ask for two outlines once two hands have been seen
 *   Mouse                    one outline at a time; hover is an open hand, hold the button to pinch
 *
 * Rounds get shorter as your streak grows. A miss resets the streak, never the score.
 */

const TAU = Math.PI * 2;
const POSES = ['open', 'fist', 'pinch'];
const COLOURS = { open: '#7fe3a0', fist: '#ff8fb1', pinch: '#ffe45c' };
const HOLD = 0.55;                 // seconds every outline must be held together

let ctx, u;
let targets = [];                  // { x, y, r, pose, held }
let roundTime = 5, timeLeft = 5, hold = 0, pause = 0.8, flash = 0, flashGood = true;
let score = 0, streak = 0, best = 0, twoHands = false, lastTick = 0;
const sparks = Lab.fx.pool(80, () => ({ x: 0, y: 0, vx: 0, vy: 0, max: 1, tint: 0 }));
let glow = {};

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  ctx = drawingContext;
  Lab.start({ maxHands: 2 });
  for (const p of POSES) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(COLOURS[p].slice(i, i + 2), 16));
    glow[p] = Lab.fx.radialSprite(64, [[0, `rgba(${r},${g},${b},0.9)`], [0.4, `rgba(${r},${g},${b},0.3)`], [1, `rgba(${r},${g},${b},0)`]]);
  }
  u = Math.min(width, height) / 800;
  best = Number(localStorage.getItem('lab.poselock.best') || 0);
  showScore();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  u = Math.min(width, height) / 800;
  targets = []; pause = 0.4;
}

function restart() {
  score = 0; streak = 0; targets = []; pause = 0.6;
  showScore();
}

function showScore() {
  const el = document.getElementById('pose-score');
  if (el) el.textContent = 'Score ' + score + ', streak ' + streak + ', best ' + best;
}

/** What shape is this hand making? */
function poseOf(hand) {
  if (hand.pinch) return 'pinch';
  if (hand.extended === 0) return 'fist';
  return hand.extended >= 3 ? 'open' : null;
}

function newRound() {
  const mouseOnly = Lab.hands.length > 0 && Lab.hands.every(h => h.mouse);
  if (Lab.hands.filter(h => !h.mouse).length >= 2) twoHands = true;
  const count = twoHands && !mouseOnly ? 2 : 1;
  const r = 78 * u, poses = mouseOnly ? ['open', 'pinch'] : POSES;
  targets = [];
  for (let i = 0; i < count; i++) {
    // two outlines take a side each, so your arms never have to cross
    const x0 = count === 2 ? (i === 0 ? 0.12 : 0.56) : 0.15, span = count === 2 ? 0.32 : 0.7;
    targets.push({
      x: (x0 + Math.random() * span) * width,
      y: (0.26 + Math.random() * 0.46) * height,
      r, pose: poses[Math.floor(Math.random() * poses.length)], held: false
    });
  }
  roundTime = Math.max(1.8, 5 - streak * 0.22);
  timeLeft = roundTime; hold = 0;
}

function burst(t, n) {
  for (let i = 0; i < n; i++) {
    const p = sparks.spawn(), a = Math.random() * TAU, v = (120 + Math.random() * 380) * u;
    p.x = t.x + Math.cos(a) * t.r; p.y = t.y + Math.sin(a) * t.r;
    p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.max = p.life = 0.4 + Math.random() * 0.5; p.tint = t.pose;
  }
}

function endRound(won) {
  flash = 1; flashGood = won;
  if (won) {
    streak++;
    score += 10 * targets.length + Math.round(timeLeft / roundTime * 10) + Math.min(20, streak * 2);
    if (score > best) { best = score; try { localStorage.setItem('lab.poselock.best', String(best)); } catch (e) {} }
    for (const t of targets) burst(t, 18);
    const base = 392 * Math.pow(2, Math.min(streak, 12) / 12);
    Lab.sound.tone(base, 0.18, 'triangle', 0.09);
    Lab.sound.tone(base * 1.5, 0.3, 'triangle', 0.07);
  } else {
    streak = 0;
    Lab.sound.tone(220, 0.35, 'sawtooth', 0.05, 110);
  }
  showScore();
  targets = [];
  pause = won ? 0.55 : 0.9;
}

/** The picture inside an outline: what the hand should look like. */
function drawPose(t, alpha) {
  const r = t.r * 0.42;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ctx.fillStyle = COLOURS[t.pose];
  ctx.lineWidth = 5 * u; ctx.lineCap = 'round';
  if (t.pose === 'open') {
    ctx.beginPath(); ctx.arc(t.x, t.y + r * 0.35, r * 0.62, 0, TAU); ctx.fill();
    ctx.lineWidth = 9 * u;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {                          // five spread fingers
      const a = -Math.PI * 0.5 + (i - 2) * 0.42;
      ctx.moveTo(t.x + Math.cos(a) * r * 0.5, t.y + r * 0.35 + Math.sin(a) * r * 0.5);
      ctx.lineTo(t.x + Math.cos(a) * r * (i === 0 || i === 4 ? 1.25 : 1.6), t.y + r * 0.35 + Math.sin(a) * r * (i === 0 || i === 4 ? 1.25 : 1.6));
    }
    ctx.stroke();
  } else if (t.pose === 'fist') {
    ctx.beginPath(); ctx.roundRect(t.x - r * 0.85, t.y - r * 0.7, r * 1.7, r * 1.5, r * 0.5); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3 * u;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) { ctx.moveTo(t.x - r * 0.85 + i * r * 0.425, t.y - r * 0.7); ctx.lineTo(t.x - r * 0.85 + i * r * 0.425, t.y - r * 0.1); }
    ctx.stroke();
  } else {
    // thumb and finger meeting at a point
    ctx.lineWidth = 10 * u;
    ctx.beginPath();
    ctx.moveTo(t.x - r * 0.9, t.y + r * 0.9); ctx.quadraticCurveTo(t.x - r * 0.9, t.y - r * 0.5, t.x, t.y - r * 0.2);
    ctx.moveTo(t.x + r * 0.9, t.y + r * 0.9); ctx.quadraticCurveTo(t.x + r * 0.9, t.y - r * 0.5, t.x, t.y - r * 0.2);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(t.x, t.y - r * 0.2, 9 * u, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000), t = millis() / 1000;
  ctx = drawingContext;
  Lab.update(width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  if (!targets.length) {
    if ((pause -= dt) <= 0 && Lab.hands.length) newRound();
  } else {
    // an outline is held by any hand inside it making the right shape; one hand cannot hold two
    const used = new Set();
    let all = true;
    for (const tg of targets) {
      tg.held = false;
      for (const hand of Lab.hands) {
        if (used.has(hand.id)) continue;
        const p = tg.pose === 'pinch' ? hand.pinchPoint : hand.palm;
        if (Math.hypot(p.x - tg.x, p.y - tg.y) < tg.r && poseOf(hand) === tg.pose) { tg.held = true; used.add(hand.id); break; }
      }
      if (!tg.held) all = false;
    }
    hold = all ? hold + dt : Math.max(0, hold - dt * 2);
    timeLeft -= dt;
    if (hold >= HOLD) endRound(true);
    else if (timeLeft <= 0) endRound(false);
    else if (timeLeft < 1.5 && millis() - lastTick > 300) { lastTick = millis(); Lab.sound.tone(880, 0.04, 'square', 0.02); }
  }

  for (const tg of targets) {
    const c = COLOURS[tg.pose], k = timeLeft / roundTime;
    if (tg.held) {                                           // a held outline glows from inside
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + 0.25 * Math.sin(t * 14);
      ctx.drawImage(glow[tg.pose], tg.x - tg.r * 1.6, tg.y - tg.r * 1.6, tg.r * 3.2, tg.r * 3.2);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = c;
    ctx.lineWidth = 14 * u;
    ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, TAU); ctx.stroke();
    // the bright part of the ring is the time left
    ctx.globalAlpha = 1;
    ctx.lineWidth = 6 * u; ctx.lineCap = 'round';
    ctx.setLineDash(tg.held ? [] : [14 * u, 12 * u]);
    ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.001, k)); ctx.stroke();
    ctx.setLineDash([]);
    if (hold > 0 && tg.held) {                               // an inner ring closes as the hold completes
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 5 * u;
      ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r - 14 * u, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, hold / HOLD)); ctx.stroke();
    }
    drawPose(tg, tg.held ? 1 : 0.6);
  }

  // sparks
  ctx.globalCompositeOperation = 'lighter';
  for (const p of sparks.items) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vx *= Math.exp(-dt * 2); p.vy = p.vy * Math.exp(-dt * 2) + 300 * u * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const k = Math.max(0, p.life / p.max), size = (4 + 10 * k) * u;
    ctx.globalAlpha = k;
    ctx.drawImage(glow[p.tint], p.x - size, p.y - size, size * 2, size * 2);
  }
  ctx.globalCompositeOperation = 'source-over';

  // a thin frame of light says how the round ended
  if (flash > 0) {
    flash = Math.max(0, flash - dt * 2.5);
    ctx.globalAlpha = flash * 0.8;
    ctx.strokeStyle = flashGood ? '#7fe3a0' : '#ff6b6b';
    ctx.lineWidth = 10 * u;
    const m = Math.min(width, height) * 0.14;
    ctx.strokeRect(m, m, width - m * 2, height - m * 2);
  }
  ctx.globalAlpha = 1;

  if (!Lab.hands.length && !targets.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `600 ${Math.round(26 * u)}px Fredoka, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Show a hand to start', width / 2, height / 2);
  }

  Lab.drawHands(ctx, 'rgba(255,255,255,0.85)');
}

function keyPressed() {
  if (key === 'r' || key === 'R') restart();
}
