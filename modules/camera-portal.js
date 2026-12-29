/**
 * CAMERA PORTAL: round holes in the wall that show what the camera sees.
 *
 * After @buildwbrendan's live camera portal. The wall stays black; the camera picture only
 * appears inside the portals, so a projector lights nothing else. Pointed at its own
 * projection, a portal shows itself inside itself, like two mirrors facing each other.
 *
 *   Open hand            a portal follows it
 *   Pinch                pins a portal where you pinch (four at most; the oldest goes)
 *   Pinch a pinned one   closes it
 *
 * Four ways to see:
 *   Live       the picture as it is
 *   Echo       the picture from a second and a half ago, so you can wave at yourself
 *   Negative   light and dark swapped
 *   Heat       a false-colour picture, like a thermal camera
 *
 * How it works: each frame the camera picture is copied once into a small canvas (the feed).
 * Echo keeps the last 30 feeds in a ring of canvases and shows the oldest. A portal is the
 * feed drawn full-screen through a circular clip. With no camera there is a moving test
 * picture instead, so the mouse can try everything.
 */

const TAU = Math.PI * 2, FW = 480, FH = 270, RING = 30, MAX_PINNED = 4;
const MODES = ['live', 'echo', 'negative', 'heat'];
const FILTERS = { live: 'none', echo: 'saturate(0.7) sepia(0.35)', negative: 'invert(1)', heat: 'grayscale(1) contrast(1.6) sepia(1) saturate(9) hue-rotate(-40deg)' };
const HINTS = {
  live: 'Open a hand for a portal. Pinch to pin it to the wall.',
  echo: 'This portal shows a moment ago. Wave, then watch.',
  negative: 'Light and dark are swapped inside the portal.',
  heat: 'A false-colour picture, like a thermal camera.'
};

let ctx, u, mode = 'live';
let feed, feedCtx, ring = [], ringAt = 0, ringFilled = 0, frameNo = 0;
const pinned = [];                 // { x, y, r, grow }
let rimSprite, hum;
const canFilter = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight).parent('canvas-container');
  ctx = drawingContext;
  u = Math.min(width, height) / 800;
  Lab.start({ maxHands: 2 });
  feed = Lab.fx.offscreen(FW, FH);
  feedCtx = feed.getContext('2d');
  for (let i = 0; i < RING; i++) ring.push(Lab.fx.offscreen(FW, FH));
  rimSprite = Lab.fx.radialSprite(256, [[0, 'rgba(120,200,255,0)'], [0.62, 'rgba(120,200,255,0)'], [0.74, 'rgba(120,200,255,0.5)'], [0.8, 'rgba(200,235,255,0.9)'], [0.86, 'rgba(120,200,255,0.35)'], [1, 'rgba(120,200,255,0)']]);
  hum = Lab.sound.hiss(240);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  u = Math.min(width, height) / 800;
}

function setMode(name) {
  if (!MODES.includes(name)) return;
  mode = name;
  for (const m of MODES) {
    const btn = document.getElementById('mode-' + m);
    if (btn) btn.classList.toggle('active', m === name);
  }
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = HINTS[name] + (name !== 'live' && name !== 'echo' && !canFilter ? ' This browser cannot tint the picture.' : '');
  Lab.sound.tone(440, 0.12, 'sine', 0.05, 660);
}

function closeAll() {
  if (pinned.length) Lab.sound.tone(500, 0.2, 'sine', 0.05, 200);
  pinned.length = 0;
}

/** Copy the camera picture into the feed (mirrored when the camera faces you). */
function readCamera(t) {
  const v = Lab.cam.video, live = v && Lab.cam.state === 'live' && v.readyState >= 2;
  if (live) {
    if (Lab.settings.mode === 'mirror') { feedCtx.setTransform(-1, 0, 0, 1, FW, 0); feedCtx.drawImage(v, 0, 0, FW, FH); feedCtx.setTransform(1, 0, 0, 1, 0, 0); }
    else feedCtx.drawImage(v, 0, 0, FW, FH);
  } else {
    // no camera: a test picture that moves, so Echo and the tints have something to show
    feedCtx.fillStyle = '#10151d';
    feedCtx.fillRect(0, 0, FW, FH);
    const bars = ['#ffe45c', '#7fe3a0', '#7cc4ff', '#ff8fb1', '#ffb061', '#c9a6ff'];
    for (let i = 0; i < bars.length; i++) {
      feedCtx.fillStyle = bars[i];
      feedCtx.fillRect(i * FW / bars.length, FH * 0.62, FW / bars.length + 1, FH * 0.38);
    }
    feedCtx.fillStyle = '#fff';
    feedCtx.beginPath(); feedCtx.arc(FW * (0.5 + 0.38 * Math.sin(t * 1.3)), FH * (0.32 + 0.16 * Math.cos(t * 2.1)), 22, 0, TAU); feedCtx.fill();
    feedCtx.font = '600 20px sans-serif'; feedCtx.textAlign = 'center';
    feedCtx.fillText('No camera yet', FW / 2, FH * 0.56);
    for (const hand of Lab.hands) {                           // and a dot where the mouse hand is, so Echo trails it
      feedCtx.beginPath(); feedCtx.arc(hand.palm.x / width * FW, hand.palm.y / height * FH, 10, 0, TAU); feedCtx.fill();
    }
  }
  // every third frame goes into the ring; 30 of them is about a second and a half
  if (frameNo++ % 3 === 0) {
    ring[ringAt].getContext('2d').drawImage(feed, 0, 0);
    ringAt = (ringAt + 1) % RING;
    ringFilled = Math.min(RING, ringFilled + 1);
  }
}

function portal(src, x, y, r, t) {
  if (r < 2) return;
  // the picture is laid over the whole canvas (cropped to fill it) and seen through a round hole
  const scale = Math.max(width / FW, height / FH), w = FW * scale, h = FH * scale;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  if (canFilter) ctx.filter = FILTERS[mode];
  ctx.drawImage(src, (width - w) / 2, (height - h) / 2, w, h);
  ctx.restore();
  // rim: a soft ring that breathes
  const R = r / 0.8 * (1 + 0.015 * Math.sin(t * 3 + x));
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(rimSprite, x - R, y - R, R * 2, R * 2);
  ctx.globalCompositeOperation = 'source-over';
}

function draw() {
  const dt = Math.min(0.033, deltaTime / 1000), t = millis() / 1000;
  ctx = drawingContext;
  Lab.update(width, height);
  readCamera(t);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  for (const hand of Lab.hands) {
    if (!hand.pinchStart) continue;
    const p = hand.pinchPoint, hit = pinned.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) < q.r);
    if (hit >= 0) {
      pinned.splice(hit, 1);
      Lab.sound.tone(520, 0.18, 'sine', 0.06, 220);
    } else {
      if (pinned.length >= MAX_PINNED) pinned.shift();
      pinned.push({ x: p.x, y: p.y, r: Math.max(90 * u, hand.size * 1.5), grow: 0 });
      Lab.sound.tone(260, 0.25, 'sine', 0.07, 620);
      Lab.sound.noise(0.2, 0.03, 1800, 0.7);
    }
  }

  // Echo shows the oldest picture in the ring
  const src = mode === 'echo' && ringFilled ? ring[ringFilled < RING ? 0 : ringAt] : feed;
  for (const q of pinned) {
    q.grow = Math.min(1, q.grow + dt * 4);
    const ease = 1 - Math.pow(1 - q.grow, 3);
    portal(src, q.x, q.y, q.r * ease, t);
  }
  let open = pinned.length;
  for (const hand of Lab.hands) {
    if (hand.pinch || !hand.open) continue;
    open++;
    portal(src, hand.palm.x, hand.palm.y, Math.max(70 * u, hand.size * 1.25), t);
  }
  hum.level(Math.min(0.035, open * 0.012));

  const el = document.getElementById('portal-count');
  const label = pinned.length + (pinned.length === 1 ? ' portal pinned' : ' portals pinned');
  if (el && el.textContent !== label) el.textContent = label;

  Lab.drawHands(ctx, 'rgba(255,255,255,0.85)');
}

function keyPressed() {
  if (key >= '1' && key <= '4') setMode(MODES[Number(key) - 1]);
  else if (key === 'c' || key === 'C') closeAll();
}
